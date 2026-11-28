import { sql } from 'kysely';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadBusinessConfig } from './config.js';
import { NoFootprints, StaticGeocoder } from './modules/geo/providers.js';
import { PoliteFetcher } from './modules/shows/import/fetcher.js';
import { ShowImporter } from './modules/shows/import/importer.js';
import { CsvSource } from './modules/shows/import/sources.js';
import { createHarness, type Harness } from './test/harness.js';

const TODAY = '2026-11-28';
let h: Harness;
const ids: Record<string, string> = {};

beforeAll(async () => {
  h = await createHarness({ today: () => TODAY, env: { SUPPORT_INBOX_EMAIL: 'support@plaaka.test' } });
  // The fictional DEMO dataset (config/shows/demo.csv): 10 shows across the USA and Canada.
  const importer = new ShowImporter({
    db: h.db,
    env: h.env,
    business: loadBusinessConfig(h.env.BUSINESS_CONFIG_PATH),
    geocoder: new StaticGeocoder({}),
    footprints: new NoFootprints(),
    storage: h.storage,
    mailer: h.mailer,
    fetcher: new PoliteFetcher(),
    today: () => TODAY,
  });
  const stats = await importer.run([new CsvSource(new URL('../../../config/shows/demo.csv', import.meta.url).pathname, 'demo')]);
  expect(stats.created).toBe(10);
  for (const r of await h.db.selectFrom('shows').select(['id', 'name']).execute()) ids[r.name] = r.id;
  // ZIP centroid for a user who only typed a postal code.
  await sql`insert into postal_centroids (country, code, place, region, point) values ('US', '75201', 'Dallas', 'TX', ST_SetSRID(ST_MakePoint(-96.7970, 32.7904), 4326)::geography)`.execute(h.db);
});
afterAll(() => h.close());

const week = async (qs: string, headers: Record<string, string> = {}) => (await h.req({ method: 'GET', url: `/shows?${qs}`, headers })).json();

describe('weekly calendar', () => {
  it('without a location: major shows across the USA and Canada, by date (acceptance)', async () => {
    const r = await week('weekStart=2026-12-13');
    expect(r).toMatchObject({ mode: 'major', weekStart: '2026-12-13', weekEnd: '2026-12-19', radius: null });
    expect(r.shows.map((s: { name: string }) => s.name)).toEqual(['DEMO Toronto Card & Memorabilia Expo', 'DEMO Rosemont Sports Spectacular']);
    // The one-day Mississauga show that week is not major, so it is not shown without a location.
    expect(r.shows.every((s: { isMajor: boolean; distance: null }) => s.isMajor && s.distance === null)).toBe(true);
  });

  it('with a location: shows within 100 mi by default, nearest first', async () => {
    const r = await week('weekStart=2026-12-06&lat=32.78&lng=-96.80');
    expect(r).toMatchObject({ mode: 'nearby', radius: { value: 100, unit: 'mi' } });
    expect(r.shows.map((s: { name: string }) => s.name)).toEqual(['DEMO Lone Star Card Expo', 'DEMO Fort Worth Sunday Card Show']);
    expect(r.shows[0].distance.mi).toBeLessThan(2);
    expect(r.shows[1].distance.mi).toBeGreaterThan(25);
    expect(r.shows[1].distance.km).toBeCloseTo(r.shows[1].distance.mi * 1.609, 0);
  });

  it('the radius is adjustable, in miles or kilometres', async () => {
    const narrow = await week('weekStart=2026-12-06&lat=32.78&lng=-96.80&radius=10');
    expect(narrow.shows.map((s: { name: string }) => s.name)).toEqual(['DEMO Lone Star Card Expo']);
    const km = await week('weekStart=2026-12-06&lat=32.78&lng=-96.80&radius=160&unit=km');
    expect(km.radius).toEqual({ value: 160, unit: 'km' });
    expect(km.shows).toHaveLength(2);
  });

  it('a signed-in user’s saved location (even just a ZIP) is used automatically', async () => {
    const u = await h.signupVerified({ location: { postalCode: '75201' } });
    const s = await h.loginMobile(u.email, u.password);
    const r = await week('weekStart=2026-12-06', { authorization: `Bearer ${s.accessToken}` });
    expect(r.mode).toBe('nearby');
    expect(r.shows[0].name).toBe('DEMO Lone Star Card Expo');
  });

  it('multi-day shows that span two weeks appear in both', async () => {
    const a = await week('weekStart=2026-12-13&lat=32.78&lng=-96.80&radius=500');
    expect(a.shows).toEqual([]);
    const toronto = await week('weekStart=2026-12-13&lat=43.65&lng=-79.38');
    expect(toronto.shows.map((s: { name: string }) => s.name)).toContain('DEMO Toronto Card & Memorabilia Expo');
    expect(toronto.shows.find((s: { name: string }) => s.name.includes('Toronto')).days).toHaveLength(3);
  });

  it('defaults to the current week', async () => {
    expect((await week('')).weekStart).toBe('2026-11-22');
  });
});

