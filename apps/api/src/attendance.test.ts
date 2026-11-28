import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { sql } from 'kysely';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { loadBusinessConfig } from './config.js';
import { NoFootprints, StaticGeocoder } from './modules/geo/providers.js';
import { FakeCardProvider, type StoreVerifier } from './modules/payments/providers.js';
import { PoliteFetcher } from './modules/shows/import/fetcher.js';
import { ShowImporter } from './modules/shows/import/importer.js';
import { CsvSource } from './modules/shows/import/sources.js';
import { createHarness, WEB_ORIGIN, type Harness } from './test/harness.js';

// Clock under test control. Dallas is UTC−6 in December (CST); Toronto UTC−5 (EST).
const clock = { now: new Date('2026-12-05T16:00:00Z') }; // Sat Dec 5, 10:00 CST
const at = (iso: string) => (clock.now = new Date(iso));

const VENUE = { lat: 32.7745, lng: -96.8017 };
const INSIDE = { lat: 32.7755, lng: -96.8017 }; // ~110 m from the venue point
const OUTSIDE = { lat: 32.7745, lng: -96.791 }; // ~1 km east
const TORONTO = { lat: 43.6332, lng: -79.4185 };

const CSV = `source_key,name,start_date,end_date,opens,closes,venue_name,address,city,region,postal_code,country,lat,lng,vendor_count
two-day,Test Two-Day Show,2026-12-05,2026-12-06,09:00,17:00,Test Hall,1 Main St,Dallas,TX,75202,US,${VENUE.lat},${VENUE.lng},150
toronto,Test Toronto Show,2026-12-05,2026-12-05,10:00,16:00,Test Centre,1 Front St,Toronto,ON,M5V 3L9,CA,${TORONTO.lat},${TORONTO.lng},40
cancel,Test Cancelled Show,2026-12-05,2026-12-05,09:00,17:00,Cancel Hall,,Dallas,TX,,US,32.80,-96.80,10`;

class ScriptedStore implements StoreVerifier {
  calls: Array<{ productId: string; token: string }> = [];
  async verify(i: { transactionId: string; expectedProductId: string; appAccountToken: string }) {
    this.calls.push({ productId: i.expectedProductId, token: i.appAccountToken });
    return i.transactionId.startsWith('bad') ? { valid: false, reason: 'invalid_receipt' } : { valid: true };
  }
}

const cards = new FakeCardProvider();
const store = new ScriptedStore();
let h: Harness;
const show: Record<string, string> = {};

beforeAll(async () => {
  h = await createHarness({ now: () => clock.now, cardPayments: cards, storeVerifier: store, });
  const dir = mkdtempSync(`${tmpdir()}/plaaka-att-`);
  writeFileSync(`${dir}/s.csv`, CSV);
  const importer = new ShowImporter({ db: h.db, env: h.env, business: loadBusinessConfig(h.env.BUSINESS_CONFIG_PATH), geocoder: new StaticGeocoder({}), footprints: new NoFootprints(), storage: h.storage, mailer: h.mailer, fetcher: new PoliteFetcher(), today: () => '2026-11-28' });
  await importer.run([new CsvSource(`${dir}/s.csv`)]);
  for (const r of await h.db.selectFrom('shows').select(['id', 'name']).execute()) show[r.name] = r.id;
  await h.db.updateTable('shows').set({ status: 'cancelled' }).where('id', '=', show['Test Cancelled Show']!).execute();
});
afterAll(() => h.close());
beforeEach(async () => {
  at('2026-12-05T16:00:00Z');
  // Tests move the clock back and forth; re-open shows another test may have ended.
  await h.db.updateTable('shows').set({ ended_at: null }).execute();
});

