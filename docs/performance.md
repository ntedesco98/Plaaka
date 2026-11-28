# Performance pass (Phase 6)

## Web (production build, `next start`, phone viewport 390×844, throttled to 1.6 Mbps / 150 ms RTT)

| Page | FCP | LCP | CLS before | CLS after |
|---|---|---|---|---|
| / | 464 ms | 464 ms | 0.254 | **0.000** |
| /shows | 456 ms | 1.8 s | 0.690 | **0.088** (0.076 at desktop width) |
| /login | 468 ms | 468 ms | 0.254 | **0.000** |
| /signup | 476 ms | 476 ms | 0.254 | **0.000** |
| /privacy | 456 ms | 456 ms | 0.254 | **0.000** |

All pages meet the Core Web Vitals "good" thresholds (LCP < 2.5 s, CLS < 0.1).

**Fixed:**
- The header's account links rendered only after the session check, which pushed the page down. They now reserve their space while loading (inert placeholder).
- The calendar's location bar appeared after its data arrived. It now has a reserved slot.

**Backlog:**
- **JavaScript size:** about 860 KB uncompressed (about 270 KB gzip) per page. The biggest single item is zod's validation-message locales, about 400 KB raw / 97 KB gzip. They're pulled in because `@plaaka/validation` re-exports the whole `z` namespace. Fix: import only what's used (`zod/mini`, or named imports in the web bundle). Estimated saving: ~90 KB gzip.
- `next start` locally doesn't compress. Vercel serves Brotli at the edge, so production transfer sizes are smaller than the raw numbers above.

## API: in-show search at a large show

`apps/api/src/perf.test.ts` (opt-in: `PERF=1`). Setup: 400 verified attendees × 15 visible cards = 6,000 cards across 600 catalog cards, local Postgres 16, after `ANALYZE`.

| Query | p50 | p95 |
|---|---|---|
| everything (no query) | 104 ms | 108 ms |
| `q=ohtani` | 200 ms | 206 ms |
| `q=otani` (typo) | 177 ms | 194 ms |
| `q=charizard&category=tcg` | 61 ms | 70 ms |
| `q=trout&graded=graded` | 80 ms | 93 ms |
| `vendorsOnly=true` | 42 ms | 68 ms |
| year + price range | 46 ms | 53 ms |
| `q=griffey&parallel=refractor` | 70 ms | 85 ms |
| owners of a listing | 108 ms | 111 ms |

The target was p95 < 300 ms, and it is met.

**Indexes added in this pass (migration 0007):**
- `registration_cards(card_id)`
- `show_checkins(show_id, access_until)`
- `blocks(blocked_id)`
- `conversations(user_a, show_id)` and `conversations(user_b, show_id)`

**Next step if shows grow past ~20k visible cards:**
- Store a `tsvector` per card instead of computing it for every query, or
- switch `ShowSearchIndex` to Meilisearch or Typesense. Both are drop-in replacements behind the interface.

## Mobile

- Release builds ship Hermes bytecode.
- Chat decrypts only the messages it receives (polled every 4 s, only while a chat is open).
- Presence checks run every 3 minutes, and only while checked in.
- Profile on real devices before launch: cold start, capture screen frame rate, and memory with 200+ cards in the portfolio grid.
