import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .createTable('catalog_cards')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    // Exact identity (build prompt §5): year|manufacturer|set|number|parallel, normalised.
    .addColumn('identity_key', 'text', (c) => c.notNull().unique())
    .addColumn('source', 'text', (c) => c.notNull())
    .addColumn('source_id', 'text', (c) => c.notNull())
    .addColumn('category', 'text', (c) => c.notNull().check(sql`category in ('sports','non_sports','tcg')`))
    .addColumn('sport_or_game', 'text', (c) => c.notNull())
    .addColumn('year', 'integer')
    .addColumn('manufacturer', 'text', (c) => c.notNull())
    .addColumn('set_name', 'text', (c) => c.notNull())
    .addColumn('subset', 'text')
    .addColumn('card_number', 'text', (c) => c.notNull())
    .addColumn('parallel', 'text', (c) => c.notNull())
    .addColumn('name', 'text', (c) => c.notNull())
    .addColumn('team', 'text')
    .addColumn('print_run', 'integer')
    .addColumn('autograph', 'boolean', (c) => c.notNull().defaultTo(false))
    .addColumn('relic', 'boolean', (c) => c.notNull().defaultTo(false))
    .addColumn('rookie', 'boolean', (c) => c.notNull().defaultTo(false))
    .addColumn('image_url', 'text')
    /** false = described by a user, not confirmed by a catalog source. */
    .addColumn('verified', 'boolean', (c) => c.notNull())
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addUniqueConstraint('catalog_cards_source_uq', ['source', 'source_id'])
    .execute();

  await db.schema
    .createTable('cards')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    .addColumn('user_id', 'uuid', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('catalog_card_id', 'uuid', (c) => c.references('catalog_cards.id').onDelete('set null'))
    .addColumn('status', 'text', (c) => c.notNull().check(sql`status in ('processing','needs_review','identified','failed')`))
    .addColumn('front_key', 'text', (c) => c.notNull())
    .addColumn('back_key', 'text', (c) => c.notNull())
    .addColumn('front_thumb_key', 'text', (c) => c.notNull())
    .addColumn('back_thumb_key', 'text', (c) => c.notNull())
    /** User-editable canonical fields (CardQuery). */
    .addColumn('details', 'jsonb', (c) => c.notNull().defaultTo(sql`'{}'::jsonb`))
    /** Raw classifier output, kept for support/debugging. */
    .addColumn('classification', 'jsonb')
    .addColumn('match_confidence', 'real')
    .addColumn('missing_fields', sql`text[]`, (c) => c.notNull().defaultTo(sql`'{}'`))
    .addColumn('graded', 'boolean', (c) => c.notNull().defaultTo(false))
    .addColumn('grading_company', 'text')
    .addColumn('grade', 'text')
    .addColumn('cert_number', 'text')
    .addColumn('condition_note', 'text')
    .addColumn('asking_price_minor', 'integer', (c) => c.check(sql`asking_price_minor is null or asking_price_minor >= 0`))
    .addColumn('asking_currency', 'char(3)', (c) => c.check(sql`asking_currency is null or asking_currency in ('USD','CAD')`))
    .addColumn('for_trade', 'boolean', (c) => c.notNull().defaultTo(false))
    /** Generated text description; used as alt text everywhere (build prompt §4, §12). */
    .addColumn('description', 'text', (c) => c.notNull().defaultTo(''))
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('updated_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();
  await db.schema.createIndex('cards_user_idx').on('cards').columns(['user_id', 'created_at']).execute();
  await db.schema.createIndex('cards_catalog_idx').on('cards').column('catalog_card_id').execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  await db.schema.dropTable('cards').execute();
  await db.schema.dropTable('catalog_cards').execute();
}
