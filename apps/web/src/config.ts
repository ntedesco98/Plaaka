/**
 * Public, non-secret client configuration. Only NEXT_PUBLIC_* values may appear here;
 * scripts/check-client-bundles.mjs fails the build if anything else leaks into the bundle.
 */
export const publicConfig = {
  /**
   * '/api' (default): the API is reached through this site's own proxy (next.config.ts rewrites
   * /api/* to API_ORIGIN), so session cookies are first-party on any domain, *.vercel.app included.
   * An absolute URL calls the API directly (website and API on the same site, e.g. api.plaaka.com).
   */
  apiUrl: process.env.NEXT_PUBLIC_API_URL || '/api',
  appStoreUrl: process.env.NEXT_PUBLIC_APP_STORE_URL ?? '',
  playStoreUrl: process.env.NEXT_PUBLIC_PLAY_STORE_URL ?? '',
  /** Stripe publishable key (public by design). Unset = card saving hidden. */
  stripePublishableKey: process.env.NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY ?? '',
} as const;
