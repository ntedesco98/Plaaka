import { NextResponse, type NextRequest } from 'next/server';
import { buildCsp, httpsRedirectTarget } from './lib/security-headers';

const isProd = process.env.NODE_ENV === 'production';
const forceHttps = (process.env.FORCE_HTTPS ?? (isProd ? 'true' : 'false')) === 'true';
/** Canonical public origin, e.g. https://plaaka.com. Used for HTTPS redirects so the Host header is never trusted. */
const canonicalHost = process.env.PUBLIC_WEB_ORIGIN ? new URL(process.env.PUBLIC_WEB_ORIGIN).host : null;
// Direct API calls need the API's origin in the CSP; the same-origin proxy (/api) is covered by 'self'.
const apiOrigin = process.env.NEXT_PUBLIC_API_URL && /^https?:\/\//.test(process.env.NEXT_PUBLIC_API_URL) ? new URL(process.env.NEXT_PUBLIC_API_URL).origin : null;

export function proxy(request: NextRequest) {
  if (forceHttps) {
    const target = httpsRedirectTarget(request.nextUrl, request.headers.get('x-forwarded-proto'), canonicalHost ?? request.headers.get('host'));
    if (target) return NextResponse.redirect(target, 308);
  }

  const nonce = btoa(crypto.randomUUID());
  const csp = buildCsp(nonce, { dev: !isProd, apiOrigin, upgradeInsecure: forceHttps });
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('x-nonce', nonce);
  requestHeaders.set('Content-Security-Policy', csp);

  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', csp);
  return response;
}

export const config = {
  matcher: [
    {
      source: '/((?!api/|_next/static|_next/image|favicon.ico|icon|apple-touch-icon).*)',
      missing: [
        { type: 'header', key: 'next-router-prefetch' },
        { type: 'header', key: 'purpose', value: 'prefetch' },
      ],
    },
  ],
};
