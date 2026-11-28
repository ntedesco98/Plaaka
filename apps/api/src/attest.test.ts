import 'reflect-metadata';
import { createHash, createPrivateKey, randomBytes, sign, webcrypto } from 'node:crypto';
import * as x509 from '@peculiar/x509';
import { encode } from 'cbor-x';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ATTEST_HEADER, attestClientData } from '@plaaka/validation';
import type { IntegrityDecoder, IntegrityPayload } from './modules/attest/google.js';
import { createHarness, type Harness } from './test/harness.js';

x509.cryptoProvider.set(webcrypto as unknown as Crypto);
const subtle = webcrypto.subtle;
const sha = (...b: Buffer[]) => createHash('sha256').update(Buffer.concat(b)).digest();
const shaHex = (s: string) => createHash('sha256').update(s).digest('hex');
const APP_ID = 'ABCDE12345.com.plaaka.app';
const ECDSA384 = { name: 'ECDSA', namedCurve: 'P-384' } as const;
const ECDSA256 = { name: 'ECDSA', namedCurve: 'P-256' } as const;

/** A stand-in for Apple's App Attest CA hierarchy, built the same way Apple's is. */
async function makeCa() {
  const rootKeys = await subtle.generateKey(ECDSA384, true, ['sign', 'verify']);
  const day = 86_400_000;
  const root = await x509.X509CertificateGenerator.createSelfSigned({
    serialNumber: '01',
    name: 'CN=Test App Attestation Root CA',
    notBefore: new Date(Date.now() - day),
    notAfter: new Date(Date.now() + 365 * day),
    signingAlgorithm: { name: 'ECDSA', hash: 'SHA-384' },
    keys: rootKeys,
    extensions: [new x509.BasicConstraintsExtension(true, undefined, true)],
  });
  const interKeys = await subtle.generateKey(ECDSA384, true, ['sign', 'verify']);
  const inter = await x509.X509CertificateGenerator.create({
    serialNumber: '02',
    subject: 'CN=Test App Attestation CA 1',
    issuer: root.subject,
    notBefore: new Date(Date.now() - day),
    notAfter: new Date(Date.now() + 300 * day),
    signingAlgorithm: { name: 'ECDSA', hash: 'SHA-384' },
    publicKey: interKeys.publicKey,
    signingKey: rootKeys.privateKey,
    extensions: [new x509.BasicConstraintsExtension(true, 0, true)],
  });
  return { root, inter, interKeys };
}

type Ca = Awaited<ReturnType<typeof makeCa>>;

/** What DCAppAttestService.attestKey produces, for a fresh Secure Enclave key. */
async function fakeDevice(ca: Ca, challenge: string, o: { appId?: string; aaguid?: string } = {}) {
  const keys = await subtle.generateKey(ECDSA256, true, ['sign', 'verify']);
  const point = Buffer.from(await subtle.exportKey('raw', keys.publicKey));
  const keyIdBytes = sha(point);
  const aaguid = Buffer.alloc(16);
  Buffer.from(o.aaguid ?? 'appattest').copy(aaguid);
  const len = Buffer.alloc(2);
  len.writeUInt16BE(32);
  const authData = Buffer.concat([sha(Buffer.from(o.appId ?? APP_ID)), Buffer.from([0x40]), Buffer.alloc(4), aaguid, len, keyIdBytes]);
  const nonce = sha(authData, sha(Buffer.from(challenge)));
  const ext = Buffer.concat([Buffer.from([0x30, 0x24, 0xa1, 0x22, 0x04, 0x20]), nonce]);
  const leaf = await x509.X509CertificateGenerator.create({
    serialNumber: randomBytes(8).toString('hex'),
    subject: `CN=${keyIdBytes.toString('hex')}`,
    issuer: ca.inter.subject,
    notBefore: new Date(Date.now() - 60_000),
    notAfter: new Date(Date.now() + 86_400_000),
    signingAlgorithm: { name: 'ECDSA', hash: 'SHA-256' },
    publicKey: keys.publicKey,
    signingKey: ca.interKeys.privateKey,
    extensions: [new x509.Extension('1.2.840.113635.100.8.2', false, ext)],
  });
  const attestation = Buffer.from(encode({ fmt: 'apple-appattest', attStmt: { x5c: [Buffer.from(leaf.rawData), Buffer.from(ca.inter.rawData)], receipt: Buffer.from('receipt') }, authData })).toString('base64');
  const pkcs8 = Buffer.from(await subtle.exportKey('pkcs8', keys.privateKey));
  const priv = createPrivateKey({ key: pkcs8, format: 'der', type: 'pkcs8' });
  let counter = 0;
  return {
    keyId: keyIdBytes.toString('base64'),
    attestation,
    /** DCAppAttestService.generateAssertion(keyId, SHA256(clientData)). */
    assert(clientData: string, useCounter?: number) {
      counter = useCounter ?? counter + 1;
      const c = Buffer.alloc(4);
      c.writeUInt32BE(counter);
      const ad = Buffer.concat([sha(Buffer.from(APP_ID)), Buffer.from([0x40]), c]);
      const signature = sign('sha256', Buffer.concat([ad, sha(Buffer.from(clientData))]), priv);
      return Buffer.from(encode({ signature, authenticatorData: ad })).toString('base64');
    },
  };
}

