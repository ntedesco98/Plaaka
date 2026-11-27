# Plaaka 2.0 — Progress

## Current status: Phase 1 complete. ⏸ Waiting for owner approval before Phase 2.

### Owner decisions log
| Date | Decision |
|---|---|
| 2026-11-27 | Phase 0 approved. |
| 2026-11-27 | Payments: **hybrid model** (web pre-purchase charged on verified entry; in-app purchase fallback; US-only "buy on web" link). See ADR 0002. |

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
