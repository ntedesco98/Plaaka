import sharp from 'sharp';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadBusinessConfig, loadEnv } from '../../../config.js';
import { createHarness, type Harness } from '../../../test/harness.js';
import { pickFootprint, StaticGeocoder, type FootprintProvider } from '../../geo/providers.js';
import { parseRobots, PoliteFetcher, type FetchLike } from './fetcher.js';
import { ShowImporter } from './importer.js';
import { CsvSource, IcsFeedSource, JsonLdEventSource, parseIcs, parseJsonLdEvents, parseLocationLine } from './sources.js';
import type { ShowSource } from './types.js';

const business = loadBusinessConfig(loadEnv({}).BUSINESS_CONFIG_PATH);
const TODAY = '2026-11-28';

// The same real-world-style show, described differently by three sources.
const ICS = `BEGIN:VCALENDAR
VERSION:2.0
PRODID:-//Lone Star Shows//EN
BEGIN:VTIMEZONE
TZID:America/Chicago
BEGIN:STANDARD
DTSTART:20261101T020000
TZOFFSETFROM:-0500
TZOFFSETTO:-0600
RRULE:FREQ=YEARLY;BYMONTH=11;BYDAY=1SU
END:STANDARD
END:VTIMEZONE
BEGIN:VEVENT
UID:lonestar-2026-12@lonestarshows.example
SUMMARY:Lone Star Card Expo
DTSTART;TZID=America/Chicago:20261205T090000
DTEND;TZID=America/Chicago:20261207T170000
LOCATION:Dallas Market Hall, 2200 N Stemmons Fwy, Dallas, TX 75207
URL:https://lonestarshows.example/december
END:VEVENT
BEGIN:VEVENT
UID:cancelled-1@lonestarshows.example
SUMMARY:Waco Mini Show
STATUS:CANCELLED
DTSTART;TZID=America/Chicago:20261212T100000
DTEND;TZID=America/Chicago:20261212T140000
LOCATION:Extraco Events Center, 4601 Bosque Blvd, Waco, TX 76710
END:VEVENT
END:VCALENDAR`;

const JSONLD_PAGE = `<!doctype html><html><head><title>Shows</title>
<script type="application/ld+json">{"@context":"https://schema.org","@graph":[
 {"@type":"Event","@id":"https://cardshowhub.example/e/991","name":"The Lone Star Card Expo – December",
  "startDate":"2026-12-05","endDate":"2026-12-07","eventStatus":"https://schema.org/EventScheduled",
  "image":"https://cardshowhub.example/logos/lonestar.png","url":"https://cardshowhub.example/e/991",
  "location":{"@type":"Place","name":"Dallas Market Hall",
    "address":{"@type":"PostalAddress","streetAddress":"2200 Stemmons Freeway","addressLocality":"Dallas","addressRegion":"Texas","postalCode":"75207","addressCountry":"US"},
    "geo":{"@type":"GeoCoordinates","latitude":32.8000,"longitude":-96.8213}}},
 {"@type":"Event","name":"Calgary Stampede City Card Show","startDate":"2026-12-13T10:00:00-07:00","endDate":"2026-12-13T16:00:00-07:00",
  "location":{"@type":"Place","name":"BMO Centre","address":{"@type":"PostalAddress","addressLocality":"Calgary","addressRegion":"AB","addressCountry":"CA"},
  "geo":{"@type":"GeoCoordinates","latitude":51.0375,"longitude":-114.0519}}},
 {"@type":"Event","name":"London Card Fair","startDate":"2026-12-13","location":{"@type":"Place","name":"Olympia","address":{"addressLocality":"London","addressRegion":"England","addressCountry":"GB"}}}
]}</script></head><body></body></html>`;

const CSV = `source_key,name,start_date,end_date,opens,closes,venue_name,address,city,region,postal_code,country,lat,lng,vendor_count,website
ls-dec,Lone Star Card Expo (Dec),2026-12-05,2026-12-07,,,Dallas Market Hall,2200 N Stemmons Fwy,Dallas,TX,75207,US,,,240,https://lonestarshows.example
fw-1,Fort Worth Sunday Card Show,2026-12-06,2026-12-06,10:00,15:00,Will Rogers Memorial Center,3401 W Lancaster Ave,Fort Worth,TX,76107,US,,,40,
past-1,Old Show,2025-01-01,2025-01-02,,,Somewhere,,Austin,TX,,US,30.27,-97.74,,`;

