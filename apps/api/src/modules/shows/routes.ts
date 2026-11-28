import type { FastifyInstance, FastifyRequest } from 'fastify';
import { correctionRequest, showsQuery, uuidV7 } from '@plaaka/validation';
import { HttpError } from '../../lib/errors.js';
import { uuidv7 } from '../../lib/uuidv7.js';
import type { AccountContext } from '../auth/context.js';
import { ShowService } from './service.js';

/** Signed-in user if a valid session is present; anonymous otherwise (show browsing is public). */
async function optionalUser(req: FastifyRequest, ctx: AccountContext): Promise<string | null> {
  if (!req.headers.authorization && !req.cookies['__Host-plaaka_at']) return null;
  try {
    await ctx.requireAuth(req, {} as never);
    return req.userId ?? null;
  } catch {
    return null;
  }
}

export async function showRoutes(app: FastifyInstance, ctx: AccountContext, today: () => string = () => new Date().toISOString().slice(0, 10)) {
  const shows = new ShowService(ctx.db, app.business);
  const id = (raw: string) => {
    if (!uuidV7.safeParse(raw).success) throw new HttpError(404, 'not_found', 'Show not found');
    return raw;
  };

  app.get('/shows', async (req) => {
    const q = showsQuery.parse(req.query);
    let origin = q.lat !== undefined && q.lng !== undefined ? { lat: q.lat, lng: q.lng } : null;
    if (!origin) {
      const userId = await optionalUser(req, ctx);
      if (userId) origin = await shows.userPoint(userId);
    }
    return shows.week(q, origin, today());
  });

  app.get<{ Params: { id: string } }>('/shows/:id', async (req) => shows.detail(id(req.params.id), await optionalUser(req, ctx)));

  app.get<{ Params: { id: string } }>('/shows/:id/logo', async (req, reply) => {
    const buf = await ctx.storage.get(await shows.logo(id(req.params.id)));
    if (!buf) throw new HttpError(404, 'not_found', 'Logo not found');
    // Logos are public; a separate origin may display them.
    return reply.header('content-type', 'image/png').header('cache-control', 'public, max-age=86400').header('cross-origin-resource-policy', 'cross-origin').send(buf);
  });

  /** "Request a correction or removal" (build prompt §6). Stored and emailed to the support inbox. */
  app.post<{ Params: { id: string } }>('/shows/:id/corrections', { config: { rateLimit: { max: 5, timeWindow: '1 hour' } } }, async (req, reply) => {
    const showId = id(req.params.id);
    const body = correctionRequest.parse(req.body);
    const show = await ctx.db.selectFrom('shows').select(['name']).where('id', '=', showId).where('hidden', '=', false).executeTakeFirst();
    if (!show) throw new HttpError(404, 'not_found', 'Show not found');
    const userId = await optionalUser(req, ctx);
    await ctx.db
      .insertInto('show_correction_requests')
      .values({ id: uuidv7(), show_id: showId, user_id: userId, kind: body.kind, message: body.message, contact_email: body.email ?? null })
      .execute();
    if (ctx.env.SUPPORT_INBOX_EMAIL) {
      await ctx.mailer.send({
        to: ctx.env.SUPPORT_INBOX_EMAIL,
        subject: `[Show ${body.kind}] ${show.name}`,
        text: `Show: ${show.name} (${showId})\nKind: ${body.kind}\nFrom: ${body.email ?? (userId ? `user ${userId}` : 'anonymous')}\n\n${body.message}`,
      });
    }
    return reply.code(202).send({ status: 'received' });
  });

  app.get('/me/notifications', { preHandler: ctx.requireAuth }, async (req) => {
    const rows = await ctx.db.selectFrom('notifications').selectAll().where('user_id', '=', req.userId!).orderBy('created_at', 'desc').limit(50).execute();
    return { notifications: rows.map((n) => ({ id: n.id, showId: n.show_id, kind: n.kind, message: n.message, read: !!n.read_at, createdAt: n.created_at.toISOString() })) };
  });

  app.post<{ Params: { id: string } }>('/me/notifications/:id/read', { preHandler: ctx.requireAuth }, async (req, reply) => {
    await ctx.db.updateTable('notifications').set({ read_at: new Date() }).where('id', '=', req.params.id).where('user_id', '=', req.userId!).execute();
    return reply.code(204).send();
  });
}
