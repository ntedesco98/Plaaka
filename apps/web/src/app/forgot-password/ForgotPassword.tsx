'use client';

import { useRef, useState, type FormEvent } from 'react';
import { ErrorSummary, type FormErrors } from '@/components/forms/ErrorSummary';
import { Field } from '@/components/forms/Field';
import { SubmitButton } from '@/components/forms/SubmitButton';
import { api } from '@/lib/api';
import { fromApi } from '@/lib/form-errors';

export function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const heading = useRef<HTMLHeadingElement>(null);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!email) return setErrors({ fields: { email: 'Enter your email address' } });
    setPending(true);
    try {
      await api.requestPasswordReset(email);
      setSent(true);
      window.setTimeout(() => heading.current?.focus(), 0);
    } catch (err) {
      setErrors(fromApi(err));
    } finally {
      setPending(false);
    }
  }

  if (sent) {
    return (
      <section className="stack" aria-labelledby="sent-heading">
        <h1 id="sent-heading" ref={heading} tabIndex={-1}>
          Check your email
        </h1>
        <p>If there’s a Plaaka account for {email}, we’ve sent a link to reset its password. The link expires in 30 minutes.</p>
      </section>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="stack" aria-labelledby="forgot-heading">
      <h1 id="forgot-heading">Reset your password</h1>
      <p>Enter the email you signed up with and we’ll send you a link.</p>
      <ErrorSummary errors={errors} labels={{ email: 'Email' }} />
      <Field name="email" label="Email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} error={errors.fields?.email} />
      <SubmitButton pending={pending} pendingText="Sending…">
        Send reset link
      </SubmitButton>
    </form>
  );
}