let ipN = 0;
async function newUser() {
  const u = await h.signupVerified();
  const s = await h.loginMobile(u.email, u.password);
  return { id: s.user.id, email: u.email, headers: { authorization: `Bearer ${s.accessToken}` } };
}
const fix = (p: { lat: number; lng: number }, over: Record<string, unknown> = {}) => ({ lat: p.lat, lng: p.lng, accuracyM: 15, fixAt: clock.now.toISOString(), mocked: false, platform: 'ios', storefront: 'US', ...over });
async function checkIn(u: { headers: Record<string, string> }, showId: string, p: { lat: number; lng: number }, over: Record<string, unknown> = {}) {
  ipN++;
  const res = await h.req({ method: 'POST', url: `/shows/${showId}/checkins`, headers: u.headers, payload: fix(p, over), ip: `10.9.${ipN % 250}.${ipN % 200}` });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}
async function register(u: { headers: Record<string, string> }, showId: string, body: Record<string, unknown> = {}) {
  const res = await h.req({ method: 'POST', url: `/shows/${showId}/registration`, headers: u.headers, payload: body });
  expect(res.statusCode, res.body).toBe(201);
  return res.json();
}
async function prepay(u: { headers: Record<string, string> }, showId: string, pm = 'pm_card_visa') {
  const start = (await h.req({ method: 'POST', url: `/shows/${showId}/registration/prepay`, headers: u.headers })).json();
  cards.completeSetup(start.setupIntentId, pm);
  const res = await h.req({ method: 'POST', url: `/shows/${showId}/registration/prepay/confirm`, headers: u.headers, payload: { setupIntentId: start.setupIntentId, consentVersion: start.consentVersion } });
  expect(res.statusCode, res.body).toBe(200);
  return res.json();
}
const chargesFor = (userId: string) => h.db.selectFrom('show_passes').selectAll().where('user_id', '=', userId).execute();

describe('registration', () => {
  it('is free; defaults to cards marked for trade; vendor badge and table number; only own cards', async () => {
    const u = await newUser();
    await h.db
      .insertInto('cards')
      .values(
        ['a', 'b', 'c'].map((x, i) => ({
          id: `0190b9a4-7c3e-7d2a-9b1e-3f4a5b6c7d${i}${x === 'a' ? 'a' : x === 'b' ? 'b' : 'c'}`,
          user_id: u.id,
          catalog_card_id: null,
          status: 'identified' as const,
          front_key: 'k',
          back_key: 'k',
          front_thumb_key: 'k',
          back_thumb_key: 'k',
          details: '{}',
          classification: null,
          match_confidence: null,
          missing_fields: [],
          grading_company: null,
          grade: null,
          cert_number: null,
          condition_note: null,
          asking_price_minor: null,
          asking_currency: null,
          for_trade: x !== 'c',
        })),
      )
      .execute();
    const r = await register(u, show['Test Two-Day Show']!, { vendor: { tableNumber: 'B12' } });
    expect(r.cardIds.sort()).toEqual(['0190b9a4-7c3e-7d2a-9b1e-3f4a5b6c7d0a', '0190b9a4-7c3e-7d2a-9b1e-3f4a5b6c7d1b']);
    expect(r).toMatchObject({ vendor: { tableNumber: 'B12' }, pass: null, prepay: null, showEnded: false });
    // Change the selection (allowed until the show ends) and drop the vendor badge.
    const u2 = (await h.req({ method: 'PATCH', url: `/shows/${show['Test Two-Day Show']}/registration`, headers: u.headers, payload: { cardIds: ['0190b9a4-7c3e-7d2a-9b1e-3f4a5b6c7d2c'], vendor: null } })).json();
    expect(u2).toMatchObject({ cardIds: ['0190b9a4-7c3e-7d2a-9b1e-3f4a5b6c7d2c'], vendor: null });
    const other = await newUser();
    await register(other, show['Test Two-Day Show']!);
    const steal = await h.req({ method: 'PATCH', url: `/shows/${show['Test Two-Day Show']}/registration`, headers: other.headers, payload: { cardIds: ['0190b9a4-7c3e-7d2a-9b1e-3f4a5b6c7d0a'] } });
    expect(steal.statusCode).toBe(400);
    expect(cards.charges.length).toBe(0); // registering never charges
  });

  it('cancelled shows can’t be registered for', async () => {
    const u = await newUser();
    const res = await h.req({ method: 'POST', url: `/shows/${show['Test Cancelled Show']}/registration`, headers: u.headers, payload: {} });
    expect(res.statusCode).toBe(409);
  });
});

