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
  const shows = (
    <Link href="/shows" aria-current={pathname.startsWith('/shows') ? 'page' : undefined}>
      Shows
    </Link>
  );
  if (username === undefined) {
    // Same footprint as the signed-out links while the session loads, so the header doesn't jump
    // (layout shift). Inert and hidden from assistive tech until the real links render.
    return (
      <nav aria-label="Account" className="auth-nav">
        {shows}
        <span inert aria-hidden="true" className="auth-nav-placeholder">
          <span>Sign in</span>
          <span className="button primary small">Create account</span>
        </span>
      </nav>
    );
  }
  return (
    <nav aria-label="Account" className="auth-nav">
      {shows}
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
