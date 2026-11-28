# Plaaka 2.0 — Progress

## Current status: Phase 6 complete. All six build phases are done. Next: the owner items in `docs/launch-checklist.md` (accounts, data sources, hosting, legal review, device testing).

### Owner decisions log
| Date | Decision |
|---|---|
| 2026-11-27 | Phase 0 approved. |
| 2026-11-27 | Payments: **hybrid model** (web pre-purchase charged on verified entry; in-app purchase fallback; US-only "buy on web" link). See ADR 0002. |
| 2026-11-28 | Phase 1 approved. |
| 2026-11-28 | Phase 2 approved. |
| 2026-11-28 | Phase 3 approved. |
| 2026-11-28 | Phase 4 approved. Owner request: prompt mobile users to buy passes on plaaka.com in a native browser pop-up (multi-show checkout). Built; limited to US storefronts by store rules (ADR 0002). |
| 2026-11-28 | Phase 5 approved. GitHub repository `ntedesco98/Plaaka` created by owner (Claude GitHub App write access still needed). |

---

## Phase 6 — Hardening and launch prep

### Delivered
- **Honeypots and canary data** (ADR 0008). Decoy endpoints plus a `robots.txt` lure. A hit bans the account, blocks the IP and device for 24 h, and is audit-logged. Decoy responses contain only canary show, user and card ids, which exist nowhere else, so any later use of one is also caught. Canary data never reaches real users (tested). No decoys in client code (tested by scanning all web, mobile and api-client sources).
- **Scraping detection:** per-account (or per-IP) counters for 404s on id routes, show views and searches. Past the configured thresholds, the subject is flagged and throttled.
- **Rate limits** by verified account or IP, per device and per raw IP. Signed-in accounts aren't blocked because of a shared venue IP.
- **App attestation:** App Attest (iOS) and Play Integrity (Android) on every sensitive call, signing the exact request. Apple attestation and assertion verification is done offline against the Apple root CA, with counter compare-and-set. Play verdicts are decoded through Google's API. Single-use nonces. **Required by default in production.**
- **Certificate pinning** (SPKI, current + backup key) for release builds.
- **Production config:** the server refuses to start without HTTPS enforcement and the attestation settings. `scripts/verify-production.mjs` checks HSTS preload, CSP, headers, redirects and TLS against the live site.
- **WCAG 2.2 AA audit:** a new `site-audit.mjs` checks 64 page states (every page × signed out/in × light/dark × 1280/320 px) with axe plus checks for criteria new in 2.2. It found and fixed reflow at 320 px, small target size in the legal contents, and missing consistent help. It runs in CI. Report: `docs/accessibility/wcag-2.2-audit.md`.
- **Performance:** layout shift fixed (CLS 0.25 → 0.00 on most pages; calendar 0.69 → 0.088). Search p95 < 210 ms at 6,000 cards, and new indexes were added. See `docs/performance.md`.
- **Launch docs:** `docs/store-listing.md` (privacy label, Data safety, export compliance, age rating, review notes), `docs/launch-checklist.md`, `docs/moderation.md` (abuse CLI), `docs/deploy.md` (attestation and pins).

### Acceptance checks
| Check | Result | Evidence |
|---|---|---|
| Honeypot hits get flagged and blocked | ✅ | `apps/api/src/abuse.test.ts`: anonymous hit → decoy data, IP flagged and blocked; signed-in hit → account banned, sessions revoked, device blocked; canary id in path or body → caught; canaries never in real responses; enumeration → throttled |
| Accessibility audit passes WCAG 2.2 AA | ✅ automated / ⏳ manual | 64/64 page states pass, all 3 keyboard walkthroughs pass, mobile a11y audits pass. Manual VoiceOver/TalkBack on devices is still to do (launch checklist) |
| Security headers and HSTS verified in production config | ✅ | `security.test.ts` (production env: 308 redirect, HSTS preload, CSP, startup refuses an unsafe config). `verify-production.mjs` passed against the production builds locally (headers); run it against the live domains after deploy for TLS and redirects |
| Lint, typecheck, tests | ✅ | **330 passing** (API 141, web 48, mobile 46, packages 95), 3 skipped (2 live-network, 1 opt-in perf) |
| No secrets in client bundles | ✅ | 193 files scanned with canary env: clean |

### Bugs found and fixed
- Reflow at 320 px (every page), target size in the legal contents, missing help link, and layout shift on every page.
- Migration error messages hid the database's own error; it is now included.

