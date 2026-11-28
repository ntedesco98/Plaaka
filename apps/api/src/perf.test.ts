/**
 * Performance pass (Phase 6): in-show search and owner lists at a large show.
 * 400 verified attendees × 15 visible cards = 6,000 cards, 600 distinct catalog cards.
 * Opt-in (slow to seed): PERF=1 pnpm --filter @plaaka/api exec vitest run src/perf.test.ts
 */
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadBusinessConfig } from './config.js';
import { uuidv7 } from './lib/uuidv7.js';
import { identityKey } from './modules/catalog/identity.js';
import { NoFootprints, StaticGeocoder } from './modules/geo/providers.js';
import { PoliteFetcher } from './modules/shows/import/fetcher.js';
import { ShowImporter } from './modules/shows/import/importer.js';
import { CsvSource } from './modules/shows/import/sources.js';
import { createHarness, type Harness } from './test/harness.js';

const RUN = process.env.PERF === '1';
const clock = { now: new Date('2026-12-05T16:00:00Z') };
let h: Harness;
let showId: string;
let viewer: Record<string, string>;
const NAMES = ['Shohei Ohtani', 'Mike Trout', 'Aaron Judge', 'LeBron James', 'Luka Dončić', 'Patrick Mahomes', 'Connor McDavid', 'Pikachu', 'Charizard', 'Blue-Eyes White Dragon', 'Derek Jeter', 'Ken Griffey Jr.'];

