'use client';

import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { loadStripe, type Stripe } from '@stripe/stripe-js';
import { useEffect, useState, type FormEvent } from 'react';
import { formatPrice, type RegistrationResponse, type ShowDetail } from '@plaaka/validation';
import { ErrorSummary, type FormErrors } from '@/components/forms/ErrorSummary';
import { SubmitButton } from '@/components/forms/SubmitButton';
import { publicConfig } from '@/config';
import { api } from '@/lib/api';
import { fromApi } from '@/lib/form-errors';

let stripePromise: Promise<Stripe | null> | null = null;

/**
 * Saves a card with Stripe (SetupIntent). Card details go straight to Stripe in its own iframe;
 * Plaaka never sees them. The consent wording is versioned and recorded by the server.
 */
export function PrepayForm({ show, onSaved }: { show: ShowDetail; onSaved: (r: RegistrationResponse) => void }) {
  const [intent, setIntent] = useState<{ clientSecret: string; setupIntentId: string; consentVersion: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    stripePromise ??= loadStripe(publicConfig.stripePublishableKey);
    api.startPrepay(show.id).then(setIntent, (e: Error) => setError(e.message));
  }, [show.id]);
  if (error) return <p role="alert">{error}</p>;
  if (!intent) return <p role="status">Preparing secure card form…</p>;
  return (
    <Elements stripe={stripePromise} options={{ clientSecret: intent.clientSecret }}>
      <Inner show={show} intent={intent} onSaved={onSaved} />
    </Elements>
  );
}

function Inner({ show, intent, onSaved }: { show: ShowDetail; intent: { setupIntentId: string; consentVersion: string }; onSaved: (r: RegistrationResponse) => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);
  const price = `${formatPrice(show.price)} ${show.price.currency}`;

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!consent) return setErrors({ fields: { consent: 'Tick the box to authorize the charge' } });
    if (!stripe || !elements) return;
    setPending(true);
    const { error } = await stripe.confirmSetup({ elements, redirect: 'if_required' });
    if (error) {
      setErrors({ form: error.message ?? 'Your card could not be saved.' });
      setPending(false);
      return;
    }
    try {
      onSaved(await api.confirmPrepay(show.id, intent.setupIntentId, intent.consentVersion));
    } catch (err) {
      setErrors(fromApi(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="stack-sm" aria-label="Save a card">
      <ErrorSummary errors={errors} labels={{ consent: 'Authorization' }} />
      <PaymentElement />
      <div className="field checkbox-field">
        {errors.fields?.consent ? (
          <p id="consent-error" className="field-error">
            <span aria-hidden="true">⚠ </span>
            {errors.fields.consent}
          </p>
        ) : null}
        <input id="field-consent" type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} aria-invalid={errors.fields?.consent ? true : undefined} aria-describedby={errors.fields?.consent ? 'consent-error' : undefined} />
        <label htmlFor="field-consent">
          I authorize Plaaka to charge {price} (plus tax) to this card once, the first time my location is verified at {show.name}. If I never check in, I won’t be
          charged.
        </label>
      </div>
      <SubmitButton pending={pending} pendingText="Saving card…">
        Save card
      </SubmitButton>
    </form>
  );
}
