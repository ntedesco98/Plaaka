'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { WEB_HANDOFF_PATH } from '@plaaka/validation';
import { api } from '@/lib/api';

/**
 * Landing page for "Buy on plaaka.com" in the app. The one-time code arrives in the URL fragment,
 * which browsers never send to servers; it is removed from the address bar before anything else.
 */
export function HandoffView() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const code = new URLSearchParams(window.location.hash.slice(1)).get('code');
    window.history.replaceState(null, '', window.location.pathname);
    try {
      // Lets checkout offer "Return to the Plaaka app" only to people who came from the app.
      window.sessionStorage.setItem('plaaka.fromApp', '1');
    } catch {
      /* storage blocked: the page still works, without the return button */
    }
    const exchange = code ? api.exchangeWebHandoff(code) : Promise.reject(new Error('This link is incomplete. Go back to the app and tap “Buy on plaaka.com” again.'));
    exchange.then(
      (r) => router.replace(WEB_HANDOFF_PATH.test(r.next) ? r.next : '/passes/checkout'),
      (e: Error) => setError(e.message),
    );
  }, [router]);

  if (error) {
    return (
      <div className="stack">
        <h1>We couldn’t open checkout</h1>
        <p role="alert">{error}</p>
        <p>
          <Link href="/login?next=/passes/checkout">Sign in instead</Link>
        </p>
      </div>
    );
  }
  return (
    <p role="status" aria-live="polite">
      Opening secure checkout…
    </p>
  );
}
