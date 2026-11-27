/**
 * Security headers for the web app (build prompt §14). Pure functions so they are unit-testable
 * and shared between next.config.ts (static assets) and src/proxy.ts (pages, per-request nonce).
 */
export const HSTS = 'max-age=63072000; includeSubDomains; preload';

export const staticSecurityHeaders: Array<{ key: string; value: string }> = [
  { key: 'Strict-Transport-Security', value: HSTS },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
  { key: 'Cross-Origin-Resource-Policy', value: 'same-site' },
  // Location and camera are mobile-app only; the web never asks for them.
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), payment=(self "https://js.stripe.com")' },
];

export function buildCsp(nonce: string, opts: { dev: boolean; apiOrigin: string }): string {
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    'script-src': ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", ...(opts.dev ? ["'unsafe-eval'"] : [])],
    'style-src': ["'self'", `'nonce-${nonce}'`],
    'img-src': ["'self'", 'blob:', 'data:'],
    'font-src': ["'self'"],
    'connect-src': ["'self'", opts.apiOrigin],
    'frame-src': ['https://js.stripe.com'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
    'upgrade-insecure-requests': [],
  };
  return Object.entries(directives)
    .map(([k, v]) => (v.length ? `${k} ${v.join(' ')}` : k))
    .join('; ');
}

/**
 * Returns the HTTPS URL to redirect to, or null if the request is already secure.
 * Uses the client's Host header (validated, so it can't become an open redirect).
 */
export function httpsRedirectTarget(url: URL, forwardedProto: string | null, hostHeader: string | null): string | null {
  const proto = (forwardedProto?.split(',')[0]?.trim() ?? url.protocol.replace(':', '')).toLowerCase();
  if (proto === 'https') return null;
  const host = hostHeader && /^[a-z0-9.-]+(:\d+)?$/i.test(hostHeader) ? hostHeader.replace(/:\d+$/, '') : url.hostname;
  return `https://${host}${url.pathname}${url.search}`;
}
