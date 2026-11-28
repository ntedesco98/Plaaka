import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import type { ShowDetail, ShowSummary, ShowsWeekResponse } from '@plaaka/validation';
import { addDaysIso, weekStartOf } from '@plaaka/validation';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { a11yAudit } from './a11y';

const mockRouter = { push: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
const mockApi = { listShows: jest.fn(), getShow: jest.fn(), requestShowCorrection: jest.fn(), imageUrl: (p: string) => `https://api.test${p}` };
const mockSession = { me: null, loading: false, setMe: jest.fn(), signOut: jest.fn() };
jest.mock('@/lib/session', () => ({ useSession: () => mockSession }));
jest.mock('@/lib/api', () => ({
  get api() {
    return mockApi;
  },
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const { ShowsScreen } = require('@/screens/ShowsScreen');
const { ShowDetailScreen } = require('@/screens/ShowDetailScreen');
/* eslint-enable @typescript-eslint/no-require-imports */

const d = new Date();
const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const ws = weekStartOf(today);
const show: ShowSummary = {
  id: 's1',
  name: 'Lone Star Card Expo',
  status: 'scheduled',
  logoUrl: '/shows/s1/logo',
  logoIsPlaceholder: false,
  firstDay: ws,
  lastDay: addDaysIso(ws, 1),
  days: [
    { date: ws, opens: '09:00', closes: '17:00' },
    { date: addDaysIso(ws, 1), opens: '09:00', closes: '15:00' },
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
const week = (start: string, shows: ShowSummary[] = [show]): ShowsWeekResponse => ({ weekStart: start, weekEnd: addDaysIso(start, 6), mode: 'nearby', radius: { value: 100, unit: 'mi' }, shows });
const wrap = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

beforeEach(() => jest.clearAllMocks());

describe('show calendar (screen reader)', () => {
  it('days are headings, shows are buttons with full spoken descriptions; accessible', async () => {
    mockApi.listShows.mockResolvedValue(week(ws));
    const r = await wrap(<ShowsScreen />);
    await screen.findByRole('button', { name: /^Lone Star Card Expo, 9 AM to 5 PM, Dallas, TX, 1 mile away/ });
    expect(screen.getAllByRole('header').length).toBeGreaterThanOrEqual(8); // title + 7 days
    expect(a11yAudit(r.container)).toEqual([]);
  });

  it('the week title is adjustable: VoiceOver/TalkBack swipe up/down changes the week and announces it', async () => {
    const spy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    mockApi.listShows.mockImplementation(async (q: { weekStart: string }) => week(q.weekStart, []));
    await wrap(<ShowsScreen />);
    const title = await screen.findByLabelText(/^Week of /);
    expect(title.props.accessibilityRole).toBe('adjustable');
    await fireEvent(title, 'accessibilityAction', { nativeEvent: { actionName: 'increment' } });
    await waitFor(() => expect(mockApi.listShows).toHaveBeenLastCalledWith({ weekStart: addDaysIso(ws, 7) }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith(expect.stringMatching(/: 0 shows$/)));
    await fireEvent(title, 'accessibilityAction', { nativeEvent: { actionName: 'decrement' } });
    await waitFor(() => expect(mockApi.listShows).toHaveBeenLastCalledWith({ weekStart: ws }));
  });

  it('list view lists each show once with its date range', async () => {
    mockApi.listShows.mockResolvedValue(week(ws));
    await wrap(<ShowsScreen />);
    await screen.findByRole('radio', { name: 'List' });
    await fireEvent.press(screen.getByRole('radio', { name: 'List' }));
    expect(screen.getAllByRole('button', { name: /^Lone Star Card Expo/ })).toHaveLength(1);
    expect(screen.getByRole('button', { name: /Major show$/ })).toBeTruthy();
  });
});

describe('show detail', () => {
  const detail: ShowDetail = { ...show, addressLine: '2200 N Stemmons Fwy', postalCode: '75207', website: null, lat: 32.8, lng: -96.82, price: { amountMinor: 699, currency: 'CAD' }, registered: false };
  it('is accessible and shows hours, price and attendee count', async () => {
    mockApi.getShow.mockResolvedValue(detail);
    const r = await wrap(<ShowDetailScreen id="s1" />);
    await screen.findByText('CA$6.99 CAD');
    expect(screen.getByText('12 Plaaka attendees have registered.')).toBeTruthy();
    expect(screen.getByText(/Times are local to the show \(C[SD]T\)\./)).toBeTruthy();
    expect(screen.getByRole('image', { name: 'Lone Star Card Expo logo' })).toBeTruthy();
    expect(a11yAudit(r.container)).toEqual([]);
  });
});
