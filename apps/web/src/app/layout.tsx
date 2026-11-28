import type { Metadata, Viewport } from 'next';
import Link from 'next/link';
import { cookies, headers } from 'next/headers';
import { buildCssVariables } from '@plaaka/tokens';
import { SiteHeader } from '@/components/SiteHeader';
import { isThemePreference, THEME_COOKIE } from '@/lib/theme';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Plaaka', template: '%s · Plaaka' },
  description: 'See the cards every attendee brought to the show — only at the show, only while it’s on.',
  icons: { icon: '/icon.svg', apple: '/apple-touch-icon.png' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  // Never block pinch-zoom (WCAG 1.4.4).
  themeColor: [
    { media: '(prefers-color-scheme: light)', color: '#F6F3EC' },
    { media: '(prefers-color-scheme: dark)', color: '#1A1917' },
  ],
};

const tokenCss = buildCssVariables();

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const nonce = (await headers()).get('x-nonce') ?? undefined;
  const stored = (await cookies()).get(THEME_COOKIE)?.value;
  const theme = isThemePreference(stored) ? stored : 'system';
  return (
    <html lang="en" data-theme={theme === 'system' ? undefined : theme}>
      <head>
        <style nonce={nonce} dangerouslySetInnerHTML={{ __html: tokenCss }} />
      </head>
      <body>
        <a className="skip-link" href="#main">
          Skip to main content
        </a>
        <SiteHeader theme={theme} />
        <main id="main" tabIndex={-1}>
          {children}
        </main>
        <footer className="site-footer">
          {/* Same place on every page (WCAG 2.2 SC 3.2.6 Consistent Help). */}
          <nav aria-label="Help and legal">
            <a href="mailto:support@plaaka.com">Help &amp; contact</a>
            <Link href="/privacy">Privacy Policy</Link>
            <Link href="/terms">Terms of Service</Link>
          </nav>
          <p>© Plaaka · USA &amp; Canada</p>
        </footer>
        <div id="sr-announcer" className="visually-hidden" aria-live="polite" aria-atomic="true" />
      </body>
    </html>
  );
}