### Assumptions (Phase 6)
- Apple's root CA can't be fetched from this environment (apple.com is blocked), so the deployment provides it as a file (`APP_ATTEST_ROOT_CA_PATH`) after checking its fingerprint. Tests use a generated CA with the same structure.
- Honeypot policy: immediate ban plus a 24 h IP/device block. Scraping patterns get a 1 h throttle. All thresholds are in `config/business.json`.
- The zod locale bloat (~90 KB gzip) is left on the backlog (`docs/performance.md`).

### Decisions needed from the owner
1. **GitHub push access:** the repo is connected, but pushes are refused. Install the Claude GitHub App on `ntedesco98/Plaaka` (github.com/apps/claude) or reconnect GitHub in claude.ai settings. **Also consider making the repo private.**
2. Everything under "Owner" in `docs/launch-checklist.md`: Apple/Google developer accounts, Stripe, data sources, hosting, legal review, review-show approach, export compliance.

---

## Phase 5 — In-show search and messaging (plus "Buy on plaaka.com")

### Delivered
- **"Buy on plaaka.com" (owner request):** after registering, the app asks "Get your show pass now?". A "Buy your pass on plaaka.com" card and the Unlock screen open the web checkout in a **native browser sheet** (ASWebAuthenticationSession / Chrome Custom Tabs), already signed in through a one-time code in the URL fragment. `/passes/checkout` buys passes for **one or more shows** with a single saved card. Each show is still charged only at its first verified entry. "Return to the Plaaka app" closes the sheet. US storefronts only (config `webCheckout.storefronts`); see ADR 0002.
- **Search** (`GET /shows/:id/search`): name, athlete or character search with typo tolerance (Postgres FTS + trigram behind `ShowSearchIndex`). Filters: category, sport/game, year, set, parallel, graded/raw, company, grade, price, vendors only. Each card's copies are **merged by exact identity** into one listing with owner and vendor counts and the lowest price. Only cards made visible for the show, by owners verified today, unblocked and not banned.
- **Owners** (`GET /shows/:id/listings/:key`): vendor badge and table first, photos (show-scoped, re-checked on each request), grade and cert, condition, asking price, **Message**.
- **E2E chat:** keys generated on the device and kept in the Keychain/Keystore. X25519 + XChaCha20-Poly1305 (`packages/chat-crypto`). The server stores **ciphertext only**. Each send needs a **fresh in-zone fix**; outside the zone the chat is read-only. Meetup proposals (time + on-floor spot) are encrypted like any message. The **safety tip** shows on a chat's first message and on every meetup. A safety code lets people verify keys. Messages are announced to screen readers.
- **Block and report:** blocks work both ways (listings hidden, chats locked). Reports cover a listing, a person or chosen decrypted messages, are stored in `reports` and emailed to support. `reports:review` and `user:ban` scripts are documented in `docs/moderation.md`.
- **End of show:** all its conversations and messages are deleted. Devices keep decrypted messages in memory only.
- **Deploy:** `apps/web/vercel.json` and `docs/deploy.md` (Vercel for the website; the API needs its own host with Postgres+PostGIS and Redis).

### Acceptance checks
| Check | Result | Evidence |
|---|---|---|
| Two test users in the zone can find each other's cards and message | ✅ | `apps/api/src/inshow.test.ts`: search merges 3 copies into 1 listing, owners list, conversation start, a real encrypted round trip (text + meetup) decrypted by the other side |
| Messages can't be sent from outside the zone | ✅ | Out-of-zone send → 403 `outside_zone`; the chat stays readable with `canSend: false`; back inside, sending works. Mobile: Send/Meetup disabled with an alert (`phase5.test.tsx`) |
| The server stores only ciphertext | ✅ | `messages` columns are checked exactly. Stored ciphertext is scanned for plaintext and type markers. Mobile test proves the request body has no plaintext and the peer can decrypt it |
| Chats are gone after the show ends | ✅ | After `endFinishedShows`: 0 conversations, 0 messages, chat 404, search 403 |
| Web checkout from the app | ✅ | Handoff: storefront gating, fragment-only code, single use, expiry, Origin check, cookie-only session. Multi-show checkout charges nothing until entry, then once per show |
| Lint, typecheck, tests | ✅ | **307 passing** (API 124 + 2 live-only skipped, web 48, mobile 40, chat-crypto 7, other packages 88) |
| No secrets in client bundles | ✅ | Web + iOS + Android rebuilt with canary env: 193 files scanned, clean. Chat crypto confirmed in both Hermes bundles |

### Bugs found and fixed
- An out-of-zone presence fix didn't pause messaging until the 5-minute freshness window ran out. `show_checkins.in_zone` now records the latest verdict.
- `user:ban` (since Phase 1) and the new `reports:review` rejected the documented `pnpm … -- --flag` form. Both now ignore the literal `--`.

