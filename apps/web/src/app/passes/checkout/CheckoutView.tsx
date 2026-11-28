'use client';

import { Elements, PaymentElement, useElements, useStripe } from '@stripe/react-stripe-js';
import { loadStripe, type Stripe } from '@stripe/stripe-js';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '@plaaka/api-client';
import { formatDateRange, formatPrice, type CheckoutOptionsResponse } from '@plaaka/validation';
import { ErrorSummary, type FormErrors } from '@/components/forms/ErrorSummary';
import { SubmitButton } from '@/components/forms/SubmitButton';
import { publicConfig } from '@/config';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { fromApi } from '@/lib/form-errors';

type Option = CheckoutOptionsResponse['shows'][number];
type Intent = { setupIntentId: string; clientSecret: string; consentVersion: string };
type State =
  | { kind: 'loading' }
  | { kind: 'signed_out' }
  | { kind: 'error'; message: string }
  | { kind: 'choose'; options: Option[] }
  | { kind: 'pay'; options: Option[]; chosen: Option[]; intent: Intent }
  | { kind: 'done'; chosen: Option[] };

let stripePromise: Promise<Stripe | null> | null = null;
const priceText = (o: Option) => `${formatPrice(o.price)} ${o.price.currency}`;

/**
 * "Buy on plaaka.com": choose one or more shows and save a card. Each show is charged once, the
 * first time the app verifies you're there (build prompt §8). Nothing is charged today.
 */
