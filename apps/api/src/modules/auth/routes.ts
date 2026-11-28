import type { FastifyInstance, FastifyReply } from 'fastify';
import { TERMS_VERSION, MINIMUM_AGE } from '@plaaka/legal';
import {
  ageOn,
  emailRequest,
  loginRequest,
  refreshRequest,
  resetPasswordRequest,
  signupRequest,
  tokenRequest,
  webHandoffExchange,
  webHandoffRequest,
  type SessionResponse,
} from '@plaaka/validation';
import { audit } from '../../lib/audit.js';
import { HttpError } from '../../lib/errors.js';
import { uuidv7 } from '../../lib/uuidv7.js';
import { ACCESS_COOKIE, REFRESH_COOKIE, assertSameOrigin } from '../../plugins/auth.js';
import { templates } from '../mail/templates.js';
import { loadMe, resolveLocationColumns } from '../me/user-model.js';
import type { AccountContext } from './context.js';
import { burnPasswordCheck, hashPassword, verifyPassword } from './password.js';
import type { IssuedSession } from './sessions.js';
import { hashToken, newOpaqueToken } from './tokens.js';

const strict = (max: number, minutes: number) => ({ rateLimit: { max, timeWindow: `${minutes} minutes` } });

export async function authRoutes(app: FastifyInstance, ctx: AccountContext): Promise<void> {
  const { db, env, mailer, sessions } = ctx;
  const origins = env.CORS_ORIGINS.split(',').map((s) => s.trim());

  async function issueOneTimeToken(userId: string, purpose: 'verify_email' | 'reset_password'): Promise<string> {
    const { token, hash } = newOpaqueToken();
    const ttl = purpose === 'verify_email' ? env.EMAIL_TOKEN_TTL_HOURS * 3_600_000 : env.RESET_TOKEN_TTL_MINUTES * 60_000;
    // Only the newest token of each purpose is valid.
    await db.updateTable('one_time_tokens').set({ used_at: new Date() }).where('user_id', '=', userId).where('purpose', '=', purpose).where('used_at', 'is', null).execute();
    await db.insertInto('one_time_tokens').values({ id: uuidv7(), user_id: userId, purpose, token_hash: hash, expires_at: new Date(Date.now() + ttl) }).execute();
    return token;
  }

  async function consumeOneTimeToken(token: string, purpose: 'verify_email' | 'reset_password'): Promise<string | null> {
    const row = await db
      .updateTable('one_time_tokens')
      .set({ used_at: new Date() })
      .where('token_hash', '=', hashToken(token))
      .where('purpose', '=', purpose)
      .where('used_at', 'is', null)
      .where('expires_at', '>', new Date())
      .returning('user_id')
      .executeTakeFirst();
    return row?.user_id ?? null;
  }

  const link = (path: string, token: string) => `${env.PUBLIC_WEB_ORIGIN}${path}?token=${encodeURIComponent(token)}`;

  function setSessionCookies(reply: FastifyReply, s: IssuedSession) {
    const base = { httpOnly: true, secure: true, sameSite: 'strict' as const, path: '/' };
    reply.setCookie(ACCESS_COOKIE, s.accessToken, { ...base, maxAge: s.expiresIn });
    reply.setCookie(REFRESH_COOKIE, s.refreshToken, { ...base, maxAge: env.REFRESH_TOKEN_TTL_DAYS * 86_400 });
  }
  function clearSessionCookies(reply: FastifyReply) {
    for (const c of [ACCESS_COOKIE, REFRESH_COOKIE]) reply.clearCookie(c, { path: '/', secure: true, httpOnly: true, sameSite: 'strict' });
  }

  async function sessionBody(s: IssuedSession, client: 'web' | 'mobile', reply: FastifyReply): Promise<SessionResponse> {
    const user = await loadMe(db, s.userId);
    if (!user) throw new HttpError(401, 'invalid_token', 'Account not found');
    if (client === 'web') {
      setSessionCookies(reply, s);
      return { user, expiresIn: s.expiresIn };
    }
    return { user, expiresIn: s.expiresIn, accessToken: s.accessToken, refreshToken: s.refreshToken };
  }

  // ---- Sign-up ------------------------------------------------------------
  app.post('/auth/signup', { config: strict(10, 60) }, async (req, reply) => {
    const body = signupRequest.parse(req.body);
    if (body.termsVersion !== TERMS_VERSION) {
      throw new HttpError(409, 'terms_outdated', 'The Terms have changed. Please review and accept the latest version.');
    }
    if (ageOn(body.dateOfBirth) < MINIMUM_AGE) {
      // Nothing is stored for under-age attempts, including the date of birth.
      throw new HttpError(403, 'underage', `You must be ${MINIMUM_AGE} or older to use Plaaka.`);
    }

    const existingEmail = await db.selectFrom('users').select('id').where('email', '=', body.email).executeTakeFirst();
    if (existingEmail) {
      // Don't reveal that the email is registered: respond exactly as for a new account,
      // and tell the real owner by email instead. Hash anyway so timing matches the new-account path.
      await hashPassword(body.password);
      const resetToken = await issueOneTimeToken(existingEmail.id, 'reset_password');
      await mailer.send(templates.alreadyRegistered(body.email, link('/reset-password', resetToken)));
      return reply.code(202).send({ status: 'verification_sent' });
    }
    const takenName = await db.selectFrom('users').select('id').where('username', '=', body.username).executeTakeFirst();
    if (takenName) throw new HttpError(409, 'username_taken', 'That username is taken');

    const id = uuidv7();
    const now = new Date();
    try {
      await db
        .insertInto('users')
        .values({
          id,
          email: body.email,
          username: body.username,
          password_hash: await hashPassword(body.password),
          age_confirmed_at: now,
          terms_accepted_at: now,
          terms_version: body.termsVersion,
          ...(await resolveLocationColumns(db, body.location ?? null)),
          ban_reason: null,
          banned_at: null,
          email_verified_at: null,
        })
        .execute();
    } catch (e) {
      if ((e as { code?: string }).code === '23505') throw new HttpError(409, 'username_taken', 'That username is taken');
      throw e;
    }
    await audit(db, 'account_created', { userId: id, ip: req.ip });
    const token = await issueOneTimeToken(id, 'verify_email');
    await mailer.send(templates.verifyEmail(body.email, link('/verify-email', token)));
    return reply.code(202).send({ status: 'verification_sent' });
  });

  app.get<{ Params: { name: string } }>('/auth/username-available/:name', { config: strict(60, 1) }, async (req) => {
    const row = await db.selectFrom('users').select('id').where('username', '=', req.params.name).executeTakeFirst();
    return { available: !row };
  });

  // ---- Email verification -------------------------------------------------
  app.post('/auth/verify-email', { config: strict(20, 15) }, async (req) => {
    const { token } = tokenRequest.parse(req.body);
    const userId = await consumeOneTimeToken(token, 'verify_email');
    if (!userId) throw new HttpError(400, 'invalid_or_expired', 'This link is invalid or has expired. Request a new one.');
    await db.updateTable('users').set({ email_verified_at: new Date(), updated_at: new Date() }).where('id', '=', userId).execute();
    await audit(db, 'email_verified', { userId, ip: req.ip });
    return { status: 'verified' };
  });

  app.post('/auth/resend-verification', { config: strict(5, 60) }, async (req, reply) => {
    const { email } = emailRequest.parse(req.body);
    const user = await db.selectFrom('users').select(['id', 'email_verified_at']).where('email', '=', email).executeTakeFirst();
    if (user && !user.email_verified_at) {
      await mailer.send(templates.verifyEmail(email, link('/verify-email', await issueOneTimeToken(user.id, 'verify_email'))));
    }
    return reply.code(202).send({ status: 'sent_if_unverified' });
  });

  // ---- Login / refresh / logout ------------------------------------------
  app.post('/auth/login', { config: strict(10, 15) }, async (req, reply) => {
    const body = loginRequest.parse(req.body);
    if (body.client === 'web') assertSameOrigin(req, origins);
    const user = await db
      .selectFrom('users')
      .select(['id', 'password_hash', 'email_verified_at', 'banned_at'])
      .where('email', '=', body.email)
      .executeTakeFirst();
    const ok = user ? await verifyPassword(user.password_hash, body.password) : (await burnPasswordCheck(body.password), false);
    if (!user || !ok) {
      await audit(db, 'login_failed', { userId: user?.id ?? null, ip: req.ip });
      throw new HttpError(401, 'invalid_credentials', 'Email or password is incorrect');
    }
    if (user.banned_at) throw new HttpError(403, 'banned', 'This account has been suspended');
    if (!user.email_verified_at) throw new HttpError(403, 'email_not_verified', 'Confirm your email address first. Check your inbox for the link.');
    await audit(db, 'login_succeeded', { userId: user.id, ip: req.ip, meta: { client: body.client } });
    return sessionBody(await sessions.create(user.id, body.client), body.client, reply);
  });

  app.post('/auth/refresh', { config: strict(60, 15) }, async (req, reply) => {
    const { refreshToken: bodyToken } = refreshRequest.parse(req.body ?? {});
    const cookieToken = req.cookies[REFRESH_COOKIE];
    const client = bodyToken ? 'mobile' : 'web';
    if (client === 'web') assertSameOrigin(req, origins);
    const token = bodyToken ?? cookieToken;
    if (!token) throw new HttpError(401, 'unauthenticated', 'Sign in to continue');
    const next = await sessions.rotate(token, req.ip);
    if (!next) {
      if (client === 'web') clearSessionCookies(reply);
      throw new HttpError(401, 'invalid_token', 'Your session has expired. Please sign in again.');
    }
    return sessionBody(next, client, reply);
  });

  app.post('/auth/logout', { preHandler: ctx.requireAuth }, async (req, reply) => {
    await sessions.revokeFamily(req.sessionFamily!);
    clearSessionCookies(reply);
    return reply.code(204).send();
  });

  // ---- App → web handoff ("Buy on plaaka.com", ADR 0002) ---------------------------------
  // The app asks for a one-time code, opens the web page in an in-app browser sheet with the code
  // in the URL fragment (never sent to servers or logs), and the page swaps it for a web session.
  app.post('/auth/web-handoff', { preHandler: ctx.requireAuth, config: { ...strict(20, 15), attest: true } }, async (req) => {
    // App sessions only (bearer token); a browser session has no reason to mint one.
    if (!req.headers.authorization?.startsWith('Bearer ')) throw new HttpError(403, 'mobile_only', 'Only available in the Plaaka app');
    const body = webHandoffRequest.parse(req.body);
    const cfg = app.business.webCheckout;
    if (!body.storefront || !cfg.storefronts.includes(body.storefront)) {
      throw new HttpError(403, 'web_checkout_unavailable', 'Buying on plaaka.com isn’t available in your country’s app store yet.');
    }
    const { token, hash } = newOpaqueToken();
    await db.insertInto('web_handoffs').values({ code_hash: hash, user_id: req.userId!, next_path: body.next, expires_at: new Date(Date.now() + cfg.handoffSeconds * 1000), used_at: null }).execute();
    await audit(db, 'web_handoff_issued', { userId: req.userId!, ip: req.ip, meta: { next: body.next } });
    return { url: `${env.PUBLIC_WEB_ORIGIN}/handoff#code=${encodeURIComponent(token)}`, expiresIn: cfg.handoffSeconds };
  });

  app.post('/auth/web-handoff/exchange', { config: strict(20, 15) }, async (req, reply) => {
    assertSameOrigin(req, origins);
    const { code } = webHandoffExchange.parse(req.body);
    const row = await db
      .updateTable('web_handoffs')
      .set({ used_at: new Date() })
      .where('code_hash', '=', hashToken(code))
      .where('used_at', 'is', null)
      .where('expires_at', '>', new Date())
      .returning(['user_id', 'next_path'])
      .executeTakeFirst();
    if (!row) throw new HttpError(400, 'handoff_expired', 'This link has expired. Go back to the app and tap “Buy on plaaka.com” again.');
    const user = await db.selectFrom('users').select(['banned_at', 'email_verified_at']).where('id', '=', row.user_id).executeTakeFirst();
    if (!user || user.banned_at || !user.email_verified_at) throw new HttpError(403, 'handoff_refused', 'Sign in to continue');
    await audit(db, 'login_succeeded', { userId: row.user_id, ip: req.ip, meta: { client: 'web', via: 'app_handoff' } });
    const session = await sessionBody(await sessions.create(row.user_id, 'web'), 'web', reply);
    return { ...session, next: row.next_path };
  });

  // ---- Password reset -----------------------------------------------------
  app.post('/auth/password-reset/request', { config: strict(5, 60) }, async (req, reply) => {
    const { email } = emailRequest.parse(req.body);
    const user = await db.selectFrom('users').select('id').where('email', '=', email).executeTakeFirst();
    if (user) {
      await mailer.send(templates.resetPassword(email, link('/reset-password', await issueOneTimeToken(user.id, 'reset_password'))));
      await audit(db, 'password_reset_requested', { userId: user.id, ip: req.ip });
    }
    return reply.code(202).send({ status: 'sent_if_registered' });
  });

  app.post('/auth/password-reset/confirm', { config: strict(10, 15) }, async (req) => {
    const { token, password } = resetPasswordRequest.parse(req.body);
    const userId = await consumeOneTimeToken(token, 'reset_password');
    if (!userId) throw new HttpError(400, 'invalid_or_expired', 'This link is invalid or has expired. Request a new one.');
    const user = await db
      .updateTable('users')
      // Proving control of the inbox also verifies the email.
      .set({ password_hash: await hashPassword(password), email_verified_at: new Date(), updated_at: new Date() })
      .where('id', '=', userId)
      .returning('email')
      .executeTakeFirstOrThrow();
    await sessions.revokeAllForUser(userId);
    await audit(db, 'password_reset', { userId, ip: req.ip });
    await mailer.send(templates.passwordChanged(user.email));
    return { status: 'password_reset' };
  });
}

