import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createHarness, type Harness } from './test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(() => h.close());

/**
 * Acceptance check (Phase 1): "Account deletion removes all user data."
 * Instead of listing tables by hand, this inspects the live schema so any table
 * added in later phases is covered automatically.
 */
describe('account deletion', () => {
  it('requires the password', async () => {
    const u = await h.signupVerified();
    const s = await h.loginMobile(u.email, u.password);
    const res = await h.req({ method: 'DELETE', url: '/me', headers: { authorization: `Bearer ${s.accessToken}` }, payload: { password: 'not my password' } });
    expect(res.statusCode).toBe(403);
  });

  it('removes every trace of the user and nothing belonging to anyone else', async () => {
    const victim = await h.signupVerified({ location: { label: 'Dallas', postalCode: '75201', coords: { lat: 32.78, lng: -96.8 } } });
    const bystander = await h.signupVerified();
    const vs = await h.loginMobile(victim.email, victim.password);
    const bs = await h.loginMobile(bystander.email, bystander.password);
    await h.req({ method: 'PATCH', url: '/me', headers: { authorization: `Bearer ${vs.accessToken}` }, payload: { theme: 'dark' } });
    await h.req({ method: 'POST', url: '/auth/password-reset/request', payload: { email: victim.email } });
    h.storage.objects.set(`users/${vs.user.id}/cards/a/front.jpg`, Buffer.from('x'));
    h.storage.objects.set(`users/${vs.user.id}/cards/a/back.jpg`, Buffer.from('x'));
    h.storage.objects.set(`users/${bs.user.id}/cards/b/front.jpg`, Buffer.from('x'));

    const res = await h.req({ method: 'DELETE', url: '/me', headers: { authorization: `Bearer ${vs.accessToken}` }, payload: { password: victim.password } });
    expect(res.statusCode).toBe(204);

    // 1. No row in any table references the user, except the audit log (no FK, by design).
    const fks = await sql<{ table_name: string; column_name: string }>`
      select kcu.table_name, kcu.column_name
      from information_schema.referential_constraints rc
      join information_schema.key_column_usage kcu on kcu.constraint_name = rc.constraint_name and kcu.constraint_schema = rc.constraint_schema
      join information_schema.constraint_column_usage ccu on ccu.constraint_name = rc.unique_constraint_name and ccu.constraint_schema = rc.unique_constraint_schema
      where kcu.table_schema = ${h.schema} and ccu.table_name = 'users'`.execute(h.db);
    expect(fks.rows.length).toBeGreaterThan(0);
    for (const fk of fks.rows) {
      const n = await sql<{ n: string }>`select count(*)::text as n from ${sql.table(fk.table_name)} where ${sql.ref(fk.column_name)} = ${vs.user.id}`.execute(h.db);
      expect(n.rows[0]!.n, `${fk.table_name}.${fk.column_name}`).toBe('0');
    }
    expect(await h.db.selectFrom('users').select('id').where('id', '=', vs.user.id).executeTakeFirst()).toBeUndefined();

    // 2. The email and username appear nowhere in the database: every text/json column of every table is scanned.
    const cols = await sql<{ table_name: string; column_name: string }>`
      select table_name, column_name from information_schema.columns
      where table_schema = ${h.schema} and data_type in ('text', 'character varying', 'USER-DEFINED', 'jsonb', 'json', 'character')
        and table_name <> 'kysely_migration' and table_name <> 'kysely_migration_lock'`.execute(h.db);
    for (const c of cols.rows) {
      for (const needle of [victim.email, victim.username]) {
        const hit = await sql<{ n: string }>`select count(*)::text as n from ${sql.table(c.table_name)} where ${sql.ref(c.column_name)}::text ilike ${'%' + needle + '%'}`.execute(h.db);
        expect(hit.rows[0]!.n, `${needle} found in ${c.table_name}.${c.column_name}`).toBe('0');
      }
    }

    // 3. Images are gone from object storage; other users' images are untouched.
    expect([...h.storage.objects.keys()].filter((k) => k.includes(vs.user.id))).toEqual([]);
    expect(h.storage.objects.has(`users/${bs.user.id}/cards/b/front.jpg`)).toBe(true);

    // 4. Sessions are dead immediately; credentials no longer work.
    expect((await h.req({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${vs.accessToken}` } })).statusCode).toBe(401);
    expect((await h.req({ method: 'POST', url: '/auth/refresh', payload: { refreshToken: vs.refreshToken } })).statusCode).toBe(401);
    expect((await h.req({ method: 'POST', url: '/auth/login', payload: { email: victim.email, password: victim.password, client: 'mobile' } })).statusCode).toBe(401);

    // 5. An audit record exists, with no personal data, and a confirmation email was sent.
    const audit = await h.db.selectFrom('audit_log').selectAll().where('user_id', '=', vs.user.id).where('event', '=', 'account_deleted').execute();
    expect(audit).toHaveLength(1);
    expect(h.mailer.lastTo(victim.email)?.subject).toBe('Your Plaaka account has been deleted');

    // 6. The bystander is unaffected.
    expect((await h.req({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${bs.accessToken}` } })).statusCode).toBe(200);
  });

  it('frees the email and username for re-registration', async () => {
    const u = await h.signupVerified();
    const s = await h.loginMobile(u.email, u.password);
    await h.req({ method: 'DELETE', url: '/me', headers: { authorization: `Bearer ${s.accessToken}` }, payload: { password: u.password } });
    await expect(h.signupVerified({ email: u.email, username: u.username })).resolves.toBeTruthy();
  });
});
