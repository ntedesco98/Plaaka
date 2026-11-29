import sharp from 'sharp';
import { sql } from 'kysely';
import type { BusinessConfig, Env } from '../../../config.js';
import type { Db } from '../../../db/index.js';
import { uuidv7 } from '../../../lib/uuidv7.js';
import { similarity } from '../../catalog/scoring.js';
import { timezoneAt, type FootprintProvider, type Geocoder, type LatLng } from '../../geo/providers.js';
import type { Mailer } from '../../mail/mailer.js';
import { templates } from '../../mail/templates.js';
import type { ObjectStorage } from '../../storage/object-storage.js';
import type { PoliteFetcher } from './fetcher.js';
import { placeholderLogo } from './logo.js';
import { normaliseRegion, type RawShow, type RawShowDay, type ShowSource } from './types.js';

export interface ImportStats {
  sources: Record<string, { fetched: number; error?: string }>;
  created: number;
  merged: number;
  updated: number;
  unchanged: number;
  skipped: Record<string, number>;
  notified: number;
}

export interface ImporterDeps {
  db: Db;
  env: Pick<Env, 'PUBLIC_WEB_ORIGIN'>;
  business: BusinessConfig;
  geocoder: Geocoder;
  footprints: FootprintProvider;
  storage: ObjectStorage;
  mailer: Mailer;
  /** Used for logos, with the same robots.txt and rate-limit rules as listings. */
  fetcher: PoliteFetcher;
  log?: { warn: (o: unknown, msg: string) => void };
  today?: () => string;
}

/** Canonical fields and the order they are resolved in. */
const FIELDS = ['name', 'days', 'timezone', 'venueName', 'address', 'city', 'region', 'postalCode', 'country', 'lat', 'lng', 'website', 'logoUrl', 'status', 'vendorCount'] as const;
type Field = (typeof FIELDS)[number];
type Canonical = Omit<RawShow, 'source' | 'sourceKey'> & { country: 'US' | 'CA'; lat: number; lng: number; timezone: string };

const NA_BBOX = { minLat: 14, maxLat: 84, minLng: -180, maxLng: -50 };
const toMeters = (miles: number) => miles * 1609.344;

/**
 * Show import pipeline (build prompt §6): fetch every source → normalise → geocode →
 * de-duplicate across sources (same venue + overlapping dates + similar name) → merge with
 * per-field provenance → footprint + zone → logo → detect changes → notify registered users.
 */
export class ShowImporter {
  constructor(private readonly d: ImporterDeps) {}

  async run(sources: ShowSource[]): Promise<ImportStats> {
    const stats: ImportStats = { sources: {}, created: 0, merged: 0, updated: 0, unchanged: 0, skipped: {}, notified: 0 };
    const skip = (why: string) => (stats.skipped[why] = (stats.skipped[why] ?? 0) + 1);
    const runId = uuidv7();
    await this.d.db.insertInto('import_runs').values({ id: runId, stats: '{}', error: null, finished_at: null }).execute();
    const priorities = new Map(sources.map((s) => [s.name, s.priority]));

    for (const source of sources) {
      let raws: RawShow[] = [];
      try {
        raws = await source.fetch();
        stats.sources[source.name] = { fetched: raws.length };
      } catch (e) {
        // One failing source never stops the others.
        stats.sources[source.name] = { fetched: 0, error: (e as Error).message };
        this.d.log?.warn({ err: e, source: source.name }, 'show source failed');
        continue;
      }
      for (const raw of raws) {
        try {
          const outcome = await this.ingest(raw, priorities.get(raw.source) ?? 10);
          if (typeof outcome === 'string') skip(outcome);
          else {
            stats[outcome.kind]++;
            stats.notified += outcome.notified;
          }
        } catch (e) {
          skip('error');
          this.d.log?.warn({ err: e, source: raw.source, key: raw.sourceKey }, 'show ingest failed');
        }
      }
    }
    await this.d.db.updateTable('import_runs').set({ finished_at: new Date(), stats: JSON.stringify(stats) }).where('id', '=', runId).execute();
    return stats;
  }

