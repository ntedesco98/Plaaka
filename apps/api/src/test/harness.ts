import type { IntegrityDecoder } from '../modules/attest/google.js';
import { randomBytes, randomInt } from 'node:crypto';
import { sql } from 'kysely';
import type { InjectOptions } from 'fastify';
import { TERMS_VERSION } from '@plaaka/legal';
import { buildApp } from '../app.js';
import { loadBusinessConfig, loadEnv } from '../config.js';
import { createDb, migrateToLatest, type Db } from '../db/index.js';
import { MemoryMailer } from '../modules/mail/mailer.js';
import { MemoryObjectStorage } from '../modules/storage/object-storage.js';
import { MockCatalogAdapter } from '../modules/catalog/adapters/mock.js';
import type { CatalogAdapter } from '../modules/catalog/types.js';
import { UnavailableClassifier, type CardClassifier } from '../modules/classifier/classifier.js';
import type { CardPaymentProvider, StoreVerifier } from '../modules/payments/providers.js';

export const TEST_DB_URL = process.env.TEST_DATABASE_URL ?? 'postgres://plaaka:plaaka@localhost:5432/plaaka_test';
export const WEB_ORIGIN = 'https://web.plaaka.test';

/** Each test file gets its own Postgres schema, migrated from scratch, and dropped afterwards. */
export async function createHarness(opts: { classifier?: CardClassifier; catalogAdapters?: CatalogAdapter[]; today?: () => string; now?: () => Date; env?: Record<string, string>; cardPayments?: CardPaymentProvider | null; storeVerifier?: StoreVerifier; attestation?: { appleRootCaPem?: string; integrity?: IntegrityDecoder } } = {}) {
  const schema = `t_${randomBytes(6).toString('hex')}`;
  const admin = createDb(TEST_DB_URL);
  await sql.raw(`create schema ${schema}`).execute(admin);
  await admin.destroy();

  const db: Db = createDb(TEST_DB_URL, { searchPath: `${schema},public` });
  await migrateToLatest(db, schema);
  const mailer = new MemoryMailer();
  const storage = new MemoryObjectStorage();
  const env = loadEnv({ NODE_ENV: 'test', CORS_ORIGINS: WEB_ORIGIN, PUBLIC_WEB_ORIGIN: WEB_ORIGIN, ...opts.env });
  const app = await buildApp({
    env,
    business: loadBusinessConfig(env.BUSINESS_CONFIG_PATH),
    db,
    mailer,
    storage,
    // Tests never call the network: the mock catalog and a scripted classifier by default.
    catalogAdapters: opts.catalogAdapters ?? [new MockCatalogAdapter()],
    classifier: opts.classifier ?? new UnavailableClassifier(),
    ...(opts.today ? { today: opts.today } : {}),
    ...(opts.now ? { now: opts.now } : {}),
    ...(opts.cardPayments !== undefined ? { cardPayments: opts.cardPayments } : {}),
    ...(opts.storeVerifier ? { storeVerifier: opts.storeVerifier } : {}),
    ...(opts.attestation ? { attestation: opts.attestation } : {}),
  });

  /** Each request comes from a random IP unless one is given, so per-IP auth limits don't interfere. */
  const req = (opts: InjectOptions & { ip?: string }) =>
    app.inject({ remoteAddress: opts.ip ?? `10.${randomInt(255)}.${randomInt(255)}.${randomInt(255)}`, ...opts });

  async function close() {
    await app.close();
    await db.destroy();
    const a = createDb(TEST_DB_URL);
    await sql.raw(`drop schema ${schema} cascade`).execute(a);
    await a.destroy();
  }

  function tokenFromEmail(to: string): string {
    const mail = mailer.lastTo(to);
    const m = mail && /token=([\w%-]+)/.exec(mail.text);
    if (!m?.[1]) throw new Error(`No token email for ${to}`);
    return decodeURIComponent(m[1]);
  }

  let n = 0;
  async function signupVerified(overrides: Record<string, unknown> = {}) {
    n += 1;
    const user = {
      email: `user${n}_${randomBytes(3).toString('hex')}@example.com`,
      username: `collector${n}${randomBytes(2).toString('hex')}`,
      password: 'correct horse battery staple',
      dateOfBirth: '1990-05-17',
      acceptTerms: true,
      termsVersion: TERMS_VERSION,
      ...overrides,
    } as { email: string; username: string; password: string } & Record<string, unknown>;
    const s = await req({ method: 'POST', url: '/auth/signup', payload: user });
    if (s.statusCode !== 202) throw new Error(`signup failed: ${s.body}`);
    const v = await req({ method: 'POST', url: '/auth/verify-email', payload: { token: tokenFromEmail(user.email) } });
    if (v.statusCode !== 200) throw new Error(`verify failed: ${v.body}`);
    return user;
  }

  async function loginMobile(email: string, password: string) {
    const res = await req({ method: 'POST', url: '/auth/login', payload: { email, password, client: 'mobile' } });
    if (res.statusCode !== 200) throw new Error(`login failed: ${res.body}`);
    return res.json() as { accessToken: string; refreshToken: string; user: { id: string } };
  }

  return { app, db, mailer, storage, req, close, schema, tokenFromEmail, signupVerified, loginMobile, env };
}

export type Harness = Awaited<ReturnType<typeof createHarness>>;
