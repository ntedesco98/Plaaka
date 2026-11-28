'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { formatDateRange, formatDay, formatPrice, formatTime12, tzAbbreviation, type ShowDetail } from '@plaaka/validation';
import { ErrorSummary, type FormErrors } from '@/components/forms/ErrorSummary';
import { Field } from '@/components/forms/Field';
import { SubmitButton } from '@/components/forms/SubmitButton';
import { MobileOnlyNotice } from '@/components/MobileOnlyNotice';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { fromApi } from '@/lib/form-errors';

export function ShowDetailView({ id }: { id: string }) {
  const [show, setShow] = useState<ShowDetail | null | 'missing'>(null);
  const [mapOpen, setMapOpen] = useState(false);

  useEffect(() => {
    api
      .getShow(id)
      .then(setShow)
      .catch(() => setShow('missing'));
  }, [id]);

  if (show === null) return <p role="status">Loading show…</p>;
  if (show === 'missing') return <h1>Show not found</h1>;

  const tz = tzAbbreviation(show.timezone, show.firstDay);
  const address = [show.addressLine, `${show.city}, ${show.region}${show.postalCode ? ` ${show.postalCode}` : ''}`].filter(Boolean).join(', ');
  const q = encodeURIComponent(`${show.venueName}, ${address}`);
  const d = 0.004;
  const bbox = [show.lng - d, show.lat - d, show.lng + d, show.lat + d].join(',');

  return (
    <article className="stack" aria-labelledby="show-title">
      <header className="show-head">
        <img src={api.imageUrl(show.logoUrl)} alt={show.logoIsPlaceholder ? '' : `${show.name} logo`} width={96} height={96} />
        <div>
          <h1 id="show-title">{show.name}</h1>
          <p className="lede">
            {formatDateRange(show.firstDay, show.lastDay)} · {show.city}, {show.region}
          </p>
        </div>
      </header>

      {show.status !== 'scheduled' ? (
        <p className="status-banner" role="note">
          <strong>{show.status === 'cancelled' ? 'This show has been cancelled.' : 'This show has been postponed.'}</strong> Check with the organizer for updates.
        </p>
      ) : null}

      <section aria-labelledby="hours-h" className="card stack-sm">
        <h2 id="hours-h">Dates and hours</h2>
        <ul className="plain">
          {show.days.map((day) => (
            <li key={day.date}>
              <strong>{formatDay(day.date, { weekday: 'long', month: 'long', day: 'numeric' })}</strong>
              {day.opens ? ` · ${formatTime12(day.opens)}${day.closes ? ` to ${formatTime12(day.closes)}` : ''}` : ' · Hours not listed'}
            </li>
          ))}
        </ul>
        <p className="hint">Times are local to the show ({tz}).</p>
      </section>

      <section aria-labelledby="venue-h" className="card stack-sm">
        <h2 id="venue-h">Venue</h2>
        <p>
          <strong>{show.venueName}</strong>
          <br />
          {address}
        </p>
        <ul className="plain inline-links">
          <li>
            <a href={`https://www.openstreetmap.org/?mlat=${show.lat}&mlon=${show.lng}#map=17/${show.lat}/${show.lng}`} target="_blank" rel="noopener noreferrer">
              OpenStreetMap<span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          </li>
          <li>
            <a href={`https://maps.apple.com/?q=${q}&ll=${show.lat},${show.lng}`} target="_blank" rel="noopener noreferrer">
              Apple Maps<span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          </li>
          <li>
            <a href={`https://www.google.com/maps/search/?api=1&query=${show.lat},${show.lng}`} target="_blank" rel="noopener noreferrer">
              Google Maps<span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          </li>
        </ul>
        {/* Click-to-load: no third-party map request until the user asks for it. */}
        {mapOpen ? (
          <iframe
            className="map"
            title={`Map of ${show.venueName}`}
            src={`https://www.openstreetmap.org/export/embed.html?bbox=${bbox}&layer=mapnik&marker=${show.lat},${show.lng}`}
            loading="lazy"
            referrerPolicy="no-referrer"
          />
        ) : (
          <button type="button" className="button secondary" onClick={() => setMapOpen(true)}>
            Show map
          </button>
        )}
      </section>

      <section aria-labelledby="attend-h" className="card stack-sm">
        <h2 id="attend-h">Attend with Plaaka</h2>
        <p className="price">
          {formatPrice(show.price)} {show.price.currency}
        </p>
        <p>Charged only when you check in at the show. One charge covers every day of the show.</p>
        <p>
          {show.attendeeCount} {show.attendeeCount === 1 ? 'Plaaka attendee has' : 'Plaaka attendees have'} registered. Their cards become visible once the show
          starts and you’ve checked in.
        </p>
        {show.registered ? (
          <p>
            <strong>You’re registered for this show.</strong>
          </p>
        ) : (
          <>
            <button type="button" className="button primary" disabled aria-describedby="register-note">
              Register (free)
            </button>
            <p id="register-note" className="hint">
              Registration opens in the next Plaaka update.
            </p>
          </>
        )}
        {show.website ? (
          <p>
            <a href={show.website} target="_blank" rel="noopener noreferrer">
              Organizer’s website<span className="visually-hidden"> (opens in a new tab)</span>
            </a>
          </p>
        ) : null}
      </section>

      <MobileOnlyNotice feature="Show check-in, search and messaging" />
      <CorrectionForm showId={show.id} />
    </article>
  );
}

