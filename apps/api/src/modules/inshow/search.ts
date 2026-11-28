import { createHash } from 'node:crypto';
import { sql, type RawBuilder } from 'kysely';
import { showSearchQuery, type CardDetails, type ListingOwner, type ShowListing } from '@plaaka/validation';
import type { z } from 'zod';
import type { Db } from '../../db/index.js';
import { identityKey, missingIdentityFields } from '../catalog/identity.js';

export type ParsedSearch = z.output<typeof showSearchQuery>;

/**
 * In-show search (build prompt §9). Postgres full-text + trigram behind an interface, so it can be
 * swapped for Meilisearch or Typesense later. Callers must already have checked that the viewer
 * has access to the show today; this only decides what that viewer may see.
 */
export interface ShowSearchIndex {
  search(showId: string, viewerId: string, q: ParsedSearch): Promise<{ listings: ShowListing[]; total: number }>;
  owners(showId: string, viewerId: string, key: string): Promise<{ listing: ShowListing; owners: ListingOwner[] } | null>;
  /** Storage key of a card image, if the viewer may see this card at this show right now. */
  visibleImage(showId: string, viewerId: string, cardId: string, side: 'front' | 'back' | 'front_thumb' | 'back_thumb'): Promise<string | null>;
}

interface Row {
  card_id: string;
  user_id: string;
  username: string;
  is_vendor: boolean;
  table_number: string | null;
  details: CardDetails;
  description: string;
  graded: boolean;
  grading_company: string | null;
  grade: string | null;
  cert_number: string | null;
  condition_note: string | null;
  asking_price_minor: number | null;
  asking_currency: 'USD' | 'CAD' | null;
  front_key: string;
  back_key: string;
  front_thumb_key: string;
  back_thumb_key: string;
  cat_id: string | null;
  identity_key: string | null;
  cat_name: string | null;
  cat_year: number | null;
  cat_manufacturer: string | null;
  cat_set: string | null;
  cat_number: string | null;
  cat_parallel: string | null;
  cat_category: 'sports' | 'non_sports' | 'tcg' | null;
  cat_sport: string | null;
  cat_image: string | null;
  score: number;
}

