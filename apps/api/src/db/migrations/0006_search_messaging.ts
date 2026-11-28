import { sql, type Kysely } from 'kysely';

/** Phase 5: in-show search indexes, E2E chat (ciphertext only), blocks and reports. */
export async function up(db: Kysely<unknown>): Promise<void> {
  // Trigram indexes for name search (Postgres search sits behind ShowSearchIndex; ADR 0007).
  await sql`create index if not exists catalog_cards_name_trgm on catalog_cards using gin (name gin_trgm_ops)`.execute(db);
  await sql`create index if not exists cards_description_trgm on cards using gin (description gin_trgm_ops)`.execute(db);

  /** The latest presence verdict (no coordinates): a fix outside the zone pauses messaging at once. */
  await db.schema.alterTable('show_checkins').addColumn('in_zone', 'boolean', (c) => c.notNull().defaultTo(true)).execute();

  /** Device public keys (X25519). Secret keys never leave the device. One active key per user. */
  await db.schema
    .createTable('user_keys')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    .addColumn('user_id', 'uuid', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('public_key', 'bytea', (c) => c.notNull().check(sql`octet_length(public_key) = 32`))
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('revoked_at', 'timestamptz')
    .execute();
  await sql`create unique index user_keys_active_uq on user_keys (user_id) where revoked_at is null`.execute(db);

  await db.schema
    .createTable('blocks')
    .addColumn('blocker_id', 'uuid', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('blocked_id', 'uuid', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addPrimaryKeyConstraint('blocks_pk', ['blocker_id', 'blocked_id'])
    .addCheckConstraint('blocks_not_self', sql`blocker_id <> blocked_id`)
    .execute();

  /** 1:1 chats belong to one show and are deleted when it ends (build prompt §11). */
  await db.schema
    .createTable('conversations')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    .addColumn('show_id', 'uuid', (c) => c.notNull().references('shows.id').onDelete('cascade'))
    .addColumn('user_a', 'uuid', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('user_b', 'uuid', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('last_message_at', 'timestamptz')
    .addUniqueConstraint('conversations_pair_uq', ['show_id', 'user_a', 'user_b'])
    .addCheckConstraint('conversations_ordered', sql`user_a < user_b`)
    .execute();

  /** Only ciphertext, nonce and key ids. No plaintext, no message type. */
  await db.schema
    .createTable('messages')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    .addColumn('conversation_id', 'uuid', (c) => c.notNull().references('conversations.id').onDelete('cascade'))
    .addColumn('sender_id', 'uuid', (c) => c.notNull().references('users.id').onDelete('cascade'))
    .addColumn('sender_key_id', 'uuid', (c) => c.notNull())
    .addColumn('recipient_key_id', 'uuid', (c) => c.notNull())
    .addColumn('ciphertext', 'bytea', (c) => c.notNull())
    .addColumn('nonce', 'bytea', (c) => c.notNull().check(sql`octet_length(nonce) = 24`))
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .execute();
  await db.schema.createIndex('messages_conversation_idx').on('messages').columns(['conversation_id', 'id']).execute();

  /** Reports go to the support inbox; reviewed with scripts (no admin dashboard in this version). */
  await db.schema
    .createTable('reports')
    .addColumn('id', 'uuid', (c) => c.primaryKey())
    .addColumn('reporter_id', 'uuid', (c) => c.references('users.id').onDelete('set null'))
    .addColumn('target_user_id', 'uuid', (c) => c.references('users.id').onDelete('set null'))
    .addColumn('show_id', 'uuid', (c) => c.references('shows.id').onDelete('set null'))
    .addColumn('kind', 'text', (c) => c.notNull().check(sql`kind in ('message','listing','user')`))
    .addColumn('card_id', 'uuid')
    .addColumn('reason', 'text', (c) => c.notNull())
    .addColumn('details', 'text')
    /** Decrypted messages the reporter chose to submit (the server can't read chats otherwise). */
    .addColumn('submitted_messages', 'jsonb', (c) => c.notNull().defaultTo(sql`'[]'::jsonb`))
    .addColumn('status', 'text', (c) => c.notNull().defaultTo('open').check(sql`status in ('open','reviewed')`))
    .addColumn('resolution', 'text')
    .addColumn('created_at', 'timestamptz', (c) => c.notNull().defaultTo(sql`now()`))
    .addColumn('reviewed_at', 'timestamptz')
    .execute();
}

export async function down(db: Kysely<unknown>): Promise<void> {
  for (const t of ['reports', 'messages', 'conversations', 'blocks', 'user_keys']) await db.schema.dropTable(t).execute();
  await db.schema.alterTable('show_checkins').dropColumn('in_zone').execute();
  await sql`drop index if exists cards_description_trgm`.execute(db);
  await sql`drop index if exists catalog_cards_name_trgm`.execute(db);
}
