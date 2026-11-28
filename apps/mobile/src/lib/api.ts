import { createApiClient, type TokenStore } from '@plaaka/api-client';
import * as SecureStore from 'expo-secure-store';
import { publicConfig } from '@/config';
import { requestHeaders } from './attestation';

const KEY = 'plaaka.session';
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/** Tokens live only in the iOS Keychain / Android Keystore, never in plain storage. */
export const secureTokenStore: TokenStore = {
  async get() {
    const raw = await SecureStore.getItemAsync(KEY, OPTIONS);
    return raw ? (JSON.parse(raw) as { accessToken: string; refreshToken: string }) : null;
  },
  async set(tokens) {
    if (tokens) await SecureStore.setItemAsync(KEY, JSON.stringify(tokens), OPTIONS);
    else await SecureStore.deleteItemAsync(KEY, OPTIONS);
  },
};

let onExpired: (() => void) | undefined;
export const setSessionExpiredHandler = (fn: () => void) => {
  onExpired = fn;
};

export const api = createApiClient({
  baseUrl: publicConfig.apiUrl,
  allowInsecureLocalhost: __DEV__,
  auth: { mode: 'bearer', tokenStore: secureTokenStore },
  onSessionExpired: () => onExpired?.(),
  // Device id on every call; App Attest / Play Integrity on sensitive ones (build prompt §15).
  headers: (req) =>
    requestHeaders(req, {
      challenge: async () => (await api.attestChallenge()).challenge,
      register: async (keyId, attestation, challenge) => {
        await api.registerIosKey({ keyId, attestation, challenge });
      },
    }),
});
