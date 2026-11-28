import { sql } from 'kysely';
import { addDaysIso, weekStartOf, type ShowDetail, type ShowsQuery, type ShowSummary, type ShowsWeekResponse } from '@plaaka/validation';
import type { BusinessConfig } from '../../config.js';
import type { Db } from '../../db/index.js';
import { HttpError } from '../../lib/errors.js';

const KM_PER_MI = 1.609344;

export class ShowService {
  constructor(
    private readonly db: Db,
    private readonly business: BusinessConfig,
  ) {}

  /** The user's saved coarse location, if any. */
  async userPoint(userId: string): Promise<{ lat: number; lng: number } | null> {
    const r = await this.db
      .selectFrom('users')
      .select([sql<number | null>`ST_Y(location_point::geometry)`.as('lat'), sql<number | null>`ST_X(location_point::geometry)`.as('lng')])
      .where('id', '=', userId)
      .executeTakeFirst();
    return r && r.lat !== null && r.lng !== null ? { lat: Number(r.lat), lng: Number(r.lng) } : null;
  }

  /**
   * Weekly calendar (build prompt §7). With a location: shows within the radius, nearest first,
   * then by date. Without one: major shows across the USA and Canada, by date.
   */
  async week(q: ShowsQuery, origin: { lat: number; lng: number } | null, today: string): Promise<ShowsWeekResponse> {
    const weekStart = q.weekStart ? weekStartOf(q.weekStart) : weekStartOf(today);
    const weekEnd = addDaysIso(weekStart, 6);
    const unit = q.unit ?? 'mi';
    const defaults = this.business.recommendationRadius;
    const radiusValue = q.radius ?? (unit === 'mi' ? defaults.defaultMiles : defaults.defaultKm);
    const radiusMeters = unit === 'mi' ? radiusValue * KM_PER_MI * 1000 : radiusValue * 1000;

    let query = this.base().where('shows.first_day', '<=', weekEnd).where('shows.last_day', '>=', weekStart);
    let rows;
    if (origin) {
      const here = sql`ST_SetSRID(ST_MakePoint(${origin.lng}, ${origin.lat}), 4326)::geography`;
      rows = await query
        .select(sql<number>`ST_Distance(shows.venue_point, ${here})`.as('meters'))
        .where(sql<boolean>`ST_DWithin(shows.venue_point, ${here}, ${radiusMeters})`)
        .orderBy(sql`ST_Distance(shows.venue_point, ${here})`)
        .orderBy('shows.first_day')
        .execute();
    } else {
      query = query.where('shows.is_major', '=', true);
      rows = await query.select(sql<null>`null`.as('meters')).orderBy('shows.first_day').orderBy('shows.name').execute();
    }
    const days = await this.daysFor(rows.map((r) => r.id));
    return {
      weekStart,
      weekEnd,
      mode: origin ? 'nearby' : 'major',
      radius: origin ? { value: radiusValue, unit } : null,
      shows: rows.map((r) => toSummary(r, days.get(r.id) ?? [], r.meters)),
    };
  }

  async detail(id: string, userId: string | null): Promise<ShowDetail> {
    const r = await this.base()
      .select([
        'shows.address_line',
        'shows.postal_code',
        'shows.website',
        sql<number>`ST_Y(shows.venue_point::geometry)`.as('lat'),
        sql<number>`ST_X(shows.venue_point::geometry)`.as('lng'),
        sql<null>`null`.as('meters'),
      ])
      .where('shows.id', '=', id)
      .executeTakeFirst();
    if (!r) throw new HttpError(404, 'not_found', 'Show not found');
    const days = (await this.daysFor([id])).get(id) ?? [];
    const registered = userId
      ? !!(await this.db.selectFrom('show_registrations').select('id').where('show_id', '=', id).where('user_id', '=', userId).executeTakeFirst())
      : false;
    return {
      ...toSummary(r, days, null),
      addressLine: r.address_line,
      postalCode: r.postal_code,
      website: r.website,
      lat: Number(r.lat),
      lng: Number(r.lng),
      price: this.business.showPassPrice[r.country],
      registered,
    };
  }

  async logo(id: string): Promise<string> {
    const r = await this.db.selectFrom('shows').select('logo_key').where('id', '=', id).where('hidden', '=', false).where('is_canary', '=', false).executeTakeFirst();
    if (!r?.logo_key) throw new HttpError(404, 'not_found', 'Logo not found');
    return r.logo_key;
  }

  /** Visible shows only: never hidden (removal requests) or canary records (Phase 6). */
  private base() {
    return this.db
      .selectFrom('shows')
      .select([
        'shows.id',
        'shows.name',
        'shows.status',
        'shows.logo_placeholder',
        'shows.first_day',
        'shows.last_day',
        'shows.timezone',
        'shows.venue_name',
        'shows.city',
        'shows.region',
        'shows.country',
        'shows.is_major',
        sql<string>`(select count(*) from show_registrations r where r.show_id = shows.id)`.as('attendees'),
      ])
      .where('shows.hidden', '=', false)
      .where('shows.is_canary', '=', false);
  }

  private async daysFor(ids: string[]) {
    const map = new Map<string, Array<{ date: string; opens: string | null; closes: string | null }>>();
    if (!ids.length) return map;
    const rows = await this.db.selectFrom('show_days').selectAll().where('show_id', 'in', ids).orderBy('day').execute();
    for (const d of rows) {
      const list = map.get(d.show_id) ?? [];
      list.push({ date: d.day, opens: d.opens_at?.slice(0, 5) ?? null, closes: d.closes_at?.slice(0, 5) ?? null });
      map.set(d.show_id, list);
    }
    return map;
  }
}

type BaseRow = {
  id: string;
  name: string;
  status: 'scheduled' | 'postponed' | 'cancelled';
  logo_placeholder: boolean;
  first_day: string;
  last_day: string;
  timezone: string;
  venue_name: string;
  city: string;
  region: string;
  country: 'US' | 'CA';
  is_major: boolean;
  attendees: string;
};

function toSummary(r: BaseRow, days: ShowSummary['days'], meters: number | null): ShowSummary {
  const km = meters === null || meters === undefined ? null : Number(meters) / 1000;
  return {
    id: r.id,
    name: r.name,
    status: r.status,
    logoUrl: `/shows/${r.id}/logo`,
    logoIsPlaceholder: r.logo_placeholder,
    firstDay: r.first_day,
    lastDay: r.last_day,
    days,
    timezone: r.timezone,
    venueName: r.venue_name,
    city: r.city,
    region: r.region,
    country: r.country,
    isMajor: r.is_major,
    distance: km === null ? null : { km: Math.round(km * 10) / 10, mi: Math.round((km / KM_PER_MI) * 10) / 10 },
    attendeeCount: Number(r.attendees),
  };
}
