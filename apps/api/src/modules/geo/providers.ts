import tzLookup from '@photostructure/tz-lookup';
import { USER_AGENT, type FetchLike } from '../catalog/http.js';

export interface LatLng {
  lat: number;
  lng: number;
}

/** IANA time zone at a point (offline lookup, no network). */
export function timezoneAt(p: LatLng): string {
  return tzLookup(p.lat, p.lng);
}

// ---------------------------------------------------------------------------------------------
// Geocoding
// ---------------------------------------------------------------------------------------------

export interface GeocodeQuery {
  venueName?: string | null;
  address?: string | null;
  city: string;
  region: string;
  postalCode?: string | null;
  country: 'US' | 'CA';
}

export interface Geocoder {
  readonly name: string;
  geocode(q: GeocodeQuery): Promise<(LatLng & { precision: 'address' | 'venue' | 'city' }) | null>;
}

/**
 * Lookup table for tests and local development: no network calls.
 * Production uses a licensed provider or a self-hosted Nominatim (ADR 0006).
 */
export class StaticGeocoder implements Geocoder {
  readonly name = 'static';
  constructor(private readonly table: Record<string, LatLng>) {}
  async geocode(q: GeocodeQuery) {
    const keys = [`${q.venueName}|${q.city}`, `${q.address}|${q.city}`, `${q.city}|${q.region}`].map((k) => k.toLowerCase());
    for (const [i, k] of keys.entries()) {
      const hit = this.table[k];
      if (hit) return { ...hit, precision: (['venue', 'address', 'city'] as const)[i]! };
    }
    return null;
  }
}

const PUBLIC_NOMINATIM = /(^|\.)nominatim\.openstreetmap\.org$/i;

/**
 * Nominatim client for a SELF-HOSTED (or contracted) instance only.
 *
 * The public nominatim.openstreetmap.org service's usage policy limits use to 1 request/s
 * (4/min for scheduled scripts) and forbids building it into generated apps as a generic
 * geocoding service: https://operations.osmfoundation.org/policies/nominatim/
 * So this class refuses the public host. Results are cached by the caller.
 */
export class NominatimGeocoder implements Geocoder {
  readonly name = 'nominatim';
  private last = 0;
  constructor(
    private readonly baseUrl: string,
    private readonly fetchImpl: FetchLike = (u, i) => fetch(u, i),
    private readonly minIntervalMs = 1000,
  ) {
    if (PUBLIC_NOMINATIM.test(new URL(baseUrl).hostname)) {
      throw new Error('The public Nominatim service may not be used by Plaaka; configure a self-hosted instance or a licensed geocoder (ADR 0006).');
    }
  }
  async geocode(q: GeocodeQuery) {
    const wait = this.last + this.minIntervalMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.last = Date.now();
    const params = new URLSearchParams({
      format: 'jsonv2',
      limit: '1',
      countrycodes: q.country.toLowerCase(),
      ...(q.address ? { street: q.address } : {}),
      city: q.city,
      state: q.region,
      ...(q.postalCode ? { postalcode: q.postalCode } : {}),
    });
    const res = await this.fetchImpl(`${this.baseUrl.replace(/\/$/, '')}/search?${params}`, {
      headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) return null;
    const [hit] = (await res.json()) as Array<{ lat: string; lon: string }>;
    return hit ? { lat: Number(hit.lat), lng: Number(hit.lon), precision: q.address ? ('address' as const) : ('city' as const) } : null;
  }
}

// ---------------------------------------------------------------------------------------------
// Venue footprints (OpenStreetMap building / landuse polygons via an Overpass endpoint)
// ---------------------------------------------------------------------------------------------

export interface GeoJsonPolygon {
  type: 'Polygon';
  coordinates: Array<Array<[number, number]>>;
}

export interface FootprintProvider {
  footprintAt(p: LatLng): Promise<GeoJsonPolygon | null>;
}

export class NoFootprints implements FootprintProvider {
  async footprintAt() {
    return null;
  }
}

interface OverpassWay {
  type: 'way';
  tags?: Record<string, string>;
  geometry?: Array<{ lat: number; lon: number }>;
}

/** Largest plausible venue footprint (m²): avoids snapping to a whole neighbourhood landuse area. */
const MAX_AREA_M2 = 1_500_000;

/**
 * Finds the building (or retail/commercial landuse) polygon at a venue point.
 * The main public Overpass instance asks regular users to stay under ~100 queries/day and
 * commercial users to self-host or pay (https://wiki.openstreetmap.org/wiki/Overpass_API),
 * so the endpoint is configuration and results are stored on the show (one query per venue).
 */
export class OverpassFootprints implements FootprintProvider {
  constructor(
    private readonly endpoint: string,
    private readonly fetchImpl: FetchLike = (u, i) => fetch(u, i),
  ) {}

