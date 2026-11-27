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

- Baseline per-IP rate limit (300/min) on the API. Per-user and per-device limits backed by Redis arrive with auth in Phase 1.
- 1 MB JSON body limit. Upload-specific limits come in Phase 2.
- Uniform error bodies with no stack traces. Authorization and cookie headers are redacted from logs.

## Later phases

Auth (argon2id, rotating refresh tokens, CSRF on web), audit logs, least-privilege DB roles and encryption at rest (Phase 1). EXIF stripping (Phase 2). Attestation (App Attest / Play Integrity), certificate pinning, honeypots and canary records, and scraping detection (Phase 6).