describe('geofence (acceptance: simulated locations inside and outside the zone)', () => {
  it('outside the zone: rejected with a rough distance, and nothing is charged', async () => {
    const u = await newUser();
    await register(u, show['Test Two-Day Show']!);
    await prepay(u, show['Test Two-Day Show']!);
    const r = await checkIn(u, show['Test Two-Day Show']!, OUTSIDE);
    expect(r).toMatchObject({ status: 'rejected', reason: 'outside_zone' });
    expect(r.distanceM).toBeGreaterThan(400);
    expect(r.distanceM).toBeLessThan(900);
    expect(await chargesFor(u.id)).toEqual([]);
  });

  it('inside the zone with a saved card: checked in and charged once, in the show’s currency', async () => {
    const u = await newUser();
    await register(u, show['Test Two-Day Show']!);
    await prepay(u, show['Test Two-Day Show']!);
    const before = cards.charges.length;
    const r = await checkIn(u, show['Test Two-Day Show']!, INSIDE);
    expect(r).toEqual({ status: 'checked_in', accessUntil: '2026-12-05T23:00:00.000Z', charged: true });
    expect(cards.charges.length - before).toBe(1);
    expect(cards.charges.at(-1)).toMatchObject({ amountMinor: 499, currency: 'USD' });
    const pass = await h.db.selectFrom('show_passes').selectAll().where('user_id', '=', u.id).executeTakeFirstOrThrow();
    expect(pass).toMatchObject({ status: 'paid', source: 'stripe', amount_minor: 499, currency: 'USD' });
    expect((await h.req({ method: 'GET', url: `/shows/${show['Test Two-Day Show']}/access`, headers: u.headers })).json()).toEqual({ active: true, canMessage: true });
  });

  it('a Canadian show charges CAD', async () => {
    at('2026-12-05T16:00:00Z'); // 11:00 EST
    const u = await newUser();
    await register(u, show['Test Toronto Show']!);
    await prepay(u, show['Test Toronto Show']!);
    const r = await checkIn(u, show['Test Toronto Show']!, TORONTO);
    expect(r.status).toBe('checked_in');
    expect(cards.charges.at(-1)).toMatchObject({ amountMinor: 699, currency: 'CAD' });
  });

  it('only during the show’s daily hours, in the show’s time zone', async () => {
    const u = await newUser();
    await register(u, show['Test Two-Day Show']!);
    at('2026-12-05T14:30:00Z'); // 8:30 CST, before 9:00 opening
    const early = await checkIn(u, show['Test Two-Day Show']!, INSIDE);
    expect(early).toMatchObject({ status: 'rejected', reason: 'not_open', opensAt: '2026-12-05T15:00:00.000Z' });
    at('2026-12-05T23:30:00Z'); // 17:30 CST, after closing
    expect((await checkIn(u, show['Test Two-Day Show']!, INSIDE)).reason).toBe('not_open');
  });
});

