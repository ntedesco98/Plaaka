/* eslint-disable @typescript-eslint/no-require-imports -- jest.mock factories must require lazily */
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo, Alert } from 'react-native';
import type { ConversationResponse, ShowListing } from '@plaaka/validation';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { a11yAudit } from './a11y';

const mockStore = new Map<string, string>();
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 'x',
  getItemAsync: async (k: string) => mockStore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => void mockStore.set(k, v),
  deleteItemAsync: async (k: string) => void mockStore.delete(k),
}));
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(require('crypto').randomBytes(n)) }));
jest.mock('expo-localization', () => ({ getLocales: () => [{ regionCode: 'US' }] }));
const mockLocation = {
  Accuracy: { Highest: 6 },
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getCurrentPositionAsync: jest.fn(async () => ({ coords: { latitude: 32.7755, longitude: -96.8017, accuracy: 10 }, timestamp: Date.now(), mocked: false })),
};
jest.mock('expo-location', () => mockLocation);
const mockRouter = { push: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter, useFocusEffect: (fn: () => void) => require('react').useEffect(fn, [fn]) }));
const mockSession = { me: { id: '01900000-0000-7000-8000-0000000000aa', username: 'buyer' }, loading: false, setMe: jest.fn(), signOut: jest.fn() };
jest.mock('@/lib/session', () => ({ useSession: () => mockSession }));
const mockApi = {
  searchShow: jest.fn(),
  listingOwners: jest.fn(),
  startConversation: jest.fn(),
  setChatKey: jest.fn(async () => ({ keyId: '01900000-0000-7000-8000-00000000k001', publicKey: 'x' })),
  getConversation: jest.fn(),
  listMessages: jest.fn(),
  sendMessage: jest.fn(),
  block: jest.fn(),
  report: jest.fn(),
  imageUrl: (p: string) => `https://api.test${p}`,
  imageHeaders: async () => ({ authorization: 'Bearer t' }),
};
jest.mock('@/lib/api', () => ({
  get api() {
    return mockApi;
  },
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const crypto = require('@plaaka/chat-crypto') as typeof import('@plaaka/chat-crypto');
const { ShowSearchScreen } = require('@/screens/ShowSearchScreen');
const { ListingScreen } = require('@/screens/ListingScreen');
const { ChatScreen, parseMeetupTime } = require('@/screens/ChatScreen');
const { SAFETY_TIP, forgetChatKey } = require('@/lib/chat');
const { ApiError } = require('@plaaka/api-client');
/* eslint-enable @typescript-eslint/no-require-imports */

// eslint-disable-next-line @typescript-eslint/no-require-imports
const rand = (n: number) => new Uint8Array(require('crypto').randomBytes(n));
const wrap = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);
let spy: jest.SpyInstance;
beforeEach(() => {
  jest.clearAllMocks();
  spy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
});

const listing: ShowListing = { key: 'i_abcdefghijklmnopqrstuv', name: 'Shohei Ohtani', title: '2018 Topps Chrome #150 · Refractor', category: 'sports', sportOrGame: 'Baseball', year: 2018, imageUrl: null, ownerCount: 3, vendorCount: 1, lowestPrice: { amountMinor: 12000, currency: 'USD' } };

describe('in-show search (mobile)', () => {
  it('announces the result count; each merged listing is one button with a full description; accessible', async () => {
    mockApi.searchShow.mockResolvedValue({ listings: [listing], total: 1, limit: 50, offset: 0 });
    const r = await wrap(<ShowSearchScreen showId="s1" />);
    const btn = await screen.findByRole('button', { name: 'Shohei Ohtani, 2018 Topps Chrome #150 · Refractor. 3 attendees have it, 1 vendor, from $120' });
    expect(spy).toHaveBeenCalledWith('1 listing found');
    expect(a11yAudit(r.container)).toEqual([]);
    await fireEvent.press(btn);
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/shows/[id]/listing/[key]', params: { id: 's1', key: listing.key } });
  });

  it('sends name and filters to the server (ranking and matching happen there)', async () => {
    mockApi.searchShow.mockResolvedValue({ listings: [], total: 0, limit: 50, offset: 0 });
    await wrap(<ShowSearchScreen showId="s1" />);
    await waitFor(() => expect(mockApi.searchShow).toHaveBeenCalledTimes(1));
    await fireEvent.changeText(screen.getByLabelText('Player, character or card name'), 'ohtani');
    await fireEvent.press(screen.getByRole('button', { name: 'Filters' }));
    await fireEvent.press(screen.getByRole('radio', { name: 'Graded' }));
    await fireEvent(screen.getByLabelText('Vendors only'), 'valueChange', true);
    await fireEvent.changeText(screen.getByLabelText(/^Price to/), '150');
    await fireEvent.changeText(screen.getByLabelText(/^Year from/), '2018');
    await fireEvent.press(screen.getByRole('button', { name: 'Apply filters' }));
    await waitFor(() => expect(mockApi.searchShow).toHaveBeenCalledTimes(2));
    expect(mockApi.searchShow.mock.calls[1][1]).toMatchObject({ q: 'ohtani', graded: 'graded', vendorsOnly: true, priceMax: 15000, yearFrom: 2018 });
    expect(spy).toHaveBeenCalledWith('0 listings found');
  });
});

describe('owners list', () => {
  it('vendor badge is text (not color only); Message opens the chat', async () => {
    mockApi.listingOwners.mockResolvedValue({
      listing,
      owners: [{ userId: 'u-vendor', username: 'cardking', vendor: { tableNumber: 'B12' }, cardId: 'c1', description: 'Ohtani PSA 10', images: { front: '/f', back: '/b', frontThumb: '/ft', backThumb: '/bt' }, grading: { graded: true, company: 'PSA', grade: '10', certNumber: '12345678' }, conditionNote: null, askingPrice: { amountMinor: 45000, currency: 'USD' } }],
    });
    mockApi.startConversation.mockResolvedValue({ id: 'conv1' });
    const r = await wrap(<ListingScreen showId="s1" listingKey={listing.key} />);
    expect(await screen.findByLabelText('Vendor, table B12')).toBeTruthy();
    expect(screen.getByText('Grade: PSA 10, cert 12345678')).toBeTruthy();
    expect(screen.getByText('Asking $450 USD')).toBeTruthy();
    expect(spy).toHaveBeenCalledWith('1 attendee has this card');
    expect(a11yAudit(r.container)).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'Message cardking' }));
    await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/shows/[id]/chat/[cid]', params: { id: 's1', cid: 'conv1' } }));
  });
});

