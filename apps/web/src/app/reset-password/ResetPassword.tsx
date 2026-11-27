'use client';

import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useRef, useState, type FormEvent } from 'react';
import { password as passwordSchema } from '@plaaka/validation';
import { ErrorSummary, type FormErrors } from '@/components/forms/ErrorSummary';
import { PasswordField } from '@/components/forms/Field';
import { SubmitButton } from '@/components/forms/SubmitButton';
import { api } from '@/lib/api';
import { fromApi } from '@/lib/form-errors';

export function ResetPassword() {
  const token = useSearchParams().get('token') ?? '';
  const [password, setPassword] = useState('');
  const [done, setDone] = useState(false);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const heading = useRef<HTMLHeadingElement>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    const p = passwordSchema.safeParse(password);
    if (!p.success) return setErrors({ fields: { password: 'Use at least 12 characters' } });
    setPending(true);
    try {
      await api.confirmPasswordReset(token, password);
      setDone(true);
      window.setTimeout(() => heading.current?.focus(), 0);
    } catch (err) {
      setErrors(fromApi(err));
    } finally {
      setPending(false);
    }
  }

  if (done) {
    return (
      <section className="stack" aria-labelledby="reset-done-heading">
        <h1 id="reset-done-heading" ref={heading} tabIndex={-1}>
          Password changed
        </h1>
        <p>You’ve been signed out on all your devices.</p>
        <p>
          <Link className="button primary" href="/login">
            Sign in
          </Link>
        </p>
      </section>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="stack" aria-labelledby="reset-heading">
      <h1 id="reset-heading">Choose a new password</h1>
      <ErrorSummary errors={errors} labels={{ password: 'New password' }} />
      <PasswordField name="password" label="New password" hint="At least 12 characters." autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} error={errors.fields?.password} />
      <SubmitButton pending={pending} pendingText="Saving…">
        Save new password
      </SubmitButton>
    </form>
  );
}
