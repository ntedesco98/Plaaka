import { randomBytes } from 'node:crypto';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TERMS_VERSION } from '@plaaka/legal';
import { createHarness, WEB_ORIGIN, type Harness } from './test/harness.js';

let h: Harness;
beforeAll(async () => {
  h = await createHarness();
});
afterAll(() => h.close());

const base = () => ({
  email: `new_${randomBytes(6).toString('hex')}@example.com`,
  username: `fan${randomBytes(4).toString('hex')}`,
  password: 'correct horse battery staple',
  dateOfBirth: '1990-05-17',
  acceptTerms: true,
  termsVersion: TERMS_VERSION,
});

describe('sign-up', () => {
  it('creates an unverified account and emails a verification link', async () => {
    const u = base();
    const res = await h.req({ method: 'POST', url: '/auth/signup', payload: u });
    expect(res.statusCode).toBe(202);
    expect(h.mailer.lastTo(u.email)?.subject).toBe('Confirm your Plaaka email');
    const row = await h.db.selectFrom('users').selectAll().where('email', '=', u.email).executeTakeFirstOrThrow();
    expect(row.email_verified_at).toBeNull();
    expect(row.password_hash).toMatch(/^\$argon2id\$/);
    expect(row.terms_version).toBe(TERMS_VERSION);
  });

  it('enforces 18+ and stores nothing for under-age attempts', async () => {
    const u = { ...base(), dateOfBirth: `${new Date().getUTCFullYear() - 17}-01-01` };
    const res = await h.req({ method: 'POST', url: '/auth/signup', payload: u });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('underage');
    expect(await h.db.selectFrom('users').select('id').where('email', '=', u.email).executeTakeFirst()).toBeUndefined();
  });

  it('never stores the date of birth', async () => {
    const cols = await sql<{ column_name: string }>`select column_name from information_schema.columns where table_schema = ${h.schema}`.execute(h.db);
    expect(cols.rows.map((c) => c.column_name).filter((c) => /birth|dob/i.test(c))).toEqual([]);
  });

  it('does not reveal that an email is already registered', async () => {
    const existing = await h.signupVerified();
    const res = await h.req({ method: 'POST', url: '/auth/signup', payload: { ...base(), email: existing.email } });
    expect(res.statusCode).toBe(202);
    expect(res.json()).toEqual({ status: 'verification_sent' });
    expect(h.mailer.lastTo(existing.email)?.subject).toBe('You already have a Plaaka account');
  });

  it('rejects taken usernames case-insensitively', async () => {
    const existing = await h.signupVerified();
    const res = await h.req({ method: 'POST', url: '/auth/signup', payload: { ...base(), username: existing.username.toUpperCase() } });
    expect(res.statusCode).toBe(409);
    expect((await h.req({ method: 'GET', url: `/auth/username-available/${existing.username}` })).json()).toEqual({ available: false });
  });

  it('requires the current Terms version and accepting them', async () => {
    expect((await h.req({ method: 'POST', url: '/auth/signup', payload: { ...base(), termsVersion: 'old' } })).statusCode).toBe(409);
    const r = await h.req({ method: 'POST', url: '/auth/signup', payload: { ...base(), acceptTerms: false } });
    expect(r.statusCode).toBe(400);
    expect(r.json().error.fields.acceptTerms).toBeDefined();
  });

  it('accepts an optional location and stores coordinates coarsely', async () => {
    const u = { ...base(), location: { label: 'Toronto', postalCode: 'm5v3l9', coords: { lat: 43.642566, lng: -79.387057 } } };
    await h.req({ method: 'POST', url: '/auth/signup', payload: u });
    await h.req({ method: 'POST', url: '/auth/verify-email', payload: { token: h.tokenFromEmail(u.email) } });
    const s = await h.loginMobile(u.email, u.password);
    const me = (await h.req({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${s.accessToken}` } })).json();
    expect(me.location).toEqual({ label: 'Toronto', postalCode: 'M5V 3L9', country: 'CA', coords: { lat: 43.64, lng: -79.39 } });
  });
});

describe('email verification and login', () => {
  it('blocks login until the email is verified; links are single-use', async () => {
    const u = base();
    await h.req({ method: 'POST', url: '/auth/signup', payload: u });
    const early = await h.req({ method: 'POST', url: '/auth/login', payload: { email: u.email, password: u.password, client: 'mobile' } });
    expect(early.json().error.code).toBe('email_not_verified');
    const token = h.tokenFromEmail(u.email);
    expect((await h.req({ method: 'POST', url: '/auth/verify-email', payload: { token } })).statusCode).toBe(200);
    expect((await h.req({ method: 'POST', url: '/auth/verify-email', payload: { token } })).statusCode).toBe(400);
    expect((await h.req({ method: 'POST', url: '/auth/login', payload: { email: u.email, password: u.password, client: 'mobile' } })).statusCode).toBe(200);
  });

  it('gives the same error for unknown email and wrong password', async () => {
    const u = await h.signupVerified();
    const a = await h.req({ method: 'POST', url: '/auth/login', payload: { email: u.email, password: 'wrong password here', client: 'mobile' } });
    const b = await h.req({ method: 'POST', url: '/auth/login', payload: { email: 'nobody@example.com', password: 'wrong password here', client: 'mobile' } });
    expect(a.statusCode).toBe(401);
    expect(b.statusCode).toBe(401);
    expect(a.json().error.message).toBe(b.json().error.message);
  });

  it('web login sets Secure, HttpOnly, SameSite=Strict __Host- cookies and requires an allowed Origin', async () => {
    const u = await h.signupVerified();
    const noOrigin = await h.req({ method: 'POST', url: '/auth/login', payload: { email: u.email, password: u.password, client: 'web' } });
    expect(noOrigin.json().error.code).toBe('csrf_rejected');
    const res = await h.req({ method: 'POST', url: '/auth/login', headers: { origin: WEB_ORIGIN }, payload: { email: u.email, password: u.password, client: 'web' } });
    expect(res.statusCode).toBe(200);
    expect(res.json().accessToken).toBeUndefined();
    const cookies = res.cookies;
    for (const name of ['__Host-plaaka_at', '__Host-plaaka_rt']) {
      const c = cookies.find((x) => x.name === name)!;
      expect(c).toMatchObject({ httpOnly: true, secure: true, sameSite: 'Strict', path: '/' });
    }
    const at = cookies.find((c) => c.name === '__Host-plaaka_at')!.value;
    // Cookie-authenticated writes need an allowed Origin (CSRF).
    const patchNoOrigin = await h.req({ method: 'PATCH', url: '/me', cookies: { '__Host-plaaka_at': at }, payload: { theme: 'dark' } });
    expect(patchNoOrigin.statusCode).toBe(403);
    const patch = await h.req({ method: 'PATCH', url: '/me', headers: { origin: WEB_ORIGIN }, cookies: { '__Host-plaaka_at': at }, payload: { theme: 'dark' } });
    expect(patch.json().theme).toBe('dark');
  });

  it('rate-limits repeated logins from one IP', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) {
      codes.push((await h.req({ ip: '203.0.113.9', method: 'POST', url: '/auth/login', payload: { email: 'x@example.com', password: 'nope', client: 'mobile' } })).statusCode);
    }
    expect(codes.slice(0, 10).every((c) => c === 401)).toBe(true);
    expect(codes[10]).toBe(429);
  });
});

describe('sessions', () => {
  it('rotates refresh tokens and revokes the whole family on reuse', async () => {
    const u = await h.signupVerified();
    const s1 = await h.loginMobile(u.email, u.password);
    const r2 = await h.req({ method: 'POST', url: '/auth/refresh', payload: { refreshToken: s1.refreshToken } });
    expect(r2.statusCode).toBe(200);
    const s2 = r2.json();
    expect(s2.refreshToken).not.toBe(s1.refreshToken);
    // Replaying the old token = theft. Both old and new are now dead.
    expect((await h.req({ method: 'POST', url: '/auth/refresh', payload: { refreshToken: s1.refreshToken } })).statusCode).toBe(401);
    expect((await h.req({ method: 'POST', url: '/auth/refresh', payload: { refreshToken: s2.refreshToken } })).statusCode).toBe(401);
    expect((await h.req({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${s2.accessToken}` } })).statusCode).toBe(401);
    const audit = await h.db.selectFrom('audit_log').select('event').where('user_id', '=', s1.user.id).where('event', '=', 'refresh_token_reuse').execute();
    expect(audit).toHaveLength(1);
  });

  it('logout invalidates the access token immediately', async () => {
    const u = await h.signupVerified();
    const s = await h.loginMobile(u.email, u.password);
    const auth = { authorization: `Bearer ${s.accessToken}` };
    expect((await h.req({ method: 'POST', url: '/auth/logout', headers: auth })).statusCode).toBe(204);
    expect((await h.req({ method: 'GET', url: '/me', headers: auth })).statusCode).toBe(401);
  });

  it('rejects forged tokens', async () => {
    const fake = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJ4Iiwic2lkIjoieSJ9.c2lnbmF0dXJl';
    expect((await h.req({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${fake}` } })).statusCode).toBe(401);
  });
});

describe('password reset', () => {
  it('never reveals whether an email exists', async () => {
    const res = await h.req({ method: 'POST', url: '/auth/password-reset/request', payload: { email: 'ghost@example.com' } });
    expect(res.statusCode).toBe(202);
    expect(h.mailer.lastTo('ghost@example.com')).toBeUndefined();
  });

  it('resets the password, signs out everywhere, and the link works once', async () => {
    const u = await h.signupVerified();
    const s = await h.loginMobile(u.email, u.password);
    await h.req({ method: 'POST', url: '/auth/password-reset/request', payload: { email: u.email } });
    const token = h.tokenFromEmail(u.email);
    const newPassword = 'a brand new passphrase';
    expect((await h.req({ method: 'POST', url: '/auth/password-reset/confirm', payload: { token, password: newPassword } })).statusCode).toBe(200);
    expect((await h.req({ method: 'POST', url: '/auth/password-reset/confirm', payload: { token, password: newPassword } })).statusCode).toBe(400);
    expect((await h.req({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${s.accessToken}` } })).statusCode).toBe(401);
    expect((await h.req({ method: 'POST', url: '/auth/login', payload: { email: u.email, password: u.password, client: 'mobile' } })).statusCode).toBe(401);
    expect((await h.req({ method: 'POST', url: '/auth/login', payload: { email: u.email, password: newPassword, client: 'mobile' } })).statusCode).toBe(200);
    expect(h.mailer.lastTo(u.email)?.subject).toBe('Your Plaaka password was changed');
  });
});

