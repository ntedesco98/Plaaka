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
    // App Attest (build prompt §15). "production" for App Store/TestFlight builds.
    entitlements: { 'com.apple.developer.devicecheck.appattest-environment': process.env.APP_ATTEST_ENV === 'development' ? 'development' : 'production' },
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
    // Cleartext traffic is off by default (targetSdk ≥ 28). Play Integrity: see EXPO_PUBLIC_PLAY_INTEGRITY_PROJECT_NUMBER.
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    ['expo-camera', { cameraPermission: 'Plaaka uses the camera to photograph the front and back of your cards.', recordAudioAndroid: false }],
    ['expo-image-picker', { photosPermission: 'Plaaka lets you choose card photos you have already taken.', cameraPermission: false }],
    [
      'expo-location',
      {
        // Phase 1 asks only for "while using" location, for the optional home-area suggestion.
        // Check-in (Phase 4) uses the same foreground permission; there is no background location.
        locationWhenInUsePermission:
          'Plaaka uses your location to suggest nearby card shows and, at a show, to verify you are inside the venue. Other users never see your location.',
        isIosBackgroundLocationEnabled: false,
        isAndroidBackgroundLocationEnabled: false,
      },
    ],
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
    playIntegrityProjectNumber: process.env.EXPO_PUBLIC_PLAY_INTEGRITY_PROJECT_NUMBER ?? '',
    // Certificate pinning for the API host (build prompt §15): base64 SHA-256 of SPKI, comma-separated.
    apiPins: process.env.EXPO_PUBLIC_API_PINS ?? '',
  },
  experiments: { typedRoutes: true },
};

export default config;
