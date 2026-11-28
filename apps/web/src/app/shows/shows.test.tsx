import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ShowDetail, ShowSummary, ShowsWeekResponse } from '@plaaka/validation';
import { ApiError } from '@plaaka/api-client';
import { axeViolations } from '@/test/axe';

const push = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ push, replace: push }));
const search = vi.hoisted(() => ({ value: new URLSearchParams('week=2026-12-06') }));
vi.mock('next/navigation', () => ({ useRouter: () => router, useSearchParams: () => search.value, usePathname: () => '/shows' }));
const api = vi.hoisted(() => ({ listShows: vi.fn(), getShow: vi.fn(), requestShowCorrection: vi.fn(), listCards: vi.fn(), getRegistration: vi.fn(), register: vi.fn(), updateRegistration: vi.fn(), unregister: vi.fn(), imageUrl: (p: string) => `https://api.test${p}` }));
vi.mock('@/lib/api', () => ({ api }));

const { ShowsCalendar } = await import('./ShowsCalendar');
const { ShowDetailView } = await import('./[id]/ShowDetailView');
const { RegistrationPanel } = await import('./[id]/RegistrationPanel');

const lone: ShowSummary = {
  id: 's1',
  name: 'Lone Star Card Expo',
  status: 'scheduled',
  logoUrl: '/shows/s1/logo',
  logoIsPlaceholder: false,
  firstDay: '2026-12-05',
  lastDay: '2026-12-07',
  days: [
    { date: '2026-12-05', opens: '09:00', closes: '17:00' },
    { date: '2026-12-06', opens: '09:00', closes: '17:00' },
    { date: '2026-12-07', opens: '09:00', closes: '15:00' },
  ],
  timezone: 'America/Chicago',
  venueName: 'Dallas Market Hall',
  city: 'Dallas',
  region: 'TX',
  country: 'US',
  isMajor: true,
  distance: { mi: 1.2, km: 1.9 },
  attendeeCount: 12,
};
const fw: ShowSummary = { ...lone, id: 's2', name: 'Fort Worth Sunday Card Show', firstDay: '2026-12-06', lastDay: '2026-12-06', days: [{ date: '2026-12-06', opens: '10:00', closes: '15:00' }], city: 'Fort Worth', isMajor: false, distance: { mi: 31, km: 50 }, status: 'cancelled' };
const nearby: ShowsWeekResponse = { weekStart: '2026-12-06', weekEnd: '2026-12-12', mode: 'nearby', radius: { value: 100, unit: 'mi' }, shows: [lone, fw] };

beforeEach(() => {
  vi.clearAllMocks();
  api.listCards.mockResolvedValue({ cards: [], total: 0 });
  api.getRegistration.mockRejectedValue(new ApiError(404, 'not_registered', 'Not registered'));
  search.value = new URLSearchParams('week=2026-12-06');
  document.body.insertAdjacentHTML('beforeend', '<div id="sr-announcer"></div>');
});

