import { PacedClient, type FetchLike } from '../http.js';
import type { CardQuery, CatalogAdapter, CatalogCandidate } from '../types.js';

/**
 * Magic: The Gathering via Scryfall (https://scryfall.com/docs/api).
 * Terms: free, no key; must send User-Agent + Accept; ≤10 req/s (2 req/s on /cards/search);
 * may not paywall Scryfall data or imply endorsement. We cache results and pace requests at 2/s.
 */
interface ScryfallCard {
  id: string;
  name: string;
  set_name: string;
  collector_number: string;
  released_at: string;
  finishes?: string[];
  image_uris?: { normal?: string };
  card_faces?: Array<{ image_uris?: { normal?: string } }>;
  promo_types?: string[];
  frame_effects?: string[];
}

const FINISH_LABEL: Record<string, string> = { nonfoil: 'Base', foil: 'Foil', etched: 'Etched Foil' };

export class ScryfallAdapter implements CatalogAdapter {
  readonly name = 'scryfall';
  private http: PacedClient;
  constructor(fetchImpl?: FetchLike, private readonly baseUrl = 'https://api.scryfall.com') {
    this.http = new PacedClient(500, fetchImpl);
  }

  supports(q: CardQuery): boolean {
    return q.category === 'tcg' && /magic|mtg/i.test(q.sportOrGame ?? '');
  }

  async search(q: CardQuery): Promise<CatalogCandidate[]> {
    if (!q.name) return [];
    const parts = [`!"${q.name.replace(/"/g, '')}"`];
    if (q.cardNumber) parts.push(`cn:${q.cardNumber.replace(/^#/, '').replace(/\s/g, '')}`);
    if (q.year) parts.push(`year=${q.year}`);
    const exact = await this.query(parts.join(' '));
    // Fall back to a looser name match (OCR slips, missing number) before giving up.
    const cards = exact.length ? exact : await this.query(q.name.replace(/"/g, ''));
    return cards.flatMap((c) => this.toCandidates(c));
  }

  private async query(q: string): Promise<ScryfallCard[]> {
    const url = `${this.baseUrl}/cards/search?${new URLSearchParams({ q, unique: 'prints', include_extras: 'true', order: 'released' })}`;
    const res = await this.http.getJson<{ data: ScryfallCard[] }>(url);
    return (res?.data ?? []).slice(0, 60);
  }

  toCandidates(c: ScryfallCard): CatalogCandidate[] {
    const image = c.image_uris?.normal ?? c.card_faces?.[0]?.image_uris?.normal ?? null;
    return (c.finishes?.length ? c.finishes : ['nonfoil']).map((finish) => ({
      source: this.name,
      sourceId: `${c.id}:${finish}`,
      category: 'tcg',
      sportOrGame: 'magic',
      year: Number(c.released_at.slice(0, 4)) || null,
      manufacturer: 'Wizards of the Coast',
      setName: c.set_name,
      subset: null,
      cardNumber: c.collector_number,
      parallel: FINISH_LABEL[finish] ?? finish,
      name: c.name,
      team: null,
      printRun: null,
      autograph: Boolean(c.promo_types?.includes('signed')),
      relic: false,
      rookie: false,
      imageUrl: image,
    }));
  }
}