describe.skipIf(!RUN)('search performance at a large show', () => {
  beforeAll(async () => {
    h = await createHarness({ now: () => clock.now });
    const dir = mkdtempSync(`${tmpdir()}/plaaka-perf-`);
    writeFileSync(`${dir}/s.csv`, `source_key,name,start_date,end_date,opens,closes,venue_name,address,city,region,postal_code,country,lat,lng,vendor_count\nperf,Perf Expo,2026-12-05,2026-12-05,09:00,17:00,Perf Hall,1 St,Dallas,TX,75202,US,32.7745,-96.8017,400`);
    await new ShowImporter({ db: h.db, env: h.env, business: loadBusinessConfig(h.env.BUSINESS_CONFIG_PATH), geocoder: new StaticGeocoder({}), footprints: new NoFootprints(), storage: h.storage, mailer: h.mailer, fetcher: new PoliteFetcher(), today: () => '2026-11-28' }).run([new CsvSource(`${dir}/s.csv`)]);
    showId = (await h.db.selectFrom('shows').select('id').executeTakeFirstOrThrow()).id;

    const catalog = Array.from({ length: 600 }, (_, i) => {
      const d = { year: 1990 + (i % 35), manufacturer: 'Topps', setName: `Topps Series ${i % 20}`, cardNumber: String(i), parallel: i % 3 ? 'Base' : 'Refractor' };
      return { id: uuidv7(), identity_key: identityKey(d), source: 'perf', source_id: `p${i}`, category: (i % 5 === 0 ? 'tcg' : 'sports') as 'sports', sport_or_game: i % 5 === 0 ? 'Pokémon' : 'Baseball', year: d.year, manufacturer: d.manufacturer, set_name: d.setName, subset: null, card_number: d.cardNumber, parallel: d.parallel, name: `${NAMES[i % NAMES.length]} ${i}`, team: null, print_run: null, autograph: false, relic: false, rookie: false, image_url: null, verified: true };
    });
    await h.db.insertInto('catalog_cards').values(catalog).execute();
    const users = Array.from({ length: 400 }, (_, i) => ({ id: uuidv7(), email: `perf${i}@example.com`, username: `perf_${i}`, password_hash: 'x', email_verified_at: new Date(), age_confirmed_at: new Date(), terms_accepted_at: new Date(), terms_version: 'v', location_label: null, location_postal_code: null, location_country: null, location_point: null, banned_at: null, ban_reason: null }));
    await h.db.insertInto('users').values(users).execute();
    for (let chunk = 0; chunk < users.length; chunk += 100) {
      const us = users.slice(chunk, chunk + 100);
      const regs = us.map((u, k) => ({ id: uuidv7(), user_id: u.id, show_id: showId, is_vendor: (chunk + k) % 10 === 0, table_number: (chunk + k) % 10 === 0 ? `T${chunk + k}` : null, prepay_payment_method: null, prepay_consent_at: null, prepay_consent_version: null }));
      await h.db.insertInto('show_registrations').values(regs).execute();
      await h.db.insertInto('show_passes').values(us.map((u) => ({ id: uuidv7(), user_id: u.id, show_id: showId, source: 'stripe' as const, status: 'paid' as const, amount_minor: 499, currency: 'USD', provider_ref: null, failure_code: null, paid_at: new Date() }))).execute();
      await h.db.insertInto('show_checkins').values(us.map((u) => ({ id: uuidv7(), user_id: u.id, show_id: showId, show_day: '2026-12-05', verified_at: clock.now, access_until: new Date('2026-12-05T23:00:00Z'), last_in_zone_at: clock.now, platform: 'ios' }))).execute();
      const cards = us.flatMap((u, k) =>
        Array.from({ length: 15 }, (_, j) => {
          const c = catalog[((chunk + k) * 7 + j * 13) % 600]!;
          return { id: uuidv7(), user_id: u.id, catalog_card_id: c.id, status: 'identified' as const, front_key: 'k', back_key: 'k', front_thumb_key: 'k', back_thumb_key: 'k', details: JSON.stringify({ name: c.name, year: c.year, setName: c.set_name, cardNumber: c.card_number, parallel: c.parallel, manufacturer: c.manufacturer }), classification: null, match_confidence: 0.9, grading_company: j % 4 ? null : 'PSA', grade: j % 4 ? null : '9', graded: j % 4 === 0, cert_number: null, condition_note: null, asking_price_minor: 1000 + j * 250, asking_currency: 'USD' as const, for_trade: true, description: `${c.year} ${c.set_name} ${c.name} #${c.card_number}` };
        }),
      );
      await h.db.insertInto('cards').values(cards).execute();
      const regIds = new Map(regs.map((r) => [r.user_id, r.id]));
      await h.db.insertInto('registration_cards').values(cards.map((c) => ({ registration_id: regIds.get(c.user_id)!, card_id: c.id }))).execute();
    }
    await sql`analyze`.execute(h.db);
    const u = await h.signupVerified();
    const s = await h.loginMobile(u.email, u.password);
    viewer = { authorization: `Bearer ${s.accessToken}` };
    const vid = s.user.id;
    await h.db.insertInto('show_registrations').values({ id: uuidv7(), user_id: vid, show_id: showId, is_vendor: false, table_number: null, prepay_payment_method: null, prepay_consent_at: null, prepay_consent_version: null }).execute();
    await h.db.insertInto('show_passes').values({ id: uuidv7(), user_id: vid, show_id: showId, source: 'stripe', status: 'paid', amount_minor: 499, currency: 'USD', provider_ref: null, failure_code: null, paid_at: new Date() }).execute();
    await h.db.insertInto('show_checkins').values({ id: uuidv7(), user_id: vid, show_id: showId, show_day: '2026-12-05', verified_at: clock.now, access_until: new Date('2026-12-05T23:00:00Z'), last_in_zone_at: clock.now, platform: 'ios' }).execute();
  }, 240_000);
  afterAll(() => h?.close());

  it('p95 under 300 ms for typical searches and owner lists', async () => {
    const queries = ['', 'q=ohtani', 'q=otani', 'q=charizard&category=tcg', 'q=trout&graded=graded', 'vendorsOnly=true', 'yearFrom=2000&yearTo=2010&priceMax=2000', 'q=griffey&parallel=refractor'];
    const times: Record<string, number[]> = {};
    let key = '';
    for (let round = 0; round < 6; round++) {
      for (const q of queries) {
        const t = performance.now();
        const r = await h.req({ method: 'GET', url: `/shows/${showId}/search?${q}`, headers: viewer, ip: `10.20.${round}.1` });
        (times[q || '(all)'] ??= []).push(performance.now() - t);
        expect(r.statusCode, r.body).toBe(200);
        if (q === 'q=ohtani') key = r.json().listings[0].key;
      }
      const t = performance.now();
      expect((await h.req({ method: 'GET', url: `/shows/${showId}/listings/${key}`, headers: viewer, ip: `10.21.${round}.1` })).statusCode).toBe(200);
      (times['owners'] ??= []).push(performance.now() - t);
    }
    const p = (xs: number[], q: number) => [...xs].sort((a, b) => a - b)[Math.min(xs.length - 1, Math.floor(q * xs.length))]!;
    const report = Object.entries(times).map(([k, v]) => `| ${k} | ${p(v, 0.5).toFixed(0)} ms | ${p(v, 0.95).toFixed(0)} ms |`);
    console.log(['| Query | p50 | p95 |', '|---|---|---|', ...report].join('\n'));
    for (const v of Object.values(times)) expect(p(v, 0.95)).toBeLessThan(300);
  }, 120_000);
});
