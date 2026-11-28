import type { FastifyInstance } from 'fastify';
import { blockRequest, publicKeyRequest, reportRequest, sendMessageRequest, showSearchQuery, startConversationRequest, uuidV7 } from '@plaaka/validation';
import { HttpError } from '../../lib/errors.js';
import type { AttendanceService } from '../attendance/service.js';
import type { AccountContext } from '../auth/context.js';
import type { ChatService } from './chat.js';
import type { ShowSearchIndex } from './search.js';

const SIDES = new Set(['front', 'back', 'front_thumb', 'back_thumb']);

export async function inShowRoutes(app: FastifyInstance, ctx: AccountContext, deps: { attendance: AttendanceService; search: ShowSearchIndex; chat: ChatService }) {
  const { attendance, search, chat } = deps;
  const auth = { preHandler: ctx.requireAuth };
  const uuid = (raw: string, what = 'Not found') => {
    if (!uuidV7.safeParse(raw).success) throw new HttpError(404, 'not_found', what);
    return raw;
  };
  /** In-show screens are for attendees verified in the zone today (build prompt §9). */
  async function requireAccess(userId: string, showId: string) {
    const a = await attendance.access(userId, showId);
    if (!a.active) throw new HttpError(403, 'no_access', 'Check in at the show to see attendees’ cards.');
  }

  // ---- Search ----
  app.get<{ Params: { id: string } }>('/shows/:id/search', { ...auth, config: { rateLimit: { max: 120, timeWindow: '1 minute' }, attest: true } }, async (req) => {
    const showId = uuid(req.params.id, 'Show not found');
    await requireAccess(req.userId!, showId);
    const q = showSearchQuery.parse(req.query);
    const r = await search.search(showId, req.userId!, q);
    return { ...r, limit: q.limit, offset: q.offset };
  });
  app.get<{ Params: { id: string; key: string } }>('/shows/:id/listings/:key', { ...auth, config: { attest: true } }, async (req) => {
    const showId = uuid(req.params.id, 'Show not found');
    await requireAccess(req.userId!, showId);
    const r = await search.owners(showId, req.userId!, req.params.key);
    if (!r) throw new HttpError(404, 'not_found', 'No one at the show has this card right now.');
    return r;
  });
  app.get<{ Params: { id: string; cardId: string; side: string } }>('/shows/:id/cards/:cardId/images/:side', { ...auth, config: { rateLimit: { max: 1200, timeWindow: '1 minute' } } }, async (req, reply) => {
    const showId = uuid(req.params.id);
    const cardId = uuid(req.params.cardId);
    if (!SIDES.has(req.params.side)) throw new HttpError(404, 'not_found', 'Image not found');
    await requireAccess(req.userId!, showId);
    const key = await search.visibleImage(showId, req.userId!, cardId, req.params.side as 'front');
    const buf = key ? await ctx.storage.get(key) : null;
    if (!buf) throw new HttpError(404, 'not_found', 'Image not found');
    return reply.header('content-type', 'image/jpeg').header('cache-control', 'private, no-store').send(buf);
  });

  // ---- Keys ----
  app.put('/me/chat-key', { ...auth, config: { attest: true } }, async (req) => chat.setKey(req.userId!, publicKeyRequest.parse(req.body).publicKey));

  // ---- Conversations ----
  app.post<{ Params: { id: string } }>('/shows/:id/conversations', { ...auth, config: { rateLimit: { max: 60, timeWindow: '1 hour' }, attest: true } }, async (req) =>
    chat.start(uuid(req.params.id, 'Show not found'), req.userId!, startConversationRequest.parse(req.body).userId),
  );
  app.get<{ Params: { id: string } }>('/shows/:id/conversations', auth, async (req) => ({ conversations: await chat.list(uuid(req.params.id, 'Show not found'), req.userId!) }));
  app.get<{ Params: { cid: string } }>('/conversations/:cid', auth, async (req) => chat.get(uuid(req.params.cid), req.userId!));
  app.get<{ Params: { cid: string }; Querystring: { after?: string } }>('/conversations/:cid/messages', { ...auth, config: { rateLimit: { max: 120, timeWindow: '1 minute' } } }, async (req) => {
    const after = req.query.after && uuidV7.safeParse(req.query.after).success ? req.query.after : undefined;
    return chat.messages(uuid(req.params.cid), req.userId!, after);
  });
  app.post<{ Params: { cid: string } }>('/conversations/:cid/messages', { ...auth, config: { rateLimit: { max: 30, timeWindow: '1 minute' }, attest: true }, bodyLimit: 32 * 1024 }, async (req, reply) =>
    reply.code(201).send(await chat.send(uuid(req.params.cid), req.userId!, sendMessageRequest.parse(req.body), req.ip)),
  );

  // ---- Block and report ----
  app.post('/blocks', auth, async (req, reply) => {
    await chat.block(req.userId!, blockRequest.parse(req.body).userId);
    return reply.code(204).send();
  });
  app.delete<{ Params: { userId: string } }>('/blocks/:userId', auth, async (req, reply) => {
    await chat.unblock(req.userId!, uuid(req.params.userId));
    return reply.code(204).send();
  });
  app.get('/me/blocks', auth, async (req) => chat.blocks(req.userId!));
  app.post('/reports', { ...auth, config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (req, reply) => {
    const body = reportRequest.parse(req.body);
    return reply.code(201).send(await chat.report(req.userId!, body, req.ip));
  });
}