const geocoder = new StaticGeocoder({
  'dallas market hall|dallas': { lat: 32.8001, lng: -96.8211 },
  'will rogers memorial center|fort worth': { lat: 32.7468, lng: -97.3707 },
  'extraco events center|waco': { lat: 31.5493, lng: -97.1867 },
});

// A building polygon around the Dallas venue, in Overpass's JSON shape.
const square = (lat: number, lng: number, d: number) => [
  { lat: lat - d, lon: lng - d },
  { lat: lat - d, lon: lng + d },
  { lat: lat + d, lon: lng + d },
  { lat: lat + d, lon: lng - d },
  { lat: lat - d, lon: lng - d },
];
const footprints: FootprintProvider = {
  async footprintAt(p) {
    if (Math.abs(p.lat - 32.8) > 0.01) return null;
    return pickFootprint([{ type: 'way', tags: { building: 'yes', name: 'Dallas Market Hall' }, geometry: square(32.8, -96.821, 0.0015) }], p);
  },
};

/** Serves the fixtures; robots.txt allows everything except /private. */
const fakeWeb: FetchLike = async (url) => {
  const u = new URL(url);
  if (u.pathname === '/robots.txt') return new Response('User-agent: *\nDisallow: /private\n', { headers: { 'content-type': 'text/plain' } });
  if (u.host === 'lonestarshows.example') return new Response(ICS, { headers: { 'content-type': 'text/calendar' } });
  if (u.pathname === '/logos/lonestar.png') {
    return new Response(await sharp({ create: { width: 400, height: 200, channels: 4, background: '#c0392b' } }).png().toBuffer(), { headers: { 'content-type': 'image/png' } });
  }
  if (u.pathname.startsWith('/private')) throw new Error('fetched a disallowed path');
  return new Response(JSONLD_PAGE, { headers: { 'content-type': 'text/html' } });
};

let h: Harness;
let importer: ShowImporter;
let sources: ShowSource[];
let csvPath: string;