const like = (s: string) => `%${s.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
const MAX_ROWS = 5000;

export class PostgresShowSearch implements ShowSearchIndex {
  constructor(private readonly db: Db, private readonly now: () => Date) {}

  /**
   * Cards made visible for this show, by owners verified in the zone today (paid, checked in,
   * access not expired), not banned, and with no block in either direction (build prompt §9, §11).
   */
  private async rows(showId: string, viewerId: string, filters: RawBuilder<unknown>[], score: RawBuilder<number>): Promise<Row[]> {
    const now = this.now();
    const where = filters.length ? sql`and ${sql.join(filters, sql` and `)}` : sql``;
    const res = await sql<Row>`
      select k.id as card_id, k.user_id, u.username, r.is_vendor, r.table_number, k.details, k.description,
             k.graded, k.grading_company, k.grade, k.cert_number, k.condition_note, k.asking_price_minor, k.asking_currency,
             k.front_key, k.back_key, k.front_thumb_key, k.back_thumb_key,
             cc.id as cat_id, cc.identity_key, cc.name as cat_name, cc.year as cat_year, cc.manufacturer as cat_manufacturer,
             cc.set_name as cat_set, cc.card_number as cat_number, cc.parallel as cat_parallel, cc.category as cat_category,
             cc.sport_or_game as cat_sport, cc.image_url as cat_image,
             ${score} as score
      from show_registrations r
      join users u on u.id = r.user_id and u.banned_at is null
      join show_passes p on p.user_id = r.user_id and p.show_id = r.show_id and p.status = 'paid'
      join show_checkins c on c.user_id = r.user_id and c.show_id = r.show_id and c.access_until > ${now}
      join registration_cards rc on rc.registration_id = r.id
      join cards k on k.id = rc.card_id and k.status = 'identified' and k.user_id = r.user_id
      left join catalog_cards cc on cc.id = k.catalog_card_id
      where r.show_id = ${showId}
        and r.user_id <> ${viewerId}
        and not exists (
          select 1 from blocks b
          where (b.blocker_id = r.user_id and b.blocked_id = ${viewerId}) or (b.blocker_id = ${viewerId} and b.blocked_id = r.user_id)
        )
        ${where}
      limit ${MAX_ROWS}`.execute(this.db);
    return res.rows;
  }

  private async filtered(showId: string, viewerId: string, q: ParsedSearch): Promise<Row[]> {
    const f: RawBuilder<unknown>[] = [];
    const name = sql`coalesce(cc.name, k.details->>'name', '')`;
    const doc = sql`concat_ws(' ', ${name}, cc.team, k.details->>'team', coalesce(cc.set_name, k.details->>'setName'), coalesce(cc.manufacturer, k.details->>'manufacturer'), k.description)`;
    let score: RawBuilder<number> = sql<number>`0`;
    if (q.q) {
      const tsq = sql`websearch_to_tsquery('simple', ${q.q})`;
      f.push(sql`(to_tsvector('simple', ${doc}) @@ ${tsq} or word_similarity(${q.q}, ${name}) >= 0.45 or word_similarity(${q.q}, k.description) >= 0.5)`);
      score = sql<number>`(ts_rank(to_tsvector('simple', ${doc}), ${tsq}) + word_similarity(${q.q}, ${name}) * 2)`;
    }
    if (q.category) f.push(sql`coalesce(cc.category, k.details->>'category') = ${q.category}`);
    if (q.sportOrGame) f.push(sql`coalesce(cc.sport_or_game, k.details->>'sportOrGame') ilike ${like(q.sportOrGame)}`);
    const year = sql`coalesce(cc.year, (k.details->>'year')::int)`;
    if (q.yearFrom !== undefined) f.push(sql`${year} >= ${q.yearFrom}`);
    if (q.yearTo !== undefined) f.push(sql`${year} <= ${q.yearTo}`);
    if (q.set) f.push(sql`coalesce(cc.set_name, k.details->>'setName') ilike ${like(q.set)}`);
    if (q.parallel) f.push(sql`coalesce(cc.parallel, k.details->>'parallel', 'Base') ilike ${like(q.parallel)}`);
    if (q.graded) f.push(sql`k.graded = ${q.graded === 'graded'}`);
    if (q.gradingCompany) f.push(sql`k.grading_company ilike ${q.gradingCompany}`);
    if (q.grade) f.push(sql`k.grade = ${q.grade}`);
    if (q.priceMin !== undefined || q.priceMax !== undefined) {
      // Prices compare in the show's currency.
      f.push(sql`k.asking_currency = (select case when s.country = 'CA' then 'CAD' else 'USD' end from shows s where s.id = r.show_id)`);
      if (q.priceMin !== undefined) f.push(sql`k.asking_price_minor >= ${q.priceMin}`);
      if (q.priceMax !== undefined) f.push(sql`k.asking_price_minor <= ${q.priceMax}`);
    }
    if (q.vendorsOnly) f.push(sql`r.is_vendor and r.table_number is not null`);
    return this.rows(showId, viewerId, f, score);
  }

  async search(showId: string, viewerId: string, q: ParsedSearch) {
    const groups = group(await this.filtered(showId, viewerId, q));
    const sorted = [...groups.values()].sort((a, b) => b.score - a.score || b.listing.ownerCount - a.listing.ownerCount || a.listing.name.localeCompare(b.listing.name));
    return { listings: sorted.slice(q.offset, q.offset + q.limit).map((g) => g.listing), total: sorted.length };
  }

  async owners(showId: string, viewerId: string, key: string) {
    if (!/^[ik]_[A-Za-z0-9_-]{6,64}$/.test(key)) return null;
    const rows = await this.rows(showId, viewerId, key.startsWith('k_') ? [sql`k.id::text = ${key.slice(2)}`] : [], sql<number>`0`);
    const g = group(rows).get(key);
    if (!g) return null;
    const owners = g.rows
      .map((r): ListingOwner => {
        const img = (side: string) => `/shows/${showId}/cards/${r.card_id}/images/${side}`;
        return {
          userId: r.user_id,
          username: r.username,
          vendor: r.is_vendor && r.table_number ? { tableNumber: r.table_number } : null,
          cardId: r.card_id,
          description: r.description,
          images: { front: img('front'), back: img('back'), frontThumb: img('front_thumb'), backThumb: img('back_thumb') },
          grading: { graded: r.graded, company: r.grading_company, grade: r.grade, certNumber: r.cert_number },
          conditionNote: r.condition_note,
          askingPrice: r.asking_price_minor !== null && r.asking_currency ? { amountMinor: r.asking_price_minor, currency: r.asking_currency } : null,
        };
      })
      // Vendors first (they have a table to walk to), then cheapest.
      .sort((a, b) => Number(!!b.vendor) - Number(!!a.vendor) || (a.askingPrice?.amountMinor ?? Infinity) - (b.askingPrice?.amountMinor ?? Infinity) || a.username.localeCompare(b.username));
    return { listing: g.listing, owners };
  }

  async visibleImage(showId: string, viewerId: string, cardId: string, side: 'front' | 'back' | 'front_thumb' | 'back_thumb') {
    const [r] = await this.rows(showId, viewerId, [sql`k.id = ${cardId}`], sql<number>`0`);
    if (!r) return null;
    return { front: r.front_key, back: r.back_key, front_thumb: r.front_thumb_key, back_thumb: r.back_thumb_key }[side];
  }
}

/** Exact identity (build prompt §5): every copy of the same card becomes one listing. */
export function listingKey(r: Pick<Row, 'identity_key' | 'details' | 'card_id'>): string {
  const d = r.details ?? {};
  const complete = !missingIdentityFields({ ...d, name: d.name ?? 'x' }).length;
  const identity = r.identity_key ?? (complete ? identityKey({ year: d.year ?? null, manufacturer: d.manufacturer ?? '', setName: d.setName ?? '', cardNumber: d.cardNumber ?? '', parallel: d.parallel ?? '' }) : null);
  if (!identity) return `k_${r.card_id}`;
  return `i_${createHash('sha256').update(identity).digest('base64url').slice(0, 22)}`;
}

function group(rows: Row[]) {
  const out = new Map<string, { listing: ShowListing; rows: Row[]; score: number }>();
  for (const r of rows) {
    const key = listingKey(r);
    const g = out.get(key);
    if (g) {
      g.rows.push(r);
      g.score = Math.max(g.score, Number(r.score));
    } else {
      out.set(key, { listing: toListing(key, r), rows: [r], score: Number(r.score) });
    }
  }
  for (const g of out.values()) {
    const users = new Set(g.rows.map((r) => r.user_id));
    const vendors = new Set(g.rows.filter((r) => r.is_vendor && r.table_number).map((r) => r.user_id));
    const priced = g.rows.filter((r) => r.asking_price_minor !== null && r.asking_currency);
    const low = priced.sort((a, b) => a.asking_price_minor! - b.asking_price_minor!)[0];
    // Prefer catalog data and image when any copy is linked to the catalog.
    const cat = g.rows.find((r) => r.cat_id);
    g.listing = {
      ...(cat ? toListing(g.listing.key, cat) : g.listing),
      ownerCount: users.size,
      vendorCount: vendors.size,
      lowestPrice: low ? { amountMinor: low.asking_price_minor!, currency: low.asking_currency! } : null,
    };
  }
  return out;
}

function toListing(key: string, r: Row): ShowListing {
  const d = r.details ?? {};
  const year = r.cat_year ?? d.year ?? null;
  const set = r.cat_set ?? d.setName ?? null;
  const number = r.cat_number ?? d.cardNumber ?? null;
  const parallel = r.cat_parallel ?? d.parallel ?? null;
  const title = [[year, set, number ? `#${number.replace(/^#/, '')}` : null].filter(Boolean).join(' '), parallel && !/^base$/i.test(parallel) ? parallel : null].filter(Boolean).join(' · ');
  return {
    key,
    name: r.cat_name ?? d.name ?? r.description,
    title: title || r.description,
    category: r.cat_category ?? d.category ?? null,
    sportOrGame: r.cat_sport ?? d.sportOrGame ?? null,
    year,
    imageUrl: r.cat_image,
    ownerCount: 1,
    vendorCount: 0,
    lowestPrice: null,
  };
}
