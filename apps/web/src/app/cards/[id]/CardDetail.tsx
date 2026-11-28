'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { ApiError } from '@plaaka/api-client';
import { formatPrice, type CardResponse, type UpdateCardRequest } from '@plaaka/validation';
import { CardForm } from '@/components/cards/CardForm';
import type { FormErrors } from '@/components/forms/ErrorSummary';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';
import { fromApi } from '@/lib/form-errors';

export function CardDetail({ id }: { id: string }) {
  const router = useRouter();
  const [card, setCard] = useState<CardResponse | null>(null);
  const [editing, setEditing] = useState(false);
  const [pending, setPending] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const wasProcessing = useRef(false);

  // Poll while the server identifies the card; announce the outcome once.
  useEffect(() => {
    let alive = true;
    let timer: number | undefined;
    let firstLoad = true;
    const load = async () => {
      try {
        const c = await api.getCard(id);
        const first = firstLoad;
        firstLoad = false;
        if (!alive) return;
        setCard(c);
        if (c.status === 'processing') {
          if (!wasProcessing.current) announce('Identifying your card…');
          wasProcessing.current = true;
          timer = window.setTimeout(load, 1500);
        } else if (wasProcessing.current || (first && c.status === 'needs_review')) {
          wasProcessing.current = false;
          announce(c.status === 'identified' ? `Card identified: ${c.description}` : 'We need a few details to identify this card');
          heading.current?.focus();
        }
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) router.replace('/login');
        if (e instanceof ApiError && e.status === 404) setCard(null);
      }
    };
    void load();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [id, router]);

  async function save(u: UpdateCardRequest) {
    setPending(true);
    try {
      const c = await api.updateCard(id, u);
      setCard(c);
      setErrors({});
      setEditing(false);
      announce(c.status === 'identified' ? `Saved. ${c.description}` : 'Saved. Some details are still missing.');
      heading.current?.focus();
    } catch (e) {
      setErrors(fromApi(e));
    } finally {
      setPending(false);
    }
  }

  if (!card) return <p role="status">Loading card…</p>;
  const processing = card.status === 'processing';

  return (
    <article className="stack" aria-labelledby="card-heading">
      <h1 id="card-heading" ref={heading} tabIndex={-1}>
        {processing ? 'Identifying your card…' : card.description}
      </h1>
      <div className="card-images">
        <figure>
          <img src={api.imageUrl(card.images.front)} alt={`Front of ${card.description}`} />
          <figcaption>Front</figcaption>
        </figure>
        <figure>
          <img src={api.imageUrl(card.images.back)} alt={`Back of ${card.description}`} />
          <figcaption>Back</figcaption>
        </figure>
      </div>

      {processing ? <p className="hint">This usually takes a few seconds.</p> : null}

      {card.status === 'identified' && !editing ? (
        <section className="card stack-sm" aria-label="Card information">
          <dl className="facts">
            <dt>Catalog</dt>
            <dd>{card.verified ? 'Matched to the card catalog' : 'Saved with the details you entered'}</dd>
            <dt>Grading</dt>
            <dd>
              {card.grading.graded
                ? `${[card.grading.company, card.grading.grade].filter(Boolean).join(' ')}${card.grading.certNumber ? `, cert ${card.grading.certNumber}` : ''}`
                : 'Raw (ungraded)'}
            </dd>
            {card.conditionNote ? (
              <>
                <dt>Condition</dt>
                <dd>{card.conditionNote}</dd>
              </>
            ) : null}
            <dt>Asking price</dt>
            <dd>{card.askingPrice ? formatPrice(card.askingPrice) : 'Not set'}</dd>
            <dt>Trade or sale</dt>
            <dd>{card.forTrade ? 'Available' : 'Not marked'}</dd>
          </dl>
          <button type="button" className="button secondary" onClick={() => setEditing(true)}>
            Edit card
          </button>
        </section>
      ) : null}

      {!processing && (editing || card.status === 'needs_review') ? <CardForm card={card} onSave={save} pending={pending} errors={errors} /> : null}

      <section className="card danger-zone stack-sm" aria-labelledby="delete-card-heading">
        <h2 id="delete-card-heading">Delete card</h2>
        <button type="button" className="button danger" onClick={() => dialog.current?.showModal()}>
          Delete this card…
        </button>
        <dialog ref={dialog} className="dialog" aria-labelledby="delete-card-title">
          <h2 id="delete-card-title">Delete this card?</h2>
          <p>The card and its photos will be permanently deleted.</p>
          <div className="actions">
            <button
              type="button"
              className="button danger"
              onClick={async () => {
                await api.deleteCard(id);
                dialog.current?.close();
                announce('Card deleted');
                router.push('/cards');
              }}
            >
              Delete permanently
            </button>
            <button type="button" className="button secondary" onClick={() => dialog.current?.close()}>
              Cancel
            </button>
          </div>
        </dialog>
      </section>
    </article>
  );
}
