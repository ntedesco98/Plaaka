# ADR 0004 — Identifiers

- **Status:** Accepted
- **Date:** 2026-11-27

## Decision

Every externally visible id is a **UUIDv7**: users, cards, catalog cards, shows, registrations, messages and reports. UUIDv7 is time-ordered, so it indexes well in Postgres, and it has 74 random bits, so ids can't be guessed or walked sequentially (§15).

- Generated in the database (`uuidv7()` is built into Postgres 18; on 17 we use the `pg_uuidv7` extension or generate in the API). This gets decided in Phase 1 along with the managed-Postgres choice.
- `@plaaka/validation` exports `uuidV7` and rejects any other UUID version at the API boundary.
- Ids are typed as branded strings (`UserId`, `ShowId`, ...) in `@plaaka/types`, so they can't be mixed up at compile time.
- Sequential access patterns over ids are a scraping signal (Phase 6).
