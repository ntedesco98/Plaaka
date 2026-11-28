import { sql, type Kysely } from 'kysely';

/** Phase 6: honeypots, canary records, abuse flags and blocks; plus indexes from the performance pass. */
export async function up(db: Kysely<unknown>): Promise<void> {
  /**
   * Canary ids (build prompt §15). They exist only here and inside decoy responses, never in the
   * real shows/users/cards tables, so they can't reach real users. Any request using one is flagged.
   */
  await db.schema
    .createTable('canaries')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    .addColumn('kind', 'text', (c) => c.notNull().check(sql`kind in ('show','user','card')`))
    .addColumn('label', 'text', (c) => c.notNull())
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();

  await db.schema
    .createTable('abuse_flags')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    .addColumn('subject_type', 'text', (c) => c.notNull().check(sql`subject_type in ('ip','user','device')`))
    .addColumn('subject', 'text', (c) => c.notNull())
    .addColumn('reason', 'text', (c) => c.notNull())
    .addColumn('path', 'text')
    .addColumn('meta', 'jsonb', (c) => c.notNull().defaultTo(sql`'{}'::jsonb`))
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();
  await db.schema.createIndex('abuse_flags_subject_idx').on('abuse_flags').columns(['subject_type', 'subject', 'created_at']).execute();

  await db.schema
    .createTable('abuse_blocks')
    .addColumn('subject_type', 'text', (c) => c.notNull().check(sql`subject_type in ('ip','device','user')`))
    .addColumn('subject', 'text', (c) => c.notNull())
    .addColumn('reason', 'text', (c) => c.notNull())
    .addColumn('until', 'timestamptz', (c) => c.notNull())
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addPrimaryKeyConstraint('abuse_blocks_pk', ['subject_type', 'subject'])
    .execute();

  // Performance pass: the hot in-show queries (search eligibility, access, chat lists).
  // (show_registrations.show_id is already indexed by 0003.)
  await db.schema.createIndex('registration_cards_card_idx').on('registration_cards').column('card_id').execute();
  await db.schema.createIndex('show_checkins_show_access_idx').on('show_checkins').columns(['show_id', 'access_until']).execute();
  await db.schema.createIndex('blocks_blocked_idx').on('blocks').column('blocked_id').execute();
  await db.schema.createIndex('conversations_user_b_idx').on('conversations').columns(['user_b', 'show_id']).execute();
  await db.schema.createIndex('conversations_user_a_idx').on('conversations').columns(['user_a', 'show_id']).execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const i of ['conversations_user_a_idx', 'conversations_user_b_idx', 'blocks_blocked_idx', 'show_checkins_show_access_idx', 'registration_cards_card_idx']) await sql`drop index if exists ${sql.ref(i)}`.execute(db);
  for (const t of ['abuse_blocks', 'abuse_flags', 'canaries']) await db.schema.dropTable(t).execute();
}
