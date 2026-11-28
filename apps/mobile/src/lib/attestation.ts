import * as AppIntegrity from '@expo/app-integrity';
import { toBase64 } from '@plaaka/chat-crypto';
import { ATTEST_HEADER, attestClientData } from '@plaaka/validation';
import { CryptoDigestAlgorithm, digestStringAsync, getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';
import { publicConfig } from '@/config';

/**
 * App attestation (build prompt §15). Sensitive calls carry an App Attest assertion (iOS) or a
 * Play Integrity token (Android) that signs that exact request; the server verifies it and
 * rejects anything else. Nothing here is hidden: it only proves this is the genuine app.
 */
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const DEVICE_KEY = 'plaaka.device.v1';
const ATTEST_KEY = 'plaaka.appattest.key.v1';

/** Matches the routes the server marks `attest: true`. */
export const SENSITIVE = [
  /^POST \/shows\/[^/]+\/(checkins|presence|conversations)$/,
  /^GET \/shows\/[^/]+\/(search|listings\/[^/]+)$/,
  /^POST \/conversations\/[^/]+\/messages$/,
  /^PUT \/me\/chat-key$/,
  /^POST \/passes\/store$/,
  /^POST \/auth\/web-handoff$/,
];
export const isSensitive = (method: string, path: string) => SENSITIVE.some((r) => r.test(`${method.toUpperCase()} ${path.split('?')[0]}`));

const b64url = (b: Uint8Array) => toBase64(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

let deviceId: string | null = null;
/** A random id for this install, for per-device rate limits. Not derived from any hardware id. */
export async function getDeviceId(): Promise<string> {
  if (deviceId) return deviceId;
  deviceId = (await SecureStore.getItemAsync(DEVICE_KEY, OPTIONS)) ?? null;
  if (!deviceId) {
    deviceId = `d_${b64url(getRandomBytes(18))}`;
    await SecureStore.setItemAsync(DEVICE_KEY, deviceId, OPTIONS);
  }
  return deviceId;
}

type Registrar = (keyId: string, attestation: string, challenge: string) => Promise<void>;
type ChallengeFn = () => Promise<string>;

let iosKey: Promise<string | null> | null = null;
/**
 * iOS: create a Secure Enclave key once per install and have Apple attest it to our server.
 * Called after sign-in (attestation is tied to the account).
 */
export function ensureIosKey(challenge: ChallengeFn, register: Registrar): Promise<string | null> {
  if (Platform.OS !== 'ios' || !AppIntegrity.isSupported) return Promise.resolve(null);
  iosKey ??= (async () => {
    const stored = await SecureStore.getItemAsync(ATTEST_KEY, OPTIONS);
    if (stored) return stored;
    const keyId = await AppIntegrity.generateKeyAsync();
    const c = await challenge();
    await register(keyId, await AppIntegrity.attestKeyAsync(keyId, c), c);
    await SecureStore.setItemAsync(ATTEST_KEY, keyId, OPTIONS);
    return keyId;
  })().catch(() => {
    iosKey = null; // try again on the next sensitive call
    return null;
  });
  return iosKey;
}

/** Sign-out / account deletion: the key is registered to the account, so start over next time. */
export async function forgetAttestationKey() {
  iosKey = null;
  await SecureStore.deleteItemAsync(ATTEST_KEY, OPTIONS);
}

let playReady: Promise<void> | null = null;

/** Headers for one request: always the device id, plus attestation on sensitive calls. */
export async function requestHeaders(req: { method: string; path: string; body: string | undefined }, ios: { challenge: ChallengeFn; register: Registrar }): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'x-plaaka-device': await getDeviceId() };
  if (!isSensitive(req.method, req.path)) return headers;
  const t = Date.now();
  const n = b64url(getRandomBytes(18));
  const bodySha256Hex = await digestStringAsync(CryptoDigestAlgorithm.SHA256, req.body ?? '');
  const clientData = attestClientData({ method: req.method, path: req.path, bodySha256Hex, t, n });
  try {
    if (Platform.OS === 'ios') {
      const keyId = await ensureIosKey(ios.challenge, ios.register);
      if (keyId) headers[ATTEST_HEADER] = b64url(new TextEncoder().encode(JSON.stringify({ p: 'ios', k: keyId, a: await AppIntegrity.generateAssertionAsync(keyId, clientData), t, n })));
    } else if (Platform.OS === 'android' && publicConfig.playIntegrityProjectNumber) {
      playReady ??= AppIntegrity.prepareIntegrityTokenProviderAsync(publicConfig.playIntegrityProjectNumber).catch((e: unknown) => {
        playReady = null;
        throw e;
      });
      await playReady;
      const token = await AppIntegrity.requestIntegrityCheckAsync(await digestStringAsync(CryptoDigestAlgorithm.SHA256, clientData));
      headers[ATTEST_HEADER] = b64url(new TextEncoder().encode(JSON.stringify({ p: 'android', i: token, t, n })));
    }
  } catch {
    // No header: the server answers with a clear "update the app" error if it requires one.
  }
  return headers;
}
