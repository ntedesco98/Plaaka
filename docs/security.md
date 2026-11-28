# Security baseline (Phase 0)

What is enforced today, and where. Items for later phases are listed at the end.

## Transport: HTTPS everywhere

| Control | Where | Verified by |
|---|---|---|
| HTTP → HTTPS **308** redirect (keeps the method, so a POST is never replayed as a GET) | API: `apps/api/src/plugins/security.ts`. Web: `apps/web/src/proxy.ts` | `apps/api/src/security.test.ts`, `apps/web/src/lib/security-headers.test.ts`, and a live `curl` against production builds (PROGRESS.md) |
| Redirect target can't be steered by the Host header | API validates the Host header. Web redirects to `PUBLIC_WEB_ORIGIN`. | Tests |
| HSTS `max-age=63072000; includeSubDomains; preload` | Both | Tests. Config rejects a max-age under 1 year. |
| `X-Forwarded-Proto` only trusted behind our load balancer (`TRUST_PROXY=true`) | API | Test: a spoofed header without a trusted proxy still redirects |
| TLS 1.2+ only | **Load balancer policy** (e.g. AWS `ELBSecurityPolicy-TLS13-1-2-2021-06`). Node never terminates public TLS. | Phase 6 production config check |
| Mobile: HTTPS only | iOS App Transport Security at default (no arbitrary loads). Android release builds disallow cleartext by default. API client refuses non-HTTPS URLs except localhost in dev. | `packages/api-client` tests |
| No mixed content | Web CSP `upgrade-insecure-requests` | Test |

## Headers

- **API (JSON only):** `default-src 'none'; frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy: no-referrer`, `Cache-Control: no-store`, COOP/CORP, a restrictive `Permissions-Policy`, and no `X-Powered-By`.
- **Web:** nonce-based CSP with `strict-dynamic` and no `unsafe-inline`. `unsafe-eval` is allowed only in dev (React needs it). Also `frame-ancestors 'none'`, HSTS, `nosniff`, `X-Frame-Options: DENY`, `Permissions-Policy` that blocks camera, mic and geolocation on web (those features are mobile-only), and `poweredByHeader: false`.

## Secrets

- `.env.example` lists every variable. `.env*` is git-ignored.
- Only `NEXT_PUBLIC_*` and `EXPO_PUBLIC_*` may reach clients. ESLint bans `process.env` in client code outside the typed `src/config.ts` modules.
- **CI bundle check** (`scripts/check-client-bundles.mjs`) builds the web app and both Hermes mobile bundles with every server-only env var set to a unique **canary** value, then fails if any canary or any known secret format (Stripe, AWS, Anthropic, OpenAI, Google, GitHub, Slack, private keys) appears in a client bundle. It has a self-test.
- **gitleaks** runs in CI on full history.

## Abuse

- Per-IP rate limits on every route, with stricter limits on auth endpoints (see Accounts). Per-device limits arrive with attestation in Phase 6.
- 1 MB JSON body limit. Upload-specific limits come in Phase 2.
- Uniform error bodies with no stack traces. Authorization and cookie headers are redacted from logs.

## Accounts (Phase 1)

