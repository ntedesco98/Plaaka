import cors from '@fastify/cors';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import type { ApiErrorBody } from '@plaaka/types';
import type { BusinessConfig, Env } from './config.js';
import { securityPlugin } from './plugins/security.js';
import { healthRoutes } from './routes/health.js';

export interface AppDeps {
  env: Env;
  business: BusinessConfig;
}

export async function buildApp({ env, business }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 1_048_576,
    logger: env.NODE_ENV === 'test' ? false : { redact: ['req.headers.authorization', 'req.headers.cookie'] },
    genReqId: () => crypto.randomUUID(),
  });
  app.decorate('business', business);

  await securityPlugin(app, env);
  await app.register(cors, {
    origin: env.CORS_ORIGINS.split(',').map((s) => s.trim()),
    credentials: true,
  });
  // Baseline per-IP limit. Per-user and per-device limits (Redis-backed) arrive with auth in Phase 1.
  await app.register(rateLimit, { max: 300, timeWindow: '1 minute' });

  app.setErrorHandler((err: { statusCode?: number; code?: string; message: string }, req, reply) => {
    const status = err.statusCode ?? 500;
    if (status >= 500) req.log.error(err);
    const body: ApiErrorBody = {
      error: {
        code: status >= 500 ? 'internal' : (err.code ?? 'bad_request'),
        message: status >= 500 ? 'Something went wrong' : err.message,
        requestId: req.id,
      },
    };
    return reply.code(status).send(body);
  });
  app.setNotFoundHandler((req, reply) =>
    reply.code(404).send({ error: { code: 'not_found', message: 'Not found', requestId: req.id } }),
  );

  await healthRoutes(app, env.APP_VERSION);
  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    business: BusinessConfig;
  }
}
