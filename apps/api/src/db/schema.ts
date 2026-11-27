import type { ColumnType, Generated } from 'kysely';

type Timestamp = ColumnType<Date, Date | string | undefined, Date | string>;
type NullableTimestamp = ColumnType<Date | null, Date | string | null | undefined, Date | string | null>;

export interface UsersTable {
  id: string;
  email: string;
  username: string;
  password_hash: string;
  email_verified_at: NullableTimestamp;
  /** When the user confirmed they are 18+. Date of birth is never stored (build prompt §3). */
  age_confirmed_at: Timestamp;
  terms_accepted_at: Timestamp;
  terms_version: string;
  location_label: string | null;
  location_postal_code: string | null;
  location_country: 'US' | 'CA' | null;
  /** Coarse (≈1 km) point, stored as PostGIS geography. Read via ST_Y/ST_X. */
  location_point: ColumnType<string | null, string | null | undefined, string | null>;
  theme_preference: Generated<'system' | 'light' | 'dark'>;
  banned_at: NullableTimestamp;
  ban_reason: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface OneTimeTokensTable {
  id: string;
  user_id: string;
  purpose: 'verify_email' | 'reset_password';
  token_hash: Buffer;
  expires_at: Timestamp;
  used_at: NullableTimestamp;
  created_at: Generated<Date>;
}

export interface RefreshTokensTable {
  id: string;
  user_id: string;
  family_id: string;
  token_hash: Buffer;
  client: 'web' | 'mobile';
  expires_at: Timestamp;
  revoked_at: NullableTimestamp;
  replaced_by: string | null;
  created_at: Generated<Date>;
}

export interface AuditLogTable {
  id: string;
  event: string;
  /** Deliberately no foreign key: audit rows outlive deleted accounts but hold no personal data. */
  user_id: string | null;
  ip: string | null;
  meta: ColumnType<Record<string, unknown>, string, string>;
  created_at: Generated<Date>;
}

export interface Database {
  users: UsersTable;
  one_time_tokens: OneTimeTokensTable;
  refresh_tokens: RefreshTokensTable;
  audit_log: AuditLogTable;
}