class FakeIntegrity implements IntegrityDecoder {
  async decode(token: string): Promise<IntegrityPayload> {
    return JSON.parse(Buffer.from(token, 'base64url').toString());
  }
}

let ca: Ca;
let h: Harness;
let user: { id: string; headers: Record<string, string> };
const n = () => randomBytes(16).toString('base64url');

beforeAll(async () => {
  ca = await makeCa();
  h = await createHarness({
    env: { ATTESTATION_REQUIRED: 'true', APPLE_TEAM_ID: 'ABCDE12345' },
    attestation: { appleRootCaPem: ca.root.toString('pem'), integrity: new FakeIntegrity() },
  });
  const u = await h.signupVerified();
  const s = await h.loginMobile(u.email, u.password);
  user = { id: s.user.id, headers: { authorization: `Bearer ${s.accessToken}` } };
});
afterAll(() => h.close());

const KEY_BODY = { publicKey: Buffer.alloc(32, 9).toString('base64') };
const header = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
const putKey = (extra: Record<string, string> = {}, body: object = KEY_BODY) => h.req({ method: 'PUT', url: '/me/chat-key', headers: { ...user.headers, ...extra }, payload: body });

async function register(o: Parameters<typeof fakeDevice>[2] = {}) {
  const { challenge } = (await h.req({ method: 'POST', url: '/attest/challenge', headers: user.headers })).json();
  const dev = await fakeDevice(ca, challenge, o);
  const r = await h.req({ method: 'POST', url: '/attest/ios', headers: user.headers, payload: { keyId: dev.keyId, attestation: dev.attestation, challenge } });
  return { dev, r };
}
function iosHeader(dev: Awaited<ReturnType<typeof fakeDevice>>, req: { method: string; path: string; body?: object }, o: { t?: number; nonce?: string; counter?: number } = {}) {
  const t = o.t ?? Date.now();
  const nonce = o.nonce ?? n();
  const clientData = attestClientData({ method: req.method, path: req.path, bodySha256Hex: shaHex(req.body ? JSON.stringify(req.body) : ''), t, n: nonce });
  return { [ATTEST_HEADER]: header({ p: 'ios', k: dev.keyId, a: dev.assert(clientData, o.counter), t, n: nonce }) };
}