### Assumptions (Phase 5)
- **@noble instead of libsodium:** same construction (`crypto_box_curve25519xchacha20poly1305`), pure JS because Hermes has no WebAssembly (ADR 0007).
- One active chat key per account. A reinstall makes older messages unreadable on the new device. No push notifications yet: the open chat polls every 4 s.
- Any attendee verified today can start a chat with any other attendee verified today, not only someone whose card they opened.
- Price filters compare in the show's currency. Cards priced in the other currency are left out when a price filter is set.
- **Storefront detection is provisional** (device region). It must come from StoreKit / Play Billing before store submission.

### Decisions needed from the owner
1. **GitHub:** this session can't see any of your repositories, so nothing has been pushed. The work exists only in this cloud session. Connect GitHub for Claude (claude.ai/connect-github), install the Claude GitHub App on the repo, and tell me its name.
2. **API hosting** (Vercel covers only the website): pick a host, a Postgres provider with PostGIS, and a Redis provider. See `docs/deploy.md`.
3. **Canadian storefront:** keep "Buy on plaaka.com" US-only (recommended), or get legal advice on Canada.
4. **Support inbox address** for reports (`SUPPORT_INBOX_EMAIL`).
5. Still open: Stripe keys, store billing/RevenueCat, the Anthropic key, data providers, show sources, geocoder, logo confirmation and legal review.

---

## Phase 4 — Registration, geofence, payments

### Delivered
- **Registration (free):** choose which identified cards are visible at the show (cards marked for trade are pre-selected), an optional vendor table number, and edit or cancel. Cancelling is blocked once the pass is paid. Web: `RegistrationPanel`. Mobile: `ShowAttendance`.
- **Check-in:** `POST /shows/:id/checkins` with a fresh fix. The server checks registration, cancelled/ended shows, today's hours in the show's time zone (with a configurable early-entry window), the mock-location flag, accuracy, fix age, impossible travel, and then the geofence (PostGIS `ST_Covers` on the show zone with its buffer). One `show_checkins` row per show day, so **multi-day shows need a check-in each day**. Access lasts until that day's closing time.
- **Presence:** the app re-checks every 3 minutes (config). Leaving the zone pauses messaging, and both changes are announced. `GET /shows/:id/access` is the hook Phase 5 uses for search and messaging.
- **Payments (ADR 0002 hybrid):** Stripe card saved on the web (SetupIntent plus versioned consent), charged off-session **only on the first verified entry**, exactly once (unique constraint, idempotency key, concurrency test). If there is no saved card or it is declined, the response is `payment_required` with a single-use entry token for the in-app "Unlock show" purchase. The "Buy on plaaka.com" link appears only for the US storefront. Prices and store product ids come from `config/business.json`.
- **End of show:** a job runs every 5 minutes. It marks shows as ended after the last day closes and revokes entry tokens. Ended shows can't be entered. It returns the ended show ids, which Phase 5 uses to delete chats.
- **Privacy:** no coordinates in the database. The last fix is kept in Redis for 30 minutes only. Account deletion removes the Stripe customer and keeps payment records without the user link.

### Acceptance checks
| Check | Result | Evidence |
|---|---|---|
| Simulated locations inside/outside the zone behave correctly | ✅ | `apps/api/src/attendance.test.ts`: outside → `outside_zone` with distance; inside → checked in. Plus mocked, low-accuracy, stale and impossible-travel fixes rejected and audited |
| Multi-day shows require daily re-entry | ✅ | Day-2 access requires a new check-in; the day-1 row doesn't carry over; outside hours → `not_open` with `opensAt` |
| A user who never enters is never charged | ✅ | Registered with a saved card, the show ends with no check-in → zero charges at the provider |
| A second entry is never charged again | ✅ | Re-entry the same day and on day 2 → `charged: false`; 5 concurrent check-ins → one charge |
| Ended shows can't be entered | ✅ | After `endFinishedShows`, check-in → `show_ended`; registration → 410 |
| Lint, typecheck, tests | ✅ | 264 tests passing (API 107 + 2 live-only skipped, web 42, mobile 27, packages 88) |
| No secrets in client bundles | ✅ | Web and mobile bundles rebuilt with canary env: 173 files scanned, clean |

### Bugs found and fixed
- Show de-duplication merged two different shows in the same city with generic names. City-only matches now need name similarity ≥ 0.75.
- The mobile session mock caused a render loop in tests, which was fixed with a stable object. Payment records were set to cascade-delete with the account. They are now kept with `user_id` set to null, per the Privacy Policy draft.

