import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Redis } from 'ioredis';
import { sql } from 'kysely';
import type { BusinessConfig } from '../../config.js';
import type { Db } from '../../db/index.js';
import { audit } from '../../lib/audit.js';
import { uuidv7 } from '../../lib/uuidv7.js';
import type { SessionService } from '../auth/sessions.js';

type Subject = { type: 'ip' | 'user' | 'device'; id: string };
export interface Requester {
  ip: string;
  userId: string | null;
  deviceId: string | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Fixed-window counters: Redis in production (shared across instances), memory in tests/dev. */
export interface Counters {
  incr(key: string, windowSeconds: number): Promise<number>;
}
export class RedisCounters implements Counters {
  constructor(private readonly redis: Redis) {}
  async incr(key: string, windowSeconds: number) {
    const k = `plaaka:abuse:${key}`;
    const n = await this.redis.incr(k);
    if (n === 1) await this.redis.expire(k, windowSeconds);
    return n;
  }
}
export class MemoryCounters implements Counters {
  private m = new Map<string, { n: number; exp: number }>();
  async incr(key: string, windowSeconds: number) {
    const now = Date.now();
    const v = this.m.get(key);
    if (!v || v.exp <= now) {
      this.m.set(key, { n: 1, exp: now + windowSeconds * 1000 });
      if (this.m.size > 50_000) for (const [k, x] of this.m) if (x.exp <= now) this.m.delete(k);
      return 1;
    }
    v.n += 1;
    return v.n;
  }
}

/**
 * Anti-scraper defenses (build prompt §15). Everything here is server-side; the apps contain no
 * decoys or hidden code. Honeypot endpoints and canary ids are never used by a real client, so a
 * request that touches one is automated: the account is banned and the IP and device are blocked.
 */
export class AbuseService {
  private canaryIds = new Set<string>();
  private blockCache = new Map<string, { until: number; checked: number }>();

  constructor(
    private readonly d: { db: Db; business: BusinessConfig; sessions: SessionService; counters: Counters; now: () => Date; log?: { warn: (o: object, m: string) => void } },
  ) {}

  private get cfg() {
    return this.d.business.abuse;
  }

  // ---- Canary records -----------------------------------------------------------------------

  /** Idempotent: makes sure there are canary shows, users and cards to plant in decoy responses. */
  async ensureCanaries(): Promise<void> {
    const want = { show: this.cfg.canaryShows, user: 4, card: this.cfg.canaryShows * 3 } as const;
    const have = await this.d.db.selectFrom('canaries').select(['kind', sql<number>`count(*)::int`.as('n')]).groupBy('kind').execute();
    const count = Object.fromEntries(have.map((r) => [r.kind, r.n])) as Record<string, number>;
    const rows: Array<{ id: string; kind: 'show' | 'user' | 'card'; label: string }> = [];
    for (const kind of ['show', 'user', 'card'] as const) {
      for (let i = count[kind] ?? 0; i < want[kind]; i++) rows.push({ id: uuidv7(), kind, label: decoyLabel(kind, i) });
    }
    if (rows.length) await this.d.db.insertInto('canaries').values(rows).execute();
    await this.loadCanaries();
  }

  async loadCanaries() {
    const rows = await this.d.db.selectFrom('canaries').select('id').execute();
    const manual = await this.d.db.selectFrom('shows').select('id').where('is_canary', '=', true).execute();
    this.canaryIds = new Set([...rows, ...manual].map((r) => r.id.toLowerCase()));
  }

  canaries() {
    return this.d.db.selectFrom('canaries').selectAll().orderBy('id').execute();
  }

  /** Any canary id in the route params, query string or JSON body. */
  findCanary(req: Pick<FastifyRequest, 'params' | 'query' | 'body'>): string | null {
    if (!this.canaryIds.size) return null;
    let found: string | null = null;
    const visit = (v: unknown, depth: number) => {
      if (found || depth > 4 || v == null) return;
      if (typeof v === 'string') {
        for (const part of v.length <= 400 ? v.split(',') : []) if (UUID.test(part.trim()) && this.canaryIds.has(part.trim().toLowerCase())) found = part.trim();
      } else if (Array.isArray(v)) v.slice(0, 200).forEach((x) => visit(x, depth + 1));
      else if (typeof v === 'object') Object.values(v as Record<string, unknown>).slice(0, 100).forEach((x) => visit(x, depth + 1));
    };
    visit(req.params, 0);
    visit(req.query, 0);
    visit(req.body, 0);
    return found;
  }

  // ---- Flags, blocks and bans -------------------------------------------------------------

  private subjects(r: Requester): Subject[] {
    return [{ type: 'ip', id: r.ip }, ...(r.userId ? [{ type: 'user' as const, id: r.userId }] : []), ...(r.deviceId ? [{ type: 'device' as const, id: r.deviceId }] : [])];
  }

  async flag(r: Requester, reason: string, path: string, meta: Record<string, unknown> = {}) {
    await this.d.db
      .insertInto('abuse_flags')
      .values(this.subjects(r).map((s) => ({ id: uuidv7(), subject_type: s.type, subject: s.id, reason, path: path.slice(0, 300), meta: JSON.stringify(meta) })))
      .execute();
  }

  async block(type: 'ip' | 'device' | 'user', subject: string, reason: string, minutes: number) {
    const until = new Date(this.d.now().getTime() + minutes * 60_000);
    await this.d.db
      .insertInto('abuse_blocks')
      .values({ subject_type: type, subject, reason, until })
      .onConflict((oc) => oc.columns(['subject_type', 'subject']).doUpdateSet({ reason, until: sql`greatest(abuse_blocks.until, excluded.until)` }))
      .execute();
    this.blockCache.delete(`${type}:${subject}`);
  }