describe('settings', () => {
  it('saves theme, username and location per user; location can be removed', async () => {
    const u = await h.signupVerified();
    const s = await h.loginMobile(u.email, u.password);
    const auth = { authorization: `Bearer ${s.accessToken}` };
    const r1 = await h.req({ method: 'PATCH', url: '/me', headers: auth, payload: { theme: 'light', location: { postalCode: '90210' } } });
    expect(r1.json()).toMatchObject({ theme: 'light', location: { postalCode: '90210', country: 'US' } });
    const r2 = await h.req({ method: 'PATCH', url: '/me', headers: auth, payload: { location: null } });
    expect(r2.json().location).toBeNull();
    const r3 = await h.req({ method: 'PATCH', url: '/me', headers: auth, payload: {} });
    expect(r3.statusCode).toBe(400);
  });

  it('banned users are signed out and cannot log in', async () => {
    const u = await h.signupVerified();
    const s = await h.loginMobile(u.email, u.password);
    await h.db.updateTable('users').set({ banned_at: new Date(), ban_reason: 'test' }).where('id', '=', s.user.id).execute();
    expect((await h.req({ method: 'GET', url: '/me', headers: { authorization: `Bearer ${s.accessToken}` } })).statusCode).toBe(403);
    expect((await h.req({ method: 'POST', url: '/auth/login', payload: { email: u.email, password: u.password, client: 'mobile' } })).json().error.code).toBe('banned');
  });
});
