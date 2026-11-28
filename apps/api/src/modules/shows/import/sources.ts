import { readFile } from 'node:fs/promises';
import { parse as parseCsv } from 'csv-parse/sync';
import ical from 'node-ical';
import type { PoliteFetcher } from './fetcher.js';
import type { RawShow, RawShowDay, ShowSource } from './types.js';

// ---------------------------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------------------------

/** Local wall-clock date and time of an instant in a time zone. */
export function localParts(instant: Date, tz: string): { date: string; time: string } {
  const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  const p = Object.fromEntries(f.formatToParts(instant).map((x) => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour === '24' ? '00' : p.hour}:${p.minute}` };
}

export function addDays(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** Days from first to last inclusive, each with the same hours (sources rarely give per-day hours). */
export function spanDays(first: string, last: string, opens?: string | null, closes?: string | null): RawShowDay[] {
  const out: RawShowDay[] = [];
  for (let d = first; d <= last && out.length < 14; d = addDays(d, 1)) out.push({ date: d, opens: opens ?? null, closes: closes ?? null });
  return out;
}

/** "Venue, 123 Main St, City, ST 12345" → parts. Tolerates missing street. */
export function parseLocationLine(loc: string): { venueName: string; address: string | null; city: string; region: string; postalCode: string | null } | null {
  const parts = loc.split(',').map((s) => s.trim()).filter(Boolean);
  if (parts.length < 3) return null;
  const last = parts.at(-1)!;
  const m = /^([A-Za-z .]+?)\s+(\d{5}(?:-\d{4})?|[A-Z]\d[A-Z]\s?\d[A-Z]\d)$/i.exec(last);
  const region = m ? m[1]!.trim() : last;
  const postalCode = m ? m[2]!.toUpperCase() : null;
  const tail = /^(usa|us|united states|canada)$/i.test(last) ? parts.slice(0, -1) : parts;
  const regionPart = tail === parts ? region : tail.at(-1)!;
  const city = tail.at(-2)!;
  return { venueName: tail[0]!, address: tail.length > 3 ? tail.slice(1, -2).join(', ') : null, city, region: regionPart.replace(/\s+\S*\d\S*$/, ''), postalCode };
}

// ---------------------------------------------------------------------------------------------
// iCalendar feeds (organizers' own calendars)
// ---------------------------------------------------------------------------------------------

export class IcsFeedSource implements ShowSource {
  readonly name: string;
  constructor(
    readonly url: string,
    private readonly fetcher: PoliteFetcher,
    readonly priority = 20,
    name?: string,
  ) {
    this.name = name ?? `ics:${new URL(url).host}`;
  }

  async fetch(): Promise<RawShow[]> {
    const res = await this.fetcher.get(this.url, 'text/calendar, text/plain;q=0.5');
    if (!res.ok) throw new Error(`${this.name}: HTTP ${res.status}`);
    return parseIcs(await res.text(), this.name);
  }
}

export function parseIcs(text: string, source: string): RawShow[] {
  const data = ical.sync.parseICS(text);
  const out: RawShow[] = [];
  for (const ev of Object.values(data)) {
    if (!ev || ev.type !== 'VEVENT' || !ev.start || !ev.summary) continue;
    const loc = typeof ev.location === 'string' ? parseLocationLine(ev.location) : null;
    if (!loc) continue;
    const tz = (ev.start as Date & { tz?: string }).tz;
    const allDay = (ev.datetype as string) === 'date';
    let days: RawShowDay[];
    if (allDay) {
      const first = (ev.start as Date).toISOString().slice(0, 10);
      const lastExclusive = ev.end ? (ev.end as Date).toISOString().slice(0, 10) : addDays(first, 1);
      days = spanDays(first, addDays(lastExclusive, -1));
    } else {
      const zone = tz && tz !== 'Etc/UTC' ? tz : 'UTC';
      const s = localParts(ev.start as Date, zone);
      const e = ev.end ? localParts(ev.end as Date, zone) : s;
      days = spanDays(s.date, e.date, s.time, e.time === s.time ? null : e.time);
    }
    const geo = ev.geo as { lat?: number; lon?: number } | undefined;
    const status = String(ev.status ?? '').toUpperCase() === 'CANCELLED' ? 'cancelled' : 'scheduled';
    out.push({
      source,
      sourceKey: String(ev.uid ?? `${ev.summary}|${days[0]?.date}`),
      name: String(ev.summary).trim(),
      days,
      timezone: tz && tz !== 'Etc/UTC' ? tz : null,
      ...loc,
      lat: geo?.lat ?? null,
      lng: geo?.lon ?? null,
      website: typeof ev.url === 'string' ? ev.url : null,
      status,
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// schema.org Event JSON-LD on organizers' pages
// ---------------------------------------------------------------------------------------------

export class JsonLdEventSource implements ShowSource {
  readonly name: string;
  constructor(
    readonly url: string,
    private readonly fetcher: PoliteFetcher,
    readonly priority = 30,
    name?: string,
  ) {
    this.name = name ?? `jsonld:${new URL(url).host}`;
  }

  async fetch(): Promise<RawShow[]> {
    const res = await this.fetcher.get(this.url, 'text/html');
    if (!res.ok) throw new Error(`${this.name}: HTTP ${res.status}`);
    return parseJsonLdEvents(await res.text(), this.name, this.url);
  }
}

type Obj = Record<string, unknown>;
const str = (v: unknown) => (typeof v === 'string' ? v.trim() : typeof v === 'number' ? String(v) : null);

/** Wall-clock date/time straight from an ISO string ("2026-12-05T09:00:00-06:00" → 2026-12-05, 09:00). */
function isoParts(v: unknown): { date: string; time: string | null } | null {
  const s = str(v);
  const m = s && /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2}))?/.exec(s);
  return m ? { date: m[1]!, time: m[2] ?? null } : null;
}

export function parseJsonLdEvents(html: string, source: string, pageUrl: string): RawShow[] {
  const blocks = [...html.matchAll(/<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1]!);
  const items: Obj[] = [];
  const collect = (v: unknown) => {
    if (Array.isArray(v)) v.forEach(collect);
    else if (v && typeof v === 'object') {
      const o = v as Obj;
      if (o['@graph']) collect(o['@graph']);
      const t = ([] as unknown[]).concat(o['@type'] ?? []).map(String);
      if (t.some((x) => /Event$/.test(x))) items.push(o);
    }
  };
  for (const b of blocks) {
    try {
      collect(JSON.parse(b));
    } catch {
      /* malformed block: skip */
    }
  }
  const out: RawShow[] = [];
  for (const ev of items) {
    const name = str(ev.name);
    const start = isoParts(ev.startDate);
    if (!name || !start) continue;
    const end = isoParts(ev.endDate) ?? start;
    const place = (Array.isArray(ev.location) ? ev.location[0] : ev.location) as Obj | undefined;
    const addr = (place?.address ?? {}) as Obj;
    const city = str(addr.addressLocality);
    const region = str(addr.addressRegion);
    if (!place || !city || !region) continue;
    const geo = (place.geo ?? {}) as Obj;
    const statusUrl = str(ev.eventStatus) ?? '';
    const subs = (Array.isArray(ev.subEvent) ? ev.subEvent : []) as Obj[];
    const days = subs.length
      ? subs
          .map((s) => ({ s: isoParts(s.startDate), e: isoParts(s.endDate) }))
          .filter((x) => x.s)
          .map((x) => ({ date: x.s!.date, opens: x.s!.time, closes: x.e?.time ?? null }))
      : spanDays(start.date, end.date, start.time, end.time !== start.time ? end.time : null);
    const image = Array.isArray(ev.image) ? ev.image[0] : ev.image;
    out.push({
      source,
      sourceKey: str(ev['@id']) ?? str(ev.url) ?? `${pageUrl}#${name}|${start.date}`,
      name,
      days,
      venueName: str(place.name) ?? city,
      address: str(addr.streetAddress),
      city,
      region,
      postalCode: str(addr.postalCode),
      country: (str(addr.addressCountry)?.toUpperCase().replace(/^(USA|UNITED STATES)$/, 'US').replace(/^CANADA$/, 'CA') as 'US' | 'CA' | undefined) ?? null,
      lat: geo.latitude != null ? Number(geo.latitude) : null,
      lng: geo.longitude != null ? Number(geo.longitude) : null,
      website: str(ev.url) ?? pageUrl,
      logoUrl: typeof image === 'string' ? image : str((image as Obj | undefined)?.url),
      // EventRescheduled means new dates are already in startDate/endDate, so it stays scheduled.
      status: /Cancelled/i.test(statusUrl) ? 'cancelled' : /Postponed/i.test(statusUrl) ? 'postponed' : 'scheduled',
    });
  }
  return out;
}

