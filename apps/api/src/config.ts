import { readFileSync } from 'node:fs';
import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  HOST: z.string().default('0.0.0.0'),
  PORT: z.coerce.number().int().positive().default(4000),
  APP_VERSION: z.string().default('0.0.0'),
  /** Comma-separated list of allowed browser origins (the web app). */
  CORS_ORIGINS: z.string().default('https://localhost:3000'),
  /** Redirect any non-HTTPS request. Defaults on in production. */
  FORCE_HTTPS: bool.optional(),
  /** Trust X-Forwarded-* from the load balancer that terminates TLS. */
  TRUST_PROXY: bool.default(false),
  HSTS_MAX_AGE_SECONDS: z.coerce.number().int().min(31536000).default(63072000),
  DATABASE_URL: z.string().url().optional(),
  /** Public web origin, used for links in emails (verify, reset). */
  PUBLIC_WEB_ORIGIN: z.string().url().default('https://localhost:3000'),
  /** ≥32 random bytes, base64. Required in production; a random per-process key is used in dev/test. */
  JWT_SIGNING_KEY: z.string().min(43).optional(),
  ACCESS_TOKEN_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(600),
  REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(30),
  EMAIL_TOKEN_TTL_HOURS: z.coerce.number().int().min(1).max(72).default(24),
  RESET_TOKEN_TTL_MINUTES: z.coerce.number().int().min(10).max(120).default(30),
  SMTP_URL: z.string().optional(),
  MAIL_FROM: z.string().default('Plaaka <no-reply@plaaka.com>'),
  SUPPORT_INBOX_EMAIL: z.string().email().optional(),
  /** Vision model for card recognition. Called only from this server. */
  CLASSIFIER_MODEL: z.string().default('claude-opus-5-5'),
  ANTHROPIC_API_KEY: z.string().optional(),
  STORAGE_DRIVER: z.enum(['s3', 'fs', 'memory']).default('fs'),
  STORAGE_FS_ROOT: z.string().default('.data/objects'),
  S3_ENDPOINT: z.string().url().optional(),
  S3_REGION: z.string().default('us-east-1'),
  S3_BUCKET: z.string().default('plaaka-images'),
  S3_ACCESS_KEY_ID: z.string().optional(),
  S3_SECRET_ACCESS_KEY: z.string().optional(),
  /** Card payments for the web pre-purchase path (ADR 0002). Unset = payments disabled (dev/test use a fake). */
  STRIPE_SECRET_KEY: z.string().optional(),
  /**
   * Require App Attest (iOS) / Play Integrity (Android) on sensitive API calls (build prompt §15).
   * Defaults on in production; dev and test builds can't attest.
   */
  ATTESTATION_REQUIRED: bool.optional(),
  /** Apple Developer Team ID and bundle id: the App Attest relying party is "TEAMID.bundleId". */
  APPLE_TEAM_ID: z.string().regex(/^[A-Z0-9]{10}$/).optional(),
  IOS_BUNDLE_ID: z.string().default('com.plaaka.app'),
  /** Path to Apple's App Attestation Root CA (PEM), downloaded from apple.com/certificateauthority. */
  APP_ATTEST_ROOT_CA_PATH: z.string().optional(),
  /** Accept development-environment App Attest keys (TestFlight/dev builds). Off for App Store builds. */
  APP_ATTEST_ALLOW_DEVELOPMENT: bool.default(false),
  ANDROID_PACKAGE_NAME: z.string().default('com.plaaka.app'),
  /** Google service account JSON (inline) with the Play Integrity API enabled, for decodeIntegrityToken. */
  PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON: z.string().optional(),
  /** Require a Play-licensed install (appLicensingVerdict LICENSED). */
  PLAY_INTEGRITY_REQUIRE_LICENSED: bool.default(true),
  /** Self-hosted Nominatim (the public instance is refused; ADR 0006). Unset = only sources with coordinates import. */
  GEOCODER_URL: z.string().url().optional(),
  /** Overpass endpoint for venue footprints (self-hosted or paid for production). Unset = circular zones. */
  OVERPASS_URL: z.string().url().optional(),
  SHOW_SOURCES_FILE: z.string().default(new URL('../../../config/show-sources.json', import.meta.url).pathname),
  /** Run the scheduled show import in this process. */
  RUN_SHOW_IMPORTS: bool.default(false),
  SHOW_IMPORT_EVERY_HOURS: z.coerce.number().int().min(1).max(48).default(24),
  REDIS_URL: z.string().url().optional(),
  BUSINESS_CONFIG_PATH: z.string().default(new URL('../../../config/business.json', import.meta.url).pathname),
});