  private today(): string {
    return this.d.today?.() ?? new Date().toISOString().slice(0, 10);
  }

  /** Returns a skip reason, or what happened to the show. */
  async ingest(raw: RawShow, priority: number): Promise<string | { kind: 'created' | 'merged' | 'updated' | 'unchanged'; showId: string; notified: number }> {
    const region = normaliseRegion(raw.region, raw.country);
    if (!region) return 'outside_us_ca';
    const days = cleanDays(raw.days);
    if (!days.length) return 'no_dates';
    if (days.at(-1)!.date < this.today()) return 'past';

    let point: LatLng | null = validPoint(raw.lat, raw.lng);
    if (!point) {
      const g = await this.d.geocoder.geocode({ venueName: raw.venueName, address: raw.address, city: raw.city, region: region.code, postalCode: raw.postalCode, country: region.country });
      point = g && validPoint(g.lat, g.lng);
    }
    if (!point) return 'not_geocoded';

    const normalised: RawShow & { _priority: number } = {
      ...raw,
      days,
      region: region.code,
      country: region.country,
      lat: point.lat,
      lng: point.lng,
      timezone: raw.timezone || timezoneAt(point),
      _priority: priority,
    };

    // 1. Already linked to a show through this exact source record?
    const linked = await this.d.db.selectFrom('show_sources').select('show_id').where('source', '=', raw.source).where('source_key', '=', raw.sourceKey).executeTakeFirst();
    const showId = linked?.show_id ?? (await this.findDuplicate(normalised));
    const before = showId ? await this.snapshot(showId) : null;

    // 2. Record this source's view, then rebuild the canonical show from all its sources.
    const id = showId ?? uuidv7();
    if (!showId) await this.insertShell(id, normalised);
    await this.d.db
      .insertInto('show_sources')
      .values({ id: uuidv7(), show_id: id, source: raw.source, source_key: raw.sourceKey, raw: JSON.stringify(normalised) })
      .onConflict((oc) => oc.columns(['source', 'source_key']).doUpdateSet({ raw: JSON.stringify(normalised), last_seen: new Date(), show_id: id }))
      .execute();
    const { canonical, provenance } = await this.merge(id);
    await this.save(id, canonical, provenance, before);
    await this.ensureLogo(id, canonical.logoUrl ?? null);

    const after = await this.snapshot(id);
    const changes = before ? describeChanges(before, after) : [];
    const notified = changes.length ? await this.notify(id, canonical.name, changes) : 0;
    const kind = !showId ? 'created' : !linked ? 'merged' : changes.length || JSON.stringify(before) !== JSON.stringify(after) ? 'updated' : 'unchanged';
    return { kind, showId: id, notified };
  }

  /** Same venue (or same city) + overlapping dates + similar name → the same show. */
  private async findDuplicate(r: RawShow & { lat?: number | null; lng?: number | null }): Promise<string | null> {
    const cfg = this.d.business.showImport;
    const first = r.days[0]!.date;
    const last = r.days.at(-1)!.date;
    const candidates = await this.d.db
      .selectFrom('shows')
      .select([
        'id',
        'name',
        'venue_name',
        'city',
        'region',
        sql<number>`ST_Distance(venue_point, ST_SetSRID(ST_MakePoint(${r.lng!}, ${r.lat!}), 4326)::geography)`.as('meters'),
      ])
      .where('first_day', '<=', last)
      .where('last_day', '>=', first)
      .where((eb) =>
        eb.or([
          eb(sql`ST_DWithin(venue_point, ST_SetSRID(ST_MakePoint(${r.lng!}, ${r.lat!}), 4326)::geography, ${cfg.dedupeRadiusMeters})`, '=', sql`true`),
          eb.and([eb(sql`lower(city)`, '=', r.city.toLowerCase()), eb('region', '=', r.region)]),
        ]),
      )
      .execute();
    let best: { id: string; score: number } | null = null;
    for (const c of candidates) {
      const nameSim = similarity(c.name, r.name);
      const venueSim = similarity(c.venue_name, r.venueName);
      const near = Number(c.meters) <= cfg.dedupeRadiusMeters;
      // A matching venue lowers the bar for the name (sources often word show names differently).
      const score = nameSim + (near ? 0.25 : 0) + (venueSim > 0.6 ? 0.15 : 0);
      // Same venue: a moderately similar name is enough. Same city only: names must nearly match,
      // or two different shows in one city that weekend ("… Card Show") would be merged.
      const ok = near ? nameSim >= cfg.nameSimilarity || (venueSim > 0.6 && nameSim >= cfg.nameSimilarity - 0.15) : nameSim >= 0.75;
      if (ok && (!best || score > best.score)) best = { id: c.id, score };
    }
    return best?.id ?? null;
  }

