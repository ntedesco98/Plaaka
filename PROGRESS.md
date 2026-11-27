# Plaaka 2.0 — Progress

## Current status: Phase 0 complete. ⏸ Waiting for owner approval before Phase 1.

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
