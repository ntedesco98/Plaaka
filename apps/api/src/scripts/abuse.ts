/**
 * Review automated anti-scraper flags and lift blocks (build prompt §15; docs/moderation.md).
 *
 *   pnpm --filter @plaaka/api abuse                          # recent flags and active blocks
 *   pnpm --filter @plaaka/api abuse -- --unblock ip:203.0.113.9
 *   pnpm --filter @plaaka/api abuse -- --unblock device:<id>
 *   pnpm --filter @plaaka/api abuse -- --unblock user:<uuid>   # lifts a throttle (bans: use user:ban --unban)
 */
import { parseArgs } from 'node:util';
import { loadEnv } from '../config.js';
import { createDb } from '../db/index.js';

const { values } = parseArgs({ args: process.argv.slice(2).filter((a) => a !== '--'), options: { unblock: { type: 'string' }, days: { type: 'string', default: '7' } } });
const env = loadEnv();
if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const db = createDb(env.DATABASE_URL);

if (values.unblock) {
  const [type, ...rest] = values.unblock.split(':');
  const subject = rest.join(':');
  if (!['ip', 'device', 'user'].includes(type ?? '') || !subject) {
    console.error('Usage: --unblock ip:<addr> | device:<id> | user:<uuid>');
    process.exit(1);
  }
  const r = await db.deleteFrom('abuse_blocks').where('subject_type', '=', type as 'ip').where('subject', '=', subject).executeTakeFirst();
  console.log(Number(r.numDeletedRows) ? `Unblocked ${type} ${subject} (takes effect within 15 seconds)` : `No block for ${type} ${subject}`);
} else {
  const since = new Date(Date.now() - Number(values.days) * 86_400_000);
  const blocks = await db.selectFrom('abuse_blocks').selectAll().where('until', '>', new Date()).orderBy('created_at', 'desc').execute();
  console.log(`Active blocks (${blocks.length}):`);
  for (const b of blocks) console.log(`  ${b.subject_type}:${b.subject}  ${b.reason}  until ${b.until.toISOString()}`);
  const flags = await db.selectFrom('abuse_flags').selectAll().where('created_at', '>', since).orderBy('created_at', 'desc').limit(200).execute();
  console.log(`\nFlags in the last ${values.days} days (${flags.length}):`);
  for (const f of flags) console.log(`  ${f.created_at.toISOString().slice(0, 19)}  ${f.subject_type}:${f.subject}  ${f.reason}  ${f.path ?? ''}`);
}
await db.destroy();
