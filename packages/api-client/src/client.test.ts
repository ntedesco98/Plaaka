import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient, type TokenStore } from './index.js';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const me = { id: 'u', email: 'a@b.co', username: 'abc', emailVerified: true, theme: 'system', location: null, createdAt: '2026-01-01T00:00:00Z' };

function memoryStore(initial: { accessToken: string; refreshToken: string } | null = null): TokenStore & { value: typeof initial } {
  const s = {
    value: initial,
    get: async () => s.value,
    set: async (t: typeof initial) => {
      s.value = t;
    },
  };
  return s;
}

describe('api client', () => {
  it('refuses plain http to non-local hosts', () => {
    expect(() => createApiClient({ baseUrl: 'http://api.plaaka.com', auth: { mode: 'cookie' } })).toThrow(/HTTPS/);
    expect(() => createApiClient({ baseUrl: 'http://localhost:4000', auth: { mode: 'cookie' } })).toThrow(/HTTPS/);
    expect(() => createApiClient({ baseUrl: 'http://localhost:4000', allowInsecureLocalhost: true, auth: { mode: 'cookie' } })).not.toThrow();
  });

  it('parses health and surfaces typed errors with field messages', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(json({ status: 'ok', version: '0.0.0' }))
      .mockResolvedValueOnce(json({ error: { code: 'invalid_input', message: 'Check fields', fields: { email: 'Invalid email' } } }, 400));
    const c = createApiClient({ baseUrl: 'https://api.plaaka.test', fetch: f, auth: { mode: 'cookie' } });
    await expect(c.health()).resolves.toEqual({ status: 'ok', version: '0.0.0' });
    const err = await c.signup({} as never).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect((err as ApiError).fields).toEqual({ email: 'Invalid email' });
  });

  it('web mode sends cookies and never handles tokens', async () => {
    const f = vi.fn().mockResolvedValue(json({ user: me, expiresIn: 600 }));
    const c = createApiClient({ baseUrl: 'https://api.plaaka.test', fetch: f, auth: { mode: 'cookie' } });
    await c.login({ email: 'a@b.co', password: 'pw' });
    const [, init] = f.mock.calls[0]!;
    expect(init.credentials).toBe('include');
    expect(JSON.parse(init.body)).toMatchObject({ client: 'web' });
  });

  it('mobile mode stores tokens, sends bearer, and refreshes once on 401', async () => {
    const store = memoryStore();
    const f = vi
      .fn()
      .mockResolvedValueOnce(json({ user: me, expiresIn: 600, accessToken: 'a1', refreshToken: 'r1' }))
      .mockResolvedValueOnce(json({ error: { code: 'invalid_token', message: 'expired' } }, 401))
      .mockResolvedValueOnce(json({ user: me, expiresIn: 600, accessToken: 'a2', refreshToken: 'r2' }))
      .mockResolvedValueOnce(json(me));
    const c = createApiClient({ baseUrl: 'https://api.plaaka.test', fetch: f, auth: { mode: 'bearer', tokenStore: store } });
    await c.login({ email: 'a@b.co', password: 'pw' });
    expect(store.value).toEqual({ accessToken: 'a1', refreshToken: 'r1' });
    await expect(c.me()).resolves.toMatchObject({ id: 'u' });
    expect(f.mock.calls[1]![1].headers.authorization).toBe('Bearer a1');
    expect(JSON.parse(f.mock.calls[2]![1].body)).toEqual({ refreshToken: 'r1' });
    expect(f.mock.calls[3]![1].headers.authorization).toBe('Bearer a2');
    expect(store.value).toEqual({ accessToken: 'a2', refreshToken: 'r2' });
  });

  it('clears tokens and reports expiry when refresh fails', async () => {
    const store = memoryStore({ accessToken: 'a', refreshToken: 'r' });
    const expired = vi.fn();
    const f = vi
      .fn()
      .mockResolvedValueOnce(json({ error: { code: 'invalid_token', message: 'x' } }, 401))
      .mockResolvedValueOnce(json({ error: { code: 'invalid_token', message: 'x' } }, 401))
      .mockResolvedValueOnce(json({ error: { code: 'invalid_token', message: 'x' } }, 401));
    const c = createApiClient({ baseUrl: 'https://api.plaaka.test', fetch: f, auth: { mode: 'bearer', tokenStore: store }, onSessionExpired: expired });
    await expect(c.me()).rejects.toMatchObject({ status: 401 });
    expect(store.value).toBeNull();
    expect(expired).toHaveBeenCalled();
  });

  it('a relative base ("/api", the same-origin web proxy) keeps its prefix for every path', async () => {
    const f = vi.fn().mockResolvedValue(json({ status: 'ok', version: '1' }));
    const c = createApiClient({ baseUrl: '/api', fetch: f, auth: { mode: 'cookie' } });
    await c.health();
    expect(String(f.mock.calls[0]![0])).toMatch(/^https:\/\/[^/]+\/api\/health$/);
    expect(c.imageUrl('/cards/c1/images/front')).toMatch(/\/api\/cards\/c1\/images\/front$/);
  });

  it('says the server is unreachable (not "check your connection") when nothing answers', async () => {
    const down = createApiClient({ baseUrl: 'https://api.plaaka.test', fetch: vi.fn().mockRejectedValue(new TypeError('Failed to fetch')), auth: { mode: 'cookie' } });
    await expect(down.health()).rejects.toMatchObject({ status: 0, code: 'unreachable', message: expect.stringMatching(/can’t reach Plaaka/) });
    const proxy404 = createApiClient({ baseUrl: '/api', fetch: vi.fn().mockResolvedValue(new Response('Not Found', { status: 404 })), auth: { mode: 'cookie' } });
    await expect(proxy404.health()).rejects.toMatchObject({ code: 'unreachable' });
    const bad502 = createApiClient({ baseUrl: '/api', fetch: vi.fn().mockResolvedValue(new Response('<html>Bad gateway</html>', { status: 502 })), auth: { mode: 'cookie' } });
    await expect(bad502.health()).rejects.toBeInstanceOf(ApiError);
  });
});
