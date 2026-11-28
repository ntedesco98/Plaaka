import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('shows')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    .addColumn('name', 'text', (c) => c.notNull())
    .addColumn('status', 'text', (c) => c.notNull().defaultTo('scheduled').check(sql`status in ('scheduled','postponed','cancelled')`))
    .addColumn('country', 'char(2)', (c) => c.notNull().check(sql`country in ('US','CA')`))
    /** IANA zone of the venue; daily hours are local to it (build prompt §8). */
    .addColumn('timezone', 'text', (c) => c.notNull())
    .addColumn('venue_name', 'text', (c) => c.notNull())
    .addColumn('address_line', 'text')
    .addColumn('city', 'text', (c) => c.notNull())
    .addColumn('region', 'text', (c) => c.notNull())
    .addColumn('postal_code', 'text')
    .addColumn('venue_point', sql`geography(Point, 4326)`, (c) => c.notNull())
    /** Building/landuse polygon from map data when available. */
    .addColumn('footprint', sql`geometry(Geometry, 4326)`)
    /** Check-in zone = footprint (or venue point) buffered by config.geofence.bufferMiles. */
    .addColumn('zone', sql`geometry(Geometry, 4326)`, (c) => c.notNull())
    .addColumn('zone_source', 'text', (c) => c.notNull().check(sql`zone_source in ('footprint','circle')`))
    .addColumn('website', 'text')
    .addColumn('logo_key', 'text')
    .addColumn('logo_placeholder', 'boolean', (c) => c.notNull().defaultTo(true))
    .addColumn('is_major', 'boolean', (c) => c.notNull().defaultTo(false))
    .addColumn('vendor_count', 'integer')
    .addColumn('first_day', 'date', (c) => c.notNull())
    .addColumn('last_day', 'date', (c) => c.notNull())
    /** Which source supplied each canonical field (build prompt §6). */
    .addColumn('field_sources', 'jsonb', (c) => c.notNull().defaultTo(sql`'{}'::jsonb`))
    /** Hidden after a removal request (kept for audit, never shown). */
    .addColumn('hidden', 'boolean', (c) => c.notNull().defaultTo(false))
    /** Phase 6 canary records; never shown to real users. */
    .addColumn('is_canary', 'boolean', (c) => c.notNull().defaultTo(false))
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();
  await sql`create index shows_point_gix on shows using gist (venue_point)`.execute(db);
  await sql`create index shows_zone_gix on shows using gist (zone)`.execute(db);
  await db.schema.createIndex('shows_days_idx').on('shows').columns(['first_day', 'last_day']).execute();

  await db.schema
    .createTable('show_days')
    .addColumn('show_id', 'uuid', (c) => c.notNull().references('shows.id').onDelete('cascade'))
    .addColumn('day', 'date', (c) => c.notNull())
    /** Local wall-clock times in the show's time zone. Null = hours unknown. */
    .addColumn('opens_at', 'time')
    .addColumn('closes_at', 'time')
    .addPrimaryKeyConstraint('show_days_pk', ['show_id', 'day'])
    .execute();

  await db.schema
    .createTable('show_sources')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    .addColumn('show_id', 'uuid', (c) => c.notNull().references('shows.id').onDelete('cascade'))
    .addColumn('source', 'text', (c) => c.notNull())
    .addColumn('source_key', 'text', (c) => c.notNull())
    .addColumn('raw', 'jsonb', (c) => c.notNull())
    .addColumn('first_seen', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('last_seen', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addUniqueConstraint('show_sources_uq', ['source', 'source_key'])
    .execute();
  await db.schema.createIndex('show_sources_show_idx').on('show_sources').column('show_id').execute();

  // Minimal now; Phase 4 adds card selection, vendor badge/table, check-in and payment.
  await db.schema
    .createTable('show_registrations')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    .addColumn('user_id', 'uuid', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('show_id', 'uuid', (c) => c.notNull().references('shows.id').onDelete('cascade'))
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addUniqueConstraint('show_registrations_uq', ['user_id', 'show_id'])
    .execute();
  await db.schema.createIndex('show_registrations_show_idx').on('show_registrations').column('show_id').execute();

  await db.schema
    .createTable('notifications')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    .addColumn('user_id', 'uuid', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('show_id', 'uuid', (c) => c.references('shows.id').onDelete('cascade'))
    .addColumn('kind', 'text', (c) => c.notNull())
    .addColumn('message', 'text', (c) => c.notNull())
    .addColumn('read_at', 'timestamptz')
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();
  await db.schema.createIndex('notifications_user_idx').on('notifications').columns(['user_id', 'created_at']).execute();

  await db.schema
    .createTable('show_correction_requests')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    .addColumn('show_id', 'uuid', (c) => c.notNull().references('shows.id').onDelete('cascade'))
    .addColumn('user_id', 'uuid', (c) => c.references('users.id').onDelete('set null'))
    .addColumn('kind', 'text', (c) => c.notNull().check(sql`kind in ('correction','removal')`))
    .addColumn('message', 'text', (c) => c.notNull())
    .addColumn('contact_email', 'text')
    .addColumn('status', 'text', (c) => c.notNull().defaultTo('open'))
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();

  await db.schema
    .createTable('import_runs')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    .addColumn('started_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('finished_at', 'timestamptz')
    .addColumn('stats', 'jsonb', (c) => c.notNull().defaultTo(sql`'{}'::jsonb`))
    .addColumn('error', 'text')
    .execute();

  /** ZIP / postal-code centroids (e.g. GeoNames, CC BY 4.0) for coarse user locations. */
  await db.schema
    .createTable('postal_centroids')
    .addColumn('country', 'char(2)', (c) => c.notNull())
    .addColumn('code', 'text', (c) => c.notNull())
    .addColumn('place', 'text')
    .addColumn('region', 'text')
    .addColumn('point', sql`geography(Point, 4326)`, (c) => c.notNull())
    .addPrimaryKeyConstraint('postal_centroids_pk', ['country', 'code'])
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const t of ['postal_centroids', 'import_runs', 'show_correction_requests', 'notifications', 'show_registrations', 'show_sources', 'show_days', 'shows']) {
    await db.schema.dropTable(t).execute();
  }
}
