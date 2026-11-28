/**
 * Review reports (there's no admin dashboard in this version; build prompt §11).
 *
 *   pnpm --filter @plaaka/api reports:review                      # list open reports
 *   pnpm --filter @plaaka/api reports:review -- --id <report-id>  # full report, with submitted messages
 *   pnpm --filter @plaaka/api reports:review -- --resolve <report-id> --note "Banned for fraud"
 *
 * To ban the reported user: pnpm --filter @plaaka/api user:ban -- --username <name> --reason "<why>"
 * Submitted message text comes from the reporter's device; the server can't verify it (E2E encryption).
 */
import { parseArgs } from 'node:util';
import { loadEnv } from '../config.js';
import { createDb } from '../db/index.js';
import { audit } from '../lib/audit.js';

const { values } = parseArgs({
  // `pnpm run x -- --flag` passes a literal "--" through; drop it so flags still parse.
  args: process.argv.slice(2).filter((a) => a !== '--'), options: { id: { type: 'string' }, resolve: { type: 'string' }, note: { type: 'string' }, all: { type: 'boolean', default: false } } });
const env = loadEnv();
if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const db = createDb(env.DATABASE_URL);

const base = db
  .selectFrom('reports')
  .leftJoin('users as reporter', 'reporter.id', 'reports.reporter_id')
  .leftJoin('users as target', 'target.id', 'reports.target_user_id')
  .leftJoin('shows', 'shows.id', 'reports.show_id')
  .select(['reports.id', 'reports.kind', 'reports.reason', 'reports.details', 'reports.status', 'reports.created_at', 'reports.card_id', 'reports.submitted_messages', 'reports.resolution', 'reporter.username as reporter', 'target.username as target', 'target.banned_at', 'shows.name as show']);

if (values.resolve) {
  if (!values.note) {
    console.error('Usage: --resolve <id> --note "<what you did>"');
    process.exit(1);
  }
  const r = await db.updateTable('reports').set({ status: 'reviewed', reviewed_at: new Date(), resolution: values.note }).where('id', '=', values.resolve).returning('id').executeTakeFirst();
  if (!r) {
    console.error(`No report ${values.resolve}`);
    process.exit(1);
  }
  await audit(db, 'report_reviewed', { userId: null, meta: { reportId: r.id, by: 'cli', note: values.note } });
  console.log(`Marked ${r.id} as reviewed`);
} else if (values.id) {
  const r = await base.where('reports.id', '=', values.id).executeTakeFirst();
  if (!r) {
    console.error(`No report ${values.id}`);
    process.exit(1);
  }
  console.log(`Report ${r.id} [${r.status}] ${r.created_at.toISOString()}`);
  console.log(`  ${r.kind} · ${r.reason} · show: ${r.show ?? '-'} · card: ${r.card_id ?? '-'}`);
  console.log(`  reporter: ${r.reporter ?? '(deleted)'}  reported: ${r.target ?? '(deleted)'}${r.banned_at ? ' (banned)' : ''}`);
  console.log(`  details: ${r.details ?? '-'}`);
  for (const m of r.submitted_messages as Array<{ sentAt: string; senderId: string; text: string }>) console.log(`  [${m.sentAt}] ${m.senderId}: ${m.text}`);
  if (r.resolution) console.log(`  resolution: ${r.resolution}`);
} else {
  let q = base.orderBy('reports.created_at');
  if (!values.all) q = q.where('reports.status', '=', 'open');
  const rows = await q.execute();
  if (!rows.length) console.log('No open reports.');
  for (const r of rows) console.log(`${r.id}  ${r.created_at.toISOString().slice(0, 16)}  ${r.kind.padEnd(7)} ${r.reason.padEnd(14)} ${r.reporter ?? '-'} → ${r.target ?? '-'}  (${(r.submitted_messages as unknown[]).length} msgs)`);
}
await db.destroy();
