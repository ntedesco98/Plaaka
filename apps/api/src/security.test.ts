import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from './app.js';
import { loadBusinessConfig, loadEnv } from './config.js';

const business = loadBusinessConfig(loadEnv({}).BUSINESS_CONFIG_PATH);
/** The minimum a production config must provide (values are placeholders). */
const PROD = {
  NODE_ENV: 'production',
  DATABASE_URL: 'postgres://u:p@db.internal:5432/plaaka',
  REDIS_URL: 'redis://cache.internal:6379',
  JWT_SIGNING_KEY: Buffer.alloc(32, 7).toString('base64'),
  SMTP_URL: 'smtp://mail.internal:587',
  ANTHROPIC_API_KEY: 'placeholder-not-a-real-key',
  STORAGE_DRIVER: 's3',
  APPLE_TEAM_ID: 'ABCDE12345',
  APP_ATTEST_ROOT_CA_PATH: '/etc/plaaka/apple-app-attest-root.pem',
  PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON: '{}',
};

describe('HTTPS enforcement (production)', () => {
  let app: FastifyInstance;
  beforeAll(async () => {
    app = await buildApp({ env: loadEnv({ ...PROD, TRUST_PROXY: 'true' }), business });
  });
  afterAll(() => app.close());

  it('redirects plain HTTP to HTTPS with 308', async () => {
    const res = await app.inject({ method: 'GET', url: '/health?x=1', headers: { host: 'api.plaaka.com' } });
    expect(res.statusCode).toBe(308);
    expect(res.headers.location).toBe('https://api.plaaka.com/health?x=1');
  });

  it('redirects HTTP POST without downgrading the method', async () => {
    const res = await app.inject({ method: 'POST', url: '/anything', headers: { host: 'api.plaaka.com' } });
    expect(res.statusCode).toBe(308);
  });

  it('serves HTTPS requests (via TLS-terminating proxy) with HSTS preload', async () => {
    const res = await app.inject({
      method: 'GET',
      url: '/health',
      headers: { host: 'api.plaaka.com', 'x-forwarded-proto': 'https' },
    });
    expect(res.statusCode).toBe(200);
    expect(res.headers['strict-transport-security']).toBe('max-age=63072000; includeSubDomains; preload');
    expect(res.headers['content-security-policy']).toContain("default-src 'none'");
    expect(res.headers['x-frame-options']).toBe('DENY');
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['referrer-policy']).toBe('no-referrer');
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['x-powered-by']).toBeUndefined();
  });

  it('rejects a malicious Host header instead of open-redirecting', async () => {
    const res = await app.inject({ method: 'GET', url: '/', headers: { host: 'evil.com/@x' } });
    expect(res.statusCode).toBe(400);
  });

  it('ignores spoofed X-Forwarded-Proto when the proxy is not trusted', async () => {
    const untrusted = await buildApp({ env: loadEnv(PROD), business });
    const res = await untrusted.inject({ method: 'GET', url: '/health', headers: { 'x-forwarded-proto': 'https', host: 'a.b' } });
    expect(res.statusCode).toBe(308);
    await untrusted.close();
  });
});

describe('errors', () => {
  it('returns a uniform error body without internals', async () => {
    const app = await buildApp({ env: loadEnv({ NODE_ENV: 'test' }), business });
    const res = await app.inject({ method: 'GET', url: '/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: 'not_found' } });
    await app.close();
  });
});

describe('config', () => {
  it('forces HTTPS by default in production only', () => {
    expect(loadEnv(PROD).FORCE_HTTPS).toBe(true);
    expect(loadEnv({ NODE_ENV: 'development' }).FORCE_HTTPS).toBe(false);
  });
  it('refuses to start in production without database, redis, signing key and mail', () => {
    expect(() => loadEnv({ NODE_ENV: 'production' })).toThrow(/DATABASE_URL, REDIS_URL, JWT_SIGNING_KEY, SMTP_URL, ANTHROPIC_API_KEY, STORAGE_DRIVER=s3/);
  });
  it('production requires app attestation (and its Apple/Google config) unless explicitly turned off', () => {
    expect(loadEnv(PROD).ATTESTATION_REQUIRED).toBe(true);
    const noAttest: Record<string, string> = { ...PROD };
    for (const k of ['APPLE_TEAM_ID', 'APP_ATTEST_ROOT_CA_PATH', 'PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON']) delete noAttest[k];
    expect(() => loadEnv(noAttest)).toThrow(/APPLE_TEAM_ID, APP_ATTEST_ROOT_CA_PATH, PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON/);
    expect(loadEnv({ ...noAttest, ATTESTATION_REQUIRED: 'false' }).ATTESTATION_REQUIRED).toBe(false);
    expect(loadEnv({ NODE_ENV: 'development' }).ATTESTATION_REQUIRED).toBe(false);
    expect(() => loadEnv({ ...PROD, FORCE_HTTPS: 'false' })).toThrow(/FORCE_HTTPS=true/);
  });
  it('rejects an HSTS max-age under one year (preload list minimum)', () => {
    expect(() => loadEnv({ HSTS_MAX_AGE_SECONDS: '3600' })).toThrow(/Invalid environment/);
  });
  it('keeps prices in config', () => {
    expect(business.showPassPrice.US).toEqual({ amountMinor: 499, currency: 'USD' });
    expect(business.showPassPrice.CA).toEqual({ amountMinor: 699, currency: 'CAD' });
  });
});
