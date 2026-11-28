# ADR 0007: In-show search and end-to-end encrypted messaging

Status: **Accepted (implemented in Phase 5, 2026-11-28)**

## Search (build prompt §9)

- **What is searchable:** cards an owner made visible for this show. The owner must be **verified in the zone today** (pass paid, check-in for today with access not expired), not banned, and with **no block in either direction**. The viewer must also have access today. All of this is enforced in SQL on the server (`apps/api/src/modules/inshow/search.ts`).
- **Engine:** Postgres full-text search (`websearch_to_tsquery('simple', …)` over the name, team, set, manufacturer and description), plus `pg_trgm` `word_similarity` for typos ("otani" finds Ohtani). Trigram GIN indexes are on `catalog_cards.name` and `cards.description`. It sits behind the `ShowSearchIndex` interface, so Meilisearch or Typesense can replace it without touching routes or clients.
- **Merging duplicates:** every copy with the same **exact identity** (year + manufacturer + set + number + parallel, ADR 0005) becomes one listing. A copy linked to the catalog uses the catalog's `identity_key`. A hand-entered copy computes the same key from its details, so "Chrome #150" typed by hand merges with the catalog's "Topps Chrome 150". Cards with incomplete identity stay as their own listing. The listing key is a hash of the identity and reveals nothing.
- **Filters:** category, sport/game, year range, set, parallel, graded or raw, grading company, grade, price range (in the show's currency) and vendors only. Ranking (relevance, then number of owners) is server-side. Clients only render.
- **Owners:** vendors come first with "Vendor · Table ___", then the cheapest. Each owner shows photos, grade and cert, condition and asking price. Photos are served from a **show-scoped** route that re-checks visibility on every request (`private, no-store`). The owner-only route from Phase 2 is unchanged.

## Messaging (build prompt §11)

**Construction:** X25519 key agreement, then HKDF-SHA256 (salt = conversation id), then XChaCha20-Poly1305. A random 24-byte nonce is used per message. The AAD binds the version, conversation, sender and both key ids. This is the same primitive as libsodium's `crypto_box_curve25519xchacha20poly1305`.

**Library:** `@noble/curves`, `@noble/ciphers` and `@noble/hashes` (v2.4, pure TypeScript, audited, no dependencies). We chose them over `libsodium-wrappers` because React Native's Hermes engine has no WebAssembly, and over a native libsodium module to avoid custom native code in Expo. All crypto lives in `packages/chat-crypto` (7 unit tests, including tamper, wrong-key, replay into another chat, and low-order key rejection).

**Keys:**
- Generated on the device. The secret key is stored in the Keychain / Keystore (`WHEN_UNLOCKED_THIS_DEVICE_ONLY`, not backed up).
- The server stores only public keys, with one active key per user. A reinstall creates a new key, and older messages then show as "encrypted for another device".
- The key is removed on sign-out and account deletion.

**What the server stores:** ciphertext, nonce, sender, key ids and timestamps. Nothing else: no plaintext and no message type. Text messages and **meetup proposals** (time plus spot) are indistinguishable to the server. A test checks the `messages` columns and scans the stored ciphertext for plaintext.

**Who may send:**
- Sending includes a fresh location fix. The server runs the same verification as check-in: zone, accuracy, mock-location, freshness and impossible-travel checks.
- It refuses `outside_zone`, `no_access`, `blocked`, `stale_key` and `show_ended`.
- Outside the zone, the chat stays readable (read-only). A single out-of-zone fix pauses messaging at once (`show_checkins.in_zone`).

**Key directory trust:**
- The server hands out public keys, so a malicious server could substitute keys.
- Each chat has a **safety code** (24 digits from both public keys) that the two people can compare in person.
- A full key-transparency log or the Signal protocol (forward secrecy, multi-device) is a possible later upgrade.

**Deletion:**
- When a show ends, the end-of-show job deletes all its conversations, and the messages cascade with them.
- Devices never persist decrypted messages: they are held in memory only, and the chat screen drops them when the server says the chat is gone.
- Deleting an account deletes that user's messages and conversations.

**Delivery:** the open chat screen polls every 4 s. Push notifications and WebSockets are not in this version.

**Block:** a block is global, not per show. It hides listings both ways, refuses new chats, and refuses sending in existing chats.

**Report:** listing, person or message reports.
- The reporter picks which decrypted messages to include.
- The server checks that each submitted message id exists in the reporter's chat with that person and that the stated sender matches. It **can't verify the text**, and says so in the report.
- Reports are stored in `reports` and emailed to `SUPPORT_INBOX_EMAIL`. They are reviewed with `pnpm --filter @plaaka/api reports:review` (see `docs/moderation.md`).

## Consequences

- No admin dashboard: moderation is done with CLI scripts.
- Multi-device is not supported: one active chat key per account.
- No forward secrecy: a stolen device key could decrypt that device's past chats, but chats are deleted when the show ends, which bounds exposure to a single show.
