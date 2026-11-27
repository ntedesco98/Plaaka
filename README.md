# Plaaka 2.0

See every card at the show. Attendees at US and Canadian trading-card shows can search each other's portfolios, but only when verified at the show and only while it's on.

See `PROGRESS.md` for phase status and `docs/adr/` for decisions.

## Layout

```
apps/
  api/        Fastify API (all business logic lives here)
  web/        Next.js web app (account, portfolio, shows, registration)
  mobile/     Expo app for iOS and Android (also check-in, in-show search, messaging)
packages/
  tokens/     Design tokens, light/dark themes, contrast utilities
  brand/      Logo geometry, SVG export, icon generation
  validation/ Shared zod schemas
  types/      Shared TypeScript types
  api-client/ Typed HTTPS-only API client
config/business.json   Prices, radii, thresholds (never hard-coded)
docs/                  ADRs, security, accessibility testing
scripts/               Client-bundle secret scanner
```

## Getting started

Requires Node 22, pnpm 10 and Docker.

```bash
pnpm install
```

```bash
cp .env.example .env
```

```bash
docker compose up -d
```

```bash
pnpm build && pnpm dev
```

Mobile (needs Xcode or Android Studio for a development build):

```bash
pnpm --filter @plaaka/mobile ios
```

```bash
pnpm --filter @plaaka/mobile android
```

## Checks

```bash
pnpm lint && pnpm typecheck && pnpm test
```

```bash
node scripts/check-client-bundles.mjs
```

Regenerate app icons and favicons after changing the logo:

```bash
pnpm brand:icons
```
