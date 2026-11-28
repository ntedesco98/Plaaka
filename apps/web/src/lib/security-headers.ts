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
  // Camera and mic are mobile-only. Web geolocation is used only for the optional
  // "Use my current location" convenience at sign-up, never for check-in.
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(self), payment=(self "https://js.stripe.com")' },
];

export function buildCsp(nonce: string, opts: { dev: boolean; apiOrigin: string | null; upgradeInsecure?: boolean }): string {
  const api = opts.apiOrigin ? [opts.apiOrigin] : [];
  const directives: Record<string, string[]> = {
    'default-src': ["'self'"],
    // Stripe.js is injected by our nonce'd bundle, so 'strict-dynamic' trusts it; the host is listed for older browsers.
    'script-src': ["'self'", `'nonce-${nonce}'`, "'strict-dynamic'", 'https://js.stripe.com', ...(opts.dev ? ["'unsafe-eval'"] : [])],
    'style-src': ["'self'", `'nonce-${nonce}'`],
    // Card photos are served (owner-only, cookie-authenticated) by the API.
    'img-src': ["'self'", 'blob:', 'data:', ...api],
    'font-src': ["'self'"],
    'connect-src': ["'self'", ...api, 'https://api.stripe.com'],
    // Stripe (Phase 4) and the click-to-load OpenStreetMap venue map.
    'frame-src': ['https://js.stripe.com', 'https://www.openstreetmap.org'],
    'object-src': ["'none'"],
    'base-uri': ["'self'"],
    'form-action': ["'self'"],
    'frame-ancestors': ["'none'"],
  };
  // Always on in production; only off for local http development against a local API.
  if (opts.upgradeInsecure ?? true) directives['upgrade-insecure-requests'] = [];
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
