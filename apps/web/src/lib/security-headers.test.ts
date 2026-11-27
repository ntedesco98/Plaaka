import { describe, expect, it } from 'vitest';
import { buildCsp, httpsRedirectTarget, staticSecurityHeaders } from './security-headers';

describe('web security headers', () => {
  it('redirects http to https and strips the port', () => {
    expect(httpsRedirectTarget(new URL('http://plaaka.com:80/shows?w=1'), null, 'plaaka.com:80')).toBe('https://plaaka.com/shows?w=1');
  });
  it('never redirects to an attacker-controlled host', () => {
    expect(httpsRedirectTarget(new URL('http://plaaka.com/x'), null, 'evil.com/@x')).toBe('https://plaaka.com/x');
  });
  it('trusts the load balancer forwarded proto', () => {
    expect(httpsRedirectTarget(new URL('http://plaaka.com/'), 'https', 'plaaka.com')).toBeNull();
    expect(httpsRedirectTarget(new URL('http://plaaka.com/'), 'http, https', 'plaaka.com')).toBe('https://plaaka.com/');
  });
  it('sends HSTS with preload', () => {
    const hsts = staticSecurityHeaders.find((h) => h.key === 'Strict-Transport-Security')?.value;
    expect(hsts).toMatch(/max-age=\d{8,}; includeSubDomains; preload/);
  });
  it('CSP is nonce-based, blocks framing and forbids eval in production', () => {
    const csp = buildCsp('abc', { dev: false, apiOrigin: 'https://api.plaaka.com' });
    expect(csp).toContain("script-src 'self' 'nonce-abc' 'strict-dynamic'");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).toContain('upgrade-insecure-requests');
    expect(csp).not.toContain('unsafe-eval');
    expect(csp).not.toContain('unsafe-inline');
  });
});
