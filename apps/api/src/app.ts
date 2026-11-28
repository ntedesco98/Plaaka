import cookie from '@fastify/cookie';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import Fastify, { type FastifyInstance } from 'fastify';
import { Redis } from 'ioredis';
import { ZodError } from 'zod';
import type { ApiErrorBody } from '@plaaka/types';
import type { BusinessConfig, Env } from './config.js';
import type { Db } from './db/index.js';
import { HttpError } from './lib/errors.js';
import type { AccountContext } from './modules/auth/context.js';
import { authRoutes } from './modules/auth/routes.js';
import { SessionService } from './modules/auth/sessions.js';
import { TokenService } from './modules/auth/tokens.js';
import { ConsoleMailer, type Mailer } from './modules/mail/mailer.js';
import { meRoutes } from './modules/me/routes.js';
import { MockCatalogAdapter } from './modules/catalog/adapters/mock.js';
import { ScryfallAdapter } from './modules/catalog/adapters/scryfall.js';
import { YgoprodeckAdapter } from './modules/catalog/adapters/ygoprodeck.js';
import { CatalogService } from './modules/catalog/service.js';
import type { CatalogAdapter } from './modules/catalog/types.js';
import { cardRoutes } from './modules/cards/routes.js';
import { showRoutes } from './modules/shows/routes.js';
import { attendanceRoutes } from './modules/attendance/routes.js';
import { AbuseService, MemoryCounters, RedisCounters } from './modules/abuse/abuse.js';
import { abusePlugin } from './modules/abuse/plugin.js';
import type { IntegrityDecoder } from './modules/attest/google.js';
import { AttestationService, attestationRoutes } from './modules/attest/service.js';
import { ChatService } from './modules/inshow/chat.js';
import { inShowRoutes } from './modules/inshow/routes.js';
import { PostgresShowSearch } from './modules/inshow/search.js';
import { AttendanceService, MemoryLastFixStore, RedisLastFixStore } from './modules/attendance/service.js';
import { FakeCardProvider, StripeCardProvider, UnconfiguredStoreVerifier, type CardPaymentProvider, type StoreVerifier } from './modules/payments/providers.js';
import { CardService } from './modules/cards/service.js';
import { ClaudeCardClassifier, UnavailableClassifier, type CardClassifier } from './modules/classifier/classifier.js';
import { MemoryObjectStorage, type ObjectStorage } from './modules/storage/object-storage.js';
import { ACCESS_COOKIE, makeRequireAuth } from './plugins/auth.js';
import { securityPlugin } from './plugins/security.js';
import { healthRoutes } from './routes/health.js';

export interface AppDeps {
  env: Env;
  business: BusinessConfig;
  /** Without a database only health/security routes are served (used by Phase 0 tests). */
  db?: Db;
  mailer?: Mailer;
  storage?: ObjectStorage;
  redis?: Redis;
  classifier?: CardClassifier;
  catalogAdapters?: CatalogAdapter[];
  /** Tests: pin "today" for the weekly calendar. */
  today?: () => string;
  /** Tests: control the clock for check-in windows. */
  now?: () => Date;
  cardPayments?: CardPaymentProvider | null;
  storeVerifier?: StoreVerifier;
  /** Tests: Apple root CA and a Play Integrity decoder. */
  attestation?: { appleRootCaPem?: string; integrity?: IntegrityDecoder };
}

