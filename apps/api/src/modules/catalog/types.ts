/**
 * Canonical catalog schema (build prompt §5). Every adapter maps its source into this shape.
 * Exact identity = year + manufacturer + set + card number + parallel/variant.
 */
export type CardCategory = 'sports' | 'non_sports' | 'tcg';

export interface CatalogCandidate {
  source: string;
  /** Stable id within the source (for TCG printings: printing id + finish/rarity). */
  sourceId: string;
  category: CardCategory;
  /** e.g. baseball, basketball, magic, pokemon, yugioh, marvel. */
  sportOrGame: string;
  year: number | null;
  manufacturer: string;
  setName: string;
  subset: string | null;
  cardNumber: string;
  /** "Base" when there is no parallel. */
  parallel: string;
  name: string;
  team: string | null;
  /** Print run for serial-numbered cards (the 99 in /99). */
  printRun: number | null;
  autograph: boolean;
  relic: boolean;
  rookie: boolean;
  imageUrl: string | null;
}

/** Fields extracted from photos by the AI classifier (or typed by the user). All optional. */
export interface CardQuery {
  category?: CardCategory | null;
  sportOrGame?: string | null;
  year?: number | null;
  manufacturer?: string | null;
  setName?: string | null;
  subset?: string | null;
  cardNumber?: string | null;
  parallel?: string | null;
  name?: string | null;
  team?: string | null;
  printRun?: number | null;
  autograph?: boolean | null;
  relic?: boolean | null;
  rookie?: boolean | null;
}

export interface CatalogAdapter {
  readonly name: string;
  /** Whether this adapter covers the category/game of the query. */
  supports(q: CardQuery): boolean;
  search(q: CardQuery): Promise<CatalogCandidate[]>;
}

export const IDENTITY_FIELDS = ['year', 'manufacturer', 'setName', 'cardNumber', 'name'] as const;
