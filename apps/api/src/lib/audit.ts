import type { Db } from '../db/index.js';
import { uuidv7 } from './uuidv7.js';

/** Audit events required by build prompt §14 (payments, check-ins, bans, deletions) plus auth events. */
export type AuditEvent =
  | 'account_created'
  | 'email_verified'
  | 'login_succeeded'
  | 'login_failed'
  | 'refresh_token_reuse'
  | 'password_reset_requested'
  | 'password_reset'
  | 'password_changed'
  | 'account_deleted'
  | 'user_banned'
  | 'user_unbanned'
  | 'checkin'
  | 'checkin_rejected'
  | 'prepay_saved'
  | 'payment_succeeded'
  | 'payment_failed'
  | 'duplicate_purchase_refund_needed'
  | 'web_handoff_issued'
  | 'user_blocked'
  | 'honeypot_hit'
  | 'attestation_failed'
  | 'device_attested'
  | 'report_submitted'
  | 'report_reviewed';

export async function audit(
  db: Db,
  event: AuditEvent,
  opts: { userId?: string | null; ip?: string | null; meta?: Record<string, unknown> } = {},
): Promise<void> {
  await db
    .insertInto('audit_log')
    .values({ id: uuidv7(), event, user_id: opts.userId ?? null, ip: opts.ip ?? null, meta: JSON.stringify(opts.meta ?? {}) })
    .execute();
}
