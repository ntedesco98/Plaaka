import type { FastifyInstance } from 'fastify';
import { locationFix, passCheckoutConfirm, passCheckoutRequest, prepayConfirmRequest, registrationRequest, storePurchaseRequest, uuidV7 } from '@plaaka/validation';
import { HttpError } from '../../lib/errors.js';
import type { AccountContext } from '../auth/context.js';
import type { AttendanceService } from './service.js';

export async function attendanceRoutes(app: FastifyInstance, ctx: AccountContext, svc: AttendanceService) {
  const auth = { preHandler: ctx.requireAuth };
  const id = (raw: string) => {
    if (!uuidV7.safeParse(raw).success) throw new HttpError(404, 'not_found', 'Show not found');
    return raw;
  };
  // Location endpoints are hot during a show; limit per IP generously, and per route.
  const fixLimit = { rateLimit: { max: 60, timeWindow: '1 minute' }, attest: true };

  app.get<{ Params: { id: string } }>('/shows/:id/registration', auth, async (req) => svc.view(req.userId!, id(req.params.id)));
  app.post<{ Params: { id: string } }>('/shows/:id/registration', auth, async (req, reply) => reply.code(201).send(await svc.register(req.userId!, id(req.params.id), registrationRequest.parse(req.body ?? {}))));
  app.patch<{ Params: { id: string } }>('/shows/:id/registration', auth, async (req) => svc.update(req.userId!, id(req.params.id), registrationRequest.parse(req.body)));
  app.delete<{ Params: { id: string } }>('/shows/:id/registration', auth, async (req, reply) => {
    await svc.unregister(req.userId!, id(req.params.id));
    return reply.code(204).send();
  });

  app.post<{ Params: { id: string } }>('/shows/:id/registration/prepay', auth, async (req) => svc.startPrepay(req.userId!, id(req.params.id)));
  app.post<{ Params: { id: string } }>('/shows/:id/registration/prepay/confirm', auth, async (req) => {
    const b = prepayConfirmRequest.parse(req.body);
    return svc.confirmPrepay(req.userId!, id(req.params.id), b.setupIntentId, b.consentVersion, req.ip);
  });

  /** Check-in: mobile apps only (build prompt §2); the fix is verified entirely here. */
  app.post<{ Params: { id: string } }>('/shows/:id/checkins', { ...auth, config: fixLimit }, async (req) => svc.checkIn(req.userId!, id(req.params.id), locationFix.parse(req.body), req.ip));
  app.post<{ Params: { id: string } }>('/shows/:id/presence', { ...auth, config: fixLimit }, async (req) => svc.presence(req.userId!, id(req.params.id), locationFix.parse(req.body), req.ip));
  app.get<{ Params: { id: string } }>('/shows/:id/access', auth, async (req) => svc.access(req.userId!, id(req.params.id)));

  /** Web checkout: buy passes for one or more shows (charged per show, at first verified entry). */
  app.get<{ Querystring: { shows?: string } }>('/passes/checkout', auth, async (req) => {
    const extra = (req.query.shows ?? '').split(',').filter((s) => uuidV7.safeParse(s).success).slice(0, 10);
    return svc.checkoutOptions(req.userId!, extra);
  });
  app.post('/passes/checkout', { ...auth, config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (req) => svc.startCheckout(req.userId!, passCheckoutRequest.parse(req.body).showIds));
  app.post('/passes/checkout/confirm', auth, async (req) => {
    const b = passCheckoutConfirm.parse(req.body);
    return svc.confirmCheckout(req.userId!, b.showIds, b.setupIntentId, b.consentVersion, req.ip);
  });

  app.post('/passes/store', { ...auth, config: { rateLimit: { max: 20, timeWindow: '1 hour' }, attest: true } }, async (req) => svc.redeemStorePurchase(req.userId!, storePurchaseRequest.parse(req.body), req.ip));

  /** The user's registrations, for "My shows". */
  app.get('/me/registrations', auth, async (req) => {
    const rows = await ctx.db
      .selectFrom('show_registrations')
      .innerJoin('shows', 'shows.id', 'show_registrations.show_id')
      .select(['shows.id', 'shows.name', 'shows.first_day', 'shows.last_day', 'shows.city', 'shows.region', 'shows.ended_at'])
      .where('show_registrations.user_id', '=', req.userId!)
      .orderBy('shows.first_day')
      .execute();
    return { registrations: rows.map((r) => ({ showId: r.id, name: r.name, firstDay: r.first_day, lastDay: r.last_day, city: r.city, region: r.region, ended: !!r.ended_at })) };
  });
}