describe('weekly calendar', () => {
  it('is seven labelled day sections a screen reader can jump between; accessible', async () => {
    api.listShows.mockResolvedValue(nearby);
    const { container } = render(<ShowsCalendar />);
    await screen.findByText('2 shows this week');
    const dayHeadings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    expect(dayHeadings).toEqual(['Sun, Dec 6', 'Mon, Dec 7', 'Tue, Dec 8', 'Wed, Dec 9', 'Thu, Dec 10', 'Fri, Dec 11', 'Sat, Dec 12']);
    const sunday = screen.getByRole('region', { name: 'Sun, Dec 6' });
    expect(within(sunday).getAllByRole('link').map((l) => l.textContent)).toEqual([
      'Lone Star Card Expo9 AM–5 PM · Dallas, TX · 1 mi away',
      'Fort Worth Sunday Card Show10 AM–3 PM · Fort Worth, TX · 31 mi awayCancelled',
    ]);
    expect(within(screen.getByRole('region', { name: 'Tue, Dec 8' })).getByText('No shows')).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('week buttons say which week they go to; changing week is announced', async () => {
    const user = userEvent.setup();
    api.listShows.mockResolvedValue(nearby);
    render(<ShowsCalendar />);
    await screen.findByText('2 shows this week');
    await user.click(screen.getByRole('button', { name: 'Next week, Dec 13–19, 2026' }));
    expect(push).toHaveBeenCalledWith('/shows?week=2026-12-13', { scroll: false });
    expect(screen.getByRole('button', { name: 'Previous week, Nov 29 – Dec 5, 2026' })).toBeInTheDocument();
  });

  it('list view gives each show once with its full dates; accessible', async () => {
    search.value = new URLSearchParams('week=2026-12-06&view=list');
    api.listShows.mockResolvedValue(nearby);
    const { container } = render(<ShowsCalendar />);
    const list = await screen.findByRole('list', { name: 'Dec 6–12, 2026' });
    const items = within(list).getAllByRole('link');
    expect(items).toHaveLength(2);
    expect(items[0]).toHaveTextContent('Dec 5–7, 2026');
    expect(items[0]).toHaveTextContent('Major show');
    expect(screen.getByRole('radio', { name: 'List' })).toBeChecked();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('without a location, explains that major shows are shown and how to see nearby ones', async () => {
    api.listShows.mockResolvedValue({ ...nearby, mode: 'major', radius: null, shows: [{ ...lone, distance: null }] });
    render(<ShowsCalendar />);
    expect(await screen.findByText(/Showing major shows across the USA and Canada/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Add your city or ZIP/postal code' })).toHaveAttribute('href', '/settings');
  });

  it('the distance can be changed', async () => {
    const user = userEvent.setup();
    api.listShows.mockResolvedValue(nearby);
    render(<ShowsCalendar />);
    await screen.findByText('2 shows this week');
    await user.selectOptions(screen.getByLabelText('Distance'), '250');
    await waitFor(() => expect(api.listShows).toHaveBeenLastCalledWith({ weekStart: '2026-12-06', radius: 250 }));
  });
});

describe('show detail', () => {
  const detail: ShowDetail = { ...lone, addressLine: '2200 N Stemmons Fwy', postalCode: '75207', website: 'https://example.com', lat: 32.8, lng: -96.82, price: { amountMinor: 499, currency: 'USD' }, registered: false };

  it('shows hours in the show’s time zone, venue, price, attendees; accessible', async () => {
    api.getShow.mockResolvedValue(detail);
    const { container } = render(<ShowDetailView id="s1" />);
    await screen.findByRole('heading', { level: 1, name: 'Lone Star Card Expo' });
    expect(screen.getByText('Saturday, December 5')).toBeInTheDocument();
    expect(screen.getByText(/Times are local to the show \(CST\)/)).toBeInTheDocument();
    expect(screen.getByText('$4.99 USD')).toBeInTheDocument();
    expect(screen.getByText(/12 Plaaka attendees have registered/)).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Lone Star Card Expo logo' })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });

  it('loads the map only when asked, with a title', async () => {
    const user = userEvent.setup();
    api.getShow.mockResolvedValue(detail);
    const { container } = render(<ShowDetailView id="s1" />);
    await screen.findByRole('heading', { level: 1 });
    expect(container.querySelector('iframe')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Show map' }));
    expect(screen.getByTitle('Map of Dallas Market Hall')).toBeInTheDocument();
  });

  it('cancelled shows say so prominently', async () => {
    api.getShow.mockResolvedValue({ ...detail, status: 'cancelled' });
    render(<ShowDetailView id="s1" />);
    expect(await screen.findByRole('note')).toHaveTextContent('This show has been cancelled.');
  });

  it('sends a correction request', async () => {
    const user = userEvent.setup();
    api.getShow.mockResolvedValue(detail);
    api.requestShowCorrection.mockResolvedValue({ status: 'received' });
    render(<ShowDetailView id="s1" />);
    await user.click(await screen.findByRole('button', { name: 'Request a correction or removal' }));
    expect(screen.getByLabelText('What do you need?')).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(screen.getByRole('alert')).toHaveTextContent('at least 10 characters');
    await user.type(screen.getByLabelText('Details'), 'Doors open at 8 AM on Saturday.');
    await user.click(screen.getByRole('button', { name: 'Send request' }));
    expect(api.requestShowCorrection).toHaveBeenCalledWith('s1', { kind: 'correction', message: 'Doors open at 8 AM on Saturday.' });
    expect(await screen.findByText(/We received your request/)).toBeInTheDocument();
  });
});

describe('registration (web)', () => {
  const detail = { ...lone, addressLine: null, postalCode: null, website: null, lat: 32.8, lng: -96.82, price: { amountMinor: 499, currency: 'USD' as const }, registered: false };
  const card = (id: string, description: string, forTrade: boolean) => ({ id, description, forTrade, status: 'identified' }) as never;

  it('pre-selects cards marked for trade; vendor needs a table number; accessible', async () => {
    const user = userEvent.setup();
    api.listCards.mockResolvedValue({ cards: [card('c1', '2018 Topps Chrome Shohei Ohtani #150', true), card('c2', '2003 Topps Chrome LeBron James #111', false)], total: 2 });
    api.register.mockResolvedValue({ showId: 's1', registeredAt: '2026-11-28T00:00:00Z', cardIds: ['c1'], vendor: { tableNumber: 'B12' }, prepay: null, pass: null, today: null, showEnded: false });
    const { container } = render(<RegistrationPanel show={detail} />);
    expect(await screen.findByLabelText('2018 Topps Chrome Shohei Ohtani #150')).toBeChecked();
    expect(screen.getByLabelText('2003 Topps Chrome LeBron James #111')).not.toBeChecked();
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByLabelText('I have a table at this show'));
    await user.click(screen.getByRole('button', { name: 'Register (free)' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Enter your table number');
    await user.type(screen.getByLabelText(/^Table number/), 'B12');
    await user.click(screen.getByRole('button', { name: 'Register (free)' }));
    expect(api.register).toHaveBeenCalledWith('s1', { cardIds: ['c1'], vendor: { tableNumber: 'B12' } });
    await waitFor(() => expect(screen.getByRole('heading', { name: 'You’re registered' })).toHaveFocus());
    expect(screen.getByText(/1 card will be visible/)).toHaveTextContent('vendor at table B12');
    expect(screen.getByText(/You’ll pay \$4.99 USD when you first check in/)).toBeInTheDocument();
  });

  it('signed-out visitors are asked to sign in', async () => {
    api.listCards.mockRejectedValue(new ApiError(401, 'unauthenticated', 'Sign in'));
    render(<RegistrationPanel show={detail} />);
    expect(await screen.findByRole('link', { name: 'Sign in to register' })).toHaveAttribute('href', '/login');
  });
});