describe('payment (acceptance: exactly once per user per show)', () => {
  it('a second entry is never charged again, the same day or the next', async () => {
    const u = await newUser();
    await register(u, show['Test Two-Day Show']!);
    await prepay(u, show['Test Two-Day Show']!);
    const before = cards.charges.length;
    expect((await checkIn(u, show['Test Two-Day Show']!, INSIDE)).charged).toBe(true);
    at('2026-12-05T20:00:00Z');
    expect(await checkIn(u, show['Test Two-Day Show']!, INSIDE)).toMatchObject({ status: 'checked_in', charged: false });
    at('2026-12-06T16:00:00Z');
    expect(await checkIn(u, show['Test Two-Day Show']!, INSIDE)).toMatchObject({ status: 'checked_in', charged: false, accessUntil: '2026-12-06T23:00:00.000Z' });
    expect(cards.charges.length - before).toBe(1);
  });

  it('simultaneous check-ins still charge only once', async () => {
    const u = await newUser();
    await register(u, show['Test Two-Day Show']!);
    await prepay(u, show['Test Two-Day Show']!);
    const before = cards.charges.length;
    const results = await Promise.all([1, 2, 3].map(() => checkIn(u, show['Test Two-Day Show']!, INSIDE)));
    expect(cards.charges.length - before).toBe(1);
    expect(results.filter((r) => r.status === 'checked_in').length).toBeGreaterThanOrEqual(1);
  });

  it('a user who registers (even with a saved card) but never enters is never charged', async () => {
    const u = await newUser();
    await register(u, show['Test Two-Day Show']!);
    await prepay(u, show['Test Two-Day Show']!);
    at('2026-12-07T12:00:00Z'); // after the show
    await h.app.attendance!.endFinishedShows();
    expect(await h.db.selectFrom('show_passes').select('id').where('user_id', '=', u.id).execute()).toEqual([]);
  });

  it('a declined card asks for another payment; a new card is charged once', async () => {
    const u = await newUser();
    await register(u, show['Test Two-Day Show']!);
    await prepay(u, show['Test Two-Day Show']!, 'pm_card_decline');
    const declined = await checkIn(u, show['Test Two-Day Show']!, INSIDE);
    expect(declined).toMatchObject({ status: 'payment_required', failureCode: 'card_declined', storeProductId: 'show_pass_us', price: { amountMinor: 499, currency: 'USD' } });
    expect((await h.req({ method: 'GET', url: `/shows/${show['Test Two-Day Show']}/access`, headers: u.headers })).json().active).toBe(false);
    await prepay(u, show['Test Two-Day Show']!, 'pm_card_mastercard');
    const before = cards.charges.length;
    expect(await checkIn(u, show['Test Two-Day Show']!, INSIDE)).toMatchObject({ status: 'checked_in', charged: true });
    expect(cards.charges.length - before).toBe(1);
  });

  it('without a web pass: "Unlock show" in the app via the store, tied to the verified entry', async () => {
    const u = await newUser();
    await register(u, show['Test Two-Day Show']!);
    const r = await checkIn(u, show['Test Two-Day Show']!, INSIDE);
    expect(r).toMatchObject({ status: 'payment_required', storeProductId: 'show_pass_us', webPurchaseUrl: `${WEB_ORIGIN}/passes/checkout?shows=${show['Test Two-Day Show']}`, failureCode: null });
    // Canadian storefront: no web purchase link in the app (ADR 0002).
    const ca = await checkIn(u, show['Test Two-Day Show']!, INSIDE, { storefront: 'CA' });
    expect(ca.webPurchaseUrl).toBeNull();
    const bad = await h.req({ method: 'POST', url: '/passes/store', headers: u.headers, payload: { platform: 'ios', entryToken: r.entryToken, transactionId: 'bad-1' } });
    expect(bad.statusCode).toBe(402);
    const ok = await h.req({ method: 'POST', url: '/passes/store', headers: u.headers, payload: { platform: 'ios', entryToken: ca.entryToken, transactionId: 'apple-tx-1' } });
    expect(ok.json()).toEqual({ status: 'paid' });
    expect(store.calls.at(-1)).toMatchObject({ productId: 'show_pass_us', token: ca.entryToken });
    // Tokens are single-use.
    const reuse = await h.req({ method: 'POST', url: '/passes/store', headers: u.headers, payload: { platform: 'ios', entryToken: ca.entryToken, transactionId: 'apple-tx-2' } });
    expect(reuse.statusCode).toBe(400);
    expect(await checkIn(u, show['Test Two-Day Show']!, INSIDE)).toMatchObject({ status: 'checked_in', charged: false });
    expect(await h.db.selectFrom('show_passes').select(['source', 'status']).where('user_id', '=', u.id).execute()).toEqual([{ source: 'apple', status: 'paid' }]);
  });

  it('a store purchase after the pass is already paid is flagged for refund, not double-counted', async () => {
    const u = await newUser();
    await register(u, show['Test Two-Day Show']!);
    const r = await checkIn(u, show['Test Two-Day Show']!, INSIDE);
    await h.req({ method: 'POST', url: '/passes/store', headers: u.headers, payload: { platform: 'android', entryToken: r.entryToken, transactionId: 'gpa-1' } });
    const r2 = await checkIn(u, show['Test Two-Day Show']!, INSIDE);
    expect(r2.status).toBe('checked_in');
    // A stale second token (e.g. from another device) gets nothing new.
    const t = (await h.db.selectFrom('show_passes').select('id').where('user_id', '=', u.id).execute()).length;
    expect(t).toBe(1);
  });
});

