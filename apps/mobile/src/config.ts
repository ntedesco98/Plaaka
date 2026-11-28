import Constants from 'expo-constants';

/** Public, non-secret runtime config. See app.config.ts `extra`. */
export const publicConfig = {
  apiUrl: (Constants.expoConfig?.extra?.apiUrl as string | undefined) ?? 'https://localhost:4000',
  /** Google Cloud project number for Play Integrity (public identifier, not a secret). */
  playIntegrityProjectNumber: (Constants.expoConfig?.extra?.playIntegrityProjectNumber as string | undefined) ?? '',
  /** Base64 SHA-256 SPKI pins for the API host (at least two: current + backup). */
  apiPins: ((Constants.expoConfig?.extra?.apiPins as string | undefined) ?? '').split(',').map((s) => s.trim()).filter(Boolean),
} as const;