  /** Field-by-field: the highest-priority source that has a value wins; provenance is recorded. */
  private async merge(showId: string): Promise<{ canonical: Canonical; provenance: Record<string, string> }> {
    const rows = await this.d.db.selectFrom('show_sources').select(['source', 'raw']).where('show_id', '=', showId).execute();
    const raws = rows.map((r) => r.raw as unknown as RawShow & { _priority: number }).sort((a, b) => b._priority - a._priority);
    const canonical: Partial<Canonical> = {};
    const provenance: Record<string, string> = {};
    for (const f of FIELDS) {
      const hit = raws.find((r) => {
        const v = r[f as Field];
        return v !== null && v !== undefined && v !== '' && !(Array.isArray(v) && v.length === 0);
      });
      if (hit) {
        (canonical as Record<string, unknown>)[f] = hit[f as Field];
        provenance[f] = hit.source;
      }
    }
    // Hours: if the winning source lacks hours, take them from another source with the same dates.
    if (canonical.days?.every((d) => !d.opens)) {
      const withHours = raws.find((r) => r.days.some((d) => d.opens) && sameDates(r.days, canonical.days!));
      if (withHours) {
        canonical.days = withHours.days;
        provenance.days = `${provenance.days}+hours:${withHours.source}`;
      }
    }
    return { canonical: canonical as Canonical, provenance };
  }

  private async insertShell(id: string, r: RawShow & { lat?: number | null; lng?: number | null; timezone?: string | null }) {
    const point = sql<string>`ST_SetSRID(ST_MakePoint(${r.lng!}, ${r.lat!}), 4326)::geography` as unknown as string;
    await this.d.db
      .insertInto('shows')
      .values({
        id,
        name: r.name,
        country: r.country!,
        timezone: r.timezone!,
        venue_name: r.venueName,
        address_line: null,
        city: r.city,
        region: r.region,
        postal_code: null,
        venue_point: point,
        footprint: null,
        zone: sql<string>`ST_Buffer(ST_SetSRID(ST_MakePoint(${r.lng!}, ${r.lat!}), 4326)::geography, ${toMeters(this.d.business.geofence.bufferMiles)})::geometry` as unknown as string,
        zone_source: 'circle',
        website: null,
        logo_key: null,
        vendor_count: null,
        first_day: r.days[0]!.date,
        last_day: r.days.at(-1)!.date,
        field_sources: '{}',
      })
      .execute();
  }