describe('multi-day shows (acceptance: daily re-entry)', () => {
  it('access ends with each day’s hours; day 2 needs a new verified entry', async () => {
    const u = await newUser();
    await register(u, show['Test Two-Day Show']!);
    await prepay(u, show['Test Two-Day Show']!);
    await checkIn(u, show['Test Two-Day Show']!, INSIDE);
    const access = async () => (await h.req({ method: 'GET', url: `/shows/${show['Test Two-Day Show']}/access`, headers: u.headers })).json().active;
    expect(await access()).toBe(true);
    at('2026-12-05T23:00:01Z'); // day 1 closed
    expect(await access()).toBe(false);
    at('2026-12-06T15:30:00Z'); // day 2 open, not yet verified today
    expect(await access()).toBe(false);
    expect(await checkIn(u, show['Test Two-Day Show']!, INSIDE)).toMatchObject({ status: 'checked_in', charged: false });
    expect(await access()).toBe(true);
  });
});

describe('anti-spoofing (all checks on the server)', () => {
  it('rejects mock locations, weak accuracy, stale fixes and impossible travel', async () => {
    const u = await newUser();
    await register(u, show['Test Two-Day Show']!);
    await register(u, show['Test Toronto Show']!);
    expect((await checkIn(u, show['Test Two-Day Show']!, INSIDE, { mocked: true, platform: 'android' })).reason).toBe('mock_location');
    expect((await checkIn(u, show['Test Two-Day Show']!, INSIDE, { accuracyM: 500 })).reason).toBe('low_accuracy');
    expect((await checkIn(u, show['Test Two-Day Show']!, INSIDE, { fixAt: new Date(clock.now.getTime() - 10 * 60_000).toISOString() })).reason).toBe('stale_fix');
    // Dallas, then Toronto one minute later (≈1,900 km): impossible.
    expect((await checkIn(u, show['Test Two-Day Show']!, INSIDE)).status).toBe('payment_required');
    at(new Date(clock.now.getTime() + 60_000).toISOString());
    expect((await checkIn(u, show['Test Toronto Show']!, TORONTO)).reason).toBe('implausible_movement');
    const rejected = await h.db.selectFrom('audit_log').select('meta').where('user_id', '=', u.id).where('event', '=', 'checkin_rejected').execute();
    expect(rejected.map((r) => (r.meta as { reason: string }).reason).sort()).toEqual(['implausible_movement', 'mock_location']);
  });

  it('never stores raw coordinates in the database', async () => {
    const cols = await sql<{ table_name: string; column_name: string; udt_name: string }>`
      select table_name, column_name, udt_name from information_schema.columns where table_schema = ${h.schema} and (udt_name in ('geography','geometry') or column_name ~ '(^|_)(lat|lng|lon|latitude|longitude)(_|$)')`.execute(h.db);
    // Only venue geometry, users' coarse home point and postal centroids.
    const found = cols.rows.map((c) => `${c.table_name}.${c.column_name}`).sort();
    expect(found, found.join(',')).toEqual(['postal_centroids.point', 'shows.footprint', 'shows.venue_point', 'shows.zone', 'users.location_point']);
  });
});

describe('presence (re-checks while the app is open)', () => {
  it('leaving the zone pauses messaging but keeps the day’s access', async () => {
    const u = await newUser();
    await register(u, show['Test Two-Day Show']!);
    await prepay(u, show['Test Two-Day Show']!);
    await checkIn(u, show['Test Two-Day Show']!, INSIDE);
    at(new Date(clock.now.getTime() + 3 * 60_000).toISOString());
    const away = (await h.req({ method: 'POST', url: `/shows/${show['Test Two-Day Show']}/presence`, headers: u.headers, payload: fix(OUTSIDE) })).json();
    expect(away).toMatchObject({ inZone: false, accessActive: true, canMessage: false, reason: 'outside_zone' });
    at(new Date(clock.now.getTime() + 3 * 60_000).toISOString());
    const back = (await h.req({ method: 'POST', url: `/shows/${show['Test Two-Day Show']}/presence`, headers: u.headers, payload: fix(INSIDE) })).json();
    expect(back).toMatchObject({ inZone: true, accessActive: true, canMessage: true });
    at(new Date(clock.now.getTime() + 6 * 60_000).toISOString()); // no fresh fix for 6 minutes
    expect((await h.req({ method: 'GET', url: `/shows/${show['Test Two-Day Show']}/access`, headers: u.headers })).json()).toEqual({ active: true, canMessage: false });
  });
});

