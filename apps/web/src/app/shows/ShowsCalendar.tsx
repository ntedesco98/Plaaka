'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useId, useRef, useState } from 'react';
import { addDaysIso, formatDateRange, formatDay, formatTime12, weekStartOf, type ShowSummary, type ShowsWeekResponse } from '@plaaka/validation';
import { api } from '@/lib/api';
import { announce } from '@/lib/announce';

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/**
 * Weekly show calendar (build prompt §7) with an accessible list alternative.
 * The calendar is seven day sections with headings, so screen-reader users can jump day by day;
 * the list view gives each show once, with its full dates.
 */
export function ShowsCalendar() {
  const router = useRouter();
  const params = useSearchParams();
  const today = todayIso();
  const weekStart = weekStartOf(params.get('week') ?? today);
  const [data, setData] = useState<ShowsWeekResponse | null>(null);
  // The view lives in the URL (?view=list), so it survives week changes and can be shared.
  const view: 'calendar' | 'list' = params.get('view') === 'list' ? 'list' : 'calendar';
  const [radius, setRadius] = useState<number | undefined>(undefined);
  const viewName = useId();
  const touchX = useRef<number | null>(null);
  const firstLoad = useRef(true);

  useEffect(() => {
    let cancelled = false;
    api
      .listShows({ weekStart, radius })
      .then((r) => {
        if (cancelled) return;
        setData(r);
        const label = `${formatDateRange(r.weekStart, r.weekEnd)}: ${r.shows.length} ${r.shows.length === 1 ? 'show' : 'shows'}`;
        if (!firstLoad.current) announce(label);
        firstLoad.current = false;
      })
      .catch(() => !cancelled && setData(null));
    return () => {
      cancelled = true;
    };
  }, [weekStart, radius]);

  const go = (start: string, v: 'calendar' | 'list' = view) => router.push(`/shows?week=${start}${v === 'list' ? '&view=list' : ''}`, { scroll: false });
  const prev = addDaysIso(weekStart, -7);
  const next = addDaysIso(weekStart, 7);
  const days = Array.from({ length: 7 }, (_, i) => addDaysIso(weekStart, i));

  return (
    <div className="stack">
      <h1>Card shows</h1>

      {/* Always rendered with a reserved height, so the calendar doesn't jump when data arrives (CLS). */}
      <div className="location-slot">
      {data ? (
        data.mode === 'nearby' ? (
          <div className="location-bar">
            <p>
              Shows within {data.radius!.value} {data.radius!.unit} of your location, nearest first.
            </p>
            <div className="field inline">
              <label htmlFor="radius">Distance</label>
              <select id="radius" value={data.radius!.value} onChange={(e) => setRadius(Number(e.target.value))}>
                {[25, 50, 100, 150, 250, 500].map((r) => (
                  <option key={r} value={r}>
                    {r} {data.radius!.unit}
                  </option>
                ))}
              </select>
            </div>
          </div>
        ) : (
          <p className="location-bar">
            Showing major shows across the USA and Canada. <Link href="/settings">Add your city or ZIP/postal code</Link> to see shows near you.
          </p>
        )
      ) : null}
      </div>

      <nav aria-label="Choose week" className="week-nav">
        <button type="button" className="button secondary" onClick={() => go(prev)} aria-label={`Previous week, ${formatDateRange(prev, addDaysIso(prev, 6))}`}>
          <span aria-hidden="true">←</span> Previous
        </button>
        <h2 className="week-title" id="week-title">
          {formatDateRange(weekStart, addDaysIso(weekStart, 6))}
        </h2>
        <button type="button" className="button secondary" onClick={() => go(next)} aria-label={`Next week, ${formatDateRange(next, addDaysIso(next, 6))}`}>
          Next <span aria-hidden="true">→</span>
        </button>
        {weekStart !== weekStartOf(today) ? (
          <button type="button" className="link-button" onClick={() => go(weekStartOf(today))}>
            This week
          </button>
        ) : null}
      </nav>

      <fieldset className="theme-switcher">
        <legend>View</legend>
        {(['calendar', 'list'] as const).map((v) => (
          <label key={v} className="theme-option">
            <input
              type="radio"
              name={viewName}
              checked={view === v}
              onChange={() => go(weekStart, v)}
            />
            <span>{v === 'calendar' ? 'Calendar' : 'List'}</span>
          </label>
        ))}
      </fieldset>

      {!data ? (
        <p role="status">Loading shows…</p>
      ) : (
        <div
          onTouchStart={(e) => (touchX.current = e.touches[0]?.clientX ?? null)}
          onTouchEnd={(e) => {
            const start = touchX.current;
            const end = e.changedTouches[0]?.clientX;
            touchX.current = null;
            if (start == null || end == null || Math.abs(end - start) < 60) return;
            go(end < start ? next : prev); // swipe left → next week
          }}
        >
          <p className="hint" role="status">
            {data.shows.length} {data.shows.length === 1 ? 'show' : 'shows'} this week
          </p>
          {view === 'calendar' ? (
            <div className="week-grid" aria-labelledby="week-title">
              {days.map((d) => {
                const todays = data.shows.filter((s) => s.days.some((x) => x.date === d) || (s.days.length === 0 && s.firstDay <= d && s.lastDay >= d));
                const id = `day-${d}`;
                return (
                  <section key={d} aria-labelledby={id} className={`day ${d === today ? 'today' : ''}`}>
                    <h3 id={id}>
                      {formatDay(d)}
                      {d === today ? <span className="today-tag"> · Today</span> : null}
                    </h3>
                    {todays.length ? (
                      <ul>
                        {todays.map((s) => (
                          <li key={s.id}>
                            <ShowChip show={s} day={d} />
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="hint">No shows</p>
                    )}
                  </section>
                );
              })}
            </div>
          ) : data.shows.length ? (
            <ol className="show-list" aria-labelledby="week-title">
              {data.shows.map((s) => (
                <li key={s.id}>
                  <ShowRow show={s} />
                </li>
              ))}
            </ol>
          ) : (
            <p>No shows this week. Try the next week{data.mode === 'nearby' ? ' or a larger distance' : ''}.</p>
          )}
        </div>
      )}
    </div>
  );
}

const statusText = (s: ShowSummary) => (s.status === 'cancelled' ? 'Cancelled' : s.status === 'postponed' ? 'Postponed' : null);
const distanceText = (s: ShowSummary, unit: 'mi' | 'km' = 'mi') => {
  if (!s.distance) return null;
  const v = unit === 'mi' ? s.distance.mi : s.distance.km;
  return v < 1 ? `under 1 ${unit} away` : `${Math.round(v)} ${unit} away`;
};

function ShowChip({ show, day }: { show: ShowSummary; day: string }) {
  const d = show.days.find((x) => x.date === day);
  const hours = d?.opens ? `${formatTime12(d.opens)}${d.closes ? `–${formatTime12(d.closes)}` : ''}` : null;
  const status = statusText(show);
  return (
    <Link href={`/shows/${show.id}`} className="show-chip">
      <img src={api.imageUrl(show.logoUrl)} alt="" width={40} height={40} loading="lazy" />
      <span>
        <span className="show-name">{show.name}</span>
        <span className="show-meta">
          {[hours, `${show.city}, ${show.region}`, distanceText(show)].filter(Boolean).join(' · ')}
        </span>
        {status ? <span className="badge cancelled">{status}</span> : null}
      </span>
    </Link>
  );
}

function ShowRow({ show }: { show: ShowSummary }) {
  const status = statusText(show);
  return (
    <Link href={`/shows/${show.id}`} className="show-row">
      <img src={api.imageUrl(show.logoUrl)} alt="" width={56} height={56} loading="lazy" />
      <span className="stack-xs">
        <span className="show-name">{show.name}</span>
        <span>{formatDateRange(show.firstDay, show.lastDay)}</span>
        <span className="show-meta">{[`${show.venueName}, ${show.city}, ${show.region}`, distanceText(show), show.isMajor ? 'Major show' : null].filter(Boolean).join(' · ')}</span>
        {status ? <span className="badge cancelled">{status}</span> : null}
      </span>
    </Link>
  );
}
