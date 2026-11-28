'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { ApiError } from '@plaaka/api-client';
import type { CardListQuery, CardResponse } from '@plaaka/validation';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';

const STATUS: Record<CardResponse['status'], string> = { processing: 'Identifying', needs_review: 'Needs details', identified: '', failed: 'Failed' };

export function Portfolio() {
  const router = useRouter();
  const [cards, setCards] = useState<CardResponse[] | null>(null);
  const [total, setTotal] = useState(0);
  const [view, setView] = useState<'grid' | 'list'>('grid');
  const [filters, setFilters] = useState<Partial<CardListQuery>>({ sort: 'newest' });
  const [draft, setDraft] = useState<Partial<CardListQuery>>({ sort: 'newest' });
  const viewName = useId();

  useEffect(() => {
    let cancelled = false;
    api
      .listCards(filters)
      .then((r) => {
        if (cancelled) return;
        setCards(r.cards);
        setTotal(r.total);
        announce(`${r.total} ${r.total === 1 ? 'card' : 'cards'} found`);
      })
      .catch((e: unknown) => {
        if (e instanceof ApiError && e.status === 401) router.replace('/login');
      });
    return () => {
      cancelled = true;
    };
  }, [filters, router]);

  function apply(e: FormEvent) {
    e.preventDefault();
    setFilters(draft);
  }
  const set = (k: keyof CardListQuery) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setDraft((d) => ({ ...d, [k]: e.target.value || undefined }));

  return (
    <div className="stack">
      <div className="page-head">
        <h1>My cards</h1>
        <Link href="/cards/new" className="button primary">
          Add a card
        </Link>
      </div>

      <form role="search" aria-label="Search and filter your cards" onSubmit={apply} className="filters">
        <div className="field">
          <label htmlFor="q">Search</label>
          <input id="q" type="search" placeholder="Player, character, set…" value={draft.q ?? ''} onChange={set('q')} />
        </div>
        <div className="field">
          <label htmlFor="category">Category</label>
          <select id="category" value={draft.category ?? ''} onChange={set('category')}>
            <option value="">All</option>
            <option value="sports">Sports</option>
            <option value="tcg">Trading card games</option>
            <option value="non_sports">Non-sports</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="year">Year</label>
          <input id="year" inputMode="numeric" value={draft.year ?? ''} onChange={set('year')} />
        </div>
        <div className="field">
          <label htmlFor="setName">Set</label>
          <input id="setName" value={draft.setName ?? ''} onChange={set('setName')} />
        </div>
        <div className="field">
          <label htmlFor="parallel">Parallel</label>
          <input id="parallel" value={draft.parallel ?? ''} onChange={set('parallel')} />
        </div>
        <div className="field">
          <label htmlFor="graded">Graded</label>
          <select id="graded" value={draft.graded ?? ''} onChange={set('graded')}>
            <option value="">Graded or raw</option>
            <option value="true">Graded only</option>
            <option value="false">Raw only</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="status">Status</label>
          <select id="status" value={draft.status ?? ''} onChange={set('status')}>
            <option value="">Any</option>
            <option value="needs_review">Needs details</option>
            <option value="identified">Identified</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="sort">Sort by</label>
          <select id="sort" value={draft.sort ?? 'newest'} onChange={set('sort')}>
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="name">Name</option>
            <option value="year">Year</option>
            <option value="price">Asking price</option>
          </select>
        </div>
        <button type="submit" className="button secondary">
          Apply
        </button>
      </form>

      <div className="toolbar">
        <p className="hint" aria-hidden="true">
          {total} {total === 1 ? 'card' : 'cards'}
        </p>
        <fieldset className="theme-switcher">
          <legend>View</legend>
          {(['grid', 'list'] as const).map((v) => (
            <label key={v} className="theme-option">
              <input type="radio" name={viewName} checked={view === v} onChange={() => setView(v)} />
              <span>{v === 'grid' ? 'Grid' : 'List'}</span>
            </label>
          ))}
        </fieldset>
      </div>

      {cards === null ? (
        <p role="status">Loading your cards…</p>
      ) : cards.length === 0 ? (
        <p>No cards match. {filters.q || filters.category ? 'Try different filters, or ' : ''}<Link href="/cards/new">add a card</Link>.</p>
      ) : (
        <ul className={view === 'grid' ? 'card-grid' : 'card-list'}>
          {cards.map((c) => (
            <li key={c.id}>
              <Link href={`/cards/${c.id}`} className="card-tile">
                {/* Decorative here: the link text below is the card's full description. */}
                <img src={api.imageUrl(c.images.frontThumb)} alt="" loading="lazy" width={240} height={336} />
                <span className="card-tile-text">
                  <span className="card-desc">{c.description}</span>
                  {STATUS[c.status] ? (
                    <span className={`badge ${c.status}`}>
                      <span aria-hidden="true">● </span>
                      {STATUS[c.status]}
                    </span>
                  ) : null}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
