import type { FastifyReply, FastifyRequest } from 'fastify';
import { HttpError } from '../lib/errors.js';
import type { SessionService } from '../modules/auth/sessions.js';
import type { TokenService } from '../modules/auth/tokens.js';
import type { Db } from '../db/index.js';

export const ACCESS_COOKIE = '__Host-plaaka_at';
export const REFRESH_COOKIE = '__Host-plaaka_rt';

declare module 'fastify' {
  interface FastifyRequest {
    userId?: string;
    sessionFamily?: string;
  }
}

const UNSAFE = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * CSRF protection for cookie-authenticated requests (web). Cookies are SameSite=Strict,
 * and unsafe methods must also come from an allowed Origin. Bearer-token requests
 * (mobile) aren't sent automatically by browsers, so they need no CSRF check.
 */
export function assertSameOrigin(req: FastifyRequest, allowedOrigins: string[]): void {
  if (!UNSAFE.has(req.method)) return;
  const origin = req.headers.origin;
  if (!origin || !allowedOrigins.includes(origin)) {
    throw new HttpError(403, 'csrf_rejected', 'Request origin not allowed');
  }
}

export function makeRequireAuth(deps: { db: Db; tokens: TokenService; sessions: SessionService; allowedOrigins: string[] }) {
  return async function requireAuth(req: FastifyRequest, _reply: FastifyReply): Promise<void> {
    const header = req.headers.authorization;
    let token: string | undefined;
    if (header?.startsWith('Bearer ')) {
      token = header.slice(7);
    } else {
      token = req.cookies[ACCESS_COOKIE];
      if (token) assertSameOrigin(req, deps.allowedOrigins);
    }
    if (!token) throw new HttpError(401, 'unauthenticated', 'Sign in to continue');

    const claims = await deps.tokens.verifyAccess(token);
    if (!claims) throw new HttpError(401, 'invalid_token', 'Your session has expired');

    // Logout, password change, ban and account deletion take effect immediately, not at token expiry.
    const user = await deps.db.selectFrom('users').select(['id', 'banned_at']).where('id', '=', claims.sub).executeTakeFirst();
    if (!user || !(await deps.sessions.isFamilyActive(claims.sid))) {
      throw new HttpError(401, 'invalid_token', 'Your session has expired');
    }
    if (user.banned_at) throw new HttpError(403, 'banned', 'This account has been suspended');
    req.userId = user.id;
    req.sessionFamily = claims.sid;
  };
}
