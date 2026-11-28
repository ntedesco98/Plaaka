import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import type { ShowDetail } from '@plaaka/validation';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { a11yAudit } from './a11y';

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn(), replace: jest.fn() }) }));
const mockLocation = {
  Accuracy: { Highest: 6 },
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getCurrentPositionAsync: jest.fn(async () => ({ coords: { latitude: 32.7755, longitude: -96.8017, accuracy: 12 }, timestamp: Date.now(), mocked: false })),
};
jest.mock('expo-location', () => mockLocation);
const mockApi = {
  listCards: jest.fn(),
  getRegistration: jest.fn(),
  register: jest.fn(),
  updateRegistration: jest.fn(),
  checkIn: jest.fn(),
  presence: jest.fn(),
};
jest.mock('@/lib/api', () => ({
  get api() {
    return mockApi;
  },
}));
const mockSession = { me: { id: 'u1' }, loading: false, setMe: jest.fn(), signOut: jest.fn() };
jest.mock('@/lib/session', () => ({ useSession: () => mockSession }));

/* eslint-disable @typescript-eslint/no-require-imports */
const { ShowAttendance } = require('@/screens/ShowAttendance');
const { PresenceWatcher, describeCheckin } = require('@/lib/checkin');
const { ApiError } = require('@plaaka/api-client');
/* eslint-enable @typescript-eslint/no-require-imports */

const show: ShowDetail = {
  id: 's1',
  name: 'Lone Star Card Expo',
  status: 'scheduled',
  logoUrl: '/shows/s1/logo',
  logoIsPlaceholder: false,
  firstDay: '2026-12-05',
  lastDay: '2026-12-06',
  days: [],
  timezone: 'America/Chicago',
  venueName: 'Hall',
  city: 'Dallas',
  region: 'TX',
  country: 'US',
  isMajor: true,
  distance: null,
  attendeeCount: 3,
  addressLine: null,
  postalCode: null,
  website: null,
  lat: 32.77,
  lng: -96.8,
  price: { amountMinor: 499, currency: 'USD' },
  registered: false,
};
const reg = { showId: 's1', registeredAt: '2026-11-28T00:00:00Z', cardIds: ['c1'], vendor: null, prepay: null, pass: null, today: null, showEnded: false };
const wrap = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);
let spy: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  spy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  mockApi.listCards.mockResolvedValue({ cards: [{ id: 'c1', description: '2018 Topps Chrome Shohei Ohtani #150', status: 'identified', forTrade: true }, { id: 'c2', description: '2003 Topps Chrome LeBron James #111', status: 'identified', forTrade: false }], total: 2 });
});

describe('registration (mobile)', () => {
  it('cards marked for trade are pre-selected; registering is announced; accessible', async () => {
    mockApi.getRegistration.mockRejectedValue(new ApiError(404, 'not_registered', 'x'));
    mockApi.register.mockResolvedValue(reg);
    const r = await wrap(<ShowAttendance show={show} />);
    const ohtani = await screen.findByLabelText('2018 Topps Chrome Shohei Ohtani #150');
    expect(ohtani.props.value).toBe(true);
    expect(screen.getByLabelText('2003 Topps Chrome LeBron James #111').props.value).toBe(false);
    expect(a11yAudit(r.container)).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'Register (free)' }));
    await waitFor(() => expect(mockApi.register).toHaveBeenCalledWith('s1', { cardIds: ['c1'], vendor: null }));
    expect(spy).toHaveBeenCalledWith('You’re registered for Lone Star Card Expo');
  });
});

describe('check-in (mobile)', () => {
  it('sends a fresh fix (with the mock-location flag) and announces "You’re checked in to [Show]"', async () => {
    mockApi.getRegistration.mockResolvedValue(reg);
    mockApi.checkIn.mockResolvedValue({ status: 'checked_in', accessUntil: '2026-12-05T23:00:00Z', charged: true });
    mockApi.presence.mockResolvedValue({ inZone: true, accessActive: true, accessUntil: '2026-12-05T23:00:00Z', canMessage: true, reason: null });
    await wrap(<ShowAttendance show={show} />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Check in' }));
    await waitFor(() => expect(mockApi.checkIn).toHaveBeenCalled());
    expect(mockApi.checkIn.mock.calls[0][1]).toMatchObject({ lat: 32.7755, lng: -96.8017, accuracyM: 12, mocked: false });
    expect(spy).toHaveBeenCalledWith('You’re checked in to Lone Star Card Expo. Your show pass is paid.');
    await screen.findByText('✓ Checked in today');
  });

  it('payment required: offers "Unlock show", and the web link only when the server allows it', async () => {
    mockApi.getRegistration.mockResolvedValue(reg);
    mockApi.checkIn.mockResolvedValue({ status: 'payment_required', entryToken: 't'.repeat(20), storeProductId: 'show_pass_us', price: { amountMinor: 499, currency: 'USD' }, webPurchaseUrl: null, failureCode: null });
    await wrap(<ShowAttendance show={show} />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Check in' }));
    await screen.findByRole('button', { name: 'Unlock show for $4.99 USD' });
    expect(screen.queryByRole('button', { name: 'Buy on plaaka.com' })).toBeNull();
    expect(spy).toHaveBeenCalledWith('You’re at Lone Star Card Expo. Unlock the show to see everyone’s cards.');
  });

  it('rejections are announced and shown as an alert', async () => {
    mockApi.getRegistration.mockResolvedValue(reg);
    mockApi.checkIn.mockResolvedValue({ status: 'rejected', reason: 'outside_zone', message: 'You’re not at the show yet. Check in when you arrive.', distanceM: 650, opensAt: null });
    await wrap(<ShowAttendance show={show} />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Check in' }));
    await screen.findByRole('alert');
    expect(spy).toHaveBeenCalledWith('You’re not at the show yet. Check in when you arrive. You’re about 650 meters from the show area.');
  });
});

describe('presence announcements', () => {
  it('announces leaving and re-entering the zone, once each', async () => {
    const results = [true, true, false, false, true].map((inZone) => ({ inZone, accessActive: true, accessUntil: null, canMessage: inZone, reason: inZone ? null : 'outside_zone' }));
    const w = new PresenceWatcher('s1', jest.fn(), async () => ({ lat: 1, lng: 1, accuracyM: 5, fixAt: new Date().toISOString(), mocked: false, platform: 'ios' }), async () => results.shift()!);
    for (let i = 0; i < 5; i++) await w.tick();
    const msgs = spy.mock.calls.map((c) => c[0]);
    expect(msgs).toEqual(['You’ve left the show zone. Messaging is paused.', 'You’re back in the show zone. Messaging is on.']);
  });

  it('declined-card wording', () => {
    expect(describeCheckin({ status: 'payment_required', failureCode: 'card_declined' }, 'X')).toBe('Your saved card was declined. Unlock the show to continue.');
  });
});