  async footprintAt(p: LatLng): Promise<GeoJsonPolygon | null> {
    const q = `[out:json][timeout:25];(way(around:120,${p.lat},${p.lng})["building"];way(around:120,${p.lat},${p.lng})["landuse"~"^(retail|commercial)$"];);out geom;`;
    const res = await this.fetchImpl(this.endpoint, {
      method: 'POST',
      headers: { 'user-agent': USER_AGENT, 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: q }).toString(),
      signal: AbortSignal.timeout(40_000),
    });
    if (!res.ok) return null;
    const json = (await res.json()) as { elements: OverpassWay[] };
    return pickFootprint(json.elements, p);
  }
}

/** Chooses the polygon containing the venue point (smallest building first), else the nearest building. */
export function pickFootprint(elements: OverpassWay[], p: LatLng): GeoJsonPolygon | null {
  const polys = elements
    .filter((e) => e.type === 'way' && (e.geometry?.length ?? 0) >= 4)
    .map((e) => {
      const ring = e.geometry!.map((g) => [g.lon, g.lat] as [number, number]);
      if (ring[0]![0] !== ring.at(-1)![0] || ring[0]![1] !== ring.at(-1)![1]) ring.push(ring[0]!);
      return { ring, building: !!e.tags?.building, area: areaM2(ring), contains: contains(ring, p), dist: centroidDistance(ring, p) };
    })
    .filter((x) => x.area > 50 && x.area < MAX_AREA_M2);
  const inside = polys.filter((x) => x.contains).sort((a, b) => Number(b.building) - Number(a.building) || a.area - b.area);
  const best = inside[0] ?? polys.filter((x) => x.building && x.dist < 80).sort((a, b) => a.dist - b.dist)[0];
  return best ? { type: 'Polygon', coordinates: [best.ring] } : null;
}

function contains(ring: Array<[number, number]>, p: LatLng): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i]!;
    const [xj, yj] = ring[j]!;
    if (yi > p.lat !== yj > p.lat && p.lng < ((xj - xi) * (p.lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Shoelace area on a local equirectangular projection (accurate enough at building scale). */
function areaM2(ring: Array<[number, number]>): number {
  const lat0 = (ring[0]![1] * Math.PI) / 180;
  const mx = 111_320 * Math.cos(lat0);
  const my = 110_540;
  let s = 0;
  for (let i = 0; i < ring.length - 1; i++) s += ring[i]![0] * mx * (ring[i + 1]![1] * my) - ring[i + 1]![0] * mx * (ring[i]![1] * my);
  return Math.abs(s / 2);
}

function centroidDistance(ring: Array<[number, number]>, p: LatLng): number {
  const n = ring.length - 1;
  const cx = ring.slice(0, n).reduce((s, c) => s + c[0], 0) / n;
  const cy = ring.slice(0, n).reduce((s, c) => s + c[1], 0) / n;
  const dx = (cx - p.lng) * 111_320 * Math.cos((p.lat * Math.PI) / 180);
  const dy = (cy - p.lat) * 110_540;
  return Math.hypot(dx, dy);
}
