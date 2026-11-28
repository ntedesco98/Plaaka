import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD');

export const showsQuery = z.object({
  /** First day (Sunday) of the week to show. Defaults to the current week. */
  weekStart: isoDate.optional(),
  lat: z.coerce.number().min(-90).max(90).optional(),
  lng: z.coerce.number().min(-180).max(180).optional(),
  radius: z.coerce.number().min(5).max(800).optional(),
  unit: z.enum(['mi', 'km']).optional(),
});
export type ShowsQuery = z.infer<typeof showsQuery>;

export const showDay = z.object({ date: isoDate, opens: z.string().nullable(), closes: z.string().nullable() });

export const showSummary = z.object({
  id: z.string(),
  name: z.string(),
  status: z.enum(['scheduled', 'postponed', 'cancelled']),
  logoUrl: z.string(),
  logoIsPlaceholder: z.boolean(),
  firstDay: isoDate,
  lastDay: isoDate,
  days: z.array(showDay),
  timezone: z.string(),
  venueName: z.string(),
  city: z.string(),
  region: z.string(),
  country: z.enum(['US', 'CA']),
  isMajor: z.boolean(),
  distance: z.object({ mi: z.number(), km: z.number() }).nullable(),
  attendeeCount: z.number(),
});
export type ShowSummary = z.infer<typeof showSummary>;

export const showsWeekResponse = z.object({
  weekStart: isoDate,
  weekEnd: isoDate,
  /** "nearby": sorted by distance then date. "major": no location, major shows across the USA and Canada. */
  mode: z.enum(['nearby', 'major']),
  radius: z.object({ value: z.number(), unit: z.enum(['mi', 'km']) }).nullable(),
  shows: z.array(showSummary),
});
export type ShowsWeekResponse = z.infer<typeof showsWeekResponse>;

export const showDetail = showSummary.extend({
  addressLine: z.string().nullable(),
  postalCode: z.string().nullable(),
  website: z.string().nullable(),
  lat: z.number(),
  lng: z.number(),
  /** Show fee, set by the show's country (build prompt §8). */
  price: z.object({ amountMinor: z.number(), currency: z.enum(['USD', 'CAD']) }),
  registered: z.boolean(),
});
export type ShowDetail = z.infer<typeof showDetail>;

export const correctionRequest = z.object({
  kind: z.enum(['correction', 'removal']),
  message: z.string().trim().min(10, 'Tell us what needs to change (at least 10 characters)').max(2000),
  email: z.string().trim().toLowerCase().email().max(254).optional().or(z.literal('').transform(() => undefined)),
});

export const notificationItem = z.object({
  id: z.string(),
  showId: z.string().nullable(),
  kind: z.string(),
  message: z.string(),
  read: z.boolean(),
  createdAt: z.string(),
});

/** Sunday of the week containing `date` (US/Canadian calendars start on Sunday). */
export function weekStartOf(date: string): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - d.getUTCDay());
  return d.toISOString().slice(0, 10);
}

export function addDaysIso(date: string, n: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** "9:00 AM" style, from "09:00" or "09:00:00". */
export function formatTime12(t: string | null): string | null {
  if (!t) return null;
  const [h, m] = t.split(':').map(Number) as [number, number];
  const suffix = h >= 12 ? 'PM' : 'AM';
  const hh = h % 12 === 0 ? 12 : h % 12;
  return m ? `${hh}:${String(m).padStart(2, '0')} ${suffix}` : `${hh} ${suffix}`;
}

/** "Sat, Dec 5" for an ISO date (calendar day, no time zone shifting). */
export function formatDay(date: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', month: 'short', day: 'numeric' }): string {
  return new Intl.DateTimeFormat('en-US', { ...opts, timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
}

/** "Dec 5–7, 2026" / "Dec 30, 2026 – Jan 1, 2027". */
export function formatDateRange(first: string, last: string): string {
  const f = new Date(`${first}T00:00:00Z`);
  const l = new Date(`${last}T00:00:00Z`);
  const md = (d: Date) => new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' }).format(d);
  if (first === last) return `${md(f)}, ${f.getUTCFullYear()}`;
  if (f.getUTCFullYear() !== l.getUTCFullYear()) return `${md(f)}, ${f.getUTCFullYear()} – ${md(l)}, ${l.getUTCFullYear()}`;
  if (f.getUTCMonth() === l.getUTCMonth()) return `${md(f)}–${l.getUTCDate()}, ${f.getUTCFullYear()}`;
  return `${md(f)} – ${md(l)}, ${f.getUTCFullYear()}`;
}

/** Short time-zone label for a show ("CST", "EST", "MT"), for "times are local to the show". */
export function tzAbbreviation(timezone: string, date: string): string {
  const parts = new Intl.DateTimeFormat('en-US', { timeZone: timezone, timeZoneName: 'short' }).formatToParts(new Date(`${date}T12:00:00Z`));
  return parts.find((p) => p.type === 'timeZoneName')?.value ?? timezone;
}
