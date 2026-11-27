import Constants from 'expo-constants';

/** Public, non-secret runtime config. See app.config.ts `extra`. */
export const publicConfig = {
  apiUrl: (Constants.expoConfig?.extra?.apiUrl as string | undefined) ?? 'https://localhost:4000',
} as const;
