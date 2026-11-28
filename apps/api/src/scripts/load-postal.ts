/**
 * Load ZIP/postal-code centroids for coarse "shows near me" locations.
 * Download US.zip and CA.zip from https://download.geonames.org/export/zip/ (CC BY 4.0;
 * attribution "GeoNames" is required in the app's credits), unzip, then:
 *   pnpm --filter @plaaka/api postal:load -- US.txt CA.txt
 */
import { loadEnv } from '../config.js';
import { createDb } from '../db/index.js';
import { loadGeoNamesPostal } from '../modules/geo/postal.js';

const env = loadEnv();
if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const db = createDb(env.DATABASE_URL);
for (const file of process.argv.slice(2).filter((a) => !a.startsWith('-'))) {
  console.log(`${file}: ${await loadGeoNamesPostal(db, file)} rows`);
}
await db.destroy();