  async unblock(type: 'ip' | 'device' | 'user', subject: string) {
    await this.d.db.deleteFrom('abuse_blocks').where('subject_type', '=', type).where('subject', '=', subject).execute();
    this.blockCache.delete(`${type}:${subject}`);
  }

  /** Cached for 15 s so the check costs nothing on normal traffic. */
  async isBlocked(type: 'ip' | 'device' | 'user', subject: string): Promise<boolean> {
    const key = `${type}:${subject}`;
    const now = this.d.now().getTime();
    const c = this.blockCache.get(key);
    if (c && now - c.checked < 15_000) return c.until > now;
    const row = await this.d.db.selectFrom('abuse_blocks').select('until').where('subject_type', '=', type).where('subject', '=', subject).executeTakeFirst();
    const until = row?.until.getTime() ?? 0;
    if (this.blockCache.size > 20_000) this.blockCache.clear();
    this.blockCache.set(key, { until, checked: now });
    return until > now;
  }

  /** Honeypot or canary: flag everything we know about the requester, ban the account, block IP and device. */
  async honeypotHit(r: Requester, reason: string, path: string) {
    await this.flag(r, reason, path);
    const hours = this.cfg.honeypotBlockHours;
    await this.block('ip', r.ip, reason, hours * 60);
    if (r.deviceId) await this.block('device', r.deviceId, reason, hours * 60);
    if (r.userId && this.cfg.banUsersOnHoneypot) {
      await this.d.db.updateTable('users').set({ banned_at: this.d.now(), ban_reason: `Automated: ${reason}` }).where('id', '=', r.userId).where('banned_at', 'is', null).execute();
      await this.d.sessions.revokeAllForUser(r.userId);
      await audit(this.d.db, 'user_banned', { userId: r.userId, ip: r.ip, meta: { by: 'honeypot', reason, path } });
    }
    await audit(this.d.db, 'honeypot_hit', { userId: r.userId, ip: r.ip, meta: { reason, path, device: r.deviceId } });
    this.d.log?.warn({ reason, path, ip: r.ip, userId: r.userId }, 'honeypot hit');
  }

  // ---- Bulk scraping detection ------------------------------------------------------------

  /**
   * Counts per subject (the account when signed in, otherwise the IP, so a venue's shared Wi-Fi
   * isn't punished for one person) and throttles when a pattern looks automated.
   */
  async observe(r: Requester, kind: 'not_found_id' | 'show_view' | 'search', path: string): Promise<void> {
    const subject: Subject = r.userId ? { type: 'user', id: r.userId } : { type: 'ip', id: r.ip };
    const { enumeration, volume } = this.cfg;
    const [limit, windowMin, reason] =
      kind === 'not_found_id' ? [enumeration.max404s, enumeration.windowMinutes, 'id_enumeration'] : kind === 'show_view' ? [volume.maxShowViews, volume.windowMinutes, 'bulk_show_views'] : [volume.maxSearches, volume.windowMinutes, 'bulk_search'];
    const n = await this.d.counters.incr(`${kind}:${subject.type}:${subject.id}`, windowMin * 60);
    if (n === limit + 1) {
      await this.flag(r, reason, path, { count: n, windowMinutes: windowMin });
      await this.block(subject.type, subject.id, reason, this.cfg.throttleMinutes);
      if (r.deviceId) await this.block('device', r.deviceId, reason, this.cfg.throttleMinutes);
      this.d.log?.warn({ reason, subject }, 'scraping pattern throttled');
    }
  }

  /** Per-device and per-IP request ceilings, on top of the per-user/IP limiter. */
  async overLimit(r: Requester): Promise<'device' | 'ip' | null> {
    const minute = Math.floor(this.d.now().getTime() / 60_000);
    if (r.deviceId && (await this.d.counters.incr(`rl:device:${r.deviceId}:${minute}`, 61)) > this.cfg.perDevicePerMinute) return 'device';
    if ((await this.d.counters.incr(`rl:ip:${r.ip}:${minute}`, 61)) > this.cfg.perIpPerMinute) return 'ip';
    return null;
  }
}

export const blockedReply = (reply: FastifyReply, req: FastifyRequest) =>
  reply.code(403).send({ error: { code: 'blocked', message: 'Access has been blocked because of unusual activity. If you think this is a mistake, contact support@plaaka.com.', requestId: req.id } });

const CITIES = ['Columbus, OH', 'Sacramento, CA', 'Raleigh, NC', 'Spokane, WA', 'Tulsa, OK', 'Hamilton, ON', 'Boise, ID', 'Albany, NY', 'Madison, WI', 'Halifax, NS'];
function decoyLabel(kind: 'show' | 'user' | 'card', i: number): string {
  if (kind === 'show') return `${['Riverside', 'Northgate', 'Lakeshore', 'Summit', 'Heritage', 'Crossroads'][i % 6]} Card & Collectibles Expo|${CITIES[i % CITIES.length]}`;
  if (kind === 'user') return `${['slabhunter', 'waxpacker', 'rookiecards', 'gradedgems'][i % 4]}${100 + i * 37}`;
  return ['1993 SP Derek Jeter #279', '1986 Fleer Michael Jordan #57', '2003 Topps Chrome LeBron James #111', '1999 Pokémon Base Set Charizard #4', '2018 Prizm Luka Dončić #280', '1952 Topps Mickey Mantle #311'][i % 6]!;
}
