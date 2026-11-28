import { Kysely, PostgresDialect } from 'kysely';
import { Migrator, type Migration, type MigrationProvider } from 'kysely/migration';
import pg from 'pg';
import * as m0001 from './migrations/0001_accounts.js';
import * as m0002 from './migrations/0002_portfolio.js';
import * as m0003 from './migrations/0003_shows.js';
import * as m0004 from './migrations/0004_checkin_payments.js';
import * as m0005 from './migrations/0005_web_handoff.js';
import * as m0006 from './migrations/0006_search_messaging.js';
import * as m0007 from './migrations/0007_abuse.js';
import * as m0008 from './migrations/0008_attestation.js';
import type { Database } from './schema.js';

export type Db = Kysely<Database>;

/** Migrations are registered statically so bundling and tests never depend on the filesystem. */
const migrations: Record<string, Migration> = {
  '0001_accounts': m0001,
  '0002_portfolio': m0002,
  '0003_shows': m0003,
  '0004_checkin_payments': m0004,
  '0005_web_handoff': m0005,
  '0006_search_messaging': m0006,
  '0007_abuse': m0007,
  '0008_attestation': m0008,
};

class StaticProvider implements MigrationProvider {
  async getMigrations() {
    return migrations;
  }
}

// DATE columns are calendar days local to a venue: keep them as 'YYYY-MM-DD' strings, never
// convert them to a Date (which would shift them by the server's UTC offset).
pg.types.setTypeParser(1082, (v: string) => v);

export function createDb(connectionString: string, opts: { searchPath?: string } = {}): Db {
  const pool = new pg.Pool({
    connectionString,
    max: 10,
    ...(opts.searchPath ? { options: `-c search_path=${opts.searchPath}` } : {}),
  });
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) });
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function migrateToLatest(db: Kysely<any>, schema?: string): Promise<void> {
  const { error, results } = await new Migrator({
    db,
    provider: new StaticProvider(),
    ...(schema ? { migrationTableSchema: schema } : {}),
  }).migrateToLatest();
  for (const r of results ?? []) if (r.status === 'Error') throw new Error(`Migration ${r.migrationName} failed: ${String((error as Error | undefined)?.message ?? error)}`, { cause: error });
  if (error) throw error;
}
