import { sql } from 'kysely';
import type { Db } from '../../db/index.js';
import { uuidv7 } from '../../lib/uuidv7.js';
import { identityKey, missingIdentityFields } from './identity.js';
import { rank, type RankedMatch } from './scoring.js';
import type { CardQuery, CatalogAdapter, CatalogCandidate } from './types.js';

export interface MatchResult {
  /** Canonical catalog card id when confidence ≥ threshold (or the user confirmed the fields). */
  catalogCardId: string | null;
  confidence: number;
  best: CatalogCandidate | null;
  /** Up to 5 alternatives for the review form ("Is it one of these?"). */
  alternatives: CatalogCandidate[];
  /** Identity fields still unknown: the fallback form asks for exactly these. */
  missing: string[];
}

/**
 * Pluggable catalog layer (build prompt §5). Adapters fetch candidates from each source;
 * matching and identity live here, on the server only (build prompt §15).
 */
export class CatalogService {
  constructor(
    private readonly db: Db,
    private readonly adapters: CatalogAdapter[],
    private readonly threshold: number,
  ) {}

  async match(q: CardQuery): Promise<MatchResult> {
    const adapters = this.adapters.filter((a) => a.supports(q));
    const settled = await Promise.allSettled(adapters.map((a) => a.search(q)));
    const candidates = settled.flatMap((r) => (r.status === 'fulfilled' ? r.value : []));
    const ranked: RankedMatch[] = rank(q, candidates);
    const top = ranked[0];
    const alternatives = ranked.slice(0, 5).map((r) => r.candidate);
    if (top && top.confidence >= this.threshold) {
      const id = await this.upsert(top.candidate, true);
      return { catalogCardId: id, confidence: top.confidence, best: top.candidate, alternatives, missing: [] };
    }
    return {
      catalogCardId: null,
      confidence: top?.confidence ?? 0,
      best: top?.candidate ?? null,
      alternatives,
      missing: missingIdentityFields(q),
    };
  }

  /**
   * The user completed or corrected the fields. Re-match with their values as truth;
   * if no catalog card matches, record an unverified, user-described catalog entry so exact
   * identity (and Phase 5 merging) still works.
   */
  async resolveUserConfirmed(q: CardQuery): Promise<MatchResult> {
    const m = await this.match(q);
    if (m.catalogCardId) return m;
    const missing = missingIdentityFields(q);
    if (missing.length) return { ...m, missing };
    const candidate: CatalogCandidate = {
      source: 'user',
      sourceId: identityKey({ year: q.year!, manufacturer: q.manufacturer!, setName: q.setName!, cardNumber: q.cardNumber!, parallel: q.parallel ?? 'Base' }),
      category: q.category ?? 'sports',
      sportOrGame: q.sportOrGame ?? '',
      year: q.year!,
      manufacturer: q.manufacturer!,
      setName: q.setName!,
      subset: q.subset ?? null,
      cardNumber: q.cardNumber!,
      parallel: q.parallel || 'Base',
      name: q.name!,
      team: q.team ?? null,
      printRun: q.printRun ?? null,
      autograph: !!q.autograph,
      relic: !!q.relic,
      rookie: !!q.rookie,
      imageUrl: null,
    };
    const id = await this.upsert(candidate, false);
    return { catalogCardId: id, confidence: 1, best: candidate, alternatives: m.alternatives, missing: [] };
  }

  /** Insert or reuse the catalog card with this exact identity. Returns its stable id. */
  async upsert(c: CatalogCandidate, verified: boolean): Promise<string> {
    const key = identityKey(c);
    const row = await this.db
      .insertInto('catalog_cards')
      .values({
        id: uuidv7(),
        identity_key: key,
        source: c.source,
        source_id: c.sourceId,
        category: c.category,
        sport_or_game: c.sportOrGame,
        year: c.year,
        manufacturer: c.manufacturer,
        set_name: c.setName,
        subset: c.subset,
        card_number: c.cardNumber,
        parallel: c.parallel,
        name: c.name,
        team: c.team,
        print_run: c.printRun,
        autograph: c.autograph,
        relic: c.relic,
        rookie: c.rookie,
        image_url: c.imageUrl,
        verified,
      })
      .onConflict((oc) =>
        oc.column('identity_key').doUpdateSet({
          // A verified source upgrades a user-described entry; never the reverse.
          verified: sql<boolean>`catalog_cards.verified or excluded.verified`,
          image_url: sql<string | null>`coalesce(catalog_cards.image_url, excluded.image_url)`,
        }),
      )
      .returning('id')
      .executeTakeFirstOrThrow();
    return row.id;
  }
}
