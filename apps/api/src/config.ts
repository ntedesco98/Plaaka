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
});

export type Env = z.infer<typeof envSchema> & { FORCE_HTTPS: boolean };
export type BusinessConfig = z.infer<typeof businessSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    throw new Error(`Invalid environment:\n${z.prettifyError(parsed.error)}`);
  }
  return { ...parsed.data, FORCE_HTTPS: parsed.data.FORCE_HTTPS ?? parsed.data.NODE_ENV === 'production' };
}

export function loadBusinessConfig(path: string): BusinessConfig {
  return businessSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}
