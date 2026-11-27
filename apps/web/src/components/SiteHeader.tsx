import Link from 'next/link';
import type { ThemePreference } from '@plaaka/types';
import { Logo } from './Logo';
import { AuthNav } from './AuthNav';
import { ThemeSwitcher } from './ThemeSwitcher';

export function SiteHeader({ theme }: { theme: ThemePreference }) {
  return (
    <header className="site-header">
      <Link href="/" className="brand-link" aria-label="Plaaka home">
        <Logo height={28} label={null} />
      </Link>
      <div className="header-right">
        <ThemeSwitcher initial={theme} />
        <AuthNav />
      </div>
    </header>
  );
}
