import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { ATTEST_HEADER, attestClientData, attestHeader, iosAttestRequest } from '@plaaka/validation';
import type { Env } from '../../config.js';
import type { Db } from '../../db/index.js';
import { audit } from '../../lib/audit.js';
import { HttpError } from '../../lib/errors.js';
import type { Counters } from '../abuse/abuse.js';
import type { AccountContext } from '../auth/context.js';
import { hashToken, newOpaqueToken } from '../auth/tokens.js';
import { AttestError, verifyAssertion, verifyAttestation } from './apple.js';
import { checkVerdict, GooglePlayIntegrityDecoder, type IntegrityDecoder } from './google.js';

declare module 'fastify' {
  interface FastifyContextConfig {
    /** Sensitive route: requires App Attest / Play Integrity when ATTESTATION_REQUIRED. */
    attest?: boolean;
  }
}

const sha256hex = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');
const MAX_SKEW_MS = 2 * 60_000;
const CHALLENGE_SECONDS = 300;

export interface AttestDeps {
  db: Db;
  env: Pick<Env, 'ATTESTATION_REQUIRED' | 'APPLE_TEAM_ID' | 'IOS_BUNDLE_ID' | 'APP_ATTEST_ROOT_CA_PATH' | 'APP_ATTEST_ALLOW_DEVELOPMENT' | 'ANDROID_PACKAGE_NAME' | 'PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON' | 'PLAY_INTEGRITY_REQUIRE_LICENSED'>;
  counters: Counters;
  now: () => Date;
  /** Injected in tests; otherwise read from APP_ATTEST_ROOT_CA_PATH. */
  appleRootCaPem?: string;
  /** Injected in tests; otherwise Google's decodeIntegrityToken API. */
  integrity?: IntegrityDecoder;
}

/**
 * App attestation (build prompt §15): only genuine Plaaka apps on genuine devices may call
 * sensitive endpoints (check-in, presence, in-show search, messaging, purchases, web handoff).
 */
export class AttestationService {
  private readonly rootPem: string | null;
  private readonly integrity: IntegrityDecoder | null;
  private readonly appId: string;

  constructor(private readonly d: AttestDeps) {
    this.appId = `${d.env.APPLE_TEAM_ID ?? 'XXXXXXXXXX'}.${d.env.IOS_BUNDLE_ID}`;
    this.rootPem = d.appleRootCaPem ?? (d.env.APP_ATTEST_ROOT_CA_PATH ? readFileSync(d.env.APP_ATTEST_ROOT_CA_PATH, 'utf8') : null);
    this.integrity = d.integrity ?? (d.env.PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON ? new GooglePlayIntegrityDecoder(d.env.PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON, d.env.ANDROID_PACKAGE_NAME) : null);
  }

  get required() {
    return this.d.env.ATTESTATION_REQUIRED;
  }

  async challenge(userId: string) {
    const { token, hash } = newOpaqueToken();
    await this.d.db.insertInto('attest_challenges').values({ challenge_hash: hash, user_id: userId, expires_at: new Date(this.d.now().getTime() + CHALLENGE_SECONDS * 1000), used_at: null }).execute();
    return { challenge: token, expiresIn: CHALLENGE_SECONDS };
  }

  /** iOS: register a Secure Enclave key, once per install. */
  async registerIos(userId: string, body: { keyId: string; attestation: string; challenge: string }, ip: string | null) {
    if (!this.rootPem) throw new HttpError(503, 'attestation_unavailable', 'Device verification isn’t set up on the server.');
    const used = await this.d.db
      .updateTable('attest_challenges')
      .set({ used_at: this.d.now() })
      .where('challenge_hash', '=', hashToken(body.challenge))
      .where('user_id', '=', userId)
      .where('used_at', 'is', null)
      .where('expires_at', '>', this.d.now())
      .returning('user_id')
      .executeTakeFirst();
    if (!used) throw new HttpError(400, 'challenge_expired', 'Verification expired. Try again.');
    try {
      const { publicKey, receipt } = verifyAttestation({ appId: this.appId, rootCaPem: this.rootPem, allowDevelopment: this.d.env.APP_ATTEST_ALLOW_DEVELOPMENT, now: this.d.now }, body);
      await this.d.db
        .insertInto('device_keys')
        .values({ key_id: body.keyId, user_id: userId, platform: 'ios', public_key: publicKey, sign_count: 0, receipt, last_used_at: null })
        .onConflict((oc) => oc.column('key_id').doNothing())
        .execute();
      await audit(this.d.db, 'device_attested', { userId, ip, meta: { platform: 'ios' } });
      return { ok: true as const };
    } catch (e) {
      if (e instanceof AttestError) {
        await audit(this.d.db, 'attestation_failed', { userId, ip, meta: { platform: 'ios', step: 'register', reason: e.reason } });
        throw new HttpError(403, 'attestation_failed', 'This device couldn’t be verified. Install Plaaka from the App Store and try again.');
      }
      throw e;
    }
  }

