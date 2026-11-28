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
  stripe_customer_id: ColumnType<string | null, string | null | undefined, string | null>;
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

export interface CatalogCardsTable {
  id: string;
  identity_key: string;
  source: string;
  source_id: string;
  category: 'sports' | 'non_sports' | 'tcg';
  sport_or_game: string;
  year: number | null;
  manufacturer: string;
  set_name: string;
  subset: string | null;
  card_number: string;
  parallel: string;
  name: string;
  team: string | null;
  print_run: number | null;
  autograph: boolean;
  relic: boolean;
  rookie: boolean;
  image_url: string | null;
  verified: boolean;
  created_at: Generated<Date>;
}

export interface CardsTable {
  id: string;
  user_id: string;
  catalog_card_id: string | null;
  status: 'processing' | 'needs_review' | 'identified' | 'failed';
  front_key: string;
  back_key: string;
  front_thumb_key: string;
  back_thumb_key: string;
  details: ColumnType<Record<string, unknown>, string | undefined, string>;
  classification: ColumnType<Record<string, unknown> | null, string | null | undefined, string | null>;
  match_confidence: number | null;
  missing_fields: ColumnType<string[], string[] | undefined, string[]>;
  graded: Generated<boolean>;
  grading_company: string | null;
  grade: string | null;
  cert_number: string | null;
  condition_note: string | null;
  asking_price_minor: number | null;
  asking_currency: 'USD' | 'CAD' | null;
  for_trade: Generated<boolean>;
  description: Generated<string>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

type Json<T = Record<string, unknown>> = ColumnType<T, string | undefined, string>;
type Geo = ColumnType<string, string, string>;

export interface ShowsTable {
  id: string;
  name: string;
  status: Generated<'scheduled' | 'postponed' | 'cancelled'>;
  country: 'US' | 'CA';
  timezone: string;
  venue_name: string;
  address_line: string | null;
  city: string;
  region: string;
  postal_code: string | null;
  venue_point: Geo;
  footprint: ColumnType<string | null, string | null | undefined, string | null>;
  zone: Geo;
  zone_source: 'footprint' | 'circle';
  website: string | null;
  logo_key: string | null;
  logo_placeholder: Generated<boolean>;
  is_major: Generated<boolean>;
  vendor_count: number | null;
  first_day: ColumnType<string, string, string>;
  last_day: ColumnType<string, string, string>;
  field_sources: Json<Record<string, string>>;
  hidden: Generated<boolean>;
  is_canary: Generated<boolean>;
  ended_at: ColumnType<Date | null, Date | null | undefined, Date | null>;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface ShowDaysTable {
  show_id: string;
  day: ColumnType<string, string, string>;
  opens_at: string | null;
  closes_at: string | null;
}

export interface ShowSourcesTable {
  id: string;
  show_id: string;
  source: string;
  source_key: string;
  raw: Json;
  first_seen: Generated<Date>;
  last_seen: ColumnType<Date, Date | undefined, Date>;
}

export interface ShowRegistrationsTable {
  id: string;
  user_id: string;
  show_id: string;
  is_vendor: Generated<boolean>;
  table_number: string | null;
  prepay_payment_method: string | null;
  prepay_consent_at: Date | null;
  prepay_consent_version: string | null;
  created_at: Generated<Date>;
  updated_at: Generated<Date>;
}

export interface RegistrationCardsTable {
  registration_id: string;
  card_id: string;
}

export interface ShowPassesTable {
  id: string;
  user_id: string | null;
  show_id: string;
  source: 'stripe' | 'apple' | 'google';
  status: 'pending' | 'paid' | 'failed' | 'refunded';
  amount_minor: number;
  currency: 'USD' | 'CAD';
  provider_ref: string | null;
  failure_code: string | null;
  created_at: Generated<Date>;
  paid_at: Date | null;
}

export interface ShowCheckinsTable {
  id: string;
  user_id: string;
  show_id: string;
  show_day: ColumnType<string, string, string>;
  verified_at: Date;
  access_until: Date;
  last_in_zone_at: Date;
  in_zone: Generated<boolean>;
  platform: string;
}

export interface EntryTokensTable {
  token_hash: Buffer;
  user_id: string;
  show_id: string;
  expires_at: Date;
  used_at: Date | null;
}

export interface NotificationsTable {
  id: string;
  user_id: string;
  show_id: string | null;
  kind: string;
  message: string;
  read_at: Date | null;
  created_at: Generated<Date>;
}

export interface ShowCorrectionRequestsTable {
  id: string;
  show_id: string;
  user_id: string | null;
  kind: 'correction' | 'removal';
  message: string;
  contact_email: string | null;
  status: Generated<string>;
  created_at: Generated<Date>;
}

export interface ImportRunsTable {
  id: string;
  started_at: Generated<Date>;
  finished_at: Date | null;
  stats: Json;
  error: string | null;
}

export interface PostalCentroidsTable {
  country: string;
  code: string;
  place: string | null;
  region: string | null;
  point: Geo;
}

export interface WebHandoffsTable {
  code_hash: Buffer;
  user_id: string;
  next_path: string;
  created_at: Generated<Date>;
  expires_at: Date;
  used_at: Date | null;
}

export interface UserKeysTable {
  id: string;
  user_id: string;
  public_key: Buffer;
  created_at: Generated<Date>;
  revoked_at: Date | null;
}
export interface BlocksTable {
  blocker_id: string;
  blocked_id: string;
  created_at: Generated<Date>;
}
export interface ConversationsTable {
  id: string;
  show_id: string;
  user_a: string;
  user_b: string;
  created_at: Generated<Date>;
  last_message_at: Date | null;
}
export interface MessagesTable {
  id: string;
  conversation_id: string;
  sender_id: string;
  sender_key_id: string;
  recipient_key_id: string;
  ciphertext: Buffer;
  nonce: Buffer;
  created_at: Generated<Date>;
}
export interface ReportsTable {
  id: string;
  reporter_id: string | null;
  target_user_id: string | null;
  show_id: string | null;
  kind: 'message' | 'listing' | 'user';
  card_id: string | null;
  reason: string;
  details: string | null;
  submitted_messages: ColumnType<Array<Record<string, unknown>>, string | undefined, string>;
  status: Generated<'open' | 'reviewed'>;
  resolution: string | null;
  created_at: Generated<Date>;
  reviewed_at: Date | null;
}

export interface CanariesTable {
  id: string;
  kind: 'show' | 'user' | 'card';
  label: string;
  created_at: Generated<Date>;
}
export interface AbuseFlagsTable {
  id: string;
  subject_type: 'ip' | 'user' | 'device';
  subject: string;
  reason: string;
  path: string | null;
  meta: ColumnType<Record<string, unknown>, string | undefined, string>;
  created_at: Generated<Date>;
}
export interface AbuseBlocksTable {
  subject_type: 'ip' | 'device' | 'user';
  subject: string;
  reason: string;
  until: Date;
  created_at: Generated<Date>;
}

export interface DeviceKeysTable {
  key_id: string;
  user_id: string;
  platform: 'ios';
  public_key: Buffer;
  sign_count: ColumnType<string, number | undefined, number>;
  receipt: Buffer | null;
  created_at: Generated<Date>;
  last_used_at: Date | null;
}
export interface AttestChallengesTable {
  challenge_hash: Buffer;
  user_id: string;
  expires_at: Date;
  used_at: Date | null;
}

export interface Database {
  device_keys: DeviceKeysTable;
  attest_challenges: AttestChallengesTable;
  canaries: CanariesTable;
  abuse_flags: AbuseFlagsTable;
  abuse_blocks: AbuseBlocksTable;
  web_handoffs: WebHandoffsTable;
  user_keys: UserKeysTable;
  blocks: BlocksTable;
  conversations: ConversationsTable;
  messages: MessagesTable;
  reports: ReportsTable;
  shows: ShowsTable;
  show_days: ShowDaysTable;
  show_sources: ShowSourcesTable;
  show_registrations: ShowRegistrationsTable;
  registration_cards: RegistrationCardsTable;
  show_passes: ShowPassesTable;
  show_checkins: ShowCheckinsTable;
  entry_tokens: EntryTokensTable;
  notifications: NotificationsTable;
  show_correction_requests: ShowCorrectionRequestsTable;
  import_runs: ImportRunsTable;
  postal_centroids: PostalCentroidsTable;
  catalog_cards: CatalogCardsTable;
  cards: CardsTable;
  users: UsersTable;
  one_time_tokens: OneTimeTokensTable;
  refresh_tokens: RefreshTokensTable;
  audit_log: AuditLogTable;
}
