import { Redis } from 'ioredis';
import { buildApp } from './app.js';
import { loadBusinessConfig, loadEnv } from './config.js';
import { createDb } from './db/index.js';
import { buildGeo } from './modules/geo/factory.js';
import { ConsoleMailer, SmtpMailer } from './modules/mail/mailer.js';
import { PoliteFetcher } from './modules/shows/import/fetcher.js';
import { ShowImporter } from './modules/shows/import/importer.js';
import { loadSources, scheduleImports } from './modules/shows/import/run.js';
import { buildStorage } from './modules/storage/factory.js';

const env = loadEnv();
const business = loadBusinessConfig(env.BUSINESS_CONFIG_PATH);
const db = env.DATABASE_URL ? createDb(env.DATABASE_URL) : undefined;
const redis = env.REDIS_URL ? new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1 }) : undefined;
const mailer = env.SMTP_URL ? new SmtpMailer(env.SMTP_URL, env.MAIL_FROM) : new ConsoleMailer();
const storage = buildStorage(env);
const app = await buildApp({ env, business, mailer, storage, ...(db ? { db } : {}), ...(redis ? { redis } : {}) });
await app.listen({ host: env.HOST, port: env.PORT });

// Nullify shows once their last day closes (build prompt §8). Idempotent, so every instance may run it.
if (app.attendance) {
  const end = () => app.attendance!.endFinishedShows().catch((err) => app.log.error({ err }, 'ending shows failed'));
  void end();
  setInterval(end, 5 * 60_000).unref();
}

if (db && env.RUN_SHOW_IMPORTS) {
  const { geocoder, footprints } = buildGeo(env);
  const importer = new ShowImporter({ db, env, business, geocoder, footprints, storage, mailer, fetcher: new PoliteFetcher(), log: app.log });
  scheduleImports({ importer, sources: () => loadSources(env.SHOW_SOURCES_FILE), redis, everyHours: env.SHOW_IMPORT_EVERY_HOURS, log: app.log });
}
