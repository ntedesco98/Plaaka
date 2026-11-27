'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';

type State = 'working' | 'ok' | 'error';

export function VerifyEmail() {
  const token = useSearchParams().get('token');
  const [state, setState] = useState<State>(token ? 'working' : 'error');
  const [message, setMessage] = useState(token ? '' : 'This link is missing its code. Open the link from your email again.');
  const started = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    api
      .verifyEmail(token)
      .then(() => setState('ok'))
      .catch((e: Error) => {
        setState('error');
        setMessage(e.message);
      });
  }, [token]);

  useEffect(() => {
    if (state !== 'working') heading.current?.focus();
  }, [state]);

  if (state === 'working') return <p role="status">Confirming your email…</p>;
  if (state === 'ok') {
    return (
      <section className="stack" aria-labelledby="verified-heading">
        <h1 id="verified-heading" ref={heading} tabIndex={-1}>
          Email confirmed
        </h1>
        <p>Your account is ready.</p>
        <p>
          <Link className="button primary" href="/login">
            Sign in
          </Link>
        </p>
      </section>
    );
  }
  return (
    <section className="stack" aria-labelledby="verify-failed-heading">
      <h1 id="verify-failed-heading" ref={heading} tabIndex={-1}>
        We couldn’t confirm your email
      </h1>
      <p role="alert">{message}</p>
      <p>
        <Link href="/login">Sign in</Link> to get a new confirmation link.
      </p>
    </section>
  );
}