  /** Verifies the attestation header for this exact request. Returns the device identity. */
  async verifyRequest(req: FastifyRequest, userId: string | null): Promise<{ deviceId: string }> {
    const raw = req.headers[ATTEST_HEADER];
    if (typeof raw !== 'string') throw new AttestError('missing');
    let h;
    try {
      h = attestHeader.parse(JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')));
    } catch {
      throw new AttestError('malformed');
    }
    const now = this.d.now().getTime();
    if (Math.abs(now - h.t) > MAX_SKEW_MS) throw new AttestError('stale');
    // Single use: a captured header can't be replayed (Android tokens have no counter of their own).
    if ((await this.d.counters.incr(`attest-nonce:${h.n}`, 600)) !== 1) throw new AttestError('replayed_nonce');
    const body = req.body === undefined || req.body === null ? '' : JSON.stringify(req.body);
    const clientData = attestClientData({ method: req.method, path: req.url, bodySha256Hex: sha256hex(body), t: h.t, n: h.n });

    if (h.p === 'ios') {
      const key = await this.d.db.selectFrom('device_keys').selectAll().where('key_id', '=', h.k).executeTakeFirst();
      if (!key || (userId && key.user_id !== userId)) throw new AttestError('unknown_key');
      const counter = verifyAssertion({ appId: this.appId }, { assertion: h.a, clientData, publicKey: key.public_key, lastCounter: Number(key.sign_count) });
      // Compare-and-set so two concurrent requests can't both use the same counter.
      const r = await this.d.db.updateTable('device_keys').set({ sign_count: counter, last_used_at: this.d.now() }).where('key_id', '=', h.k).where('sign_count', '<', String(counter)).executeTakeFirst();
      if (!Number(r.numUpdatedRows)) throw new AttestError('replayed_counter');
      return { deviceId: `ios_${createHash('sha256').update(h.k).digest('base64url').slice(0, 32)}` };
    }
    if (!this.integrity) throw new AttestError('android_unavailable');
    const verdict = await this.integrity.decode(h.i);
    checkVerdict(verdict, { packageName: this.d.env.ANDROID_PACKAGE_NAME, requestHash: sha256hex(clientData), now, maxAgeMs: MAX_SKEW_MS, requireLicensed: this.d.env.PLAY_INTEGRITY_REQUIRE_LICENSED });
    return { deviceId: `android_${userId ?? 'anon'}` };
  }
}

export async function attestationRoutes(app: FastifyInstance, ctx: AccountContext, attest: AttestationService) {
  const auth = { preHandler: ctx.requireAuth };
  app.post('/attest/challenge', { ...auth, config: { rateLimit: { max: 20, timeWindow: '1 hour' } } }, async (req) => attest.challenge(req.userId!));
  app.post('/attest/ios', { ...auth, config: { rateLimit: { max: 10, timeWindow: '1 hour' } } }, async (req) => attest.registerIos(req.userId!, iosAttestRequest.parse(req.body), req.ip));

  // Runs before route-level preHandlers (auth) on every route marked `config.attest`.
  app.addHook('preHandler', async (req, reply) => {
    if (!req.routeOptions.config?.attest || !attest.required) return;
    try {
      const { deviceId } = await attest.verifyRequest(req, req.requester?.userId ?? null);
      if (req.requester) req.requester.deviceId = deviceId;
    } catch (e) {
      if (!(e instanceof AttestError)) throw e;
      await audit(ctx.db, 'attestation_failed', { userId: req.requester?.userId ?? null, ip: req.ip, meta: { route: req.routeOptions.url, reason: e.reason } });
      const missing = e.reason === 'missing';
      return reply.code(403).send({
        error: {
          code: missing ? 'attestation_required' : 'attestation_failed',
          message: missing ? 'Please update Plaaka to the latest version from the App Store or Google Play.' : 'This device couldn’t be verified. Use the official Plaaka app on a device that hasn’t been modified.',
          requestId: req.id,
        },
      });
    }
  });
}
