# ADR 0001 — Technology stack

- **Status:** Proposed (needs owner approval at the Phase 0 checkpoint)
- **Date:** 2026-11-27

## Context

The build prompt (§2) sets a default stack and allows changes only through an ADR. Phase 0 kept the default and fixed versions that actually work together today.

## Decision

| Layer | Choice | Version | Why |
|---|---|---|---|
| Monorepo | pnpm workspaces + Turborepo | pnpm 10.28, turbo 2.11 | As specified. `node-linker=hoisted` because Metro (React Native) resolves most reliably with a flat `node_modules`. |
| Language | TypeScript, `strict` + `noUncheckedIndexedAccess` | 6.0 | **Not 7.0** (the native Go compiler). typescript-eslint supports `<6.1`, and Expo and Next type-checking still use the JS compiler API. Revisit when the ecosystem catches up. |
| Mobile | Expo (React Native), Expo Router, Hermes | SDK 58, RN 0.88, React 19.3 | One codebase for iOS and Android. Hermes bytecode is the only engine, which covers the §15 obfuscation requirement. Continuous Native Generation: `ios/` and `android/` are generated, never edited by hand. |
| Web | Next.js App Router | 16.4 | `proxy.ts` (formerly middleware) enforces HTTPS and sets a per-request nonce CSP. |
| API | Fastify | 5.12 | Fast, schema-friendly, first-party helmet, CORS and rate-limit plugins. Chosen over NestJS: less framework surface and simpler to keep all logic server-side and testable. |
| Validation | zod | 4.6 | Shared schemas in `@plaaka/validation`, used by API, web and mobile. |
| Database | PostgreSQL 17 + PostGIS 3.5 | — | Geofence zones as `geometry`, `ST_Buffer` and `ST_Contains` (§8). Full-text + `pg_trgm` for search (§9). |
| SQL access | **Kysely** (proposed, lands in Phase 1) | — | Typed query builder with parameterized queries by construction, plus raw `sql` for PostGIS. An ORM would hide the spatial SQL we need. |
| Cache / limits | Redis 7 | — | Rate limits, sessions, presence. |
| Object storage | S3-compatible (MinIO locally) | — | Card images; EXIF stripped server-side before storage (Phase 2). |
| Tests | Vitest (packages, API, web), jest-expo + RNTL 14 (mobile), axe-core (web a11y) | — | |
| IDs | UUIDv7 everywhere | — | See ADR 0004. |

## Hosting (open question)

Hosting doesn't need to be decided until Phase 1 deploys anything. A reasonable default is a managed container platform (e.g., AWS ECS/Fargate or Fly.io) behind a TLS 1.2+ load balancer, managed Postgres with PostGIS, managed Redis, S3, and EAS Build/Submit for the apps. **Owner input needed.**

## Consequences

- Expo's docs site and version service (`docs.expo.dev`, `api.expo.dev`) aren't reachable from the build container. Package versions were pinned from `expo/bundledNativeModules.json`, which is the same data `expo install` uses.
- Upgrading Expo means upgrading React Native and React together. Keep web on the same React minor to avoid two Reacts in shared code. The shared packages are React-free on purpose.
