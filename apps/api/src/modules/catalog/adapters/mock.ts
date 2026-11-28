import type { CardQuery, CatalogAdapter, CatalogCandidate } from '../types.js';
import { similarity } from '../scoring.js';

/**
 * Stand-in for the licensed sports / non-sports data provider (build prompt §5) and for
 * Pokémon until a Scrydex licence decision (ADR 0005). The same interface is implemented by
 * the real adapter once chosen; nothing else changes.
 */
const base = { subset: null, team: null, printRun: null, autograph: false, relic: false, rookie: false, imageUrl: null };

export const MOCK_CATALOG: CatalogCandidate[] = [
  { ...base, source: 'mock', sourceId: 'mlb-2018-tc-150-base', category: 'sports', sportOrGame: 'baseball', year: 2018, manufacturer: 'Topps', setName: 'Topps Chrome', cardNumber: '150', parallel: 'Base', name: 'Shohei Ohtani', team: 'Los Angeles Angels', rookie: true },
  { ...base, source: 'mock', sourceId: 'mlb-2018-tc-150-ref', category: 'sports', sportOrGame: 'baseball', year: 2018, manufacturer: 'Topps', setName: 'Topps Chrome', cardNumber: '150', parallel: 'Refractor', name: 'Shohei Ohtani', team: 'Los Angeles Angels', rookie: true },
  { ...base, source: 'mock', sourceId: 'mlb-2018-tc-150-gold', category: 'sports', sportOrGame: 'baseball', year: 2018, manufacturer: 'Topps', setName: 'Topps Chrome', cardNumber: '150', parallel: 'Gold Refractor', name: 'Shohei Ohtani', team: 'Los Angeles Angels', rookie: true, printRun: 50 },
  { ...base, source: 'mock', sourceId: 'nba-2003-tc-111', category: 'sports', sportOrGame: 'basketball', year: 2003, manufacturer: 'Topps', setName: 'Topps Chrome', cardNumber: '111', parallel: 'Base', name: 'LeBron James', team: 'Cleveland Cavaliers', rookie: true },
  { ...base, source: 'mock', sourceId: 'nba-2019-prizm-248', category: 'sports', sportOrGame: 'basketball', year: 2019, manufacturer: 'Panini', setName: 'Prizm', cardNumber: '248', parallel: 'Silver', name: 'Zion Williamson', team: 'New Orleans Pelicans', rookie: true },
  { ...base, source: 'mock', sourceId: 'nhl-2015-ud-201', category: 'sports', sportOrGame: 'hockey', year: 2015, manufacturer: 'Upper Deck', setName: 'Upper Deck', subset: 'Young Guns', cardNumber: '201', parallel: 'Base', name: 'Connor McDavid', team: 'Edmonton Oilers', rookie: true },
  { ...base, source: 'mock', sourceId: 'nfl-2017-prizm-269', category: 'sports', sportOrGame: 'football', year: 2017, manufacturer: 'Panini', setName: 'Prizm', cardNumber: '269', parallel: 'Base', name: 'Patrick Mahomes II', team: 'Kansas City Chiefs', rookie: true },
  { ...base, source: 'mock', sourceId: 'ns-1990-marvel-1', category: 'non_sports', sportOrGame: 'marvel', year: 1990, manufacturer: 'Impel', setName: 'Marvel Universe', cardNumber: '1', parallel: 'Base', name: 'Spider-Man' },
  { ...base, source: 'mock', sourceId: 'ns-1994-sw-1', category: 'non_sports', sportOrGame: 'star wars', year: 1993, manufacturer: 'Topps', setName: 'Star Wars Galaxy', cardNumber: '1', parallel: 'Base', name: 'Luke Skywalker' },
  { ...base, source: 'mock', sourceId: 'pkm-1999-base-4-holo', category: 'tcg', sportOrGame: 'pokemon', year: 1999, manufacturer: 'Wizards of the Coast', setName: 'Base Set', cardNumber: '4/102', parallel: 'Holo', name: 'Charizard' },
  { ...base, source: 'mock', sourceId: 'pkm-2023-151-199', category: 'tcg', sportOrGame: 'pokemon', year: 2023, manufacturer: 'The Pokémon Company', setName: 'Scarlet & Violet 151', cardNumber: '199/165', parallel: 'Special Illustration Rare', name: 'Charizard ex' },
];

export class MockCatalogAdapter implements CatalogAdapter {
  readonly name = 'mock';
  constructor(private readonly data: CatalogCandidate[] = MOCK_CATALOG) {}

  supports(q: CardQuery): boolean {
    if (q.category === 'tcg') return /pok[eé]mon/i.test(q.sportOrGame ?? '');
    return q.category === 'sports' || q.category === 'non_sports' || !q.category;
  }

  async search(q: CardQuery): Promise<CatalogCandidate[]> {
    if (!q.name) return [];
    return this.data.filter((c) => similarity(c.name, q.name!) >= 0.5);
  }
}
