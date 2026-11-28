import { norm, normCardNumber, normParallel, normSet } from './identity.js';
import type { CardQuery, CatalogCandidate } from './types.js';

/** Dice coefficient over word bigrams + unigrams: tolerant of word order and small OCR slips. */
export function similarity(a: string, b: string): number {
  const x = norm(a);
  const y = norm(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const grams = (s: string) => {
    const t = s.replace(/\s+/g, ' ');
    const out = new Map<string, number>();
    for (let i = 0; i < t.length - 1; i++) {
      const g = t.slice(i, i + 2);
      out.set(g, (out.get(g) ?? 0) + 1);
    }
    return out;
  };
  const ga = grams(x);
  const gb = grams(y);
  let overlap = 0;
  for (const [g, n] of ga) overlap += Math.min(n, gb.get(g) ?? 0);
  const total = [...ga.values()].reduce((s, n) => s + n, 0) + [...gb.values()].reduce((s, n) => s + n, 0);
  return total ? (2 * overlap) / total : 0;
}

/** Below every sensible threshold, so contradicted candidates only ever appear as alternatives. */
export const MAX_IF_CONTRADICTED = 0.7;

const WEIGHTS = { name: 0.3, cardNumber: 0.25, setName: 0.2, year: 0.1, manufacturer: 0.05, parallel: 0.1 } as const;

/**
 * Confidence (0–1) that a catalog candidate is the card described by the query.
 * Fields the query lacks count as zero, so an incomplete extraction cannot reach the
 * threshold, and the user gets the completion form instead of a guess.
 */
export function scoreCandidate(q: CardQuery, c: CatalogCandidate): number {
  let s = 0;
  if (q.name) s += WEIGHTS.name * similarity(q.name, c.name);
  if (q.cardNumber) s += WEIGHTS.cardNumber * (normCardNumber(q.cardNumber) === normCardNumber(c.cardNumber) ? 1 : 0);
  if (q.setName) {
    s += WEIGHTS.setName * similarity(normSet(q.setName, q.manufacturer ?? c.manufacturer), normSet(c.setName, c.manufacturer));
  }
  if (q.year && c.year) s += WEIGHTS.year * (q.year === c.year ? 1 : Math.abs(q.year - c.year) === 1 ? 0.5 : 0);
  if (q.manufacturer) s += WEIGHTS.manufacturer * similarity(q.manufacturer, c.manufacturer);
  const parallelMatches = normParallel(q.parallel) === normParallel(c.parallel);
  s += WEIGHTS.parallel * (parallelMatches ? 1 : 0);
  // Card number and parallel are part of exact identity: a contradiction can never be a
  // confident match, however well the other fields agree.
  const numberContradicts = !!q.cardNumber && normCardNumber(q.cardNumber) !== normCardNumber(c.cardNumber);
  if (numberContradicts || !parallelMatches) s = Math.min(s, MAX_IF_CONTRADICTED);
  return Math.round(s * 1000) / 1000;
}

export interface RankedMatch {
  candidate: CatalogCandidate;
  score: number;
  /** Score after penalising ambiguity (two near-identical top candidates). */
  confidence: number;
}

export function rank(q: CardQuery, candidates: CatalogCandidate[]): RankedMatch[] {
  const scored = candidates.map((candidate) => ({ candidate, score: scoreCandidate(q, candidate) })).sort((a, b) => b.score - a.score);
  return scored.map((m, i) => {
    const runnerUp = i === 0 ? scored[1]?.score : undefined;
    // If the best and second-best are nearly tied, we can't be sure which printing it is.
    const ambiguous = runnerUp !== undefined && m.score - runnerUp < 0.05;
    return { ...m, confidence: ambiguous ? Math.min(m.score, 0.6) : m.score };
  });
}
