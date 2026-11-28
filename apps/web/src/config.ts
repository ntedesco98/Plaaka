/**
 * Public, non-secret client configuration. Only NEXT_PUBLIC_* values may appear here;
 * scripts/check-client-bundles.mjs fails the build if anything else leaks into the bundle.
 */
export const publicConfig = {
  apiUrl: process.env.NEXT_PUBLIC_API_URL ?? 'https://localhost:4000',
  appStoreUrl: process.env.NEXT_PUBLIC_APP_STORE_URL ?? '',
  playStoreUrl: process.env.NEXT_PUBLIC_PLAY_STORE_URL ?? '',
  /** Stripe publishable key (public by design). Unset = card saving hidden. */
  stripePublishableKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? '',
} as const;
