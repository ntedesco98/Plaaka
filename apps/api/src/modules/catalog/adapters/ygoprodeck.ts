import { PacedClient, type FetchLike } from '../http.js';
import type { CardQuery, CatalogAdapter, CatalogCandidate } from '../types.js';

/**
 * Yu-Gi-Oh! via YGOPRODeck (https://ygoprodeck.com/api-guide/).
 * Terms: free, no key; ≤20 req/s (exceeding = 1-hour block); asks clients to store data
 * locally and not hotlink images. We pace at 10/s and cache set dates for 24h.
 */
interface YgoCard {
  id: number;
  name: string;
  card_sets?: Array<{ set_name: string; set_code: string; set_rarity: string }>;
  card_images?: Array<{ image_url: string }>;
}
interface YgoSet {
  set_name: string;
  tcg_date?: string;
}

export class YgoprodeckAdapter implements CatalogAdapter {
  readonly name = 'ygoprodeck';
  private http: PacedClient;
  private sets: PacedClient;
  constructor(fetchImpl?: FetchLike, private readonly baseUrl = 'https://db.ygoprodeck.com/api/v7') {
    this.http = new PacedClient(100, fetchImpl);
    this.sets = new PacedClient(100, fetchImpl, 24 * 3_600_000);
  }

  supports(q: CardQuery): boolean {
    return q.category === 'tcg' && /yu-?gi-?oh|ygo/i.test(q.sportOrGame ?? '');
  }

  async search(q: CardQuery): Promise<CatalogCandidate[]> {
    if (!q.name) return [];
    const exact = await this.http.getJson<{ data: YgoCard[] }>(`${this.baseUrl}/cardinfo.php?${new URLSearchParams({ name: q.name })}`);
    const res = exact ?? (await this.http.getJson<{ data: YgoCard[] }>(`${this.baseUrl}/cardinfo.php?${new URLSearchParams({ fname: q.name })}`));
    const cards = (res?.data ?? []).slice(0, 20);
    const setYears = await this.setYears();
    return cards.flatMap((c) => this.toCandidates(c, setYears));
  }

  private async setYears(): Promise<Map<string, number>> {
    const sets = (await this.sets.getJson<YgoSet[]>(`${this.baseUrl}/cardsets.php`)) ?? [];
    return new Map(sets.filter((s) => s.tcg_date).map((s) => [s.set_name, Number(s.tcg_date!.slice(0, 4))]));
  }

  toCandidates(c: YgoCard, setYears: Map<string, number>): CatalogCandidate[] {
    return (c.card_sets ?? []).map((s) => ({
      source: this.name,
      sourceId: `${c.id}:${s.set_code}:${s.set_rarity}`,
      category: 'tcg',
      sportOrGame: 'yugioh',
      year: setYears.get(s.set_name) ?? null,
      manufacturer: 'Konami',
      setName: s.set_name,
      subset: null,
      cardNumber: s.set_code,
      parallel: s.set_rarity,
      name: c.name,
      team: null,
      printRun: null,
      autograph: false,
      relic: false,
      rookie: false,
      imageUrl: c.card_images?.[0]?.image_url ?? null,
    }));
  }
}