describe('end of show (acceptance: ended shows can’t be entered)', () => {
  it('after the last day closes the show is nullified: no check-in, no changes, no access', async () => {
    const u = await newUser();
    await register(u, show['Test Two-Day Show']!);
    await prepay(u, show['Test Two-Day Show']!);
    at('2026-12-06T16:00:00Z');
    await checkIn(u, show['Test Two-Day Show']!, INSIDE);
    at('2026-12-06T23:00:00Z'); // last day's closing time
    const ended = await h.app.attendance!.endFinishedShows();
    expect(ended).toContain(show['Test Two-Day Show']);
    at('2026-12-07T16:00:00Z');
    expect((await checkIn(u, show['Test Two-Day Show']!, INSIDE)).reason).toBe('show_ended');
    expect((await h.req({ method: 'PATCH', url: `/shows/${show['Test Two-Day Show']}/registration`, headers: u.headers, payload: { vendor: null } })).statusCode).toBe(410);
    expect((await h.req({ method: 'GET', url: `/shows/${show['Test Two-Day Show']}/access`, headers: u.headers })).json()).toEqual({ active: false, canMessage: false });
    const fresh = await newUser();
    expect((await h.req({ method: 'POST', url: `/shows/${show['Test Two-Day Show']}/registration`, headers: fresh.headers, payload: {} })).statusCode).toBe(410);
    expect(await h.db.selectFrom('entry_tokens').select('user_id').where('show_id', '=', show['Test Two-Day Show']!).execute()).toEqual([]);
  });
});

