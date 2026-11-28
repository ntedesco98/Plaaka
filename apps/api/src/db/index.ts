import { Kysely, PostgresDialect } from 'kysely';
import { Migrator, type Migration, type MigrationProvider } from 'kysely/migration';
import pg from 'pg';
import * as m0001 from './migrations/0001_accounts.js';
import * as m0002 from './migrations/0002_portfolio.js';
import type { Database } from './schema.js';

export type Db = Kysely<Database>;

/** Migrations are registered statically so bundling and tests never depend on the filesystem. */
const migrations: Record<string, Migration> = {
  '0001_accounts': m0001,
  '0002_portfolio': m0002,
};

class StaticProvider implements MigrationProvider {
  async getMigrations() {
    return migrations;
  }
}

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
  for (const r of results ?? []) if (r.status === 'Error') throw new Error(`Migration ${r.migrationName} failed`);
  if (error) throw error;
}
