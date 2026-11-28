'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ApiError } from '@plaaka/api-client';
import { applyTheme } from '@/lib/theme';
import { ErrorSummary, type FormErrors } from '@/components/forms/ErrorSummary';
import { Field, PasswordField } from '@/components/forms/Field';
import { SubmitButton } from '@/components/forms/SubmitButton';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { fromApi } from '@/lib/form-errors';

export function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [unverified, setUnverified] = useState(false);
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const fields: Record<string, string> = {};
    if (!email) fields.email = 'Enter your email address';
    if (!password) fields.password = 'Enter your password';
    if (Object.keys(fields).length) return setErrors({ fields });
    setPending(true);
    setErrors({});
    setUnverified(false);
    try {
      const me = await api.login({ email, password });
      applyTheme(me.theme);
      announce(`Signed in as ${me.username}`);
      router.push(safeNext(new URLSearchParams(window.location.search).get('next')) ?? '/settings');
    } catch (err) {
      setUnverified(err instanceof ApiError && err.code === 'email_not_verified');
      setErrors(fromApi(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="stack" aria-labelledby="login-heading">
      <h1 id="login-heading">Sign in</h1>
      <ErrorSummary errors={errors} labels={{ email: 'Email', password: 'Password' }} />
      {unverified ? (
        <button type="button" className="button secondary" onClick={async () => {
          await api.resendVerification(email).catch(() => undefined);
          announce('We sent another confirmation email.');
        }}>
          Resend confirmation email
        </button>
      ) : null}
      <Field name="email" label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.fields?.email} />
      <PasswordField name="password" label="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.fields?.password} />
      <SubmitButton pending={pending} pendingText="Signing in…">
        Sign in
      </SubmitButton>
      <p>
        <Link href="/forgot-password">Forgot your password?</Link>
      </p>
      <p>
        New to Plaaka? <Link href="/signup">Create an account</Link>
      </p>
    </form>
  );
}

/** Only same-site paths, so the sign-in page can't be used as an open redirect. */
export function safeNext(next: string | null): string | null {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.includes('\\') ? next : null;
}