export function CheckoutView() {
  const params = useSearchParams();
  const requested = (params.get('shows') ?? '').split(',').filter(Boolean);
  const requestedKey = requested.join(',');
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);
  const doneHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    api.checkoutOptions(requestedKey ? requestedKey.split(',') : []).then(
      (r) => {
        setState({ kind: 'choose', options: r.shows });
        const pre = r.shows.filter((s) => requestedKey.split(',').includes(s.showId) || (!requestedKey && !s.prepaid));
        setSelected(new Set(pre.map((s) => s.showId)));
      },
      (e: unknown) => setState(e instanceof ApiError && e.status === 401 ? { kind: 'signed_out' } : { kind: 'error', message: (e as Error).message }),
    );
  }, [requestedKey]);

  useEffect(() => {
    if (state.kind === 'done') doneHeading.current?.focus();
  }, [state.kind]);

  if (state.kind === 'loading') return <p role="status">Loading checkout…</p>;
  if (state.kind === 'error') return <p role="alert">{state.message}</p>;
  if (state.kind === 'signed_out') {
    const next = `/passes/checkout${requestedKey ? `?shows=${requestedKey}` : ''}`;
    return (
      <div className="stack">
        <h1>Buy show passes</h1>
        <p>Sign in to buy passes for the shows you’re going to.</p>
        <p>
          <Link className="button primary" href={`/login?next=${encodeURIComponent(next)}`}>
            Sign in
          </Link>
        </p>
      </div>
    );
  }

  if (state.kind === 'done') {
    const first = state.chosen[0]!;
    let fromApp = false;
    try {
      fromApp = window.sessionStorage.getItem('plaaka.fromApp') === '1';
    } catch {
      /* storage blocked */
    }
    return (
      <div className="stack">
        <h1 ref={doneHeading} tabIndex={-1}>
          You’re all set
        </h1>
        <p>Your card is saved for:</p>
        <ul>
          {state.chosen.map((o) => (
            <li key={o.showId}>
              {o.name}: {priceText(o)}, charged when you first check in
            </li>
          ))}
        </ul>
        <p>Open the Plaaka app at the show and tap Check in. If you never check in, you won’t be charged.</p>
        {fromApp ? (
          <>
            <p>
              {/* The app's browser sheet closes when it reaches this address. */}
              <a className="button primary" href={`plaaka://shows/${first.showId}`}>
                Return to the Plaaka app
              </a>
            </p>
            <p className="muted">You can also close this window.</p>
          </>
        ) : (
          <p>
            <Link href={`/shows/${first.showId}`}>Back to {first.name}</Link>
          </p>
        )}
      </div>
    );
  }

  if (!publicConfig.stripePublishableKey) {
    return (
      <div className="stack">
        <h1>Buy show passes</h1>
        <p role="status">Card payments aren’t set up yet. You can still unlock a show in the app when you check in.</p>
      </div>
    );
  }

  if (state.kind === 'pay') {
    stripePromise ??= loadStripe(publicConfig.stripePublishableKey);
    return (
      <div className="stack">
        <h1>Save a card</h1>
        <Elements stripe={stripePromise} options={{ clientSecret: state.intent.clientSecret }}>
          <PayForm chosen={state.chosen} intent={state.intent} onBack={() => setState({ kind: 'choose', options: state.options })} onDone={() => {
            announce('Card saved. You’re all set.');
            setState({ kind: 'done', chosen: state.chosen });
          }} />
        </Elements>
      </div>
    );
  }

  const options = state.options;
  async function next(e: FormEvent) {
    e.preventDefault();
    const chosen = options.filter((o) => selected.has(o.showId));
    if (!chosen.length) return setErrors({ fields: { shows: 'Choose at least one show' } });
    setPending(true);
    setErrors({});
    try {
      const intent = await api.startCheckout(chosen.map((o) => o.showId));
      setState({ kind: 'pay', options, chosen, intent });
    } catch (err) {
      setErrors(fromApi(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="stack">
      <h1>Buy show passes</h1>
      <p>Pay once per show and get every day of it. You’re charged only when the app verifies you’re at the show. If you never check in, you pay nothing.</p>
      {options.length === 0 ? (
        <p>
          You have no upcoming shows to buy a pass for. <Link href="/shows">Find a show</Link>
        </p>
      ) : (
        <form onSubmit={next} noValidate className="stack-sm" aria-label="Choose shows">
          <ErrorSummary errors={errors} labels={{ shows: 'Shows' }} />
          <fieldset id="field-shows" tabIndex={-1} aria-describedby={errors.fields?.shows ? 'shows-error' : undefined}>
            <legend>Shows</legend>
            {errors.fields?.shows ? (
              <p id="shows-error" className="field-error">
                <span aria-hidden="true">⚠ </span>
                {errors.fields.shows}
              </p>
            ) : null}
            <ul className="card-picks">
              {options.map((o) => (
                <li key={o.showId} className="checkbox-field">
                  <input
                    id={`show-${o.showId}`}
                    type="checkbox"
                    checked={selected.has(o.showId)}
                    onChange={(e) =>
                      setSelected((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(o.showId);
                        else n.delete(o.showId);
                        return n;
                      })
                    }
                    aria-describedby={`show-${o.showId}-info`}
                  />
                  <label htmlFor={`show-${o.showId}`}>
                    {o.name}, {priceText(o)}
                  </label>
                  <span id={`show-${o.showId}-info`} className="muted">
                    {` ${formatDateRange(o.firstDay, o.lastDay)} · ${o.city}, ${o.region}`}
                    {!o.registered ? ' · Registers you (free)' : ''}
                    {o.prepaid ? ' · A card is already saved' : ''}
                  </span>
                </li>
              ))}
            </ul>
          </fieldset>
          <SubmitButton pending={pending} pendingText="Preparing secure card form…">
            Continue
          </SubmitButton>
        </form>
      )}
    </div>
  );
}

function PayForm({ chosen, intent, onBack, onDone }: { chosen: Option[]; intent: Intent; onBack: () => void; onDone: () => void }) {
  const stripe = useStripe();
  const elements = useElements();
  const [consent, setConsent] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!consent) return setErrors({ fields: { consent: 'Tick the box to authorize the charges' } });
    if (!stripe || !elements) return;
    setPending(true);
    setErrors({});
    const { error } = await stripe.confirmSetup({ elements, redirect: 'if_required' });
    if (error) {
      setErrors({ form: error.message ?? 'Your card could not be saved.' });
      setPending(false);
      return;
    }
    try {
      await api.confirmCheckout({ showIds: chosen.map((o) => o.showId), setupIntentId: intent.setupIntentId, consentVersion: intent.consentVersion });
      onDone();
    } catch (err) {
      setErrors(fromApi(err));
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
          I authorize Plaaka to charge this card once for each show below, plus tax, the first time my location is verified at that show:{' '}
          {chosen.map((o) => `${o.name} (${priceText(o)})`).join('; ')}. If I never check in to a show, I won’t be charged for it.
        </label>
      </div>
      <SubmitButton pending={pending} pendingText="Saving card…">
        Save card
      </SubmitButton>
      <button type="button" className="button secondary" onClick={onBack}>
        Change shows
      </button>
    </form>
  );
}
