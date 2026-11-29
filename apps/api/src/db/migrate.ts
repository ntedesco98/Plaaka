import { sql } from 'kysely';
import { loadEnv } from '../config.js';
import { createDb, migrateToLatest } from './index.js';

const env = loadEnv();
if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const db = createDb(env.DATABASE_URL);
// Required extensions. Managed Postgres (Render, Neon, Supabase) lets the database owner create
// these; where it doesn't, an admin must create them once and this step just reports it.
for (const ext of ['postgis', 'citext', 'pg_trgm']) {
  try {
    await sql.raw(`create extension if not exists ${ext}`).execute(db);
  } catch (e) {
    console.warn(`Could not create extension ${ext} (${(e as Error).message}). Ask the database admin to run: create extension ${ext};`);
  }
}
await migrateToLatest(db);
await db.destroy();
console.log('Migrations complete');
