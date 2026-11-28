import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ACCESS_COOKIE } from '../../plugins/auth.js';
import type { TokenService } from '../auth/tokens.js';
import { blockedReply, type AbuseService, type Requester } from './abuse.js';

declare module 'fastify' {
  interface FastifyRequest {
    requester?: Requester;
  }
}

const DEVICE = /^[A-Za-z0-9_-]{8,64}$/;

/** Decoy endpoints. No Plaaka client calls these (a test checks the client sources). */
export const HONEYPOT_PATHS = [
  '/shows/export',
  '/shows/all.json',
  '/v1/shows/export',
  '/api/v1/shows',
  '/cards/all',
  '/internal/attendees',
  '/internal/catalog/dump',
  '/admin',
  '/admin/users',
  '/graphql',
] as const;
/** Plausible-looking per-show decoys a scraper might guess. */
export const HONEYPOT_SHOW_PATHS = ['/shows/:id/attendees', '/shows/:id/cards', '/shows/:id/export'] as const;

/**
 * Wires the anti-scraper defenses (build prompt §14–15) into every request:
 *   onRequest     who is asking (IP, verified user, device), blocks, per-device/IP ceilings
 *   preValidation canary ids anywhere in params/query/body → honeypot
 *   onSend        404s on id routes, show-view and search volume → throttle (before the reply
 *                 leaves, so the next request already sees the block)
 */
export async function abusePlugin(app: FastifyInstance, abuse: AbuseService, tokens: TokenService) {
  async function identify(req: FastifyRequest): Promise<Requester> {
    const header = req.headers.authorization;
    const token = header?.startsWith('Bearer ') ? header.slice(7) : req.cookies?.[ACCESS_COOKIE];
    const claims = token ? await tokens.verifyAccess(token) : null;
    const raw = req.headers['x-plaaka-device'];
    const deviceId = typeof raw === 'string' && DEVICE.test(raw) ? raw : null;
    return { ip: req.ip, userId: claims?.sub ?? null, deviceId };
  }

  app.addHook('onRequest', async (req, reply) => {
    if (req.url === '/health' || req.url.startsWith('/health?')) return;
    const r = await identify(req);
    req.requester = r;
    if (r.deviceId && (await abuse.isBlocked('device', r.deviceId))) return blockedReply(reply, req);
    if (r.userId && (await abuse.isBlocked('user', r.userId))) {
      return reply.code(429).send({ error: { code: 'throttled', message: 'Too many requests from your account. Try again later.', requestId: req.id } });
    }
    // A signed-in, unbanned account isn't blocked by its IP (venue Wi-Fi is shared by everyone).
    if (!r.userId && (await abuse.isBlocked('ip', r.ip))) return blockedReply(reply, req);
    const over = await abuse.overLimit(r);
    if (over) return reply.code(429).send({ error: { code: 'rate_limited', message: 'Too many requests. Try again in a minute.', requestId: req.id } });
  });

  app.addHook('preValidation', async (req, reply) => {
    const canary = abuse.findCanary(req);
    if (!canary) return;
    await abuse.honeypotHit(req.requester ?? { ip: req.ip, userId: null, deviceId: null }, 'canary_record', `${req.method} ${req.url}`);
    // Looks like any other missing record.
    return reply.code(404).send({ error: { code: 'not_found', message: 'Not found', requestId: req.id } });
  });

  app.addHook('onSend', async (req, reply, payload) => {
    const r = req.requester;
    const route = req.routeOptions?.url;
    if (!r || !route) return payload;
    const params = (req.params ?? {}) as Record<string, string>;
    if (reply.statusCode === 404 && Object.keys(params).some((k) => /id$/i.test(k))) await abuse.observe(r, 'not_found_id', route);
    else if (req.method === 'GET' && route === '/shows/:id' && reply.statusCode === 200) await abuse.observe(r, 'show_view', route);
    else if (route === '/shows/:id/search') await abuse.observe(r, 'search', route);
    return payload;
  });

  // ---- Decoys --------------------------------------------------------------------------------
  const decoy = async (req: FastifyRequest) => {
    await abuse.honeypotHit(req.requester ?? { ip: req.ip, userId: null, deviceId: null }, 'honeypot_endpoint', `${req.method} ${req.url}`);
    // Plausible data built only from canary ids, so any follow-up request is caught too.
    const rows = await abuse.canaries();
    const shows = rows.filter((r) => r.kind === 'show');
    const users = rows.filter((r) => r.kind === 'user');
    const cards = rows.filter((r) => r.kind === 'card');
    return {
      shows: shows.map((s, i) => {
        const [name, place] = s.label.split('|');
        const [city, region] = (place ?? ', ').split(', ');
        return { id: s.id, name, city, region, attendeeCount: 40 + i * 13, logoUrl: `/shows/${s.id}/logo` };
      }),
      listings: cards.map((c, i) => ({ cardId: c.id, showId: shows[i % shows.length]?.id, owner: { userId: users[i % users.length]?.id, username: users[i % users.length]?.label }, description: c.label, image: `/shows/${shows[i % shows.length]?.id}/cards/${c.id}/images/front` })),
      next: null,
    };
  };
  for (const path of HONEYPOT_PATHS) app.route({ method: ['GET', 'POST'], url: path, handler: decoy });
  for (const path of HONEYPOT_SHOW_PATHS) app.get(path, decoy);

  // robots.txt: well-behaved crawlers stay out of the API entirely; scrapers that ignore it find the lure.
  app.get('/robots.txt', async (_req, reply) =>
    reply.type('text/plain').header('cache-control', 'public, max-age=86400').send('User-agent: *\nDisallow: /\nDisallow: /internal/\nDisallow: /shows/export\nDisallow: /admin/\n'),
  );
}
