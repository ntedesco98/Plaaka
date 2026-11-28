/**
 * Ban or unban a user (there's no admin dashboard in this version; build prompt §11).
 *
 *   pnpm --filter @plaaka/api user:ban -- --username someone --reason "Spoofed location"
 *   pnpm --filter @plaaka/api user:ban -- --username someone --unban
 *
 * A ban signs the user out everywhere immediately and blocks login. It's recorded in the audit log.
 */
import { parseArgs } from 'node:util';
import { loadEnv } from '../config.js';
import { createDb } from '../db/index.js';
import { audit } from '../lib/audit.js';
import { SessionService } from '../modules/auth/sessions.js';
import { TokenService } from '../modules/auth/tokens.js';

const { values } = parseArgs({
  // `pnpm run x -- --flag` passes a literal "--" through; drop it so flags still parse.
  args: process.argv.slice(2).filter((a) => a !== '--'),
  options: { username: { type: 'string' }, reason: { type: 'string' }, unban: { type: 'boolean', default: false } },
});
if (!values.username || (!values.unban && !values.reason)) {
  console.error('Usage: --username <name> (--reason "<why>" | --unban)');
  process.exit(1);
}
const env = loadEnv();
if (!env.DATABASE_URL) throw new Error('DATABASE_URL is required');
const db = createDb(env.DATABASE_URL);
const user = await db.selectFrom('users').select(['id', 'username']).where('username', '=', values.username).executeTakeFirst();
if (!user) {
  console.error(`No user named ${values.username}`);
  process.exit(1);
}
if (values.unban) {
  await db.updateTable('users').set({ banned_at: null, ban_reason: null }).where('id', '=', user.id).execute();
  await audit(db, 'user_unbanned', { userId: user.id, meta: { by: 'cli' } });
  console.log(`Unbanned ${user.username}`);
} else {
  await db.updateTable('users').set({ banned_at: new Date(), ban_reason: values.reason! }).where('id', '=', user.id).execute();
  await new SessionService(db, new TokenService(env.JWT_SIGNING_KEY, env.ACCESS_TOKEN_TTL_SECONDS), env.REFRESH_TOKEN_TTL_DAYS).revokeAllForUser(user.id);
  await audit(db, 'user_banned', { userId: user.id, meta: { by: 'cli', reason: values.reason } });
  console.log(`Banned ${user.username}: ${values.reason}`);
}
await db.destroy();