| Control | Implementation |
|---|---|
| Password hashing | argon2id (m=19 MiB, t=2, p=1; the OWASP baseline) via `@node-rs/argon2`. Minimum 12 characters, maximum 256. |
| Login enumeration | Same error and same timing for an unknown email and a wrong password (a dummy hash check). Sign-up with an existing email returns the normal response and emails the real owner instead. Reset requests always return 202. |
| Access tokens | HS256 JWT, 10-minute TTL, with `iss`, `aud` and `typ` checked. Each request also checks that the user exists, isn't banned and that the session family is still active, so logout, ban, password change and deletion take effect **immediately**. |
| Refresh tokens | 256-bit opaque tokens. Only their SHA-256 is stored. They **rotate** on every use. **Reuse detection:** replaying a rotated token revokes the whole session family and is audit-logged. |
| Web session | `__Host-` cookies: `Secure`, `HttpOnly`, `SameSite=Strict`, `Path=/`. Tokens are never readable by page JavaScript. |
| CSRF | SameSite=Strict, **plus** an `Origin` allow-list check on every cookie-authenticated unsafe request and on web login and refresh. |
| Mobile session | Tokens are stored only in the iOS Keychain / Android Keystore (`expo-secure-store`, `WHEN_UNLOCKED_THIS_DEVICE_ONLY`). |
| Email and reset links | Single-use, hashed, short-lived (24 h verify, 30 min reset). Only the newest link works. A reset signs out every device. |
| Rate limits | Global 300/min per IP, Redis-backed in production. Per IP: signup 10/h, login 10/15 min, reset 5/h, resend 5/h, delete and password change 5/15 min. |
| 18+ | Date of birth is checked on the server and **never stored**; only `age_confirmed_at` is. Nothing is stored for under-age attempts. |
| Production config | The API refuses to start in production without `DATABASE_URL`, `REDIS_URL`, `JWT_SIGNING_KEY` and `SMTP_URL`. |
| Audit log | Account creation, email verification, login success and failure, refresh-token reuse, password reset and change, account deletion, ban and unban. No foreign key to users, so audit rows survive deletion, and they hold no email or username. |
| Account deletion | Password re-authentication, then one transaction deletes the user row (all user tables cascade) and writes the audit event. Object storage under `users/<id>/` is purged, sessions die immediately, and a confirmation email is sent. The integration test scans **every** table and text column for leftover data. |
| Bans | `pnpm --filter @plaaka/api user:ban -- --username X --reason "…"` (or `--unban`). Revokes all sessions and is audit-logged. |

## Card photos (Phase 2)

| Control | Implementation |
|---|---|
| File type | Detected from the bytes with libvips/sharp (JPEG, PNG, WebP, HEIC only). The filename and Content-Type are never trusted. Garbage returns 415. |
| Size limits | 15 MB per file, exactly 2 file parts, no other fields (multipart limits). At most 50 MP decoded (decompression-bomb guard). At least 200 px a side. |
| EXIF / GPS | EXIF orientation is applied, then **all** metadata (EXIF, GPS, XMP, IPTC, ICC) is dropped by re-encoding without `withMetadata`. Verified by tests that start from a JPEG with real GPS tags and inspect every stored object. |
| Storage | Keys `users/<id>/cards/<card>/…` (validated pattern, no traversal). S3 with SSE-AES256 in production. Account deletion and card deletion purge by prefix. |
| Access | Images are served only through `GET /cards/:id/images/:side` to the owner (`private` cache). Other users get **404**, not 403, so card ids can't be probed. No public URLs. |
| AI calls | Only the API calls Claude (`ANTHROPIC_API_KEY` is server-only; the production config refuses to start without it). Text on cards is treated as data, and the output is constrained to a zod schema. |
| Abuse | Upload limit of 60/h per IP, plus a per-user daily cap (config). Catalog sources are paced below their published limits and cached. |
| Server-only logic | The bundle check confirms no Anthropic SDK, model name or catalog host appears in any web or mobile bundle. |

## Check-in and payments (Phase 4)

