/**
 * Run the show import once.
 *   pnpm --filter @plaaka/api import:shows                 (uses SHOW_SOURCES_FILE)
 *   pnpm --filter @plaaka/api import:shows -- config/show-sources.dev.json
 */
import { loadBusinessConfig, loadEnv } from '../config.js';
import { createDb } from '../db/index.js';
import { buildGeo } from '../modules/geo/factory.js';
import { ConsoleMailer, SmtpMailer } from '../modules/mail/mailer.js';
import { PoliteFetcher } from '../modules/shows/import/fetcher.js';
import { ShowImporter } from '../modules/shows/import/importer.js';
import { loadSources } from '../modules/shows/import/run.js';
import { buildStorage } from '../modules/storage/factory.js';

const env = loadEnv();
if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const db = createDb(env.DATABASE_URL);
const file = process.argv.slice(2).find((a) => !a.startsWith('-')) ?? env.SHOW_SOURCES_FILE;
const { geocoder, footprints } = buildGeo(env);
const importer = new ShowImporter({
  db,
  env,
  business: loadBusinessConfig(env.BUSINESS_CONFIG_PATH),
  geocoder,
  footprints,
  storage: buildStorage(env),
  mailer: env.SMTP_URL ? new SmtpMailer(env.SMTP_URL, env.MAIL_FROM) : new ConsoleMailer(),
  fetcher: new PoliteFetcher(),
  log: { warn: (o, m) => console.warn(m, o) },
});
const stats = await importer.run(await loadSources(file));
console.log(JSON.stringify(stats, null, 2));
await db.destroy();
