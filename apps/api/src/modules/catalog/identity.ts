import type { CardQuery, CatalogCandidate } from './types.js';

/** Lowercase, strip accents and punctuation, collapse whitespace. */
export function norm(s: string | null | undefined): string {
  return (s ?? '')
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9/]+/g, ' ')
    .trim()
    .replace(/\s+/g, ' ');
}

/** "#150" → "150", "RC-012" → "rc12", "BDC-1" → "bdc1", "CT13-EN003" → "ct13en3". */
export function normCardNumber(s: string | null | undefined): string {
  return norm(s)
    .replace(/^#/, '')
    .replace(/[\s-]/g, '')
    .replace(/(^|[a-z])0+(\d)/g, '$1$2');
}

/** Removes the manufacturer's name from the set ("Topps Chrome" by Topps → "chrome"). */
export function normSet(setName: string | null | undefined, manufacturer: string | null | undefined): string {
  const set = norm(setName);
  const m = norm(manufacturer);
  if (m && set.startsWith(`${m} `)) return set.slice(m.length + 1);
  return set;
}

const BASE_ALIASES = new Set(['', 'base', 'none', 'regular', 'standard', 'nonfoil', 'non foil', 'common']);
export function normParallel(p: string | null | undefined): string {
  const n = norm(p);
  return BASE_ALIASES.has(n) ? 'base' : n;
}

/**
 * Exact identity key (build prompt §5): year + manufacturer + set + card number + parallel.
 * In-show search (Phase 5) merges every copy with the same key into one listing.
 */
export function identityKey(c: Pick<CatalogCandidate, 'year' | 'manufacturer' | 'setName' | 'cardNumber' | 'parallel'>): string {
  return [c.year ?? '?', norm(c.manufacturer), normSet(c.setName, c.manufacturer), normCardNumber(c.cardNumber), normParallel(c.parallel)].join('|');
}

/** Missing identity fields in a query: these are what the fallback form must ask the user for. */
export function missingIdentityFields(q: CardQuery): Array<'year' | 'manufacturer' | 'setName' | 'cardNumber' | 'name'> {
  const out: Array<'year' | 'manufacturer' | 'setName' | 'cardNumber' | 'name'> = [];
  if (!q.year) out.push('year');
  if (!q.manufacturer?.trim()) out.push('manufacturer');
  if (!q.setName?.trim()) out.push('setName');
  if (!q.cardNumber?.trim()) out.push('cardNumber');
  if (!q.name?.trim()) out.push('name');
  return out;
}
