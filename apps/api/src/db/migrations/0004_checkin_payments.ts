import { sql, type Kysely } from 'kysely';

export async function up(db: Kysely<unknown>): Promise<void> {
  await db.schema
    .alterTable('show_registrations')
    .addColumn('is_vendor', 'boolean', (c) => c.notNull().defaultTo(false))
    .addColumn('table_number', 'text')
    /** Web pre-purchase (ADR 0002): saved card + explicit consent to a charge on first verified entry. */
    .addColumn('prepay_payment_method', 'text')
    .addColumn('prepay_consent_at', 'timestamptz')
    .addColumn('prepay_consent_version', 'text')
    .addColumn('updated_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();

  /** Cards the attendee makes visible at this show (build prompt §8). */
  await db.schema
    .createTable('registration_cards')
    .addColumn('registration_id', 'uuid', (c) => c.notNull().references('show_registrations.id').onDelete('cascade'))
    .addColumn('card_id', 'uuid', (c) => c.notNull().references('cards.id').onDelete('cascade'))
    .addPrimaryKeyConstraint('registration_cards_pk', ['registration_id', 'card_id'])
    .execute();

  await db.schema.alterTable('users').addColumn('stripe_customer_id', 'text').execute();
  await db.schema.alterTable('shows').addColumn('ended_at', 'timestamptz').execute();

  /**
   * One pass per (user, show), whatever paid for it (build prompt §8: charge exactly once).
   * The unique constraint is the last line of defence against double charges.
   */
  await db.schema
    .createTable('show_passes')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    // Payment records are kept for tax/accounting after account deletion, without the profile
    // (Privacy Policy draft, "How long we keep information"), so the link is cleared, not cascaded.
    .addColumn('user_id', 'uuid', (c) => c.references('users.id').onDelete('set null'))
    .addColumn('show_id', 'uuid', (c) => c.notNull().references('shows.id').onDelete('cascade'))
    .addColumn('source', 'text', (c) => c.notNull().check(sql`source in ('stripe','apple','google')`))
    .addColumn('status', 'text', (c) => c.notNull().check(sql`status in ('pending','paid','failed','refunded')`))
    .addColumn('amount_minor', 'integer', (c) => c.notNull())
    .addColumn('currency', 'char(3)', (c) => c.notNull())
    .addColumn('provider_ref', 'text')
    .addColumn('failure_code', 'text')
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('paid_at', 'timestamptz')
    .addUniqueConstraint('show_passes_user_show_uq', ['user_id', 'show_id'])
    .execute();
  await sql`create unique index show_passes_provider_ref_uq on show_passes (source, provider_ref) where provider_ref is not null`.execute(db);

  /**
   * One row per verified show day. No coordinates are stored (build prompt §8: delete raw
   * location after verification); only the outcome and timestamps.
   */
  await db.schema
    .createTable('show_checkins')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    .addColumn('user_id', 'uuid', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('show_id', 'uuid', (c) => c.notNull().references('shows.id').onDelete('cascade'))
    .addColumn('show_day', 'date', (c) => c.notNull())
    .addColumn('verified_at', 'timestamptz', (c) => c.notNull())
    .addColumn('access_until', 'timestamptz', (c) => c.notNull())
    .addColumn('last_in_zone_at', 'timestamptz', (c) => c.notNull())
    .addColumn('platform', 'text', (c) => c.notNull())
    .addUniqueConstraint('show_checkins_day_uq', ['user_id', 'show_id', 'show_day'])
    .execute();

  /** Single-use token issued on a verified, unpaid entry; ties a store purchase to (user, show). */
  await db.schema
    .createTable('entry_tokens')
    .addColumn('token_hash', 'bytea', (c) => c.primaryKey())
    .addColumn('user_id', 'uuid', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('show_id', 'uuid', (c) => c.notNull().references('shows.id').onDelete('cascade'))
    .addColumn('expires_at', 'timestamptz', (c) => c.notNull())
    .addColumn('used_at', 'timestamptz')
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const t of ['entry_tokens', 'show_checkins', 'show_passes', 'registration_cards']) await db.schema.dropTable(t).execute();
  await db.schema.alterTable('shows').dropColumn('ended_at').execute();
  await db.schema.alterTable('users').dropColumn('stripe_customer_id').execute();
  for (const c of ['is_vendor', 'table_number', 'prepay_payment_method', 'prepay_consent_at', 'prepay_consent_version', 'updated_at']) {
    await db.schema.alterTable('show_registrations').dropColumn(c).execute();
  }
}
