import { describe, expect, it, vi } from 'vitest';
import { ApiError, createApiClient } from './index.js';

describe('api client', () => {
  it('refuses plain http to non-local hosts', () => {
    expect(() => createApiClient({ baseUrl: 'http://api.plaaka.com' })).toThrow(/HTTPS/);
    expect(() => createApiClient({ baseUrl: 'http://localhost:4000' })).toThrow(/HTTPS/);
    expect(() => createApiClient({ baseUrl: 'http://localhost:4000', allowInsecureLocalhost: true })).not.toThrow();
  });
  it('parses health and surfaces typed errors', async () => {
    const f = vi
      .fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({ status: 'ok', version: '0.0.0' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: { code: 'rate_limited', message: 'Slow down' } }), { status: 429 }));
    const c = createApiClient({ baseUrl: 'https://api.plaaka.test', fetch: f });
    await expect(c.health()).resolves.toEqual({ status: 'ok', version: '0.0.0' });
    await expect(c.health()).rejects.toMatchObject(new ApiError(429, 'rate_limited', 'Slow down'));
  });
});
