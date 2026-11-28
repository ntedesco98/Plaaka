import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HONEYPOT_PATHS, HONEYPOT_SHOW_PATHS } from './modules/abuse/plugin.js';
import { uuidv7 } from './lib/uuidv7.js';
import { createHarness, type Harness } from './test/harness.js';

// Low thresholds so the tests can trip them quickly.
const base = JSON.parse(readFileSync(new URL('../../../config/business.json', import.meta.url), 'utf8'));
const cfgDir = mkdtempSync(join(tmpdir(), 'plaaka-abuse-'));
writeFileSync(
  join(cfgDir, 'business.json'),
  JSON.stringify({ ...base, abuse: { ...base.abuse, enumeration: { windowMinutes: 10, max404s: 5 }, perDevicePerMinute: 20, perIpPerMinute: 10_000 } }),
);

let h: Harness;
let ipN = 0;
const freshIp = () => `10.77.${Math.floor(++ipN / 250)}.${ipN % 250}`;
beforeAll(async () => {
  h = await createHarness({ env: { BUSINESS_CONFIG_PATH: join(cfgDir, 'business.json') } });
});
afterAll(() => h.close());

async function user() {
  const u = await h.signupVerified();
  const s = await h.loginMobile(u.email, u.password);
  return { id: s.user.id, headers: { authorization: `Bearer ${s.accessToken}` } };
}

describe('honeypot endpoints', () => {
  it('anonymous hit: returns plausible decoy data, flags and blocks the IP', async () => {
    const ip = freshIp();
    expect((await h.req({ method: 'GET', url: '/shows', ip })).statusCode).toBe(200);
    const r = await h.req({ method: 'GET', url: '/shows/export', ip });
    expect(r.statusCode).toBe(200);
    const body = r.json();
    expect(body.shows.length).toBeGreaterThan(0);
    expect(body.listings[0]).toMatchObject({ owner: { username: expect.any(String) }, description: expect.any(String) });
    const next = await h.req({ method: 'GET', url: '/shows', ip });
    expect(next.statusCode).toBe(403);
    expect(next.json().error.code).toBe('blocked');
    const flags = await h.db.selectFrom('abuse_flags').selectAll().where('subject', '=', ip).execute();
    expect(flags[0]).toMatchObject({ subject_type: 'ip', reason: 'honeypot_endpoint' });
    expect(await h.db.selectFrom('audit_log').select('event').where('event', '=', 'honeypot_hit').execute()).not.toHaveLength(0);
    // Other people are unaffected.
    expect((await h.req({ method: 'GET', url: '/shows', ip: freshIp() })).statusCode).toBe(200);
  });

  it('signed-in hit: the account is banned and signed out everywhere, and the device is blocked', async () => {
    const u = await user();
    const device = 'dev_' + 'a'.repeat(20);
    const r = await h.req({ method: 'GET', url: `/shows/${uuidv7()}/attendees`, headers: { ...u.headers, 'x-plaaka-device': device }, ip: freshIp() });
    expect(r.statusCode).toBe(200);
    const row = await h.db.selectFrom('users').select(['banned_at', 'ban_reason']).where('id', '=', u.id).executeTakeFirstOrThrow();
    expect(row.banned_at).not.toBeNull();
    expect(row.ban_reason).toBe('Automated: honeypot_endpoint');
    expect((await h.req({ method: 'GET', url: '/me', headers: u.headers, ip: freshIp() })).statusCode).toBeGreaterThanOrEqual(401);
    // The device stays blocked even from a new IP and without the account.
    expect((await h.req({ method: 'GET', url: '/shows', headers: { 'x-plaaka-device': device }, ip: freshIp() })).json().error.code).toBe('blocked');
  });

  it('robots.txt keeps polite crawlers out of the API', async () => {
    const r = await h.req({ method: 'GET', url: '/robots.txt', ip: freshIp() });
    expect(r.body).toContain('Disallow: /');
  });
});

