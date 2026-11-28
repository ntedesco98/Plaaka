# Launch checklist

Tick each item before the first public release. **Owner** marks items that need your accounts, money or legal sign-off; everything else is engineering.

## 1. Accounts and legal (Owner)
- [ ] Lawyer review of the Privacy Policy and Terms (both marked DRAFT). Cover CCPA/CPRA, PIPEDA, Quebec Law 25, 18+, meetups at users' own risk, vendor responsibilities, and payments.
- [ ] Encryption export classification: mass-market self-classification for E2E chat (`docs/store-listing.md`).
- [ ] Apple Developer Program (organization), App Store Connect app `com.plaaka.app`, Small Business Program.
- [ ] Google Play Console, Play app signing, 15% service-fee tier.
- [ ] Stripe account (live keys), Stripe Tax decision, refund policy.
- [ ] Support inbox (support@plaaka.com) and a moderation response time.
- [ ] Confirm the logo (Greek Key, from the Claude artifact).

## 2. Data sources (Owner decisions → engineering)
- [ ] Show listings: written permission or a licensed feed. The current sources forbid scraping (ADR 0006). Without this, production has no shows.
- [ ] Sports card catalog provider (ADR 0005 shortlist) and its API key.
- [ ] Pokémon catalog (Scrydex or similar).
- [ ] Geocoder: a self-hosted Nominatim or a paid provider (the public Nominatim refuses apps like this).
- [ ] Venue footprints: a self-hosted or paid Overpass (optional; circular zones work without it).
- [ ] `ANTHROPIC_API_KEY` for card recognition.

## 3. Infrastructure
- [ ] GitHub: give Claude write access to `ntedesco98/Plaaka` (install the Claude GitHub App) so this code is pushed. **The repo is public**: consider making it private, since server-side anti-scraper logic is easier to evade when it's public.
- [ ] API host (Fly.io, Render, Railway or AWS), Postgres 16 with PostGIS, `pg_trgm` and `citext` (Neon, Supabase or RDS), Redis (Upstash or ElastiCache), S3 bucket with SSE.
- [ ] DNS: `plaaka.com` → Vercel, `api.plaaka.com` → API (the same site is required for cookies).
- [ ] TLS policy on the API load balancer: TLS 1.2+ only.
- [ ] Submit `plaaka.com` to the HSTS preload list (hstspreload.org) **after** confirming every subdomain serves HTTPS.
- [ ] Production env (`docs/deploy.md`): `JWT_SIGNING_KEY`, SMTP, S3, Stripe, attestation settings, `TRUST_PROXY=true`.
- [ ] Download Apple's App Attestation Root CA from apple.com/certificateauthority, check its fingerprint against Apple's page, and set `APP_ATTEST_ROOT_CA_PATH`.
- [ ] Google Cloud service account with the Play Integrity API → `PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON`. Allow `playintegrity.googleapis.com` and `oauth2.googleapis.com` outbound.
- [ ] Least-privilege database roles: the app role has no DDL rights, migrations run as a separate role, and the extensions are created by an admin.
- [ ] Encryption at rest: database and Redis provider settings, plus S3 SSE.
- [ ] Backups and restore test. Log retention ≤ 30 days (logs never contain coordinates or message text).
- [ ] Run `node scripts/verify-production.mjs https://plaaka.com https://api.plaaka.com`. It must pass.
- [ ] Certificate pins: compute the SPKI hashes of the API's current key and a backup key, then set `EXPO_PUBLIC_API_PINS` for release builds.

## 4. Mobile builds
- [ ] EAS project, iOS distribution certificate and provisioning with the App Attest entitlement, and the Android upload key.
- [ ] Replace the provisional storefront detection (device region) with StoreKit / Play Billing storefront (ADR 0002).
- [ ] Store billing: RevenueCat (or direct APIs) and the products `show_pass_us` and `show_pass_ca`. Wire them into `StoreVerifier`, which currently refuses every receipt.
- [ ] Review show for App Review (`docs/store-listing.md`).
- [ ] Store listings: screenshots, privacy label, Data safety form, age rating 18+.

## 5. Quality gates (engineering; all green today in CI)
- [x] Lint, typecheck and unit/integration tests (all packages).
- [x] Secret scan (gitleaks) and client-bundle canary scan.
- [x] WCAG 2.2 AA automated audit of every page (`site-audit.mjs`), plus the keyboard walkthroughs.
- [x] Honeypot, canary, attestation, rate-limit and scraping tests.
- [x] Search performance (p95 < 300 ms at 6,000 cards; `PERF=1`).
- [ ] Manual VoiceOver and TalkBack passes on real devices (`docs/accessibility-testing.md`).
- [ ] Field test at a real card show with 2+ phones: check-in, presence, search, chat, show end.
- [ ] Load test of the API at the expected peak (for example 2,000 attendees polling presence every 3 minutes).

## 6. Day of launch
- [ ] `ATTESTATION_REQUIRED` is true in production. Dev and test builds can't reach production APIs.
- [ ] Watch `pnpm --filter @plaaka/api abuse` and `reports:review` daily for the first two weeks.
- [ ] Have rollback ready: keep the previous API image, and only use backward-compatible migrations.
