import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from '../../test/harness.js';
import { MockCatalogAdapter } from './adapters/mock.js';
import { ScryfallAdapter } from './adapters/scryfall.js';
import { YgoprodeckAdapter } from './adapters/ygoprodeck.js';
import { identityKey, missingIdentityFields, normCardNumber, normParallel } from './identity.js';
import { rank, scoreCandidate } from './scoring.js';
import { CatalogService } from './service.js';

const fixture = (f: string) => JSON.parse(readFileSync(new URL(`./__fixtures__/${f}`, import.meta.url), 'utf8'));

describe('exact identity', () => {
  it('normalises card numbers and parallels', () => {
    expect(normCardNumber('#150')).toBe('150');
    expect(normCardNumber('RC-012')).toBe('rc12');
    expect(normCardNumber('CT13-EN003')).toBe('ct13en3');
    expect(normParallel('Non-Foil')).toBe('base');
    expect(normParallel(null)).toBe('base');
    expect(normParallel('Gold Refractor')).toBe('gold refractor');
  });

  it('is equal for the same printing written differently, and different across parallels', () => {
    const a = identityKey({ year: 2018, manufacturer: 'Topps', setName: 'Topps Chrome', cardNumber: '#150', parallel: 'Refractor' });
    const b = identityKey({ year: 2018, manufacturer: 'TOPPS', setName: 'Chrome', cardNumber: '150', parallel: 'refractor' });
    const c = identityKey({ year: 2018, manufacturer: 'Topps', setName: 'Topps Chrome', cardNumber: '150', parallel: 'Base' });
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(a).toBe('2018|topps|chrome|150|refractor');
  });

  it('lists the identity fields the user still has to supply', () => {
    expect(missingIdentityFields({ name: 'Shohei Ohtani', year: 2018 })).toEqual(['manufacturer', 'setName', 'cardNumber']);
  });
});

describe('scoring', () => {
  const mock = new MockCatalogAdapter();
  it('a complete, correct extraction scores ≥ 0.85 and picks the right parallel', async () => {
    const q = { category: 'sports' as const, name: 'Shohei Ohtani', year: 2018, manufacturer: 'Topps', setName: 'Topps Chrome', cardNumber: '150', parallel: 'Refractor' };
    const ranked = rank(q, await mock.search(q));
    expect(ranked[0]!.candidate.parallel).toBe('Refractor');
    expect(ranked[0]!.confidence).toBeGreaterThanOrEqual(0.85);
  });
  it('a name-only extraction never reaches the threshold', async () => {
    const q = { category: 'sports' as const, name: 'Shohei Ohtani' };
    const ranked = rank(q, await mock.search(q));
    expect(ranked[0]!.confidence).toBeLessThan(0.85);
  });
  it('treats a near-tie between printings as ambiguous', () => {
    const q = { name: 'Shohei Ohtani', year: 2018, manufacturer: 'Topps', setName: 'Topps Chrome', cardNumber: '150' };
    const [a, b] = [0, 1].map(() => ({ ...structuredClone((mock as unknown as { data: never[] }).data[0]!) }));
    const ranked = rank(q, [a!, { ...(b as object), parallel: 'Base', sourceId: 'x' } as never]);
    expect(ranked[0]!.confidence).toBeLessThanOrEqual(0.6);
  });
  it('a contradicting parallel or card number can never be a confident match', async () => {
    const [silver] = await mock.search({ name: 'Zion Williamson' });
    const q = { name: 'Zion Williamson', year: 2019, manufacturer: 'Panini', setName: 'Prizm', cardNumber: '248' };
    expect(scoreCandidate({ ...q, parallel: 'Silver' }, silver!)).toBeGreaterThanOrEqual(0.85);
    expect(scoreCandidate({ ...q, parallel: 'Gold' }, silver!)).toBeLessThanOrEqual(0.7);
    expect(scoreCandidate({ ...q, parallel: 'Silver', cardNumber: '249' }, silver!)).toBeLessThanOrEqual(0.7);
  });

  it('a wrong card number costs a quarter of the score', async () => {
    const [c] = await mock.search({ name: 'LeBron James' });
    expect(scoreCandidate({ name: 'LeBron James', year: 2003, manufacturer: 'Topps', setName: 'Topps Chrome', cardNumber: '112' }, c!)).toBeLessThan(0.8);
  });
});