beforeAll(async () => {
  h = await createHarness();
  const { mkdtempSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  csvPath = `${mkdtempSync(`${tmpdir()}/plaaka-csv-`)}/curated.csv`;
  writeFileSync(csvPath, CSV);
  const fetcher = new PoliteFetcher(fakeWeb, 0);
  importer = new ShowImporter({ db: h.db, env: { PUBLIC_WEB_ORIGIN: 'https://plaaka.test' }, business, geocoder, footprints, storage: h.storage, mailer: h.mailer, fetcher, today: () => TODAY });
  sources = [new IcsFeedSource('https://lonestarshows.example/cal.ics', fetcher), new JsonLdEventSource('https://cardshowhub.example/shows', fetcher), new CsvSource(csvPath)];
});
afterAll(() => h.close());

describe('parsers', () => {
  it('iCal: local dates and hours in the event time zone; cancellations', () => {
    const [lone, waco] = parseIcs(ICS, 'ics');
    expect(lone).toMatchObject({ name: 'Lone Star Card Expo', venueName: 'Dallas Market Hall', city: 'Dallas', region: 'TX', postalCode: '75207', timezone: 'America/Chicago' });
    expect(lone!.days).toEqual([
      { date: '2026-12-05', opens: '09:00', closes: '17:00' },
      { date: '2026-12-06', opens: '09:00', closes: '17:00' },
      { date: '2026-12-07', opens: '09:00', closes: '17:00' },
    ]);
    expect(waco!.status).toBe('cancelled');
  });

  it('JSON-LD: Event graph with place, geo, image; non-North-American events are kept for the importer to drop', () => {
    const ev = parseJsonLdEvents(JSONLD_PAGE, 'jsonld', 'https://cardshowhub.example/shows');
    expect(ev).toHaveLength(3);
    expect(ev[0]).toMatchObject({ venueName: 'Dallas Market Hall', region: 'Texas', lat: 32.8, logoUrl: 'https://cardshowhub.example/logos/lonestar.png' });
    expect(ev[1]!.days).toEqual([{ date: '2026-12-13', opens: '10:00', closes: '16:00' }]);
  });

  it('location lines', () => {
    expect(parseLocationLine('Hall, 1 Main St, Toronto, ON M5V 3L9')).toMatchObject({ venueName: 'Hall', address: '1 Main St', city: 'Toronto', region: 'ON', postalCode: 'M5V 3L9' });
    expect(parseLocationLine('Hall, Phoenix, AZ')).toMatchObject({ venueName: 'Hall', city: 'Phoenix', region: 'AZ', address: null });
  });
});

describe('robots.txt', () => {
  it('longest match wins; Allow wins ties; agent-specific groups; crawl-delay', () => {
    const r = parseRobots('User-agent: *\nDisallow: /\n\nUser-agent: PlaakaShowImporter\nDisallow: /admin\nAllow: /admin/public\nCrawl-delay: 5\n');
    expect(r.allowed('/shows')).toBe(true);
    expect(r.allowed('/admin/x')).toBe(false);
    expect(r.allowed('/admin/public/1')).toBe(true);
    expect(r.crawlDelayMs).toBe(5000);
    expect(parseRobots('User-agent: *\nDisallow: /\nUser-agent: Googlebot\nDisallow:\n').allowed('/')).toBe(false);
  });

  it('the fetcher refuses disallowed paths and sites that answer robots.txt with a bot challenge', async () => {
    const f = new PoliteFetcher(fakeWeb, 0);
    await expect(f.get('https://cardshowhub.example/private/list')).rejects.toThrow(/robots\.txt disallows/);
    const challenge = new PoliteFetcher(async () => new Response('<html>Just a moment…</html>', { status: 403, headers: { 'content-type': 'text/html' } }), 0);
    await expect(challenge.get('https://blocked.example/shows')).rejects.toThrow(/disallows/);
    await expect(f.get('http://insecure.example/x')).rejects.toThrow(/HTTPS/);
  });
});

describe('import pipeline (acceptance: shows from multiple sources merge into one record)', () => {
  let stats: Awaited<ReturnType<ShowImporter['run']>>;
  beforeAll(async () => {
    stats = await importer.run(sources);
  });

  it('merges the three descriptions of the Lone Star show into one record with provenance', async () => {
    const shows = await h.db.selectFrom('shows').selectAll().where('city', '=', 'Dallas').execute();
    expect(shows).toHaveLength(1);
    const s = shows[0]!;
    const linked = await h.db.selectFrom('show_sources').select('source').where('show_id', '=', s.id).execute();
    expect(linked.map((l) => l.source).sort()).toEqual(['curated', 'ics:lonestarshows.example', 'jsonld:cardshowhub.example']);
    // Curated CSV has top priority for name and vendor count; hours come from the iCal feed.
    expect(s.name).toBe('Lone Star Card Expo (Dec)');
    expect(s.vendor_count).toBe(240);
    expect(s.field_sources).toMatchObject({ name: 'curated', vendorCount: 'curated', logoUrl: 'jsonld:cardshowhub.example' });
    expect(s.field_sources.days).toContain('hours:ics:lonestarshows.example');
    const days = await h.db.selectFrom('show_days').selectAll().where('show_id', '=', s.id).orderBy('day').execute();
    expect(days.map((d) => [d.day, d.opens_at, d.closes_at])).toEqual([
      ['2026-12-05', '09:00:00', '17:00:00'],
      ['2026-12-06', '09:00:00', '17:00:00'],
      ['2026-12-07', '09:00:00', '17:00:00'],
    ]);
    expect(s).toMatchObject({ timezone: 'America/Chicago', country: 'US', region: 'TX', is_major: true, logo_placeholder: false, zone_source: 'footprint' });
  });

  it('keeps nearby-but-different shows separate, drops non-US/CA and past shows', async () => {
    const names = (await h.db.selectFrom('shows').select('name').orderBy('name').execute()).map((r) => r.name);
    expect(names).toEqual(['Calgary Stampede City Card Show', 'Fort Worth Sunday Card Show', 'Lone Star Card Expo (Dec)', 'Waco Mini Show']);
    expect(stats.skipped).toMatchObject({ outside_us_ca: 1, past: 1 });
    expect(stats.created + stats.merged).toBe(6);
  });

  it('zone = footprint buffered by 0.25 mi; circle when no footprint', async () => {
    const rows = await sql<{ name: string; zone_source: string; inside_edge: boolean; outside: boolean; area_km2: number }>`
      select name, zone_source,
        ST_Covers(zone::geography, ST_Project(venue_point, 380, radians(90))) as inside_edge,
        ST_Covers(zone::geography, ST_Project(venue_point, 900, radians(90))) as outside,
        ST_Area(zone::geography) / 1e6 as area_km2
      from shows order by name`.execute(h.db);
    const dallas = rows.rows.find((r) => r.name.startsWith('Lone Star'))!;
    const fw = rows.rows.find((r) => r.name.startsWith('Fort Worth'))!;
    expect(dallas.zone_source).toBe('footprint');
    expect(fw.zone_source).toBe('circle');
    expect(fw.inside_edge).toBe(true); // 380 m < 402 m (0.25 mi)
    expect(fw.outside).toBe(false);
    expect(Number(fw.area_km2)).toBeCloseTo(Math.PI * 0.402336 ** 2, 1);
    expect(Number(dallas.area_km2)).toBeGreaterThan(Number(fw.area_km2)); // footprint + buffer > bare circle
  });

  it('time zones come from the venue (Calgary is Mountain time)', async () => {
    const c = await h.db.selectFrom('shows').select(['timezone', 'country', 'region']).where('city', '=', 'Calgary').executeTakeFirstOrThrow();
    expect(c).toEqual({ timezone: 'America/Edmonton', country: 'CA', region: 'AB' });
  });

  it('logos: downloaded and resized, or a generated placeholder', async () => {
    const shows = await h.db.selectFrom('shows').select(['name', 'logo_key', 'logo_placeholder']).execute();
    for (const s of shows) {
      const png = await h.storage.get(s.logo_key!);
      const meta = await sharp(png!).metadata();
      expect(meta.format).toBe('png');
      expect(Math.max(meta.width!, meta.height!)).toBe(256);
    }
    expect(shows.filter((s) => !s.logo_placeholder).map((s) => s.name)).toEqual(['Lone Star Card Expo (Dec)']);
  });

  it('is idempotent: re-running changes nothing and notifies no one', async () => {
    const again = await importer.run(sources);
    expect(again.created).toBe(0);
    expect(again.notified).toBe(0);
    expect(await h.db.selectFrom('shows').select('id').execute()).toHaveLength(4);
  });
});

describe('changes, cancellations and notifications', () => {
  it('a date change or cancellation notifies registered users in-app and by email', async () => {
    const u = await h.signupVerified();
    const me = await h.db.selectFrom('users').select('id').where('email', '=', u.email).executeTakeFirstOrThrow();
    const fw = await h.db.selectFrom('shows').select('id').where('city', '=', 'Fort Worth').executeTakeFirstOrThrow();
    await h.db.insertInto('show_registrations').values({ id: '0190b9a4-7c3e-7d2a-9b1e-3f4a5b6c7d8e', user_id: me.id, show_id: fw.id }).execute();

    const moved = CSV.replace('fw-1,Fort Worth Sunday Card Show,2026-12-06,2026-12-06', 'fw-1,Fort Worth Sunday Card Show,2026-12-13,2026-12-13');
    const { writeFileSync } = await import('node:fs');
    writeFileSync(csvPath, moved);
    const r1 = await importer.run([new CsvSource(csvPath)]);
    expect(r1.notified).toBe(1);
    expect(h.mailer.lastTo(u.email)?.text).toContain('Dates changed to 2026-12-13');

    // Same file with a status column; the Fort Worth row is now cancelled.
    const withStatus = moved
      .split('\n')
      .map((line, i) => (i === 0 ? `${line},status` : `${line},${line.startsWith('fw-1,') ? 'cancelled' : 'scheduled'}`))
      .join('\n');
    writeFileSync(csvPath, withStatus);
    const r2 = await importer.run([new CsvSource(csvPath)]);
    expect(r2.notified).toBe(1);
    expect(h.mailer.lastTo(u.email)?.text).toContain('The show has been cancelled');
    const notes = await h.db.selectFrom('notifications').select('message').where('user_id', '=', me.id).execute();
    expect(notes).toHaveLength(2);
  });

  it('a failing source does not stop the others', async () => {
    const broken: ShowSource = { name: 'broken', priority: 1, fetch: async () => Promise.reject(new Error('boom')) };
    const r = await importer.run([broken, new CsvSource(csvPath)]);
    expect(r.sources.broken).toMatchObject({ fetched: 0, error: 'boom' });
    expect(r.sources.curated!.fetched).toBeGreaterThan(0);
  });
});