// ---------------------------------------------------------------------------------------------
// Curated CSV (shows added by Plaaka staff, or from partners who send a file)
// ---------------------------------------------------------------------------------------------

export class CsvSource implements ShowSource {
  constructor(
    readonly path: string,
    readonly name = 'curated',
    readonly priority = 100,
  ) {}

  async fetch(): Promise<RawShow[]> {
    return parseCuratedCsv(await readFile(this.path, 'utf8'), this.name);
  }
}

export function parseCuratedCsv(text: string, source: string): RawShow[] {
  const rows = parseCsv(text, { columns: true, skip_empty_lines: true, trim: true }) as Array<Record<string, string>>;
  return rows.map((r, i) => ({
    source,
    sourceKey: r.source_key || `${r.name}|${r.start_date}|${i}`,
    name: r.name!,
    days: spanDays(r.start_date!, r.end_date || r.start_date!, r.opens || null, r.closes || null),
    timezone: r.timezone || null,
    venueName: r.venue_name!,
    address: r.address || null,
    city: r.city!,
    region: r.region!,
    postalCode: r.postal_code || null,
    country: (r.country as 'US' | 'CA') || null,
    lat: r.lat ? Number(r.lat) : null,
    lng: r.lng ? Number(r.lng) : null,
    website: r.website || null,
    logoUrl: r.logo_url || null,
    vendorCount: r.vendor_count ? Number(r.vendor_count) : null,
    status: (r.status as RawShow['status']) || 'scheduled',
  }));
}
