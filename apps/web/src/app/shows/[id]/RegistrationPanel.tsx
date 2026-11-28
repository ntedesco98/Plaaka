'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { ApiError } from '@plaaka/api-client';
import { formatPrice, type CardResponse, type RegistrationResponse, type ShowDetail } from '@plaaka/validation';
import { ErrorSummary, type FormErrors } from '@/components/forms/ErrorSummary';
import { Field } from '@/components/forms/Field';
import { SubmitButton } from '@/components/forms/SubmitButton';
import { publicConfig } from '@/config';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { fromApi } from '@/lib/form-errors';
import { PrepayForm } from './PrepayForm';

type State = { kind: 'loading' } | { kind: 'signed_out' } | { kind: 'unregistered'; cards: CardResponse[] } | { kind: 'registered'; reg: RegistrationResponse; cards: CardResponse[] };

/** Free registration with per-show card selection and an optional vendor badge (build prompt §8, §10). */
export function RegistrationPanel({ show, onChange }: { show: ShowDetail; onChange?: () => void }) {
  const [state, setState] = useState<State>({ kind: 'loading' });
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const cards = (await api.listCards({ limit: 200, sort: 'name' })).cards.filter((c) => c.status === 'identified');
        const reg = await api.getRegistration(show.id).catch((e: unknown) => {
          if (e instanceof ApiError && e.status === 404) return null;
          throw e;
        });
        if (!cancelled) setState(reg ? { kind: 'registered', reg, cards } : { kind: 'unregistered', cards });
      } catch (e) {
        if (!cancelled && e instanceof ApiError && e.status === 401) setState({ kind: 'signed_out' });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [show.id]);

  const done = (reg: RegistrationResponse, cards: CardResponse[], message: string) => {
    setState({ kind: 'registered', reg, cards });
    announce(message);
    onChange?.();
    window.setTimeout(() => heading.current?.focus(), 0);
  };

  if (state.kind === 'loading') return <p role="status">Loading your registration…</p>;
  if (state.kind === 'signed_out') {
    return (
      <p>
        <Link href="/login" className="button primary">
          Sign in to register
        </Link>
      </p>
    );
  }
  if (state.kind === 'unregistered') {
    return <RegisterForm show={show} cards={state.cards} onDone={(reg) => done(reg, state.cards, `You’re registered for ${show.name}`)} />;
  }

  const { reg, cards } = state;
  return (
    <div className="stack-sm">
      <h3 ref={heading} tabIndex={-1}>
        You’re registered
      </h3>
      {reg.showEnded ? <p>This show has ended.</p> : null}
      <p>
        {reg.cardIds.length} {reg.cardIds.length === 1 ? 'card' : 'cards'} will be visible to verified attendees while the show is on.
        {reg.vendor ? ` You’re listed as a vendor at table ${reg.vendor.tableNumber}.` : ''}
      </p>
      <PassStatus reg={reg} show={show} />
      {!reg.showEnded ? (
        <>
          <details>
            <summary>Change visible cards or vendor details</summary>
            <RegisterForm show={show} cards={cards} existing={reg} onDone={(r) => done(r, cards, 'Registration updated')} />
          </details>
          {!reg.prepay && reg.pass?.status !== 'paid' ? <PrepaySection show={show} onSaved={(r) => done(r, cards, 'Card saved. You’ll be charged only when you check in.')} /> : null}
          {reg.pass?.status !== 'paid' ? (
            <button
              type="button"
              className="link-button"
              onClick={async () => {
                await api.unregister(show.id);
                setState({ kind: 'unregistered', cards });
                announce('Registration cancelled');
                onChange?.();
              }}
            >
              Cancel my registration
            </button>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

function PassStatus({ reg, show }: { reg: RegistrationResponse; show: ShowDetail }) {
  const price = `${formatPrice(show.price)} ${show.price.currency}`;
  if (reg.pass?.status === 'paid') return <p>Your show pass is paid. Check in with the app each day you attend.</p>;
  if (reg.pass?.status === 'failed') return <p className="field-error">Your saved card was declined when you checked in. Save another card below, or unlock the show in the app.</p>;
  if (reg.prepay) return <p>Card saved. We’ll charge {price} once, the first time you check in at the show. If you never check in, you’re never charged.</p>;
  return <p>You’ll pay {price} when you first check in at the show, either with a card saved here or in the app.</p>;
}

function RegisterForm({ show, cards, existing, onDone }: { show: ShowDetail; cards: CardResponse[]; existing?: RegistrationResponse; onDone: (r: RegistrationResponse) => void }) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(existing ? existing.cardIds : cards.filter((c) => c.forTrade).map((c) => c.id)));
  const [isVendor, setIsVendor] = useState(!!existing?.vendor);
  const [table, setTable] = useState(existing?.vendor?.tableNumber ?? '');
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);
  const uid = useId();

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (isVendor && !table.trim()) return setErrors({ fields: { tableNumber: 'Enter your table number' } });
    setPending(true);
    try {
      const body = { cardIds: [...selected], vendor: isVendor ? { tableNumber: table.trim() } : null };
      onDone(existing ? await api.updateRegistration(show.id, body) : await api.register(show.id, body));
    } catch (err) {
      setErrors(fromApi(err));
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} noValidate className="stack-sm" aria-label={existing ? 'Update registration' : 'Register for this show'}>
      <ErrorSummary errors={errors} labels={{ tableNumber: 'Table number' }} />
      <fieldset className="stack-sm">
        <legend>Cards visible at this show</legend>
        <p className="hint" id={`${uid}-hint`}>
          Cards marked for trade or sale are selected for you. Others only see them while the show is on, after checking in.
        </p>
        {cards.length === 0 ? (
          <p>
            You have no identified cards yet. <Link href="/cards/new">Add a card</Link> — you can still register now.
          </p>
        ) : (
          <>
            <div className="actions">
              <button type="button" className="link-button" onClick={() => setSelected(new Set(cards.map((c) => c.id)))}>
                Select all
              </button>
              <button type="button" className="link-button" onClick={() => setSelected(new Set())}>
                Select none
              </button>
            </div>
            <ul className="plain card-picks">
              {cards.map((c) => (
                <li key={c.id} className="field checkbox-field">
                  <input
                    id={`${uid}-${c.id}`}
                    type="checkbox"
                    checked={selected.has(c.id)}
                    onChange={(e) =>
                      setSelected((s) => {
                        const n = new Set(s);
                        if (e.target.checked) n.add(c.id);
                        else n.delete(c.id);
                        return n;
                      })
                    }
                  />
                  <label htmlFor={`${uid}-${c.id}`}>{c.description}</label>
                </li>
              ))}
            </ul>
            <p className="hint" aria-live="polite">
              {selected.size} of {cards.length} selected
            </p>
          </>
        )}
      </fieldset>
      <fieldset className="stack-sm">
        <legend>Vendor</legend>
        <div className="field checkbox-field">
          <input id={`${uid}-vendor`} type="checkbox" checked={isVendor} onChange={(e) => setIsVendor(e.target.checked)} />
          <label htmlFor={`${uid}-vendor`}>I have a table at this show</label>
        </div>
        {isVendor ? <Field name="tableNumber" label="Table number" value={table} onChange={(e) => setTable(e.target.value)} error={errors.fields?.tableNumber} hint="Shown with a vendor badge so buyers can walk right over." /> : null}
      </fieldset>
      <SubmitButton pending={pending} pendingText="Saving…">
        {existing ? 'Save changes' : 'Register (free)'}
      </SubmitButton>
    </form>
  );
}

/** Optional web pre-purchase: save a card, charged once on first verified entry (ADR 0002). */
function PrepaySection({ show, onSaved }: { show: ShowDetail; onSaved: (r: RegistrationResponse) => void }) {
  const [open, setOpen] = useState(false);
  if (!publicConfig.stripePublishableKey) {
    return <p className="hint">Saving a card isn’t available here yet. You can pay in the app when you check in.</p>;
  }
  if (!open) {
    return (
      <button type="button" className="button secondary" onClick={() => setOpen(true)}>
        Save a card to pay on arrival
      </button>
    );
  }
  return <PrepayForm show={show} onSaved={onSaved} />;
}