  private async save(id: string, c: Canonical, provenance: Record<string, string>, before: Snapshot | null) {
    const days = cleanDays(c.days);
    const multiDay = days.length >= this.d.business.majorShow.minDays;
    const bigFloor = (c.vendorCount ?? 0) >= this.d.business.majorShow.minVendors;
    const moved = !before || Math.abs(before.lat - c.lat) > 0.0005 || Math.abs(before.lng - c.lng) > 0.0005;
    await this.d.db
      .updateTable('shows')
      .set({
        name: c.name,
        status: c.status ?? 'scheduled',
        country: c.country,
        timezone: c.timezone,
        venue_name: c.venueName,
        address_line: c.address ?? null,
        city: c.city,
        region: c.region,
        postal_code: c.postalCode ?? null,
        venue_point: sql<string>`ST_SetSRID(ST_MakePoint(${c.lng}, ${c.lat}), 4326)::geography` as unknown as string,
        website: safeUrl(c.website),
        vendor_count: c.vendorCount ?? null,
        is_major: multiDay || bigFloor,
        first_day: days[0]!.date,
        last_day: days.at(-1)!.date,
        field_sources: JSON.stringify(provenance),
        updated_at: new Date(),
      })
      .where('id', '=', id)
      .execute();
    if (moved) await this.updateZone(id, c);
    await this.d.db.deleteFrom('show_days').where('show_id', '=', id).execute();
    await this.d.db
      .insertInto('show_days')
      .values(days.map((d) => ({ show_id: id, day: d.date, opens_at: d.opens ?? null, closes_at: d.closes ?? null })))
      .execute();
  }

  /** Zone = venue footprint buffered by config.geofence.bufferMiles; a circle when no footprint is known (§8). */
  private async updateZone(id: string, c: Canonical) {
    const meters = toMeters(this.d.business.geofence.bufferMiles);
    const fp = await this.d.footprints.footprintAt({ lat: c.lat, lng: c.lng }).catch(() => null);
    if (fp) {
      const geo = JSON.stringify(fp);
      await this.d.db
        .updateTable('shows')
        .set({
          footprint: sql<string>`ST_SetSRID(ST_GeomFromGeoJSON(${geo}), 4326)` as unknown as string,
          zone: sql<string>`ST_Buffer(ST_SetSRID(ST_GeomFromGeoJSON(${geo}), 4326)::geography, ${meters})::geometry` as unknown as string,
          zone_source: 'footprint',
        })
        .where('id', '=', id)
        .execute();
    } else {
      await this.d.db
        .updateTable('shows')
        .set({
          footprint: null,
          zone: sql<string>`ST_Buffer(venue_point, ${meters})::geometry` as unknown as string,
          zone_source: 'circle',
        })
        .where('id', '=', id)
        .execute();
    }
  }

