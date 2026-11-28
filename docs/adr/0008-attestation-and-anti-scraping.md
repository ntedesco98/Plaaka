# ADR 0008: App attestation, certificate pinning and anti-scraper defenses

Status: **Accepted (implemented in Phase 6, 2026-11-28)**

## App attestation (build prompt §15: "reject unattested clients")

**Which calls are sensitive:** check-in, presence, in-show search and listings, starting a chat, sending a message, uploading a chat key, store purchase, and the app-to-web handoff. They're marked `config: { attest: true }` on the server. The app's list (`apps/mobile/src/lib/attestation.ts`) mirrors it, and a test checks both.

**What gets signed:** the exact request: `plaaka-attest-v1|METHOD|path?query|sha256(json body)|timestamp|nonce`. The header `x-plaaka-attest` carries:
- **iOS (App Attest):** the key id plus an assertion over that string.
- **Android (Play Integrity, standard request):** a token whose `requestHash` is SHA-256 of that string.

The server rebuilds the string from the request it actually received, so a token can't be moved onto another request.

**iOS:** once per install (after sign-in), the app creates a Secure Enclave key and Apple attests it against a single-use server challenge. The server verifies, offline:
- the certificate chain to **Apple's App Attestation Root CA** (a file the deployment provides: `APP_ATTEST_ROOT_CA_PATH`);
- the nonce extension, the key id, the RP ID hash (`TEAMID.com.plaaka.app`), counter 0, and the production AAGUID. Development keys are accepted only with `APP_ATTEST_ALLOW_DEVELOPMENT`.

Each sensitive call then sends an assertion, which the server checks for signature, RP ID, a strictly increasing counter (compare-and-set) and the account binding.

**Android:** the server decodes the token with Google's `decodeIntegrityToken` API using a service account (`PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON`). It requires:
- matching package and request hash;
- a timestamp within 2 minutes;
- `PLAY_RECOGNIZED`;
- `MEETS_DEVICE_INTEGRITY`;
- `LICENSED` (configurable).

**Replay:** every header has a single-use nonce (Redis, 10 minutes) and a timestamp within ±2 minutes.

**Policy:**
- `ATTESTATION_REQUIRED` **defaults to true in production**, and the server refuses to start without the Apple and Google settings. It can only be turned off explicitly.
- Missing attestation returns `403 attestation_required` with "Please update Plaaka…".
- Failed attestation returns `403 attestation_failed`.
- Both are audit-logged.

**Tests:** `apps/api/src/attest.test.ts` builds a CA hierarchy shaped like Apple's (P-384 root and intermediate, P-256 credential certificate with the nonce extension) and covers:
- valid flows for both platforms;
- tampered body, replayed nonce and replayed counter;
- stale timestamp;
- another app's id, a development key, and a rogue CA;
- single-use challenges and account binding;
- rooted devices and unrecognized or unlicensed installs.

**Limits:** iOS simulators and devices without App Attest can't pass. Dev builds use `ATTESTATION_REQUIRED=false`. A purpose-built rooted Android device can still pass basic integrity checks. Strong integrity (`MEETS_STRONG_INTEGRITY`) is a stricter option if abuse appears.

## Certificate pinning

- `react-native-ssl-public-key-pinning` pins the API host to the base64 SHA-256 of its SPKI, using `EXPO_PUBLIC_API_PINS` at build time.
- At least two pins are required (current key plus a backup key kept offline). Pinning is skipped in dev and when pins are absent, and a release build logs a warning.
- See `docs/deploy.md` for computing pins and rotating keys.

## Anti-scraper (build prompt §15)

**Honeypots:**
- Decoy endpoints that no Plaaka client calls: `/shows/export`, `/cards/all`, `/internal/*`, `/admin*`, `/graphql`, `/shows/:id/attendees`, and others. A test scans all client sources to prove they're never referenced.
- The API's `robots.txt` disallows everything, so polite crawlers never reach the decoys.
- A hit returns plausible data built only from canary records. It also:
  - flags the IP, account and device;
  - **blocks the IP and device for 24 hours**;
  - **bans the account** (and signs it out everywhere);
  - writes to the audit log.

**Canary records:** canary show, user and card ids exist only in the `canaries` table and in decoy responses, never in the real tables, so they can't reach real users (tested). Any request carrying one, in the path, query or JSON body, is treated as a honeypot hit and answered with an ordinary-looking 404.

**Bulk scraping:**
- Per account when signed in, otherwise per IP, the server counts:
  - 404s on id routes (guessing or enumerating ids);
  - show-detail views;
  - searches.
- Past the thresholds in `config/business.json` (`abuse`), the subject is flagged and throttled for an hour.
- IDs are UUIDv7 everywhere, so they can't be guessed sequentially.

**Rate limits:**
- by verified account, or by IP when signed out (global and per-route);
- per device: 300 requests per minute;
- per raw IP: 3,000 requests per minute.

**Shared IPs:** a signed-in, unbanned account is never blocked because of its IP. Everyone at a show shares the venue's Wi-Fi, and one bad actor shouldn't lock out the room.

**Review and undo:** `pnpm --filter @plaaka/api abuse`, plus `-- --unblock ip:<addr>`. See `docs/moderation.md`.

**No hidden client code:** all of the deception lives on the server. The apps contain only what they visibly use (App Store Review Guideline 2.3.1).
