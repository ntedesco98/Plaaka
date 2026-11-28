/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories must require lazily */
import { Platform } from 'react-native';
import { ATTEST_HEADER, attestClientData } from '@plaaka/validation';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'x',
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void mockStore.set(k, v),
  deleteItemAsync: async (k: string) => void mockStore.delete(k),
}));
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  getRandomBytes: (n: number) => new Uint8Array(require('crypto').randomBytes(n)),
  digestStringAsync: async (_a: string, s: string) => require('crypto').createHash('sha256').update(s).digest('hex'),
}));
jest.mock('@/config', () => ({ publicConfig: { apiUrl: 'https://api.plaaka.test', playIntegrityProjectNumber: '123456789012', apiPins: ['a'] } }));
const mockIntegrity = {
  isSupported: true,
  generateKeyAsync: jest.fn(async () => 'key-id-from-secure-enclave'),
  attestKeyAsync: jest.fn(async () => 'apple-attestation-object'),
  generateAssertionAsync: jest.fn(async () => 'assertion'),
  prepareIntegrityTokenProviderAsync: jest.fn(async () => undefined),
  requestIntegrityCheckAsync: jest.fn(async () => 'play-integrity-token'),
};
jest.mock('@expo/app-integrity', () => mockIntegrity);

const { requestHeaders, isSensitive, forgetAttestationKey } = require('@/lib/attestation');
const { startPinning } = require('@/lib/pinning');
const sha = (s: string) => require('crypto').createHash('sha256').update(s).digest('hex');
const decode = (h: string) => JSON.parse(require('buffer').Buffer.from(h, 'base64url').toString());

const ios = { challenge: jest.fn(async () => 'server-challenge-abcdefghij'), register: jest.fn(async () => undefined) };
beforeEach(async () => {
  jest.clearAllMocks();
  await forgetAttestationKey();
});

describe('attestation headers', () => {
  it('only sensitive calls are attested, matching the server’s list', () => {
    expect(isSensitive('POST', '/shows/s1/checkins')).toBe(true);
    expect(isSensitive('GET', '/shows/s1/search?q=ohtani')).toBe(true);
    expect(isSensitive('POST', '/conversations/c1/messages')).toBe(true);
    expect(isSensitive('GET', '/shows')).toBe(false);
    expect(isSensitive('GET', '/cards/c1/images/front')).toBe(false);
  });

  it('every call carries the install’s random device id; non-sensitive calls nothing else', async () => {
    const h = await requestHeaders({ method: 'GET', path: '/shows', body: undefined }, ios);
    expect(h['x-plaaka-device']).toMatch(/^d_[A-Za-z0-9_-]{20,}$/);
    expect(h[ATTEST_HEADER]).toBeUndefined();
    expect((await requestHeaders({ method: 'GET', path: '/me', body: undefined }, ios))['x-plaaka-device']).toBe(h['x-plaaka-device']);
  });

  it('iOS: attests the Secure Enclave key once, then signs each exact request', async () => {
    jest.replaceProperty(Platform, 'OS', 'ios');
    const body = JSON.stringify({ fix: { lat: 1 } });
    const h1 = await requestHeaders({ method: 'POST', path: '/shows/s1/checkins', body }, ios);
    await requestHeaders({ method: 'POST', path: '/shows/s1/presence', body }, ios);
    expect(ios.register).toHaveBeenCalledTimes(1);
    expect(ios.register).toHaveBeenCalledWith('key-id-from-secure-enclave', 'apple-attestation-object', 'server-challenge-abcdefghij');
    const v = decode(h1[ATTEST_HEADER]!);
    expect(v).toMatchObject({ p: 'ios', k: 'key-id-from-secure-enclave', a: 'assertion' });
    expect(mockIntegrity.generateAssertionAsync).toHaveBeenNthCalledWith(1, 'key-id-from-secure-enclave', attestClientData({ method: 'POST', path: '/shows/s1/checkins', bodySha256Hex: sha(body), t: v.t, n: v.n }));
  });

  it('Android: a Play Integrity token bound to the request hash', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    const h = await requestHeaders({ method: 'GET', path: '/shows/s1/search?q=x', body: undefined }, ios);
    const v = decode(h[ATTEST_HEADER]!);
    expect(v).toMatchObject({ p: 'android', i: 'play-integrity-token' });
    expect(mockIntegrity.prepareIntegrityTokenProviderAsync).toHaveBeenCalledWith('123456789012');
    expect(mockIntegrity.requestIntegrityCheckAsync).toHaveBeenCalledWith(sha(attestClientData({ method: 'GET', path: '/shows/s1/search?q=x', bodySha256Hex: sha(''), t: v.t, n: v.n })));
  });

  it('if attestation fails the call goes out without it, and the server explains what to do', async () => {
    jest.replaceProperty(Platform, 'OS', 'android');
    mockIntegrity.requestIntegrityCheckAsync.mockRejectedValueOnce(new Error('Play services unavailable'));
    const h = await requestHeaders({ method: 'POST', path: '/shows/s1/checkins', body: '{}' }, ios);
    expect(h[ATTEST_HEADER]).toBeUndefined();
  });
});

describe('certificate pinning', () => {
  it('stays off without at least two pins (current and backup key)', async () => {
    expect(await startPinning()).toBe('off');
  });
});
