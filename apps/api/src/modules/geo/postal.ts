import { readFile } from 'node:fs/promises';
import { sql } from 'kysely';
import type { Db } from '../../db/index.js';
import type { LatLng } from './providers.js';

/**
 * Coarse user location from a ZIP / postal code, without calling any geocoding service.
 * US: 5-digit ZIP. Canada: forward sortation area (first 3 characters, e.g. "M5V"),
 * which is what open datasets such as GeoNames publish and is plenty for "shows near me".
 */
export function postalKey(postalCode: string): { country: 'US' | 'CA'; code: string } | null {
  const pc = postalCode.trim().toUpperCase().replace(/\s+/g, '');
  if (/^\d{5}(-?\d{4})?$/.test(pc)) return { country: 'US', code: pc.slice(0, 5) };
  if (/^[A-Z]\d[A-Z](\d[A-Z]\d)?$/.test(pc)) return { country: 'CA', code: pc.slice(0, 3) };
  return null;
}

export async function lookupPostal(db: Db, postalCode: string): Promise<LatLng | null> {
  const key = postalKey(postalCode);
  if (!key) return null;
  const row = await db
    .selectFrom('postal_centroids')
    .select([sql<number>`ST_Y(point::geometry)`.as('lat'), sql<number>`ST_X(point::geometry)`.as('lng')])
    .where('country', '=', key.country)
    .where('code', '=', key.code)
    .executeTakeFirst();
  return row ? { lat: Number(row.lat), lng: Number(row.lng) } : null;
}

/**
 * Loads a GeoNames postal-code dump (tab-separated; https://download.geonames.org/export/zip/,
 * CC BY 4.0 — attribution required). Columns: country, postal code, place, admin1 name,
 * admin1 code, admin2…, admin3…, lat, lng, accuracy. Canadian rows are FSAs.
 */
export async function loadGeoNamesPostal(db: Db, file: string): Promise<number> {
  const lines = (await readFile(file, 'utf8')).split('\n').filter(Boolean);
  let n = 0;
  for (let i = 0; i < lines.length; i += 1000) {
    const rows = lines
      .slice(i, i + 1000)
      .map((l) => l.split('\t'))
      .filter((c) => (c[0] === 'US' || c[0] === 'CA') && c[9] && c[10])
      .map((c) => ({
        country: c[0]!,
        code: c[0] === 'CA' ? c[1]!.slice(0, 3).toUpperCase() : c[1]!.slice(0, 5),
        place: c[2] ?? null,
        region: c[4] || c[3] || null,
        point: sql<string>`ST_SetSRID(ST_MakePoint(${Number(c[10])}, ${Number(c[9])}), 4326)::geography` as unknown as string,
      }));
    if (!rows.length) continue;
    await db
      .insertInto('postal_centroids')
      .values(rows)
      .onConflict((oc) => oc.columns(['country', 'code']).doNothing())
      .execute();
    n += rows.length;
  }
  return n;
}