describe('adapters (recorded responses)', () => {
  it('Scryfall: one candidate per finish, canonical fields mapped', () => {
    const s = new ScryfallAdapter(async () => new Response('{}'));
    const cands = s.toCandidates(fixture('scryfall-2xm-117.json'));
    expect(cands.map((c) => c.parallel)).toEqual(['Base', 'Foil']);
    expect(cands[0]).toMatchObject({ category: 'tcg', sportOrGame: 'magic', manufacturer: 'Wizards of the Coast', setName: 'Double Masters', cardNumber: '117', year: 2020, name: 'Blasphemous Act' });
    expect(cands[0]!.sourceId).not.toBe(cands[1]!.sourceId);
  });

  it('Scryfall: sends the required User-Agent and Accept headers and the exact-name query', async () => {
    const calls: Array<{ url: string; headers: Record<string, string> }> = [];
    const s = new ScryfallAdapter(async (url, init) => {
      calls.push({ url, headers: init?.headers as Record<string, string> });
      return new Response(JSON.stringify({ data: [fixture('scryfall-2xm-117.json')] }));
    });
    await s.search({ category: 'tcg', sportOrGame: 'Magic', name: 'Blasphemous Act', cardNumber: '117' });
    expect(calls[0]!.headers['user-agent']).toMatch(/^Plaaka\//);
    expect(calls[0]!.headers.accept).toBe('application/json');
    expect(new URL(calls[0]!.url).searchParams.get('q')).toBe('!"Blasphemous Act" cn:117');
  });

  it('YGOPRODeck: one candidate per set printing, with set year', () => {
    const y = new YgoprodeckAdapter(async () => new Response('{}'));
    const card = fixture('ygo-dark-magician.json').data[0];
    const cands = y.toCandidates(card, new Map([['2016 Mega-Tins', 2016]]));
    expect(cands.length).toBe(card.card_sets.length);
    expect(cands[0]).toMatchObject({ sportOrGame: 'yugioh', manufacturer: 'Konami', setName: '2016 Mega-Tins', cardNumber: 'CT13-EN003', parallel: 'Ultra Rare', year: 2016 });
  });

  it('adapters only claim their own games', () => {
    expect(new ScryfallAdapter().supports({ category: 'tcg', sportOrGame: 'Magic: The Gathering' })).toBe(true);
    expect(new ScryfallAdapter().supports({ category: 'tcg', sportOrGame: 'Pokémon' })).toBe(false);
    expect(new YgoprodeckAdapter().supports({ category: 'tcg', sportOrGame: 'Yu-Gi-Oh!' })).toBe(true);
    expect(new MockCatalogAdapter().supports({ category: 'tcg', sportOrGame: 'Pokémon' })).toBe(true);
    expect(new MockCatalogAdapter().supports({ category: 'tcg', sportOrGame: 'Magic' })).toBe(false);
  });
});

describe('catalog service (database)', () => {
  let h: Harness;
  let svc: CatalogService;
  beforeAll(async () => {
    h = await createHarness();
    svc = new CatalogService(h.db, [new MockCatalogAdapter()], 0.85);
  });
  afterAll(() => h.close());

  it('confident matches get one stable catalog id per exact identity', async () => {
    const q = { category: 'sports' as const, name: 'Shohei Ohtani', year: 2018, manufacturer: 'Topps', setName: 'Topps Chrome', cardNumber: '#150', parallel: 'Refractor' };
    const a = await svc.match(q);
    const b = await svc.match({ ...q, cardNumber: '150', setName: 'Chrome' });
    expect(a.catalogCardId).toBeTruthy();
    expect(b.catalogCardId).toBe(a.catalogCardId);
    const base = await svc.match({ ...q, parallel: null });
    expect(base.catalogCardId).not.toBe(a.catalogCardId);
  });

  it('low confidence returns no id, alternatives, and the missing fields', async () => {
    const r = await svc.match({ category: 'sports', name: 'Shohei Ohtani' });
    expect(r.catalogCardId).toBeNull();
    expect(r.alternatives.length).toBeGreaterThan(0);
    expect(r.missing).toEqual(['year', 'manufacturer', 'setName', 'cardNumber']);
  });

  it('unknown cards completed by the user get an unverified catalog entry', async () => {
    const q = { category: 'sports' as const, name: 'Local Legend', year: 1987, manufacturer: 'Fleer', setName: 'Fleer', cardNumber: '42', parallel: 'Base' };
    const r = await svc.resolveUserConfirmed(q);
    expect(r.catalogCardId).toBeTruthy();
    const row = await h.db.selectFrom('catalog_cards').selectAll().where('id', '=', r.catalogCardId!).executeTakeFirstOrThrow();
    expect(row).toMatchObject({ source: 'user', verified: false, identity_key: '1987|fleer|fleer|42|base' });
    const incomplete = await svc.resolveUserConfirmed({ name: 'Local Legend' });
    expect(incomplete.catalogCardId).toBeNull();
  });
});

describe.runIf(process.env.LIVE_CATALOG === '1')('live sources (LIVE_CATALOG=1)', () => {
  it('Scryfall: a full Lightning Bolt (Magic 2010 #146) extraction matches confidently', async () => {
    const q = { category: 'tcg' as const, sportOrGame: 'magic', name: 'Lightning Bolt', year: 2009, manufacturer: 'Wizards of the Coast', setName: 'Magic 2010', cardNumber: '146', parallel: 'Base' };
    const top = rank(q, await new ScryfallAdapter().search(q))[0]!;
    expect(top.candidate).toMatchObject({ setName: 'Magic 2010', cardNumber: '146', parallel: 'Base' });
    expect(top.confidence).toBeGreaterThanOrEqual(0.85);
  });
  it('YGOPRODeck finds Dark Magician printings with years, and a full extraction matches', async () => {
    const c = await new YgoprodeckAdapter().search({ category: 'tcg', sportOrGame: 'yugioh', name: 'Dark Magician' });
    expect(c.length).toBeGreaterThan(10);
    expect(c.some((x) => x.year && x.year < 2005)).toBe(true);
    const target = c.find((x) => x.year)!;
    const q = { category: 'tcg' as const, sportOrGame: 'yugioh', name: 'Dark Magician', year: target.year, manufacturer: 'Konami', setName: target.setName, cardNumber: target.cardNumber, parallel: target.parallel };
    const top = rank(q, c)[0]!;
    expect(top.candidate.sourceId).toBe(target.sourceId);
    expect(top.confidence).toBeGreaterThanOrEqual(0.85);
  });
});