describe('encrypted chat (mobile)', () => {
  const me = mockSession.me.id;
  const myKeyId = '01900000-0000-7000-8000-00000000k001';
  const peerKeyId = '01900000-0000-7000-8000-00000000k002';
  const peer = crypto.generateKeyPair(rand);
  const conv = (o: Partial<ConversationResponse> = {}): ConversationResponse => ({ id: 'conv1', showId: 's1', peer: { userId: 'u-vendor', username: 'cardking', vendor: { tableNumber: 'B12' }, key: { keyId: peerKeyId, publicKey: crypto.toBase64(peer.publicKey) } }, lastMessageAt: null, blocked: false, ...o });

  /** What the peer's phone would send, encrypted to the key this device registered. */
  const fromPeer = (id: string, payload: Parameters<typeof crypto.seal>[1]) => {
    const myPub = crypto.publicKeyFor(crypto.fromBase64(mockStore.get('plaaka.chatkey.v1')!));
    const key = crypto.conversationKey(peer.secretKey, myPub, 'conv1');
    return { id, senderId: 'u-vendor', senderKeyId: peerKeyId, recipientKeyId: myKeyId, sentAt: '2026-12-05T16:10:00Z', ...crypto.seal(key, payload, { conversationId: 'conv1', senderId: 'u-vendor', senderKeyId: peerKeyId, recipientKeyId: myKeyId }, rand) };
  };

  // This device's key: fixed for the file so the "peer" can encrypt to it.
  const device = crypto.generateKeyPair(rand);
  beforeEach(async () => {
    await forgetChatKey();
    mockStore.set('plaaka.chatkey.v1', crypto.toBase64(device.secretKey));
  });

  it('generates the key on the device, stores only the secret in secure storage, and uploads only the public key', async () => {
    mockStore.clear();
    mockApi.getConversation.mockResolvedValue(conv());
    mockApi.listMessages.mockResolvedValue({ messages: [], canSend: true, reason: null });
    await wrap(<ChatScreen conversationId="conv1" />);
    await screen.findByText(SAFETY_TIP); // first-message safety tip
    const secret = mockStore.get('plaaka.chatkey.v1')!;
    expect(crypto.fromBase64(secret)).toHaveLength(32);
    const uploaded = (mockApi.setChatKey.mock.calls as unknown as string[][])[0]![0];
    expect(uploaded).toBe(crypto.toBase64(crypto.publicKeyFor(crypto.fromBase64(secret))));
    expect(uploaded).not.toBe(secret);
  });

  it('decrypts the peer’s messages, announces them, and sends only ciphertext with a fresh location fix', async () => {
    mockApi.getConversation.mockResolvedValue(conv());
    mockApi.listMessages.mockImplementation(async () => ({ messages: [], canSend: true, reason: null }));
    await wrap(<ChatScreen conversationId="conv1" />);
    await screen.findByText(SAFETY_TIP);
    // The peer's message arrives on the next poll.
    mockApi.listMessages.mockResolvedValueOnce({ messages: [fromPeer('01900000-0000-7000-8000-0000000000m1', { type: 'text', text: 'Still have the Ohtani at B12' })], canSend: true, reason: null });
    await act(async () => {
      await new Promise((r) => setTimeout(r, 4200));
    });
    await screen.findByLabelText(/^cardking, .*: Still have the Ohtani at B12$/);
    expect(spy).toHaveBeenCalledWith('cardking: Still have the Ohtani at B12');

    mockApi.sendMessage.mockImplementation(async (_id: string, b: { ciphertext: string }) => ({ id: '01900000-0000-7000-8000-0000000000m2', senderId: me, senderKeyId: myKeyId, recipientKeyId: peerKeyId, ciphertext: b.ciphertext, nonce: 'n', sentAt: '2026-12-05T16:11:00Z' }));
    await fireEvent.changeText(screen.getByLabelText('Message'), 'On my way');
    await fireEvent.press(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(mockApi.sendMessage).toHaveBeenCalled());
    const body = (mockApi.sendMessage.mock.calls as unknown as Array<[string, { ciphertext: string; nonce: string; fix: unknown }]>)[0]![1];
    expect(body.fix).toMatchObject({ lat: 32.7755, mocked: false });
    expect(JSON.stringify(body)).not.toContain('On my way');
    // The peer can decrypt it.
    const myPub = crypto.publicKeyFor(crypto.fromBase64(mockStore.get('plaaka.chatkey.v1')!));
    expect(crypto.open(crypto.conversationKey(peer.secretKey, myPub, 'conv1'), body, { conversationId: 'conv1', senderId: me, senderKeyId: myKeyId, recipientKeyId: peerKeyId })).toEqual({ type: 'text', text: 'On my way' });
  }, 15000);

  it('outside the zone the chat is read-only, with the reason as an alert', async () => {
    mockApi.getConversation.mockResolvedValue(conv());
    mockApi.listMessages.mockResolvedValue({ messages: [], canSend: false, reason: 'outside_zone' });
    const r = await wrap(<ChatScreen conversationId="conv1" />);
    expect(await screen.findByText('You’re outside the show zone. This chat is read-only until you’re back inside.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Send' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(screen.getByRole('button', { name: 'Propose a meetup' }).props.accessibilityState).toMatchObject({ disabled: true });
    expect(a11yAudit(r.container)).toEqual([]);
  });

  it('meetup proposals carry the safety tip, both in the form and on the message', async () => {
    mockApi.getConversation.mockResolvedValue(conv());
    mockApi.listMessages.mockResolvedValue({ messages: [fromPeer('01900000-0000-7000-8000-0000000000m3', { type: 'meetup', at: '2026-12-05T17:30:00Z', spot: 'Table B12' })], canSend: true, reason: null });
    await wrap(<ChatScreen conversationId="conv1" />);
    const bubble = await screen.findByLabelText(/Meetup proposal: .* at Table B12\. Safety tip:/);
    expect(bubble).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Propose a meetup' }));
    expect(screen.getAllByText(SAFETY_TIP).length).toBeGreaterThanOrEqual(2);
    await fireEvent.press(screen.getByRole('button', { name: 'Send proposal' }));
    expect(await screen.findByLabelText('Time, error: Enter a time like 3:30 PM')).toBeTruthy();
    expect(spy).toHaveBeenCalledWith('Enter a time like 3:30 PM');
  });

  it('block asks for confirmation; ended shows drop the chat from memory', async () => {
    const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => undefined);
    mockApi.getConversation.mockResolvedValue(conv());
    mockApi.listMessages.mockResolvedValue({ messages: [], canSend: true, reason: null });
    const first = await wrap(<ChatScreen conversationId="conv1" />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Block cardking' }));
    expect(alert.mock.calls[0]![0]).toBe('Block cardking?');
    first.unmount();
    mockApi.getConversation.mockRejectedValue(new ApiError(404, 'not_found', 'This chat is no longer available.'));
    await wrap(<ChatScreen conversationId="conv1" />);
    expect(await screen.findByText('This chat is no longer available.')).toBeTruthy();
  });

  it('parses meetup times', () => {
    const base = new Date('2026-12-05T08:00:00');
    expect(parseMeetupTime('3:30 PM', base)?.getHours()).toBe(15);
    expect(parseMeetupTime('15:05', base)?.getMinutes()).toBe(5);
    expect(parseMeetupTime('12am', base)?.getHours()).toBe(0);
    expect(parseMeetupTime('25:00', base)).toBeNull();
    expect(parseMeetupTime('soon', base)).toBeNull();
  });
});