describe('iOS App Attest', () => {
  it('sensitive calls without attestation are refused with an "update the app" message', async () => {
    const r = await putKey();
    expect(r.statusCode).toBe(403);
    expect(r.json().error).toMatchObject({ code: 'attestation_required', message: expect.stringMatching(/update Plaaka/i) });
    // Non-sensitive calls are unaffected.
    expect((await h.req({ method: 'GET', url: '/me', headers: user.headers })).statusCode).toBe(200);
  });

  it('registers an attested key, then accepts assertions bound to the exact request', async () => {
    const { dev, r } = await register();
    expect(r.statusCode, r.body).toBe(200);
    const ok = await putKey(iosHeader(dev, { method: 'PUT', path: '/me/chat-key', body: KEY_BODY }));
    expect(ok.statusCode, ok.body).toBe(200);

    // A header made for one body can't be used with another.
    const other = { publicKey: Buffer.alloc(32, 8).toString('base64') };
    expect((await putKey(iosHeader(dev, { method: 'PUT', path: '/me/chat-key', body: KEY_BODY }), other)).json().error.code).toBe('attestation_failed');
    // Replays: same nonce, or an old counter.
    const nonce = n();
    expect((await putKey(iosHeader(dev, { method: 'PUT', path: '/me/chat-key', body: KEY_BODY }, { nonce }))).statusCode).toBe(200);
    expect((await putKey(iosHeader(dev, { method: 'PUT', path: '/me/chat-key', body: KEY_BODY }, { nonce }))).statusCode).toBe(403);
    expect((await putKey(iosHeader(dev, { method: 'PUT', path: '/me/chat-key', body: KEY_BODY }, { counter: 1 }))).statusCode).toBe(403);
    // Stale timestamp.
    expect((await putKey(iosHeader(dev, { method: 'PUT', path: '/me/chat-key', body: KEY_BODY }, { t: Date.now() - 10 * 60_000 }))).statusCode).toBe(403);
    const fails = await h.db.selectFrom('audit_log').select('meta').where('event', '=', 'attestation_failed').execute();
    expect(fails.map((f) => (f.meta as { reason: string }).reason)).toEqual(expect.arrayContaining(['missing', 'bad_signature', 'replayed_nonce', 'replayed_counter', 'stale']));
  });

  it('rejects keys attested for another app, a development key on a production server, and an untrusted CA', async () => {
    expect((await register({ appId: 'ZZZZZ99999.com.copycat.app' })).r.json().error.code).toBe('attestation_failed');
    expect((await register({ aaguid: 'appattestdevelop' })).r.statusCode).toBe(403);
    const rogue = await makeCa();
    const { challenge } = (await h.req({ method: 'POST', url: '/attest/challenge', headers: user.headers })).json();
    const dev = await fakeDevice(rogue, challenge);
    expect((await h.req({ method: 'POST', url: '/attest/ios', headers: user.headers, payload: { keyId: dev.keyId, attestation: dev.attestation, challenge } })).statusCode).toBe(403);
    // Challenges are single use.
    expect((await h.req({ method: 'POST', url: '/attest/ios', headers: user.headers, payload: { keyId: dev.keyId, attestation: dev.attestation, challenge } })).json().error.code).toBe('challenge_expired');
  });

  it('a key belongs to the account that registered it', async () => {
    const { dev } = await register();
    const u2 = await h.signupVerified();
    const s2 = await h.loginMobile(u2.email, u2.password);
    const r = await h.req({ method: 'PUT', url: '/me/chat-key', headers: { authorization: `Bearer ${s2.accessToken}`, ...iosHeader(dev, { method: 'PUT', path: '/me/chat-key', body: KEY_BODY }) }, payload: KEY_BODY });
    expect(r.statusCode).toBe(403);
  });
});

describe('Android Play Integrity', () => {
  const verdict = (requestHash: string, over: Partial<IntegrityPayload> = {}): IntegrityPayload => ({
    requestDetails: { requestPackageName: 'com.plaaka.app', requestHash, timestampMillis: String(Date.now()) },
    appIntegrity: { appRecognitionVerdict: 'PLAY_RECOGNIZED', packageName: 'com.plaaka.app' },
    deviceIntegrity: { deviceRecognitionVerdict: ['MEETS_DEVICE_INTEGRITY'] },
    accountDetails: { appLicensingVerdict: 'LICENSED' },
    ...over,
  });
  const androidHeader = (over: Partial<IntegrityPayload> = {}, body: object = KEY_BODY) => {
    const t = Date.now();
    const nonce = n();
    const cd = attestClientData({ method: 'PUT', path: '/me/chat-key', bodySha256Hex: shaHex(JSON.stringify(body)), t, n: nonce });
    return { [ATTEST_HEADER]: header({ p: 'android', i: Buffer.from(JSON.stringify(verdict(shaHex(cd), over))).toString('base64url'), t, n: nonce }) };
  };

  it('accepts a genuine Play install on a device that meets integrity', async () => {
    expect((await putKey(androidHeader())).statusCode).toBe(200);
  });
  it('rejects rooted/emulated devices, sideloaded or re-signed apps, and tokens for another request', async () => {
    expect((await putKey(androidHeader({ deviceIntegrity: { deviceRecognitionVerdict: [] } }))).statusCode).toBe(403);
    expect((await putKey(androidHeader({ appIntegrity: { appRecognitionVerdict: 'UNRECOGNIZED_VERSION', packageName: 'com.plaaka.app' } }))).statusCode).toBe(403);
    expect((await putKey(androidHeader({ accountDetails: { appLicensingVerdict: 'UNLICENSED' } }))).statusCode).toBe(403);
    expect((await putKey(androidHeader({}, { publicKey: Buffer.alloc(32, 1).toString('base64') }))).statusCode).toBe(403);
  });
});
