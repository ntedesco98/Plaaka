import type { FastifyInstance } from 'fastify';
import { changePasswordRequest, deleteAccountRequest, updateMeRequest } from '@plaaka/validation';
import { audit } from '../../lib/audit.js';
import { HttpError } from '../../lib/errors.js';
import { ACCESS_COOKIE, REFRESH_COOKIE } from '../../plugins/auth.js';
import type { AccountContext } from '../auth/context.js';
import { hashPassword, verifyPassword } from '../auth/password.js';
import { templates } from '../mail/templates.js';
import { userPrefix } from '../storage/object-storage.js';
import { loadMe, resolveLocationColumns } from './user-model.js';

export async function meRoutes(app: FastifyInstance, ctx: AccountContext): Promise<void> {
  const { db, mailer, storage, sessions } = ctx;
  const auth = { preHandler: ctx.requireAuth };

  app.get('/me', auth, async (req) => {
    const me = await loadMe(db, req.userId!);
    if (!me) throw new HttpError(404, 'not_found', 'Account not found');
    return me;
  });

  app.patch('/me', auth, async (req) => {
    const body = updateMeRequest.parse(req.body);
    const set: Record<string, unknown> = { updated_at: new Date() };
    if (body.theme) set.theme_preference = body.theme;
    if (body.location !== undefined) Object.assign(set, await resolveLocationColumns(db, body.location));
    if (body.username) set.username = body.username;
    try {
      await db.updateTable('users').set(set).where('id', '=', req.userId!).execute();
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw new HttpError(409, 'username_taken', 'That username is taken');
      throw e;
    }
    return loadMe(db, req.userId!);
  });

  app.post('/me/password', { ...auth, config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } }, async (req, reply) => {
    const { currentPassword, newPassword } = changePasswordRequest.parse(req.body);
    const user = await db.selectFrom('users').select(['password_hash', 'email']).where('id', '=', req.userId!).executeTakeFirstOrThrow();
    if (!(await verifyPassword(user.password_hash, currentPassword))) {
      throw new HttpError(403, 'wrong_password', 'Your current password is incorrect');
    }
    await db.updateTable('users').set({ password_hash: await hashPassword(newPassword), updated_at: new Date() }).where('id', '=', req.userId!).execute();
    await sessions.revokeAllForUser(req.userId!);
    await audit(db, 'password_changed', { userId: req.userId!, ip: req.ip });
    await mailer.send(templates.passwordChanged(user.email));
    for (const c of [ACCESS_COOKIE, REFRESH_COOKIE]) reply.clearCookie(c, { path: '/', secure: true, httpOnly: true, sameSite: 'strict' });
    return reply.code(204).send();
  });

  /**
   * In-app account deletion (Apple guideline 5.1.1(v); build prompt §3).
   * Re-authenticates with the password, then permanently deletes the account row
   * (every user-owned table cascades), the user's images in object storage, and
   * sessions. Only a minimal audit record without personal data remains.
   */
  app.delete('/me', { ...auth, config: { rateLimit: { max: 5, timeWindow: '15 minutes' } } }, async (req, reply) => {
    const { password } = deleteAccountRequest.parse(req.body);
    const userId = req.userId!;
    const user = await db.selectFrom('users').select(['password_hash', 'email', 'stripe_customer_id']).where('id', '=', userId).executeTakeFirstOrThrow();
    if (!(await verifyPassword(user.password_hash, password))) {
      throw new HttpError(403, 'wrong_password', 'Your password is incorrect');
    }
    await db.transaction().execute(async (trx) => {
      await trx.deleteFrom('users').where('id', '=', userId).execute();
      await audit(trx, 'account_deleted', { userId, meta: { initiatedBy: 'user' } });
    });
    const removedObjects = await storage.deletePrefix(userPrefix(userId));
    for (const hook of ctx.onAccountDeleted) {
      await hook({ id: userId, stripeCustomerId: user.stripe_customer_id }).catch((err) => req.log.error({ err, userId }, 'account deletion clean-up failed'));
    }
    req.log.info({ userId, removedObjects }, 'account deleted');
    await mailer.send(templates.accountDeleted(user.email));
    for (const c of [ACCESS_COOKIE, REFRESH_COOKIE]) reply.clearCookie(c, { path: '/', secure: true, httpOnly: true, sameSite: 'strict' });
    return reply.code(204).send();
  });
}
