import helmet from '@fastify/helmet';
import type { FastifyInstance } from 'fastify';
import type { Env } from '../config.js';

/**
 * HTTPS-only transport and security headers (build prompt §14).
 * TLS itself terminates at the load balancer (TLS 1.2+ policy, see docs/security.md);
 * this layer guarantees nothing is ever served over plain HTTP.
 */
export async function securityPlugin(app: FastifyInstance, env: Env): Promise<void> {
  if (env.FORCE_HTTPS) {
    app.addHook('onRequest', async (req, reply) => {
      if (req.protocol === 'https') return;
      const host = req.headers.host;
      if (!host || !/^[a-z0-9.-]+(:\d+)?$/i.test(host)) {
        return reply.code(400).send({ error: { code: 'bad_host', message: 'Invalid Host header' } });
      }
      // 308 keeps the method and body, so a POST is never silently replayed as GET.
      return reply.redirect(`https://${host.replace(/:\d+$/, '')}${req.url}`, 308);
    });
  }

  await app.register(helmet, {
    // The API serves JSON only, so the strictest possible policy applies.
    contentSecurityPolicy: {
      useDefaults: false,
      directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"], baseUri: ["'none'"], formAction: ["'none'"] },
    },
    hsts: { maxAge: env.HSTS_MAX_AGE_SECONDS, includeSubDomains: true, preload: true },
    crossOriginResourcePolicy: { policy: 'same-site' },
    crossOriginOpenerPolicy: { policy: 'same-origin' },
    referrerPolicy: { policy: 'no-referrer' },
    frameguard: { action: 'deny' },
  });

  app.addHook('onSend', async (_req, reply) => {
    reply.header('cache-control', reply.getHeader('cache-control') ?? 'no-store');
    reply.header('permissions-policy', 'camera=(), microphone=(), geolocation=(), payment=()');
    reply.removeHeader('x-powered-by');
  });
}