| Area | Control |
|---|---|
| Location | The server decides inside or outside the zone using PostGIS `ST_Covers`. Clients send a fix and never a verdict. Fixes are rejected when they are flagged as mocked, have accuracy worse than the configured limit, are stale or from the future, or imply impossible travel since the last fix. Mocked fixes and impossible travel are audit-logged. |
| Location privacy | Raw coordinates are kept only in Redis, for 30 minutes, for the travel check. The database stores the outcome only (`show_checkins` has no coordinate columns, and a test enforces this). |
| Charges | One `show_passes` row per (user, show), enforced by a unique constraint. Stripe off-session charges use an idempotency key derived from the pass and payment method. Concurrent check-ins produce one charge (tested). Only failed Stripe rows are retried. |
| Consent | Saving a card requires explicit consent text, whose version is stored with the registration. The SetupIntent's customer and show metadata are verified server-side before the card is accepted. |
| Store unlock | A single-use entry token (stored hashed, 20 minutes) is issued only after a verified unpaid entry. It ties the purchase to (user, show). Receipt verification is server-side. The verifier is **not configured** in this build, so it refuses. |
| Show end | A job sets `ended_at` and deletes outstanding entry tokens. Ended shows refuse registration and check-in. |
| Account deletion | Saved cards are removed at Stripe by deleting the customer. Pass records are kept for accounting with `user_id` set to null. |
| App → web handoff | The one-time code is 120 s, single use and hashed. It can be minted only by bearer (app) sessions, and only for the checkout path (regex allow-list, also re-checked by the web page). It travels in the URL fragment, which is not sent to servers, and is cleared from the address bar on load. The exchange requires an allowed Origin and yields a cookie-only web session. The browser sheet is ephemeral. The sign-in page's `next` parameter accepts same-site paths only. |
| Attestation | `ATTESTATION_REQUIRED` hook in place; App Attest / Play Integrity verification lands in Phase 6. |

## In-show search and messaging (Phase 5)

| Area | Control |
|---|---|
| Who sees what | Search, owner lists and show-scoped card photos require the viewer to be paid and checked in today. They include only cards made visible for that show, by owners verified today, who are not banned and not blocked in either direction. All of it is checked server-side on every request. Photos are sent with `private, no-store`. |
| E2E encryption | X25519 + HKDF-SHA256 + XChaCha20-Poly1305 (`packages/chat-crypto`, @noble v2.4). Secret keys exist only in the Keychain / Keystore on the device. The server stores ciphertext, nonce and key ids only; it can't see plaintext or the message type. Tests confirm this. A per-chat safety code guards against key substitution. See ADR 0007. |
| Sending | Each send carries a fresh location fix, verified like check-in (mock, accuracy, freshness, impossible travel, geofence). Out of zone means read-only. Rate limit: 30 messages per minute. Body limit: 32 KB. |
| Deletion | Chats and messages are deleted when the show ends and when an account is deleted. Devices keep decrypted messages in memory only. The chat key is removed on sign-out and account deletion. |
| Abuse | Block works both ways. Reports go to the database and the support inbox. Submitted message ids and senders are verified against stored ciphertext metadata. Moderation is done by CLI (`docs/moderation.md`). Report creation is limited to 10 per hour. |

## Hardening (Phase 6)

| Area | Control |
|---|---|
| App attestation | App Attest (iOS) and Play Integrity (Android) on every sensitive call, each signing the exact request (method, path, body hash, time, nonce). Required by default in production, and the server won't start without the Apple and Google configuration. See ADR 0008. |
| Certificate pinning | SPKI pins (current + backup) for the API host in release builds (`EXPO_PUBLIC_API_PINS`). |
| Honeypots | Decoy endpoints plus `robots.txt` lure. A hit bans the account and blocks the IP and device for 24 h. Decoy data contains only canary ids. |
| Canary records | Exist only in `canaries` and decoy responses. Any later use of one is a honeypot hit. They never appear to real users (tested). |
| Scraping | Per-account (or per-IP when signed out) counters for 404s on id routes, show views and searches, with throttling past thresholds. UUIDv7 ids. |
| Rate limits | By verified account or IP (global + per route), per device (300/min), per raw IP (3,000/min). Signed-in accounts aren't punished for a shared venue IP. |
| Production config | The server refuses to start without HTTPS enforcement, attestation configuration and the core secrets. `scripts/verify-production.mjs` checks HSTS preload, CSP, headers, HTTP→HTTPS redirects and TLS 1.2+ against the live site. |
| Moderation of automated blocks | `pnpm --filter @plaaka/api abuse` lists flags and blocks; `-- --unblock` lifts one. |

## Later phases

Least-privilege database roles, encryption at rest, TLS policy and HSTS preload submission are deployment steps (`docs/launch-checklist.md`).