describe('show detail', () => {
  it('has hours, venue, price by the show’s country, and attendee count', async () => {
    const us = (await h.req({ method: 'GET', url: `/shows/${ids['DEMO Lone Star Card Expo']}` })).json();
    expect(us).toMatchObject({
      name: 'DEMO Lone Star Card Expo',
      timezone: 'America/Chicago',
      price: { amountMinor: 499, currency: 'USD' },
      addressLine: '650 S Griffin St',
      registered: false,
      attendeeCount: 0,
    });
    expect(us.days[0]).toEqual({ date: '2026-12-05', opens: '09:00', closes: '17:00' });
    const ca = (await h.req({ method: 'GET', url: `/shows/${ids['DEMO Toronto Card & Memorabilia Expo']}` })).json();
    expect(ca).toMatchObject({ price: { amountMinor: 699, currency: 'CAD' }, timezone: 'America/Toronto', country: 'CA' });
  });

  it('counts registered attendees and tells a signed-in user they are registered', async () => {
    const u = await h.signupVerified();
    const s = await h.loginMobile(u.email, u.password);
    await h.db.insertInto('show_registrations').values({ id: '0190b9a4-7c3e-7d2a-9b1e-3f4a5b6c7d81', user_id: s.user.id, show_id: ids['DEMO Edison Super Show']! }).execute();
    const r = (await h.req({ method: 'GET', url: `/shows/${ids['DEMO Edison Super Show']}`, headers: { authorization: `Bearer ${s.accessToken}` } })).json();
    expect(r).toMatchObject({ attendeeCount: 1, registered: true });
  });

  it('serves a logo (placeholder when the source had none)', async () => {
    const res = await h.req({ method: 'GET', url: `/shows/${ids['DEMO Atlanta Card Show']}/logo` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toBe('image/png');
    expect((await sharp(res.rawPayload).metadata()).width).toBe(256);
  });

  it('hidden and canary shows never appear', async () => {
    await h.db.updateTable('shows').set({ hidden: true }).where('id', '=', ids['DEMO Atlanta Card Show']!).execute();
    await h.db.updateTable('shows').set({ is_canary: true }).where('id', '=', ids['DEMO Montreal Salon des Cartes']!).execute();
    expect((await h.req({ method: 'GET', url: `/shows/${ids['DEMO Atlanta Card Show']}` })).statusCode).toBe(404);
    expect((await h.req({ method: 'GET', url: `/shows/${ids['DEMO Montreal Salon des Cartes']}/logo` })).statusCode).toBe(404);
    for (const w of ['2027-01-03', '2027-01-10', '2027-01-17']) {
      const names = (await week(`weekStart=${w}`)).shows.map((s: { name: string }) => s.name);
      expect(names).not.toContain('DEMO Montreal Salon des Cartes');
    }
  });
});

describe('correction or removal requests', () => {
  it('stores the request and emails the support inbox', async () => {
    const res = await h.req({ method: 'POST', url: `/shows/${ids['DEMO Phoenix Desert Card Show']}/corrections`, payload: { kind: 'correction', message: 'The show starts at 8 AM, not 9 AM.', email: 'organizer@example.com' } });
    expect(res.statusCode).toBe(202);
    const row = await h.db.selectFrom('show_correction_requests').selectAll().executeTakeFirstOrThrow();
    expect(row).toMatchObject({ kind: 'correction', contact_email: 'organizer@example.com', status: 'open' });
    expect(h.mailer.lastTo('support@plaaka.test')?.subject).toBe('[Show correction] DEMO Phoenix Desert Card Show');
  });
  it('validates the message', async () => {
    const res = await h.req({ method: 'POST', url: `/shows/${ids['DEMO Phoenix Desert Card Show']}/corrections`, payload: { kind: 'removal', message: 'no' } });
    expect(res.statusCode).toBe(400);
  });
});