function CorrectionForm({ showId }: { showId: string }) {
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<'correction' | 'removal'>('correction');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [errors, setErrors] = useState<FormErrors>({});
  const [pending, setPending] = useState(false);
  const [sent, setSent] = useState(false);
  const firstField = useRef<HTMLSelectElement>(null);

  useEffect(() => {
    if (open) firstField.current?.focus();
  }, [open]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (message.trim().length < 10) return setErrors({ fields: { message: 'Tell us what needs to change (at least 10 characters)' } });
    setPending(true);
    try {
      await api.requestShowCorrection(showId, { kind, message, ...(email ? { email } : {}) });
      setSent(true);
      announce('Thanks. We received your request.');
    } catch (err) {
      setErrors(fromApi(err));
    } finally {
      setPending(false);
    }
  }

  if (sent) return <p role="status">Thanks. We received your request and will review it.</p>;
  if (!open) {
    return (
      <p>
        <button type="button" className="link-button" onClick={() => setOpen(true)} aria-expanded={false}>
          Request a correction or removal
        </button>
      </p>
    );
  }
  return (
    <form onSubmit={submit} noValidate className="card stack-sm" aria-labelledby="corr-h">
      <h2 id="corr-h">Request a correction or removal</h2>
      <ErrorSummary errors={errors} labels={{ message: 'Details', email: 'Email' }} />
      <div className="field">
        <label htmlFor="corr-kind">What do you need?</label>
        <select id="corr-kind" ref={firstField} value={kind} onChange={(e) => setKind(e.target.value as 'correction' | 'removal')}>
          <option value="correction">Correct something</option>
          <option value="removal">Remove this show</option>
        </select>
      </div>
      <div className="field">
        <label htmlFor="field-message">Details</label>
        {errors.fields?.message ? (
          <p id="message-error" className="field-error">
            <span aria-hidden="true">⚠ </span>
            {errors.fields.message}
          </p>
        ) : null}
        <textarea
          id="field-message"
          rows={4}
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          aria-invalid={errors.fields?.message ? true : undefined}
          aria-describedby={errors.fields?.message ? 'message-error' : undefined}
        />
      </div>
      <Field name="email" label="Your email" optional hint="So we can follow up. Organizers: please use your work email." type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
      <SubmitButton pending={pending} pendingText="Sending…">
        Send request
      </SubmitButton>
    </form>
  );
}
