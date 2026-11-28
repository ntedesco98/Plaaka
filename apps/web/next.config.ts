import type { NextConfig } from 'next';
import { staticSecurityHeaders } from './src/lib/security-headers';

const config: NextConfig = {
  poweredByHeader: false,
  reactStrictMode: true,
  productionBrowserSourceMaps: false,
  async headers() {
    return [{ source: '/:path*', headers: staticSecurityHeaders }];
  },
  /**
   * Same-origin API proxy: /api/* → API_ORIGIN (server-side setting, e.g. https://plaaka-api.onrender.com).
   * The browser only ever talks to this site, so sign-in cookies are first-party everywhere.
   */
  async rewrites() {
    const origin = process.env.API_ORIGIN?.replace(/\/+$/, '');
    if (!origin) {
      if (process.env.VERCEL_ENV === 'production' && !process.env.NEXT_PUBLIC_API_URL) {
        console.warn('\n⚠ API_ORIGIN is not set: sign-up, sign-in and shows will not work until it points at the Plaaka API.\n');
      }
      return [];
    }
    return [{ source: '/api/:path*', destination: `${origin}/:path*` }];
  },
};

export default config;