/** Prices, radii and other tunables live in config, never in code (build prompt §18). */
const businessSchema = z.object({
  showPassPrice: z.object({
    US: z.object({ amountMinor: z.number().int().positive(), currency: z.literal('USD') }),
    CA: z.object({ amountMinor: z.number().int().positive(), currency: z.literal('CAD') }),
  }),
  recommendationRadius: z.object({ defaultMiles: z.number().positive(), defaultKm: z.number().positive() }),
  geofence: z.object({
    bufferMiles: z.number().positive(),
    recheckIntervalSeconds: z.number().int().positive(),
    maxAccuracyMeters: z.number().positive(),
    maxPlausibleSpeedKmh: z.number().positive(),
  }),
  catalogMatchConfidenceThreshold: z.number().min(0).max(1),
  maxCardUploadsPerDay: z.number().int().positive(),
  majorShow: z.object({ minDays: z.number().int().positive(), minVendors: z.number().int().positive() }),
  checkin: z.object({
    earlyMinutes: z.number().int().min(0).max(240),
    defaultOpens: z.string().regex(/^\d{2}:\d{2}$/),
    defaultCloses: z.string().regex(/^\d{2}:\d{2}$/),
    fixMaxAgeSeconds: z.number().int().positive(),
    presenceFreshSeconds: z.number().int().positive(),
    entryTokenMinutes: z.number().int().positive(),
  }),
  storeProducts: z.object({ US: z.string(), CA: z.string() }),
  prepayConsentVersion: z.string(),
  /** "Buy on plaaka.com" from the app (ADR 0002): store countries where it is offered, and handoff lifetime. */
  /** Anti-scraper (build prompt §15). Thresholds are per subject (user when signed in, else IP). */
  abuse: z.object({
    honeypotBlockHours: z.number().positive(),
    banUsersOnHoneypot: z.boolean(),
    canaryShows: z.number().int().min(1).max(50),
    enumeration: z.object({ windowMinutes: z.number().positive(), max404s: z.number().int().positive() }),
    volume: z.object({ windowMinutes: z.number().positive(), maxShowViews: z.number().int().positive(), maxSearches: z.number().int().positive() }),
    throttleMinutes: z.number().positive(),
    perDevicePerMinute: z.number().int().positive(),
    perIpPerMinute: z.number().int().positive(),
  }),
  webCheckout: z.object({ storefronts: z.array(z.enum(['US', 'CA'])), handoffSeconds: z.number().int().min(30).max(600) }),
  showImport: z.object({ dedupeRadiusMeters: z.number().positive(), nameSimilarity: z.number().min(0).max(1), logoSizePx: z.number().int().positive() }),
});

export type Env = Omit<z.infer<typeof envSchema>, 'ATTESTATION_REQUIRED'> & { FORCE_HTTPS: boolean; ATTESTATION_REQUIRED: boolean };
export type BusinessConfig = z.infer<typeof businessSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
  }
  const prod = parsed.data.NODE_ENV === 'production';
  const env = { ...parsed.data, FORCE_HTTPS: parsed.data.FORCE_HTTPS ?? prod, ATTESTATION_REQUIRED: parsed.data.ATTESTATION_REQUIRED ?? prod };
  if (env.NODE_ENV === 'production') {
    const required = ['DATABASE_URL', 'REDIS_URL', 'JWT_SIGNING_KEY', 'SMTP_URL', 'ANTHROPIC_API_KEY'] as const;
    const missing: string[] = required.filter((k) => !env[k]);
    if (env.STORAGE_DRIVER !== 's3') missing.push('STORAGE_DRIVER=s3');
    if (!env.FORCE_HTTPS) missing.push('FORCE_HTTPS=true');
    // Attestation can only be turned off in production explicitly (ATTESTATION_REQUIRED=false).
    if (env.ATTESTATION_REQUIRED) {
      if (!env.APPLE_TEAM_ID) missing.push('APPLE_TEAM_ID');
      if (!env.APP_ATTEST_ROOT_CA_PATH) missing.push('APP_ATTEST_ROOT_CA_PATH');
      if (!env.PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON) missing.push('PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON');
    }
    if (missing.length) throw new Error(`Invalid environment:\nMissing in production: ${missing.join(', ')}`);
  }
  return env;
}

export function loadBusinessConfig(path: string): BusinessConfig {
  return businessSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}