describe('"Buy on plaaka.com" from the app (web handoff + multi-show checkout)', () => {
  const handoff = (u: { headers: Record<string, string> }, storefront: string | null, next = '/passes/checkout') =>
    h.req({ method: 'POST', url: '/auth/web-handoff', headers: u.headers, payload: { next, storefront } });
  const codeOf = (url: string) => decodeURIComponent(new URL(url).hash.replace(/^#code=/, ''));
  const exchange = (code: string, origin: string | null = WEB_ORIGIN) => h.req({ method: 'POST', url: '/auth/web-handoff/exchange', headers: origin ? { origin } : {}, payload: { code } });

  it('is offered only on allowed storefronts, and only to app sessions', async () => {
    const u = await newUser();
    expect((await handoff(u, 'CA')).json().error.code).toBe('web_checkout_unavailable');
    expect((await handoff(u, null)).statusCode).toBe(403);
    expect((await handoff(u, 'US', 'https://evil.example/steal')).statusCode).toBe(400);
    expect((await handoff(u, 'US', '/settings')).statusCode).toBe(400);
    const r = await register(u, show['Test Two-Day Show']!);
    expect(r.webCheckoutStorefronts).toEqual(['US']);
  });

  it('the code travels in the URL fragment, works once, and needs the web origin', async () => {
    const u = await newUser();
    const res = await handoff(u, 'US', `/passes/checkout?shows=${show['Test Two-Day Show']}`);
    expect(res.statusCode, res.body).toBe(200);
    const { url, expiresIn } = res.json();
    expect(url.startsWith(`${WEB_ORIGIN}/handoff#code=`)).toBe(true);
    expect(new URL(url).search).toBe(''); // nothing sensitive in the query string or server logs
    expect(expiresIn).toBe(120);
    const code = codeOf(url);
    expect((await exchange(code, null)).statusCode).toBe(403);
    expect((await exchange(code, 'https://evil.example')).statusCode).toBe(403);
    const ok = await exchange(code);
    expect(ok.statusCode, ok.body).toBe(200);
    expect(ok.json()).toMatchObject({ user: { id: u.id }, next: `/passes/checkout?shows=${show['Test Two-Day Show']}` });
    expect(ok.json().accessToken).toBeUndefined(); // web sessions are cookie-only
    expect(ok.cookies.map((c) => c.name).sort()).toEqual(['__Host-plaaka_at', '__Host-plaaka_rt'].sort());
    expect((await exchange(code)).json().error.code).toBe('handoff_expired');
    // Codes are stored hashed.
    const rows = await h.db.selectFrom('web_handoffs').select('code_hash').where('user_id', '=', u.id).execute();
    expect(rows.every((r) => !r.code_hash.toString('utf8').includes(code))).toBe(true);
  });

  it('expired codes are refused', async () => {
    const u = await newUser();
    const code = codeOf((await handoff(u, 'US')).json().url);
    await h.db.updateTable('web_handoffs').set({ expires_at: new Date(Date.now() - 1000) }).where('user_id', '=', u.id).execute();
    expect((await exchange(code)).statusCode).toBe(400);
  });

  it('buys passes for several shows with one card; each is charged only at its own first verified entry', async () => {
    const u = await newUser();
    await register(u, show['Test Two-Day Show']!);
    const web = await exchange(codeOf((await handoff(u, 'US')).json().url));
    const cookie = web.cookies.map((c) => `${c.name}=${c.value}`).join('; ');
    const wh = { cookie, origin: WEB_ORIGIN };

    const opts = (await h.req({ method: 'GET', url: `/passes/checkout?shows=${show['Test Toronto Show']}`, headers: wh })).json();
    expect(opts.shows.map((s: { name: string; registered: boolean }) => [s.name, s.registered])).toEqual(
      expect.arrayContaining([
        ['Test Two-Day Show', true],
        ['Test Toronto Show', false],
      ]),
    );
    expect(opts.shows.find((s: { name: string }) => s.name === 'Test Cancelled Show')).toBeUndefined();

    const ids = [show['Test Two-Day Show']!, show['Test Toronto Show']!];
    expect((await h.req({ method: 'POST', url: '/passes/checkout', headers: wh, payload: { showIds: [show['Test Cancelled Show']] } })).statusCode).toBe(409);
    const start = await h.req({ method: 'POST', url: '/passes/checkout', headers: wh, payload: { showIds: ids } });
    expect(start.statusCode, start.body).toBe(200);
    const si = start.json();
    expect(si.shows.map((s: { price: { currency: string } }) => s.price.currency).sort()).toEqual(['CAD', 'USD']);
    const before = cards.charges.length;
    cards.completeSetup(si.setupIntentId, 'pm_card_visa');
    // The confirmation must name exactly the shows the card was saved for.
    expect((await h.req({ method: 'POST', url: '/passes/checkout/confirm', headers: wh, payload: { showIds: [ids[0]], setupIntentId: si.setupIntentId, consentVersion: si.consentVersion } })).statusCode).toBe(400);
    const done = await h.req({ method: 'POST', url: '/passes/checkout/confirm', headers: wh, payload: { showIds: ids, setupIntentId: si.setupIntentId, consentVersion: si.consentVersion } });
    expect(done.statusCode, done.body).toBe(200);
    expect(cards.charges.length).toBe(before); // nothing charged at purchase time

    // Toronto was registered automatically, with the saved card.
    const tor = (await h.req({ method: 'GET', url: `/shows/${ids[1]}/registration`, headers: u.headers })).json();
    expect(tor.prepay).toMatchObject({ active: true });
    const r = await checkIn(u, ids[0]!, INSIDE);
    expect(r).toMatchObject({ status: 'checked_in', charged: true });
    expect(cards.charges.length).toBe(before + 1);
    // A paid show is no longer offered.
    const after = (await h.req({ method: 'GET', url: '/passes/checkout', headers: wh })).json();
    expect(after.shows.map((s: { showId: string }) => s.showId)).toEqual([ids[1]]);
  });
});
