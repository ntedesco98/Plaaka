import type { ExpoConfig } from 'expo/config';

// Brand colours mirrored from @plaaka/tokens (config files can't import workspace ESM at prebuild time).
const MYRTLE = '#2F4429';
const PARCHMENT = '#F6F3EC';
const NIGHT = '#1A1917';

const config: ExpoConfig = {
  name: 'Plaaka',
  slug: 'plaaka',
  scheme: 'plaaka',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  // Follows the OS; the in-app System/Light/Dark setting overrides it.
  userInterfaceStyle: 'automatic',
  // Hermes (the only JS engine in this SDK) ships bytecode in release builds (build prompt §15).
  ios: {
    bundleIdentifier: 'com.plaaka.app',
    supportsTablet: true,
    // App Transport Security stays at Apple's default: HTTPS only, no arbitrary loads.
    infoPlist: { ITSAppUsesNonExemptEncryption: true },
  },
  android: {
    package: 'com.plaaka.app',
    adaptiveIcon: {
      backgroundColor: MYRTLE,
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    // Mock-location rejection, Play Integrity and cleartext lockdown arrive with check-in (Phase 4/6).
  },
  plugins: [
    'expo-router',
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 160,
        backgroundColor: PARCHMENT,
        dark: { image: './assets/splash-icon.png', backgroundColor: NIGHT },
      },
    ],
  ],
  extra: {
    // Public values only. Never put secrets here — they ship inside the app bundle.
    apiUrl: process.env.EXPO_PUBLIC_API_URL ?? 'https://localhost:4000',
  },
  experiments: { typedRoutes: true },
};

export default config;