### Assumptions (Phase 4)
- Check-in opens at the listed opening time (`earlyMinutes: 0`). Shows with no listed hours use 09:00–17:00 local time. The fix must be ≤ 120 s old with accuracy ≤ 100 m. All of these are in config.
- Cancelling a registration after paying is refused. Refunds are a support process for now.
- Tax: the consent text says "plus tax". Stripe Tax and the store tax setup are not configured.

### Decisions needed from the owner
1. **Stripe account:** set `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` on the server and `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` on the web. Until then, the web shows a hint instead of the card form, and tests use a fake provider.
2. **Store billing:** RevenueCat (recommended) or direct store APIs, plus App Store Connect and Play Console products `show_pass_us` and `show_pass_ca`. Until then, "Unlock show" is disabled in the app.
3. **Small business programs** (15% fee): enroll with Apple and Google. Recommended yes.
4. **Refund policy** for cancelled shows and after-purchase cancellation.

---

## Phase 3 — Show database and calendar

### Delivered
- **Importer framework (API):**
  - Polite fetcher: obeys robots.txt (RFC 9309 matching, Crawl-delay), treats bot challenges as "keep out", HTTPS only, at least 2 s per host, identified User-Agent.
  - Sources: organizer **iCal feeds**, organizer pages with **schema.org Event** markup, and a **curated CSV**.
  - **Cross-source de-duplication** (overlapping dates + same venue or city + similar name), field-by-field merge by source priority, with **provenance** stored per field.
  - Offline time-zone lookup per venue.
  - Logo download (robots-checked, resized to 256 px) or a generated initials placeholder.
  - Major-show flag (≥2 days or ≥100 vendors; config).
  - **Change detection** (dates, hours, venue, cancelled or postponed) → in-app notification + email to registered users.
  - Redis-locked scheduler (every 24 h by default), CLI `import:shows`, and an import-run log.