describe('canary records', () => {
  it('using an id that only appears in decoy data is caught, even later and from elsewhere', async () => {
    const decoy = (await h.req({ method: 'GET', url: '/cards/all', ip: freshIp() })).json();
    const ip = freshIp();
    const r = await h.req({ method: 'GET', url: `/shows/${decoy.shows[0].id}`, ip });
    expect(r.statusCode).toBe(404); // looks like any missing record
    expect((await h.req({ method: 'GET', url: '/shows', ip })).statusCode).toBe(403);
    const flag = await h.db.selectFrom('abuse_flags').select('reason').where('subject', '=', ip).executeTakeFirstOrThrow();
    expect(flag.reason).toBe('canary_record');
  });

  it('canary user ids in a JSON body (starting a chat) ban the account', async () => {
    const u = await user();
    const canaryUser = (await h.db.selectFrom('canaries').select('id').where('kind', '=', 'user').executeTakeFirstOrThrow()).id;
    const r = await h.req({ method: 'POST', url: `/shows/${uuidv7()}/conversations`, headers: u.headers, payload: { userId: canaryUser }, ip: freshIp() });
    expect(r.statusCode).toBe(404);
    expect((await h.db.selectFrom('users').select('banned_at').where('id', '=', u.id).executeTakeFirstOrThrow()).banned_at).not.toBeNull();
  });

  it('canary data never reaches real users: not in real tables, not in any real response', async () => {
    const ids = (await h.db.selectFrom('canaries').select('id').execute()).map((r) => r.id);
    expect(ids.length).toBeGreaterThanOrEqual(10);
    for (const t of ['shows', 'users', 'cards'] as const) expect(await h.db.selectFrom(t).select('id').where('id', 'in', ids).execute()).toEqual([]);
    const u = await user();
    const bodies = await Promise.all(['/shows', '/shows?mode=all', '/me', '/cards', '/me/registrations'].map((url) => h.req({ method: 'GET', url, headers: u.headers, ip: freshIp() }).then((r) => r.body)));
    for (const b of bodies) for (const id of ids) expect(b).not.toContain(id);
  });
});

describe('scraping patterns and limits', () => {
  it('sequential/guessed ids (many 404s) throttle the IP', async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i++) expect((await h.req({ method: 'GET', url: `/shows/${uuidv7()}`, ip })).statusCode).toBe(404);
    await h.req({ method: 'GET', url: `/shows/${uuidv7()}`, ip }); // 6th trips it
    expect((await h.req({ method: 'GET', url: '/shows', ip })).statusCode).toBe(403);
    const f = await h.db.selectFrom('abuse_flags').select('reason').where('subject', '=', ip).executeTakeFirstOrThrow();
    expect(f.reason).toBe('id_enumeration');
  });

  it('signed-in accounts are judged on their own, not by a shared (venue) IP', async () => {
    const ip = freshIp();
    await h.app.abuse!.block('ip', ip, 'test', 60);
    const u = await user();
    expect((await h.req({ method: 'GET', url: '/me', headers: u.headers, ip })).statusCode).toBe(200);
    expect((await h.req({ method: 'GET', url: '/shows', ip })).statusCode).toBe(403);
    // A signed-in enumerator is throttled as an account (429), and other accounts on that IP keep working.
    for (let i = 0; i < 6; i++) await h.req({ method: 'GET', url: `/cards/${uuidv7()}`, headers: u.headers, ip });
    expect((await h.req({ method: 'GET', url: '/me', headers: u.headers, ip })).json().error.code).toBe('throttled');
    const other = await user();
    expect((await h.req({ method: 'GET', url: '/me', headers: other.headers, ip })).statusCode).toBe(200);
  });

  it('per-device rate limit', async () => {
    const device = 'dev_' + 'b'.repeat(20);
    const codes: number[] = [];
    for (let i = 0; i < 22; i++) codes.push((await h.req({ method: 'GET', url: '/health', headers: { 'x-plaaka-device': device }, ip: freshIp() })).statusCode);
    // /health is exempt (load balancers), so use a real route.
    for (let i = 0; i < 22; i++) codes.push((await h.req({ method: 'GET', url: '/shows', headers: { 'x-plaaka-device': device }, ip: freshIp() })).statusCode);
    expect(codes.slice(0, 22).every((c) => c === 200)).toBe(true);
    expect(codes.slice(22)).toContain(429);
  });
});

describe('no decoys in client code (build prompt §15: no hidden code in the apps)', () => {
  it('no web, mobile or api-client source references a honeypot path', () => {
    const roots = ['../../web/src', '../../mobile/src', '../../../packages/api-client/src'].map((p) => new URL(p, import.meta.url).pathname);
    const files: string[] = [];
    const walk = (d: string) => {
      for (const e of readdirSync(d)) {
        const p = join(d, e);
        if (statSync(p).isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e)) files.push(p);
      }
    };
    roots.forEach(walk);
    expect(files.length).toBeGreaterThan(50);
    const needles = HONEYPOT_PATHS.filter((p) => p !== '/admin');
    // Per-show decoys, e.g. `/shows/${id}/attendees` exactly (real routes like /shows/:id/cards/:cardId/… continue).
    const showDecoy = new RegExp(`/shows/\\$\\{[^}]+\\}(${HONEYPOT_SHOW_PATHS.map((p) => p.replace('/shows/:id', '')).join('|')})[\\x60'"?]`);
    for (const f of files) {
      const src = readFileSync(f, 'utf8');
      for (const n of needles) expect(src.includes(`'${n}`) || src.includes(`\`${n}`) || src.includes(`"${n}`), `${f} references ${n}`).toBe(false);
      expect(showDecoy.test(src), `${f} references a per-show decoy`).toBe(false);
    }
  });
});
