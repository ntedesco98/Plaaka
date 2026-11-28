import { sql } from 'kysely';
import type { LocationInput, MeResponse } from '@plaaka/validation';
import type { Db } from '../../db/index.js';

/** Rounds to 2 decimals (~1.1 km): enough to suggest nearby shows, not enough to find a home. */
export const coarse = (n: number) => Math.round(n * 100) / 100;

export function countryFromPostalCode(pc: string | undefined): 'US' | 'CA' | null {
  if (!pc) return null;
  return /^\d/.test(pc) ? 'US' : 'CA';
}

/** Normalises Canadian postal codes to "A1A 1A1". */
export function normalisePostalCode(pc: string | undefined): string | null {
  if (!pc) return null;
  const up = pc.toUpperCase().replace(/\s+/g, '');
  return /^[A-Z]\d[A-Z]\d[A-Z]\d$/.test(up) ? `${up.slice(0, 3)} ${up.slice(3)}` : up;
}

export function locationColumns(loc: LocationInput | null) {
  if (!loc) {
    return { location_label: null, location_postal_code: null, location_country: null, location_point: null };
  }
  return {
    location_label: loc.label ?? null,
    location_postal_code: normalisePostalCode(loc.postalCode),
    location_country: countryFromPostalCode(loc.postalCode),
    location_point: loc.coords
      ? (sql<string>`ST_SetSRID(ST_MakePoint(${coarse(loc.coords.lng)}, ${coarse(loc.coords.lat)}), 4326)::geography` as unknown as string)
      : null,
  };
}

/**
 * Like locationColumns, but when only a ZIP/postal code is given, fills the coarse point from
 * postal centroids so "shows near me" works (no external geocoding call).
 */
export async function resolveLocationColumns(db: Db, loc: LocationInput | null) {
  const cols = locationColumns(loc);
  if (loc && !loc.coords && loc.postalCode) {
    const { lookupPostal } = await import('../geo/postal.js');
    const p = await lookupPostal(db, loc.postalCode);
    if (p) cols.location_point = sql<string>`ST_SetSRID(ST_MakePoint(${p.lng}, ${p.lat}), 4326)::geography` as unknown as string;
  }
  return cols;
}

export async function loadMe(db: Db, userId: string): Promise<MeResponse | null> {
  const u = await db
    .selectFrom('users')
    .select([
      'id',
      'email',
      'username',
      'email_verified_at',
      'theme_preference',
      'location_label',
      'location_postal_code',
      'location_country',
      'created_at',
      sql<number | null>`ST_Y(location_point::geometry)`.as('lat'),
      sql<number | null>`ST_X(location_point::geometry)`.as('lng'),
    ])
    .where('id', '=', userId)
    .executeTakeFirst();
  if (!u) return null;
  const hasLocation = u.location_label || u.location_postal_code || u.lat !== null;
  return {
    id: u.id,
    email: u.email,
    username: u.username,
    emailVerified: !!u.email_verified_at,
    theme: u.theme_preference,
    location: hasLocation
      ? {
          label: u.location_label,
          postalCode: u.location_postal_code,
          country: u.location_country,
          coords: u.lat !== null && u.lng !== null ? { lat: u.lat, lng: u.lng } : null,
        }
      : null,
    createdAt: u.created_at.toISOString(),
  };
}