- **PostGIS zones:** the venue footprint (an OpenStreetMap building polygon, when a footprint provider is configured) buffered by **0.25 mi**, or a 0.25 mi circle. Stored as geometry and ready for Phase 4 check-in.
- **Recommendations API:** weekly window (Sunday to Saturday). With a location (from the request or the user's saved one, including ZIP-only via postal centroids): within 100 mi / 160 km by default (adjustable), sorted by distance then date. With no location: major shows across the USA and Canada.
- **Show detail:**
  - Logo, dates and hours labelled with the show's time zone, venue, and a click-to-load map plus Apple/Google/OSM links.
  - **Price by the show's country** ($4.99 USD / $6.99 CAD, from config) and the registered-attendee count.
  - A Register button, disabled until Phase 4.
  - **"Request a correction or removal"**: stored and emailed to the support inbox. Hidden and canary shows never appear.
- **Web:** weekly calendar of seven day sections with headings, prev/next buttons that name their target week, swipe, "This week", a **list view** toggle (in the URL), a distance selector, and announcements when the week changes.
- **Mobile:** the same, plus an **adjustable** week title (screen-reader swipe up/down changes the week), horizontal swipe, show detail with "Open in Maps", and the correction form.
- **Postal centroids:** loader for GeoNames ZIP/postal data, so ZIP-only locations get a coarse point without calling a geocoder.

### Acceptance checks

| Check | Result | Evidence |
|---|---|---|
| Shows from multiple sources merge into one record | ✅ | `importer.test.ts`: the same show from an **iCal feed**, a **JSON-LD page** and a **curated CSV** (different names, street formats and fields) becomes **one** show. All three sources are linked, field provenance is recorded, hours come from the iCal feed and name/vendors from the curated row. Nearby different shows stay separate. Re-runs are idempotent. |
| A user with no location sees major shows | ✅ | API test (`shows.test.ts`) plus the live browser walkthrough: signed out, only major shows across the USA and Canada are listed, with an explanation and a link to add a location. |
| The calendar can be fully operated with a screen reader | ✅ web / ✅ automated + ⚠️ manual on device (mobile) | `apps/web/e2e/shows-walkthrough.mjs` (CI, real API): keyboard only. Week changes are announced, day headings are present, list view works, a show opens, Back keeps the state, and axe is clean in light and dark. Mobile: the adjustable week, headings and spoken show descriptions are tested; the real VoiceOver/TalkBack pass is scripted in `docs/accessibility-testing.md` → Phase 3. |

Also tested: change and cancellation notifications reach registered users in-app and by email; 0.25-mile zone geometry (circle and footprint); per-show time zones; price by country; corrections; hidden and canary shows filtered out.

**Tests: 239 passing** (api 90, web 40, mobile 21, validation 16, card-vision 14, tokens 45, plus the rest). There are three browser walkthroughs in CI. Lint and typecheck are clean. The secret scan covered 172 client files and found no AI, geocoding or catalog code in any client bundle.

### Important findings
- **No public show-listing site we checked allows automated import.** TCDB serves a Cloudflare bot challenge; CardBiz.ca's robots.txt disallows all crawlers; PregradeCards' and PrismGuard's terms forbid bots or reuse without permission. **No scraper was built.** Details: ADR 0006.
- **Public OpenStreetMap services can't be built in.** Nominatim's policy forbids use in generated apps and limits rates; Overpass asks commercial users to self-host. Both are pluggable and off by default. The calendar runs on **fictional DEMO data** in development (`config/show-sources.dev.json`, never deployed).
- The live Overpass test query failed at this environment's proxy, so footprint parsing is tested with an Overpass-format fixture.

### Bugs found and fixed
- Postgres `date` values came back as JS Dates (a UTC midnight shift risk for local show days). They're now kept as `YYYY-MM-DD` strings.
- A robots.txt URL answering with a 403 bot challenge was treated as "allowed". It's now treated as "keep out".
- Distances under 1 mile read "0 mi away". They now read "under 1 mi away".

### Assumptions (Phase 3)
1. Weeks run Sunday to Saturday (the US/Canadian convention).
2. Cancelled and postponed shows stay listed, clearly marked, until their dates pass.
3. A show that disappears from a source is **not** auto-cancelled; only an explicit cancellation counts.
4. `show_registrations` is minimal for now (counts and notifications); Phase 4 extends it.
5. Correction and removal requests are reviewed by hand (there's no admin dashboard yet); "removal" sets `hidden`.

### Decisions needed from the owner
1. **Show data sources:** approach organizers for iCal/JSON-LD feeds, and/or ask PregradeCards or PrismGuard for permission. Until then there is no real show data.
2. **Geocoder:** a licensed provider or a self-hosted Nominatim.
3. **Footprints:** self-hosted Overpass or an OSM extract, or 0.25-mile circles only at launch.
4. **GeoNames postal data:** OK to use (CC BY 4.0, credit required)?

---

## Phase 2 — Portfolio and AI recognition

### Delivered
- **Image pipeline (API):**
  - File type checked from the bytes, plus size, pixel and dimension limits.
  - EXIF orientation applied, then **all metadata stripped**, including GPS.
  - Auto-crop of the plain background around the card; JPEG re-encode; 480 px thumbnails.
  - Storage drivers: S3 (SSE-AES256), filesystem (dev) and memory (tests).
  - Owner-only image endpoint.
- **AI recognition (server-only):**
  - Claude vision with structured output, extracting every field in §4.1: category, sport/game, year, manufacturer, set, subset, number, name, team, parallel, serial numbering, autograph, relic, rookie.
  - **Slab detection** with grading company, grade and cert number.
  - Image-issue flags and the fields the model is uncertain about.
  - Refusal fallback enabled. With no key, a refusal or an error, the card goes to the form and nothing is guessed.
  - In-process job queue; clients poll for the result.
- **Catalog layer:**
  - Canonical schema and **exact identity key** (year | manufacturer | set | number | parallel).
  - Adapters: **Scryfall** (Magic) and **YGOPRODeck** (Yu-Gi-Oh!), both verified live; a **mock adapter** for sports, non-sports and Pokémon.
  - Scoring with contradiction caps and an ambiguity check.
  - Unverified user-described entries.
  - Research and provider shortlist: ADR 0005.
- **Portfolio API:** upload, list (search; filters for category, sport/game, year, set, parallel, graded, grading company, status and trade; five sort orders; paging), get, edit (details, grading, condition, price in USD/CAD, for-trade), delete. Every card gets a generated **description used as alt text**.
- **Mobile:**
  - **Guided capture with spoken guidance** (`packages/card-vision` plus the capture controller): edge/box detection, fill, centring, glare, blur and stability, with auto-capture and "Front captured, now flip the card".
  - Guidance goes through VoiceOver/TalkBack when a screen reader is on, otherwise through text-to-speech (with an on/off switch).
  - Manual shutter, photo-library fallback, haptics.
  - Portfolio grid/list with search and filters; card detail with live status announcements; completion/edit form; delete.
- **Web:** upload of front and back photos, portfolio grid/list with search, filters and sort; card detail; completion/edit form with suggested matches; delete. Guided camera capture is mobile-only.

### Acceptance checks

| Check | Result | Evidence |
|---|---|---|
| Uploaded images contain no GPS EXIF | ✅ | `apps/api/src/cards.test.ts` starts from a JPEG with real GPS tags (verified present), uploads it, and checks every stored file (full and thumb, front and back): no EXIF, XMP or IPTC, and not even the camera make string. The live browser walkthrough checks the same through the real API. |
| Test cards from each category are identified, or correctly fall back to the form | ✅ **pipeline** / ⏳ **live model** | **Pipeline:** sports (Topps Chrome Ohtani Refractor), non-sports (Marvel Universe Spider-Man), TCG Magic (through the Scryfall adapter), TCG Pokémon and a graded slab are identified with the right parallel and grading. Partial, uncertain, unknown, refused and not-a-card results fall back to a pre-filled form listing only the missing fields, and completing it identifies the card (`cards.test.ts`; catalog tests include **live Scryfall and YGOPRODeck matches**). These tests play back what the model returns. **Live:** classification by the real model has **not been run**: this session has no Anthropic API key. Without one, the app correctly sends every card to the form, as shown by the live browser walkthrough. |
| Spoken camera guidance | ✅ automated / ⚠️ manual on device | Guidance engine (14 tests) and the full spoken capture sequence in the mobile tests. A real-device VoiceOver/TalkBack pass with real cards is scripted in `docs/accessibility-testing.md` → Phase 2. |
| Accessibility | ✅ | axe: 0 violations on every Phase 2 web screen, in jsdom and in real Chromium (contrast included). Mobile screen-reader audit: every control has a role, a name and a ≥44pt target. |

**Tests: 198 passing** (tokens 45, brand 4, legal 4, validation 13, api-client 5, card-vision 14, api 65 plus 2 live-only, web 31, mobile 17). Also two browser walkthroughs, both in CI: Phase 1 sign-up and Phase 2 portfolio. Lint and typecheck are clean. The secret scan covers 152 client files with 13 canaries, and found no AI/catalog code in any client bundle.

### Bugs found and fixed during the phase
- The scorer accepted a **different parallel** at 0.9 confidence (e.g. "Gold" read, "Silver" matched). A contradicting parallel or card number is now capped below the threshold, and uncertain fields are excluded from matching.
- The card page didn't announce "We need a few details" when identification finished before the first poll. It now announces on first load (web and mobile).

### Assumptions (Phase 2)
1. **Recognition model:** `claude-opus-5-5` at effort `medium`, about $0.02 per card. Switching to a cheaper model is a config change (`CLASSIFIER_MODEL`); it is your decision after measuring accuracy.
2. **Background jobs** run in the API process (concurrency 2). A Redis-backed queue (BullMQ) should replace this before launch to survive restarts.
3. Auto-crop uses background trimming on the server, and the on-device guidance ensures the card fills and centres the frame. There is **no perspective correction** of tilted cards yet.
4. The web uses plain file upload (the OS offers camera or library). The guided camera with speech is mobile-only, where it's most useful.
5. "For trade/sale" is a per-card flag; Phase 4 uses it to pre-select cards for a show.
6. YGOPRODeck images are linked for now. They must be mirrored to our storage before launch (their terms ask for no hotlinking).

### Decisions needed from the owner
1. **Anthropic API key**, to run the live recognition acceptance check. The environment's network-secrets feature can't hold keys for Anthropic's own API, so add it as the environment variable `ANTHROPIC_API_KEY` in the environment's settings, then start a new session. Note that everyone who uses that environment, and commands in its sessions, can read the variable.
2. **Sports/non-sports data provider:** shortlist in ADR 0005 (recommended: contact CardSight AI and The Card API).
3. **Pokémon source:** pokemontcg.io shuts down March 1, 2027. Its paid successor is Scrydex. Pay for it, or ask the sports provider whether it covers Pokémon.

---

## Phase 1 — Accounts

### Delivered

- **API** (`apps/api`): Kysely + PostgreSQL with migrations. Endpoints for sign-up, email verification, login, refresh, logout, password reset, username availability, `GET`/`PATCH /me` (username, theme, location), password change, and `DELETE /me` (account deletion). Also argon2id hashing, JWT access tokens plus rotating refresh tokens with reuse detection, cookie sessions with CSRF origin checks (web) and bearer tokens (mobile), stricter per-route rate limits (Redis-backed in production), the audit log, a mailer (SMTP in production, console in development), an object-storage deletion hook, and a ban/unban CLI script.
- **Shared:** `@plaaka/legal` (draft Privacy Policy and Terms, marked "DRAFT — requires review by a lawyer before launch"). `@plaaka/validation` gains auth schemas and a server-side age check. `@plaaka/api-client` gains auth calls with automatic token refresh.
- **Web:** two-step sign-up (account details, then an optional location step with "Use my current location" / city / ZIP and a clear **Skip**), email confirmation, sign-in, forgot and reset password, Settings (username, location, theme saved to the account, password change, sign out, **delete account**), Privacy and Terms pages, account navigation, and error summaries that take focus and link to each field.
- **Mobile:** the same flows as native screens (sign-up with optional device location, sign-in, forgot password, Settings with in-app account deletion, Privacy and Terms). Tokens are kept in the Keychain/Keystore. Spoken announcements for every step and error. Location permission text configured, with no background location.

### Acceptance checks

| Check | Result | Evidence |
|---|---|---|
| Full screen-reader walkthrough of sign-up on **web** | ✅ | `apps/web/e2e/signup-walkthrough.mjs` (now in CI) completed sign-up → confirm email → sign in → theme → delete account **with the keyboard only** against the real API and Postgres. All 23 focus, announcement and flow checks passed. axe found **0 WCAG 2.2 AA violations, contrast included**, on 18 page states across light and dark. Accessibility tree: `docs/accessibility/web-signup-walkthrough.md`. Screenshots: `docs/screenshots/phase1/`. |
| Full screen-reader walkthrough of sign-up on **iOS / Android** | ✅ automated / ⚠️ **manual run on a device still needed** | Automated: every control on every sign-up, sign-in and settings step has a role, an accessible name and a ≥44pt target, and the spoken announcements are asserted (`apps/mobile/src/__tests__/phase1.test.tsx`). No simulator is available in this container, so the real VoiceOver/TalkBack pass is a scripted manual check: `docs/accessibility-testing.md` → "Phase 1: sign-up walkthrough". |
| Account deletion removes all user data | ✅ | `apps/api/src/account-deletion.test.ts` against real Postgres + PostGIS. After deletion: (1) zero rows in **every** table with a foreign key to users, found by inspecting the live schema so future tables are covered automatically; (2) the email and username appear in **no** text or JSON column of **any** table; (3) the user's images are purged from object storage and other users' images are untouched; (4) access and refresh tokens are dead immediately; (5) a single audit event remains, with no personal data; (6) a confirmation email is sent and other users are unaffected. |

### Tests: 135 passing
tokens 45 · brand 4 · legal 4 · validation 9 · api-client 5 · **api 31** (real Postgres, each file in its own schema) · **web 26** (axe on every Phase 1 screen) · **mobile 11** (screen-reader audit) · plus the browser walkthrough above. Lint and typecheck are clean across all 15 tasks. The client-bundle secret scan (122 files, 13 canary values) is clean.

### Assumptions (Phase 1)

1. **Email must be verified before signing in.** Sign-up doesn't log you in; you confirm by email, then sign in. This avoids revealing whether an email is registered.
2. **Date of birth** is asked for (rather than a bare 18+ checkbox), checked on the server and never stored. The Terms checkbox also confirms 18+.
3. Home location is stored **coarsely**: device coordinates are rounded to about 1 km, plus the city label and postal code as typed. Turning a postal code into coordinates (geocoding) comes with the show database in Phase 3.
4. **Email links open the website** (verify and reset), on any device. Deep-linking them into the app can come later (universal links / App Links).
5. Settings shows a password-change form on web. On mobile, password changes go through "Forgot password" for now.
6. The audit log keeps IP addresses for up to a year (as stated in the Privacy Policy draft).
7. Legal drafts contain placeholders for the support email, legal entity, Quebec privacy officer and governing law. **These need you or your lawyer.**

### Open items carried forward
- GitHub repository (still not connected; all work is only in this container).
- Hosting provider (ADR 0001). Least-privilege DB roles and encryption at rest are configured at deploy time.
- Logo direction confirmation (ADR 0003).
- Payments (Phase 4): RevenueCat and small business program enrollment to confirm.

---

## Phase 0 — Plan and foundation

### Delivered

- **Monorepo:** pnpm workspaces + Turborepo with `lint`, `typecheck`, `test` and `build` pipelines.
  - `apps/api`: Fastify API with HTTPS enforcement, security headers, CORS, baseline rate limit, uniform errors, `/health`.
  - `apps/web`: Next.js 16 with the Plaaka brand, System/Light/Dark switcher, skip link, a mobile-only notice for in-show features, nonce CSP, and an HTTPS redirect in `proxy.ts`.
  - `apps/mobile`: Expo SDK 58 + Expo Router with themed navigation, Plaaka logo, accessible theme switcher with spoken announcements, generated icons, adaptive icons and splash.
  - `packages/tokens`: design tokens (palette from the Plaaka Logo canvas), light and dark themes, CSS variable generator, WCAG contrast utilities.
  - `packages/brand`: logo geometry (Greek Key meander), SVG serializer, icon generator (`pnpm brand:icons`).
  - `packages/validation`: shared zod schemas (email, username, password, ZIP/postal code, UUIDv7).
  - `packages/types`: shared types, including branded ids.
  - `packages/api-client`: typed fetch client that refuses non-HTTPS.
- **CI** (`.github/workflows/ci.yml`): gitleaks secret scan, lint, typecheck, tests, and a client-bundle secret check with canary env values.
- **Environment:** `.env.example`, `docker-compose.yml` (PostGIS 17, Redis 7, MinIO), and `config/business.json` (prices, radii, geofence and matching thresholds, so none are hard-coded).
- **Docs:** ADRs 0001 (stack), 0002 (payments and store policy research), 0003 (brand), 0004 (ids), plus `docs/security.md` and `docs/accessibility-testing.md` (including the manual screen-reader script).

### Acceptance checks

| Check | Result | Evidence |
|---|---|---|
| Web app boots | ✅ | `next build` and `next start` in production mode. Screenshots in `docs/screenshots/` (light and dark, desktop and phone), no console errors, no horizontal scroll at 390px. |
| iOS simulator boot | ⚠️ **Not run here** | The build container is Linux with no Xcode. The iOS **Hermes bundle compiles** (`expo export`, 2.7 MB `.hbc`). To verify on a Mac: `pnpm install`, then `pnpm --filter @plaaka/mobile ios`. |
| Android emulator boot | ⚠️ **Not run here** | No Android emulator in the container. The Android **Hermes bundle compiles** (2.6 MB `.hbc`). To verify: `pnpm --filter @plaaka/mobile android`. |
| CI green | ✅ locally / ⚠️ not on GitHub yet | `pnpm lint`, `pnpm typecheck` and `pnpm test` pass across all 13 tasks (82 tests). There's no GitHub remote yet, so the workflow hasn't run on Actions. gitleaks wasn't run locally (running an unverified downloaded binary was blocked). It runs in CI. |
| HTTP request redirects to HTTPS | ✅ | Unit tests, plus live production builds: web `GET http://…/shows?week=1` → `308 https://plaaka.com/shows?week=1`; API `GET http://…/health` → `308 https://api.plaaka.com/health`. HSTS preload header present. |
| No secrets in client bundles | ✅ | `scripts/check-client-bundles.mjs`: 43 bundle files scanned (web static and server output, iOS and Android Hermes bundles), built with 13 server-only canary env values. Nothing found. Self-test passes. |

### Test inventory (82)

tokens 45 (contrast for every pairing in both themes) · brand 4 · validation 5 · api-client 2 · api 9 (HTTPS redirect, HSTS, headers, Host-header abuse, proxy trust, config) · web 12 (axe, theme switcher keyboard and ARIA, redirect and CSP) · mobile 5 (roles, states, 44pt targets, announcements).

### Assumptions (please confirm or correct)

1. **Logo = 02 Greek Key** (all-meander wordmark plus the meander "P" mark) from the Plaaka Logo canvas. The second board of Greek Key font alternatives suggested that direction, but no single final was marked. Easy to swap (ADR 0003).
2. **TypeScript 6.0**, not 7.0. Linting and the Expo and Next type-check tooling don't support 7 yet (ADR 0001).
3. **Fastify** over NestJS, and **Kysely** as the SQL layer from Phase 1 (ADR 0001).
4. Bundle ids `com.plaaka.app` (iOS and Android) and URL scheme `plaaka://`.
5. Theme preference is stored in a cookie (web) or in memory (mobile) for now. It moves to the user's account in Phase 1, as §13 requires.
6. The Outfit font from the canvas isn't loaded yet, so the system font renders. Self-hosting it is a Phase 1 task.
7. TLS 1.2+ is enforced at the load balancer, not in Node (docs/security.md).

### Decisions needed from the owner

1. **Payments (ADR 0002). This blocks Phase 4, not Phase 1.**
   - Check-in, and so the charge, only happens in the apps, and neither store lets an app charge a saved Stripe card for digital access. **Proposal:** Apple IAP and Google Play Billing "Show Pass" at launch on both storefronts, with US external-link options added later as config toggles.
   - IAP prices follow the user's App Store or Play storefront country, not the show's country. **Proposal:** two products (`show_pass_us`, `show_pass_ca`), chosen by show country.
   - Use RevenueCat? Enroll in the small business programs?
2. **Hosting provider** (needed for Phase 1 deploys): see ADR 0001.
3. **GitHub repository:** none is connected to this session. Create one (e.g. `plaaka`) and I'll push this work and CI will run.
4. **Logo direction:** confirm assumption 1.

### Known limitations

- `docs.expo.dev` and `api.expo.dev` are blocked by this container's network policy. Expo package versions were pinned from the SDK's own `bundledNativeModules.json` (the same source `expo install` uses).
