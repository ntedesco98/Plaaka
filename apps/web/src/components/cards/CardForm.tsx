'use client';

import { useState, type FormEvent } from 'react';
import type { CardDetails, CardResponse, UpdateCardRequest } from '@plaaka/validation';
import { ErrorSummary, type FormErrors } from '@/components/forms/ErrorSummary';
import { Field } from '@/components/forms/Field';
import { SubmitButton } from '@/components/forms/SubmitButton';

export const FIELD_LABELS: Record<string, string> = {
  name: 'Player or character',
  year: 'Year',
  manufacturer: 'Manufacturer',
  setName: 'Set',
  cardNumber: 'Card number',
  parallel: 'Parallel or variant',
  subset: 'Subset or insert',
  team: 'Team',
  sportOrGame: 'Sport or game',
};
const IDENTITY = ['name', 'year', 'manufacturer', 'setName', 'cardNumber', 'parallel'] as const;
const MORE = ['subset', 'team', 'sportOrGame'] as const;

/**
 * Card edit form. For cards that couldn't be identified it leads with the missing fields
 * (pre-filled with whatever the AI could read) and offers likely catalog matches.
 */
export function CardForm({ card, onSave, pending, errors }: { card: CardResponse; onSave: (u: UpdateCardRequest) => void; pending: boolean; errors: FormErrors }) {
  const [d, setD] = useState<Record<string, string>>(() => Object.fromEntries([...IDENTITY, ...MORE].map((k) => [k, card.details[k] == null ? '' : String(card.details[k])])));
  const [flags, setFlags] = useState({ rookie: !!card.details.rookie, autograph: !!card.details.autograph, relic: !!card.details.relic });
  const [graded, setGraded] = useState(card.grading.graded);
  const [company, setCompany] = useState(card.grading.company ?? '');
  const [grade, setGrade] = useState(card.grading.grade ?? '');
  const [cert, setCert] = useState(card.grading.certNumber ?? '');
  const [price, setPrice] = useState(card.askingPrice ? String(card.askingPrice.amountMinor / 100) : '');
  const [currency, setCurrency] = useState<'USD' | 'CAD'>(card.askingPrice?.currency ?? 'USD');
  const [condition, setCondition] = useState(card.conditionNote ?? '');
  const [forTrade, setForTrade] = useState(card.forTrade);
  const missing = new Set(card.missingFields);
  const ordered = [...IDENTITY].sort((a, b) => Number(missing.has(b)) - Number(missing.has(a)));
  const set = (k: string) => (e: React.ChangeEvent<HTMLInputElement>) => setD((cur) => ({ ...cur, [k]: e.target.value }));

  function submit(e: FormEvent) {
    e.preventDefault();
    const details: CardDetails = {
      ...Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.trim() === '' ? null : v.trim()])),
      year: d.year?.trim() ? Number(d.year) : null,
      ...flags,
    };
    const amount = price.trim() ? Math.round(Number(price.replace(/[^0-9.]/g, '')) * 100) : null;
    onSave({
      details,
      grading: { graded, company: graded ? company || null : null, grade: graded ? grade || null : null, certNumber: graded ? cert || null : null },
      askingPrice: amount !== null && Number.isFinite(amount) ? { amountMinor: amount, currency } : null,
      conditionNote: condition.trim() || null,
      forTrade,
    });
  }

  return (
    <form onSubmit={submit} noValidate className="stack" aria-labelledby="card-form-heading">
      {card.status === 'needs_review' ? (
        <div className="notice" role="note">
          <h2 id="card-form-heading">We need a few details</h2>
          <p>We couldn’t confirm exactly which card this is. Fill in what’s missing. We’ve kept everything we could read.</p>
          {card.missingFields.length ? <p>Missing: {card.missingFields.map((f) => FIELD_LABELS[f] ?? f).join(', ')}</p> : null}
        </div>
      ) : (
        <h2 id="card-form-heading">Edit card</h2>
      )}

      {card.alternatives.length ? (
        <fieldset className="stack-sm">
          <legend>Is it one of these?</legend>
          <ul className="alt-list">
            {card.alternatives.map((a, i) => {
              const label = [a.year, a.setName, a.name, a.cardNumber ? `#${a.cardNumber}` : null, a.parallel].filter(Boolean).join(' · ');
              return (
                <li key={i}>
                  <button
                    type="button"
                    className="button secondary"
                    onClick={() => setD((cur) => ({ ...cur, ...Object.fromEntries(IDENTITY.map((k) => [k, a[k] == null ? cur[k] ?? '' : String(a[k])])) }))}
                  >
                    Use {label}
                  </button>
                </li>
              );
            })}
          </ul>
        </fieldset>
      ) : null}

      <ErrorSummary errors={errors} labels={Object.fromEntries(Object.entries(FIELD_LABELS).map(([k, v]) => [`details.${k}`, v]))} />

      <fieldset className="stack-sm">
        <legend>Card details</legend>
        {ordered.map((k) => (
          <Field
            key={k}
            name={`details.${k}`}
            label={FIELD_LABELS[k]!}
            hint={missing.has(k) ? 'Needed to identify this card' : undefined}
            value={d[k]}
            onChange={set(k)}
            inputMode={k === 'year' ? 'numeric' : undefined}
            optional={k === 'parallel' || !missing.has(k)}
            error={errors.fields?.[`details.${k}`]}
          />
        ))}
        {MORE.map((k) => (
          <Field key={k} name={`details.${k}`} label={FIELD_LABELS[k]!} optional value={d[k]} onChange={set(k)} />
        ))}
        {(['rookie', 'autograph', 'relic'] as const).map((k) => (
          <div key={k} className="field checkbox-field">
            <input id={`flag-${k}`} type="checkbox" checked={flags[k]} onChange={(e) => setFlags((f) => ({ ...f, [k]: e.target.checked }))} />
            <label htmlFor={`flag-${k}`}>{{ rookie: 'Rookie card', autograph: 'Autographed', relic: 'Relic or memorabilia' }[k]}</label>
          </div>
        ))}
      </fieldset>

      <fieldset className="stack-sm">
        <legend>Grading</legend>
        <div className="field checkbox-field">
          <input id="graded" type="checkbox" checked={graded} onChange={(e) => setGraded(e.target.checked)} />
          <label htmlFor="graded">Graded (in a slab)</label>
        </div>
        {graded ? (
          <>
            <Field name="grading.company" label="Grading company" hint="For example PSA, BGS, SGC or CGC" value={company} onChange={(e) => setCompany(e.target.value)} />
            <Field name="grading.grade" label="Grade" value={grade} onChange={(e) => setGrade(e.target.value)} />
            <Field name="grading.certNumber" label="Cert number" optional value={cert} onChange={(e) => setCert(e.target.value)} error={errors.fields?.['grading.certNumber']} />
          </>
        ) : (
          <Field name="conditionNote" label="Condition note" optional hint="For example: sharp corners, light surface scratch" value={condition} onChange={(e) => setCondition(e.target.value)} />
        )}
      </fieldset>

      <fieldset className="stack-sm">
        <legend>Selling or trading</legend>
        <div className="field checkbox-field">
          <input id="forTrade" type="checkbox" checked={forTrade} onChange={(e) => setForTrade(e.target.checked)} aria-describedby="forTrade-hint" />
          <label htmlFor="forTrade">Available for trade or sale</label>
          <p id="forTrade-hint" className="hint">
            Cards marked for trade or sale are pre-selected when you register for a show.
          </p>
        </div>
        <Field name="askingPrice" label="Asking price" optional inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value)} />
        <fieldset className="theme-switcher">
          <legend>Currency</legend>
          {(['USD', 'CAD'] as const).map((c) => (
            <label key={c} className="theme-option">
              <input type="radio" name="currency" value={c} checked={currency === c} onChange={() => setCurrency(c)} />
              <span>{c}</span>
            </label>
          ))}
        </fieldset>
      </fieldset>

      <SubmitButton pending={pending} pendingText="Saving…">
        {card.status === 'needs_review' ? 'Save and identify' : 'Save changes'}
      </SubmitButton>
    </form>
  );
}
