# ADR 0005: Card catalog sources and AI recognition

- **Status:** Accepted for TCG adapters and the recognition pipeline. **Sports/non-sports provider and Pokémon source: owner decision needed** (see the end).
- **Date:** 2026-11-28

## Architecture (built in Phase 2)

```
photos ─▶ API: type check, orient, auto-crop, strip EXIF/GPS, thumbnails ─▶ object storage (users/<id>/cards/<card>/…)
       └▶ Claude vision (server-side, structured output) ─▶ extracted fields + slab/grade/cert
            └▶ CatalogService ─▶ adapters (Scryfall | YGOPRODeck | licensed sports provider | Pokémon) ─▶ ranked candidates
                 ├─ confidence ≥ threshold (config, 0.85) ─▶ canonical catalog card (stable UUIDv7, exact identity key)
                 └─ otherwise ─▶ "needs details" form, pre-filled, listing only missing/uncertain fields + suggested matches
```

- **One canonical schema** (`apps/api/src/modules/catalog/types.ts`) with **one adapter per source**. Adapters only fetch and map; scoring and identity live in the service, server-side only (§15). The web and mobile bundles contain no catalog or model code (checked in CI).
- **Exact identity** = `year | manufacturer | set | card number | parallel`, normalised (case, accents, "#", leading zeros, manufacturer repeated in the set name, base-parallel aliases). Stored as a unique key on `catalog_cards`, so every copy of the same printing shares one id. Phase 5 merging depends on this.
- **Scoring:** name 0.30, card number 0.25, set 0.20, year 0.10, parallel 0.10, manufacturer 0.05.
  - Missing fields score zero.
  - A **contradicting card number or parallel caps the score at 0.70**, so it can never pass the 0.85 threshold.
  - A near-tie between two printings counts as ambiguous.
  - Fields the model marks as **uncertain are not used for matching**; they're shown pre-filled for the user to confirm.
- **User-completed cards** that match nothing get an **unverified** catalog entry (`source: user`, `verified: false`), so identity still works. A later verified source upgrades the entry.
- **Recognition:** Claude (`CLASSIFIER_MODEL`, default `claude-opus-5-5`), effort `medium`, structured output validated with zod, and the server-side refusal fallback (`fallbacks: "default"`). Card text is treated as data, not instructions. With no key, or on a refusal or an error, the card goes to the completion form; we never guess. Roughly 3–4k input tokens per card (two images at most 1568 px), so about $0.02 per card at Opus 5.5 pricing. A per-user daily cap (`maxCardUploadsPerDay`, 300) bounds cost and abuse.

## TCG sources (research, November 2026)

| Game | Source | Terms we follow | Status |
|---|---|---|---|
| Magic | **Scryfall** API | Free, no key. Must send User-Agent and Accept headers. ≤10 req/s (2/s on search). Don't paywall Scryfall data or imply endorsement. | ✅ Adapter built. Live tests pass (Magic 2010 Lightning Bolt #146 matched at ≥0.85). Paced at 2 req/s and cached for 6 h. |
| Yu-Gi-Oh! | **YGOPRODeck** API | Free, no key. ≤20 req/s (exceeding it means a 1-hour block). Asks clients to store data locally and not hotlink images. | ✅ Adapter built. Live tests pass. Paced at 10 req/s; set dates cached 24 h. **To do before launch:** mirror card images to our storage instead of linking `images.ygoprodeck.com`. |
| Pokémon | ~~pokemontcg.io~~ → **Scrydex** | pokemontcg.io is **deprecated**: no new keys, and existing keys stop working on **March 1, 2027**. Its successor Scrydex is **paid** (third-party reports: from $29/mo; commercial use may need a separate licence). | ⚠️ **Decision needed.** Running on the mock adapter until a licence is chosen. |

Commercial-use wording for Scryfall and YGOPRODeck should be confirmed on their official terms pages before launch; secondary sources were used in places.

## Licensed sports and non-sports data: shortlist

None of these could be verified end to end from here (pricing pages and terms are mostly behind sign-up). Treat the figures as leads to confirm on a sales call.

| Provider | What it offers | Pricing seen | Notes |
|---|---|---|---|
| **CardSight AI** | Card catalog (17M+ cards reported) **plus** image identification. REST, OpenAPI 3.1, official Node SDK. | Free tier of 750 calls/mo. An "Ultra" tier reported at about $199.95/mo. | Strongest fit: catalog and ID in one. Coverage started with baseball and football; basketball and hockey were announced for Q1 2026. Verify current coverage and commercial terms. |
| **The Card API** (thecardapi.com) | Catalog API, generally available: about 16.7M cards, 333k sets, 16 sports, full checklists. | Not found. | Pure checklist data: good fit for our "catalog + our own AI" design. |
| **HobbyCardIndex** | Prices, card ID from photo, grade-level prices, population reports. | Enterprise. Internal versus customer-facing use is licensed separately. | Useful later for pricing; check whether its checklist data can be licensed for display. |
| **SportsCardsPro** (PriceCharting family) | API and CSV downloads, mainly prices. | Not found. | Better as a price source than a checklist source. |
| **Ximilar** | Sports-card recognition API plus a price guide. | Not found. | An alternative to our Claude recognition; not a checklist. |
| **Card Collector Capital** datasets | Checklist datasets under **CC BY 4.0**. | Free with attribution. | Possible free seed data for some sets; coverage limited. |

**Not recommended:** scraping Beckett, TCDB, sportscarddatabase.com or similar sites. They publish no developer API, and the build prompt forbids scraping where terms disallow it.

**Recommendation:** start talks with **CardSight AI** and **The Card API**, and get each to confirm in writing:

- coverage for the four major US sports, hockey (Canada matters), and non-sports;
- licence for **displaying** checklist fields to end users in a commercial app;
- whether we may **cache and store** records (our identity key needs stable local rows);
- rate limits and SLA.

Implementing either is one adapter class (`CatalogAdapter`); nothing else changes.

## Decisions needed from the owner
1. **Sports/non-sports provider:** which vendors to contact (recommended: CardSight AI and The Card API).
2. **Pokémon:** pay for Scrydex, or ask the sports provider whether it covers Pokémon (CardSight lists TCGs).
3. **Recognition model:** default is Claude Opus 5.5 (best accuracy; about $0.02/card). A cheaper model is a one-line config change (`CLASSIFIER_MODEL`), but it is your call; measure accuracy first.

## Sources
- [Scryfall rate limits](https://scryfall.com/docs/api/rate-limits)
- [YGOPRODeck API guide](https://ygoprodeck.com/api-guide/)
- [Pokémon TCG API rate limits and deprecation notice](https://docs.pokemontcg.io/getting-started/rate-limits/)
- [Scrydex](https://scrydex.com/)
- [ScrapingBee: Pokémon card APIs in 2026](https://www.scrapingbee.com/blog/pokemon-card-api/)
- [CardSight AI](https://cardsight.ai/)
- [CardSight AI Node SDK](https://github.com/CardSightAI/cardsightai-sdk-node)
- [The Card API changelog](https://www.thecardapi.com/changelog)
- [HobbyCardIndex developer docs (mirror)](https://mcpservers.org/servers/hobbycardindex-com-developers)
- [SportsCardsPro API documentation](https://sportscardspro.com/api-documentation)
- [Ximilar sports-card identification](https://www.ximilar.com/?p=15155)
- [Card Collector Capital data](https://cardcollectorcapital.com/data)
- [Sports Card Database API (third-party wrapper)](https://parse.bot/marketplace/eb8e39fe-9860-4ba1-8b2a-6ccaf95e7287/sportscarddatabase-com-api)