  /** Downloads the show's logo (respecting robots.txt), or makes a placeholder. */
  private async ensureLogo(id: string, logoUrl: string | null) {
    const show = await this.d.db.selectFrom('shows').select(['name', 'logo_key', 'logo_placeholder']).where('id', '=', id).executeTakeFirstOrThrow();
    // Also repair logos whose files are gone (e.g. a host's disk was reset).
    const present = show.logo_key ? !!(await this.d.storage.get(show.logo_key)) : false;
    if (show.logo_key && !show.logo_placeholder && present) return;
    const key = `shows/${id}/logo.png`;
    const size = this.d.business.showImport.logoSizePx;
    if (logoUrl && safeUrl(logoUrl)) {
      try {
        const res = await this.d.fetcher.get(logoUrl, 'image/*');
        const buf = Buffer.from(await res.arrayBuffer());
        if (res.ok && buf.length < 5_000_000) {
          const png = await sharp(buf, { limitInputPixels: 25_000_000 })
            .resize({ width: size, height: size, fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
            .png()
            .toBuffer();
          await this.d.storage.put(key, png, 'image/png');
          await this.d.db.updateTable('shows').set({ logo_key: key, logo_placeholder: false }).where('id', '=', id).execute();
          return;
        }
      } catch (e) {
        this.d.log?.warn({ err: e, logoUrl }, 'logo download failed; using placeholder');
      }
    }
    if (!show.logo_key || !present) {
      await this.d.storage.put(key, await placeholderLogo(show.name, size), 'image/png');
      await this.d.db.updateTable('shows').set({ logo_key: key, logo_placeholder: true }).where('id', '=', id).execute();
    }
  }

  private async snapshot(id: string): Promise<Snapshot> {
    const s = await this.d.db
      .selectFrom('shows')
      .select(['status', 'venue_name', 'address_line', 'city', sql<number>`ST_Y(venue_point::geometry)`.as('lat'), sql<number>`ST_X(venue_point::geometry)`.as('lng')])
      .where('id', '=', id)
      .executeTakeFirstOrThrow();
    const days = await this.d.db.selectFrom('show_days').select(['day', 'opens_at', 'closes_at']).where('show_id', '=', id).orderBy('day').execute();
    return { ...s, lat: Number(s.lat), lng: Number(s.lng), days: days.map((d) => `${d.day} ${d.opens_at ?? ''}-${d.closes_at ?? ''}`) };
  }

  /** In-app notification + email for everyone registered (build prompt §6). */
  private async notify(showId: string, name: string, changes: string[]): Promise<number> {
    const regs = await this.d.db
      .selectFrom('show_registrations')
      .innerJoin('users', 'users.id', 'show_registrations.user_id')
      .select(['users.id', 'users.email'])
      .where('show_registrations.show_id', '=', showId)
      .execute();
    if (!regs.length) return 0;
    const message = `${name}: ${changes.join('; ')}`;
    await this.d.db
      .insertInto('notifications')
      .values(regs.map((r) => ({ id: uuidv7(), user_id: r.id, show_id: showId, kind: 'show_changed', message })))
      .execute();
    const link = `${this.d.env.PUBLIC_WEB_ORIGIN}/shows/${showId}`;
    await Promise.all(regs.map((r) => this.d.mailer.send(templates.showChanged(r.email, name, changes, link))));
    return regs.length;
  }
}

interface Snapshot {
  status: string;
  venue_name: string;
  address_line: string | null;
  city: string;
  lat: number;
  lng: number;
  days: string[];
}

export function describeChanges(a: Snapshot, b: Snapshot): string[] {
  const out: string[] = [];
  if (a.status !== b.status) {
    out.push(b.status === 'cancelled' ? 'The show has been cancelled' : b.status === 'postponed' ? 'The show has been postponed' : 'The show is back on');
  }
  const dates = (x: Snapshot) => x.days.map((d) => d.split(' ')[0]).join(',');
  if (dates(a) !== dates(b)) out.push(`Dates changed to ${b.days.map((d) => d.split(' ')[0]).join(', ')}`);
  else if (a.days.join('|') !== b.days.join('|')) out.push('Opening hours changed');
  if (a.venue_name !== b.venue_name || a.address_line !== b.address_line || a.city !== b.city || Math.hypot(a.lat - b.lat, a.lng - b.lng) > 0.002) {
    out.push(`Venue changed to ${b.venue_name}, ${b.city}`);
  }
  return out;
}

function cleanDays(days: RawShowDay[]): RawShowDay[] {
  const time = (t?: string | null) => (t && /^\d{2}:\d{2}/.test(t) ? t.slice(0, 5) : null);
  const seen = new Map<string, RawShowDay>();
  for (const d of days ?? []) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.date)) continue;
    seen.set(d.date, { date: d.date, opens: time(d.opens), closes: time(d.closes) });
  }
  return [...seen.values()].sort((a, b) => a.date.localeCompare(b.date));
}

function sameDates(a: RawShowDay[], b: RawShowDay[]) {
  return a.map((d) => d.date).join() === b.map((d) => d.date).join();
}

function validPoint(lat?: number | null, lng?: number | null): LatLng | null {
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (lat < NA_BBOX.minLat || lat > NA_BBOX.maxLat || lng < NA_BBOX.minLng || lng > NA_BBOX.maxLng) return null;
  return { lat, lng };
}

function safeUrl(u?: string | null): string | null {
  if (!u) return null;
  try {
    const url = new URL(u);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : null;
  } catch {
    return null;
  }
}