export async function buildApp({ env, business, db, mailer, storage, redis, classifier, catalogAdapters, today, now, cardPayments, storeVerifier, attestation }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    trustProxy: env.TRUST_PROXY,
    bodyLimit: 1_048_576,
    logger: env.NODE_ENV === 'test' ? false : { redact: ['req.headers.authorization', 'req.headers.cookie'] },
    genReqId: () => crypto.randomUUID(),
  });
  app.decorate('business', business);

  await securityPlugin(app, env);
  const origins = env.CORS_ORIGINS.split(',').map((s) => s.trim());
  await app.register(cors, { origin: origins, credentials: true, methods: ['GET', 'POST', 'PATCH', 'DELETE'] });
  await app.register(cookie);
  await app.register(multipart);
  const tokens = new TokenService(env.JWT_SIGNING_KEY, env.ACCESS_TOKEN_TTL_SECONDS);
  // Limits on every route, keyed by the signed-in account (verified token) or else the IP, with
  // stricter per-route limits on auth endpoints. Device and raw-IP ceilings are in the abuse plugin.
  // Redis-backed in production so limits hold across API instances.
  await app.register(rateLimit, {
    max: 300,
    timeWindow: '1 minute',
    keyGenerator: async (req) => {
      const header = req.headers.authorization;
      const token = header?.startsWith('Bearer ') ? header.slice(7) : req.cookies?.[ACCESS_COOKIE];
      const claims = token ? await tokens.verifyAccess(token) : null;
      return claims ? `u:${claims.sub}` : `ip:${req.ip}`;
    },
    ...(redis ? { redis, nameSpace: 'plaaka-rl:' } : {}),
    errorResponseBuilder: (_req, ctx) => ({
      statusCode: 429,
      code: 'rate_limited',
      message: `Too many requests. Try again in ${Math.ceil(ctx.ttl / 1000)} seconds.`,
    }),
  });

  app.setErrorHandler((err: Error & { statusCode?: number; code?: string }, req, reply) => {
    let status = err.statusCode ?? 500;
    let code = err.code ?? 'bad_request';
    let message = err.message;
    let fields: Record<string, string> | undefined;
    if (err instanceof ZodError) {
      status = 400;
      code = 'invalid_input';
      message = 'Please check the highlighted fields';
      fields = Object.fromEntries(err.issues.map((i) => [i.path.join('.') || '_', i.message]));
    } else if (err instanceof HttpError) {
      status = err.statusCode;
      code = err.code;
    } else if (status === 429) {
      code = 'rate_limited';
    }
    if (status >= 500) req.log.error(err);
    const body: ApiErrorBody & { error: { fields?: Record<string, string> } } = {
      error: {
        code: status >= 500 ? 'internal' : code,
        message: status >= 500 ? 'Something went wrong' : message,
        requestId: req.id,
        ...(fields ? { fields } : {}),
      },
    };
    return reply.code(status).send(body);
  });
  app.setNotFoundHandler((req, reply) =>
    reply.code(404).send({ error: { code: 'not_found', message: 'Not found', requestId: req.id } }),
  );

  await healthRoutes(app, env.APP_VERSION);

  if (db) {
    const sessions = new SessionService(db, tokens, env.REFRESH_TOKEN_TTL_DAYS);
    const counters = redis ? new RedisCounters(redis) : new MemoryCounters();
    const abuse = new AbuseService({ db, business, sessions, counters, now: now ?? (() => new Date()), log: app.log });
    await abuse.ensureCanaries();
    app.decorate('abuse', abuse);
    // Before any route, so its hooks cover all of them.
    await abusePlugin(app, abuse, tokens);
    const ctx: AccountContext = {
      env,
      db,
      tokens,
      sessions,
      mailer: mailer ?? new ConsoleMailer(),
      storage: storage ?? new MemoryObjectStorage(),
      requireAuth: makeRequireAuth({ db, tokens, sessions, allowedOrigins: origins }),
      onAccountDeleted: [],
    };
    const attest = new AttestationService({ db, env, counters, now: now ?? (() => new Date()), ...attestation });
    await attestationRoutes(app, ctx, attest);
    await authRoutes(app, ctx);
    await meRoutes(app, ctx);
    const catalog = new CatalogService(
      db,
      catalogAdapters ?? [new ScryfallAdapter(), new YgoprodeckAdapter(), new MockCatalogAdapter()],
      business.catalogMatchConfidenceThreshold,
    );
    const cards = new CardService({
      db,
      storage: ctx.storage,
      catalog,
      classifier: classifier ?? (env.ANTHROPIC_API_KEY ? new ClaudeCardClassifier(env.CLASSIFIER_MODEL) : new UnavailableClassifier()),
      maxUploadsPerDay: business.maxCardUploadsPerDay,
      log: app.log,
    });
    app.decorate('cards', cards);
    await cardRoutes(app, ctx, cards);
    await showRoutes(app, ctx, today);
    const attendance = new AttendanceService({
      db,
      env,
      business,
      // Real Stripe when configured; the fake only outside production, so dev flows work end to end.
      cards: cardPayments !== undefined ? cardPayments : env.STRIPE_SECRET_KEY ? new StripeCardProvider(env.STRIPE_SECRET_KEY) : env.NODE_ENV === 'production' ? null : new FakeCardProvider(),
      store: storeVerifier ?? new UnconfiguredStoreVerifier(),
      lastFix: redis ? new RedisLastFixStore(redis) : new MemoryLastFixStore(),
      now: now ?? (() => new Date()),
    });
    app.decorate('attendance', attendance);
    const cardProvider = attendance.cardProvider;
    if (cardProvider) {
      ctx.onAccountDeleted.push(async (u) => {
        if (u.stripeCustomerId) await cardProvider.deleteCustomer(u.stripeCustomerId);
      });
    }
    await attendanceRoutes(app, ctx, attendance);
    const chat = new ChatService({ db, attendance, mailer: ctx.mailer, env });
    await inShowRoutes(app, ctx, { attendance, search: new PostgresShowSearch(db, now ?? (() => new Date())), chat });
  }
  return app;
}

declare module 'fastify' {
  interface FastifyInstance {
    business: BusinessConfig;
    cards?: CardService;
    attendance?: AttendanceService;
    abuse?: AbuseService;
  }
}
