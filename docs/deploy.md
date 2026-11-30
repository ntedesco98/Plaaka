# Deploying Plaaka

Plaaka has three deployable parts. **Vercel hosts only the website.** The API is a long-running Fastify server with Postgres + PostGIS and Redis, so it needs its own host.

| Part | Where | Notes |
|---|---|---|
| Website (`apps/web`, Next.js 16) | **Vercel** | Config in `apps/web/vercel.json`. |
| API (`apps/api`, Fastify) | A container host such as Fly.io, Render, Railway or AWS ECS/App Runner | `pnpm --filter @plaaka/api build && node apps/api/dist/server.js`. Runs migrations with `db:migrate` and the end-of-show job every 5 min. |
| Database | Postgres 16 with **PostGIS**, `pg_trgm` and `citext`, for example Neon, Supabase, RDS or Crunchy Bridge | The extensions must be created by a superuser once (`create extension postgis; create extension pg_trgm; create extension citext;`). |
| Redis | Upstash, Redis Cloud or ElastiCache | Rate limits and 30-minute last-fix storage. |
| Images | S3 or a compatible store (R2, B2) | `STORAGE_DRIVER=s3`, private bucket, SSE on. |

## Quick demo: everything on Render

`render.yaml` is a Render Blueprint. It runs the website and the API as **one web service** at one address. The website is public, and the API runs privately behind the website's `/api`. It also creates Postgres 16 (with PostGIS) and Redis, all on free plans.

1. Render dashboard → **New → Blueprint** → pick `ntedesco98/Plaaka` → **Apply**. There's nothing to fill in.
2. Wait for the **plaaka** service to show **Live** (the first build takes about 10 minutes). Its address looks like `https://plaaka.onrender.com`.
3. Open `https://<that address>/status`. All three checks should show ✓.

Each start runs migrations (which create PostGIS, citext and pg_trgm), loads the fictional DEMO shows, starts the API on `127.0.0.1:4000`, and then starts the website on Render's port.

**Demo limitations:**
- **Emails aren't sent.** Verification links appear in Render → plaaka → **Logs**: search for "Confirm your Plaaka email".
- **Payments are faked.**
- **Uploaded card photos reset** on every deploy or restart.
- **The free service sleeps** after 15 minutes idle, so the first request then takes about a minute.
- **The free Postgres database expires after 30 days.**

For production, use paid plans, set `PLAAKA_API_MODE=production` with the production settings below, and add SMTP and S3.

## Production option: website on Vercel

1. Push this repository to GitHub.
2. In Vercel: **Add New → Project → Import** the repository.
3. Set **Root Directory** to `apps/web`. Leave "Include files outside the root directory" **on**, because the website uses the shared `packages/*`. Vercel reads `apps/web/vercel.json`, which installs with pnpm at the repo root, builds with Turborepo and runs the client-bundle secret scan.
4. **Environment variables** (Production):

| Name | Example | Notes |
|---|---|---|
| `API_ORIGIN` | `https://plaaka-api.onrender.com` | **Required.** The website proxies `/api/*` to this address, so the browser only ever talks to the website and sign-in cookies are first-party, even on `*.vercel.app`. It's server-side and isn't shipped to browsers. It's read at build time, so **redeploy after changing it**. |
| `PUBLIC_WEB_ORIGIN` | `https://plaaka.vercel.app` | Used for redirects and links. |
| `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` | `pk_live_…` | Public by design. If you leave it empty, checkout shows "not set up yet". |
| `NEXT_PUBLIC_APP_STORE_URL`, `NEXT_PUBLIC_PLAY_STORE_URL` | store links | Optional. |
| `NEXT_PUBLIC_API_URL` | *(leave unset)* | Only for calling the API directly from the browser, when the website and API share a site (`plaaka.com` + `api.plaaka.com`). If it's set, the proxy isn't used. |

Without `API_ORIGIN`, pages load but sign-up, sign-in and shows show "We can't reach Plaaka right now."

Never put `STRIPE_SECRET_KEY`, `DATABASE_URL` or other server secrets in the Vercel project. The website doesn't need them, and the bundle scan fails the build if one leaks into client code.

5. **Domains:** any domain works with the proxy, `*.vercel.app` included. For production, add `plaaka.com` (and `www`, redirecting to it).

## 2. API

Required environment variables (see `.env.example` for the full list):

| Name | Purpose |
|---|---|
| `NODE_ENV=production`, `FORCE_HTTPS=true`, `TRUST_PROXY=true` | |
| `DATABASE_URL`, `REDIS_URL` | |
| `JWT_SIGNING_KEY` | 32+ random bytes |
| `CORS_ORIGINS`, `PUBLIC_WEB_ORIGIN` | The website's address, for example `https://plaaka.vercel.app` (or `https://plaaka.com`). The API checks every sign-in request's Origin against `CORS_ORIGINS`. |
| `STORAGE_DRIVER=s3`, `S3_*` | |
| `ANTHROPIC_API_KEY` | Card recognition |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | |
| `SMTP_URL`, `MAIL_FROM`, `SUPPORT_INBOX_EMAIL` | Reports are emailed to `SUPPORT_INBOX_EMAIL`. |

App attestation (required by default in production; see ADR 0008):

| Name | Purpose |
|---|---|
| `APPLE_TEAM_ID` | 10-character Team ID. The App Attest relying party is `TEAMID.com.plaaka.app`. |
| `APP_ATTEST_ROOT_CA_PATH` | Apple App Attestation Root CA (PEM), downloaded from apple.com/certificateauthority. Check its fingerprint before use. |
| `PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON` | Service account with the Play Integrity API. Allow outbound `playintegrity.googleapis.com` and `oauth2.googleapis.com`. |
| `ATTESTATION_REQUIRED=false` | Only for a staging API used with dev builds. |

**Certificate pins for the apps** (`EXPO_PUBLIC_API_PINS`, at least two):

```bash
openssl s_client -connect api.plaaka.com:443 -servername api.plaaka.com </dev/null 2>/dev/null | openssl x509 -pubkey -noout | openssl pkey -pubin -outform der | openssl dgst -sha256 -binary | base64
```

Pin the current key and a backup key pair that you keep offline, and rotate the certificate onto the backup key before the current one changes. Pinned apps can't connect if every pin is wrong.

Then:
1. Run `pnpm --filter @plaaka/api db:migrate` once per deploy.
2. Health check: `GET /health`.
3. Verify: `node scripts/verify-production.mjs https://plaaka.com https://api.plaaka.com`.

## 3. Mobile apps

Build with EAS (Expo Application Services) once the store accounts exist:
- Set `EXPO_PUBLIC_API_URL=https://api.plaaka.com`.
- The `plaaka://` scheme is already configured. The web checkout's "Return to the Plaaka app" relies on it.
