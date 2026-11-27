'use client';

import Link from 'next/link';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { TERMS_VERSION, MINIMUM_AGE } from '@plaaka/legal';
import { ageOn, signupRequest, type LocationInput } from '@plaaka/validation';
import { LocationPicker } from '@/components/account/LocationPicker';
import { ErrorSummary, type FormErrors } from '@/components/forms/ErrorSummary';
import { Field, PasswordField } from '@/components/forms/Field';
import { SubmitButton } from '@/components/forms/SubmitButton';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { fromApi, fromZod } from '@/lib/form-errors';

const LABELS = {
  email: 'Email',
  username: 'Username',
  password: 'Password',
  dateOfBirth: 'Date of birth',
  acceptTerms: 'Terms',
  'location.label': 'City',
  'location.postalCode': 'ZIP or postal code',
};

type Step = 'account' | 'location' | 'done';

export function SignupForm() {
  const [step, setStep] = useState<Step>('account');
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);
  const [form, setForm] = useState({ email: '', username: '', password: '', dateOfBirth: '', acceptTerms: false });
  const [location, setLocation] = useState<LocationInput | null>(null);
  const [usernameStatus, setUsernameStatus] = useState('');
  const headingRef = useRef<HTMLHeadingElement>(null);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value }));

  const firstRender = useRef(true);
  // After each step change, move focus to the new step's heading so screen readers continue from there.
  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    headingRef.current?.focus();
  }, [step]);

  function goTo(next: Step, message: string) {
    setStep(next);
    setErrors({});
    announce(message);
  }

  async function checkUsername() {
    if (form.username.length < 3) return setUsernameStatus('');
    try {
      const { available } = await api.usernameAvailable(form.username);
      setUsernameStatus(available ? `${form.username} is available` : `${form.username} is taken`);
    } catch {
      setUsernameStatus('');
    }
  }

  function submitAccount(e: FormEvent) {
    e.preventDefault();
    const parsed = signupRequest.omit({ location: true }).safeParse({ ...form, termsVersion: TERMS_VERSION, acceptTerms: form.acceptTerms || undefined });
    if (!parsed.success) return setErrors(fromZod(parsed.error));
    if (ageOn(form.dateOfBirth) < MINIMUM_AGE) {
      return setErrors({ fields: { dateOfBirth: `You must be ${MINIMUM_AGE} or older to use Plaaka` } });
    }
    goTo('location', 'Step 2 of 2: add your location, optional');
  }

  async function finish(withLocation: boolean) {
    setPending(true);
    setErrors({});
    try {
      await api.signup({ ...form, acceptTerms: true, termsVersion: TERMS_VERSION, ...(withLocation && location ? { location } : {}) });
      goTo('done', 'Account created. Check your email to confirm your address.');
    } catch (e) {
      const err = fromApi(e);
      const accountFields = Object.keys(err.fields ?? {}).some((k) => !k.startsWith('location'));
      if (accountFields || (err.form && !withLocation)) setStep('account');
      setErrors(err);
    } finally {
      setPending(false);
    }
  }

  if (step === 'done') {
    return (
      <section aria-labelledby="done-heading" className="stack">
        <h1 id="done-heading" ref={headingRef} tabIndex={-1}>
          Check your email
        </h1>
        <p>
          We sent a confirmation link to <strong>{form.email}</strong>. Open it to finish creating your account, then sign in.
        </p>
        <p className="hint">Didn’t get it? Check your spam folder, or</p>
        <button type="button" className="button secondary" onClick={async () => {
          await api.resendVerification(form.email).catch(() => undefined);
          announce('We sent another confirmation email.');
        }}>
          Send the email again
        </button>
      </section>
    );
  }

  if (step === 'location') {
    return (
      <section aria-labelledby="location-heading" className="stack">
        <p className="step-indicator">Step 2 of 2</p>
        <h1 id="location-heading" ref={headingRef} tabIndex={-1}>
          Where do you usually go to card shows?
        </h1>
        <p className="lede">Add your city or ZIP/postal code — it helps us suggest card shows near you. You can skip this and add it later in Settings.</p>
        <ErrorSummary errors={errors} labels={LABELS} />
        <LocationPicker value={location} onChange={setLocation} errors={errors.fields} />
        <div className="actions">
          <button type="button" className="button primary" disabled={pending || !location} onClick={() => finish(true)}>
            {pending ? 'Creating account…' : 'Save and create account'}
          </button>
          <button type="button" className="button secondary" disabled={pending} onClick={() => finish(false)}>
            Skip for now
          </button>
        </div>
        <button type="button" className="link-button" onClick={() => goTo('account', 'Step 1 of 2: account details')}>
          Back to account details
        </button>
      </section>
    );
  }

  return (
    <form onSubmit={submitAccount} noValidate className="stack" aria-labelledby="signup-heading">
      <p className="step-indicator">Step 1 of 2</p>
      <h1 id="signup-heading" ref={headingRef} tabIndex={-1}>
        Create your Plaaka account
      </h1>
      <ErrorSummary errors={errors} labels={LABELS} />
      <Field name="email" label="Email" type="email" autoComplete="email" inputMode="email" value={form.email} onChange={set('email')} error={errors.fields?.email} />
      <Field
        name="username"
        label="Username"
        hint="3–24 characters. Letters, numbers, underscores or periods. Other attendees see this."
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        value={form.username}
        onChange={set('username')}
        onBlur={checkUsername}
        error={errors.fields?.username}
      />
      <p role="status" className="hint">
        {usernameStatus}
      </p>
      <PasswordField name="password" label="Password" hint="At least 12 characters. A short phrase works well." autoComplete="new-password" value={form.password} onChange={set('password')} error={errors.fields?.password} />
      <Field
        name="dateOfBirth"
        label="Date of birth"
        type="date"
        hint={`You must be ${MINIMUM_AGE} or older. We only use this to check your age and don’t store it.`}
        autoComplete="bday"
        value={form.dateOfBirth}
        onChange={set('dateOfBirth')}
        error={errors.fields?.dateOfBirth}
      />
      <div className="field checkbox-field">
        {errors.fields?.acceptTerms ? (
          <p id="terms-error" className="field-error">
            <span aria-hidden="true">⚠ </span>
            {errors.fields.acceptTerms}
          </p>
        ) : null}
        <input
          id="field-acceptTerms"
          type="checkbox"
          checked={form.acceptTerms}
          onChange={set('acceptTerms')}
          aria-invalid={errors.fields?.acceptTerms ? true : undefined}
          aria-describedby={errors.fields?.acceptTerms ? 'terms-error' : undefined}
        />
        <label htmlFor="field-acceptTerms">
          I’m {MINIMUM_AGE} or older and I agree to the <Link href="/terms" target="_blank">Terms of Service<span className="visually-hidden"> (opens in a new tab)</span></Link> and{' '}
          <Link href="/privacy" target="_blank">Privacy Policy<span className="visually-hidden"> (opens in a new tab)</span></Link>
        </label>
      </div>
      <SubmitButton pending={pending} pendingText="Checking…">
        Continue
      </SubmitButton>
      <p>
        Already have an account? <Link href="/login">Sign in</Link>
      </p>
    </form>
  );
}
