'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { api } from '@/lib/api';

export function AuthNav() {
  const pathname = usePathname();
  const [username, setUsername] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    api
      .me()
      .then((m) => setUsername(m.username))
      .catch(() => setUsername(null));
  }, [pathname]);
  if (username === undefined) return <nav aria-label="Account" className="auth-nav" />;
  return (
    <nav aria-label="Account" className="auth-nav">
      {username ? (
        <>
        <Link href="/cards" aria-current={pathname.startsWith('/cards') ? 'page' : undefined}>
          My cards
        </Link>
        <Link href="/settings" aria-current={pathname === '/settings' ? 'page' : undefined}>
          Settings<span className="visually-hidden"> for {username}</span>
        </Link>
        </>
      ) : (
        <>
          <Link href="/login" aria-current={pathname === '/login' ? 'page' : undefined}>Sign in</Link>
          <Link href="/signup" className="button primary small" aria-current={pathname === '/signup' ? 'page' : undefined}>
            Create account
          </Link>
        </>
      )}
    </nav>
  );
}
