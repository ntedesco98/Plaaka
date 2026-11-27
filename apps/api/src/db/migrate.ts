import { loadEnv } from '../config.js';
import { createDb, migrateToLatest } from './index.js';

const env = loadEnv();
if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const db = createDb(env.DATABASE_URL);
await migrateToLatest(db);
await db.destroy();
console.log('Migrations complete');
