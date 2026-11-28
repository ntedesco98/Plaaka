import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import type { Frame } from '@plaaka/card-vision';
import type { CardResponse } from '@plaaka/validation';
import { CaptureController } from '@/lib/capture-controller';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { a11yAudit } from './a11y';

const mockRouter = { push: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => {
  const { useEffect } = jest.requireActual('react');
  return { useRouter: () => mockRouter, useFocusEffect: (cb: () => void) => useEffect(cb, [cb]) };
});
const mockApi = {
  listCards: jest.fn(),
  getCard: jest.fn(),
  updateCard: jest.fn(),
  deleteCard: jest.fn(),
  imageUrl: (p: string) => `https://api.test${p}`,
  imageHeaders: async () => ({ authorization: 'Bearer t' }),
};
jest.mock('@/lib/api', () => ({
  get api() {
    return mockApi;
  },
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const { CardForm } = require('@/screens/CardForm');
const { PortfolioScreen } = require('@/screens/PortfolioScreen');
const { CardDetailScreen } = require('@/screens/CardDetailScreen');
/* eslint-enable @typescript-eslint/no-require-imports */

/** Synthetic preview frame (same idea as the card-vision unit tests). */
function frame(cw = 96, cx = 0.5): Frame {
  const W = 160;
  const H = 213;
  const data = new Uint8Array(W * H * 4);
  const ch = Math.round(cw * 1.4);
  const x0 = Math.round(cx * W - cw / 2);
  const y0 = Math.round(H / 2 - ch / 2);
  for (let y = 0; y < H; y++)
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      const inCard = x >= x0 && x < x0 + cw && y >= y0 && y < y0 + ch;
      const c = inCard ? (((x >> 1) + (y >> 2)) % 3 === 0 ? [30, 30, 40] : [235, 225, 205]) : [40, 90, 50];
      data.set([c[0]!, c[1]!, c[2]!, 255], i);
    }
  return { width: W, height: H, data };
}

describe('guided capture (spoken guidance)', () => {
  it('guides, auto-captures the front, asks to flip, then captures the back', async () => {
    const spoken: string[] = [];
    const captured: string[] = [];
    // Scripted preview: far away → good framing held steady (front), then the same for the back.
    const frames = [frame(40), frame(40), frame(), frame(), frame(), frame(), frame(), frame(40), frame(), frame(), frame(), frame(), frame()];
    const c = new CaptureController({
      snapshot: async () => 'snap',
      photo: async () => `photo-${captured.length}`,
      sample: async () => frames.shift() ?? frame(),
      speak: (m) => spoken.push(m),
      onGuidance: () => undefined,
      onCaptured: (side, uri) => captured.push(`${side}:${uri}`),
      haptic: () => undefined,
    });
    for (let i = 0; i < 20 && (await c.tick()); i++);
    expect(captured).toEqual(['front:photo-0', 'back:photo-1']);
    expect(spoken[0]).toBe('Card detected');
    expect(spoken).toContain('Move closer');
    expect(spoken).toContain('Hold still');
    expect(spoken).toContain('Front captured, now flip the card');
    expect(spoken.at(-1)).toBe('Back captured');
    expect(spoken.indexOf('Front captured, now flip the card')).toBeLessThan(spoken.lastIndexOf('Card detected'));
  });

  it('the manual shutter works at any time', async () => {
    const captured: string[] = [];
    const c = new CaptureController({
      snapshot: async () => 's',
      photo: async () => 'p',
      sample: async () => frame(30),
      speak: () => undefined,
      onGuidance: () => undefined,
      onCaptured: (side) => captured.push(side),
      haptic: () => undefined,
    });
    await c.capture();
    await c.capture();
    expect(captured).toEqual(['front', 'back']);
  });
});

const baseCard: CardResponse = {
  id: '0190b9a4-7c3e-7d2a-9b1e-3f4a5b6c7d8e',
  status: 'needs_review',
  details: { name: 'Shohei Ohtani', year: 2018 },
  catalogCardId: null,
  verified: false,
  matchConfidence: 0.42,
  missingFields: ['manufacturer', 'setName', 'cardNumber'],
  alternatives: [{ year: 2018, manufacturer: 'Topps', setName: 'Topps Chrome', name: 'Shohei Ohtani', cardNumber: '150', parallel: 'Refractor' }],
  grading: { graded: false },
  conditionNote: null,
  askingPrice: null,
  forTrade: false,
  description: '2018 Shohei Ohtani',
  images: { front: '/cards/x/images/front', back: '/cards/x/images/back', frontThumb: '/cards/x/images/front_thumb', backThumb: '/cards/x/images/back_thumb' },
  createdAt: '2026-11-28T00:00:00Z',
};

const wrap = (ui: React.ReactElement) => render(<ThemeProvider>{ui}</ThemeProvider>);

describe('completion form (fallback)', () => {
  it('is accessible, leads with the missing fields, and keeps what the AI read', async () => {
    const r = await wrap(<CardForm card={baseCard} onSave={jest.fn()} saving={false} errors={{}} />);
    expect(a11yAudit(r.container)).toEqual([]);
    expect(screen.getByText('Missing: Manufacturer, Set, Card number')).toBeTruthy();
    expect(screen.getByLabelText('Player or character').props.value).toBe('Shohei Ohtani');
    expect(screen.getByLabelText('Year').props.value).toBe('2018');
    const inputs = screen.getAllByLabelText(/^(Player or character|Year|Manufacturer|Set|Card number|Parallel or variant)/);
    expect(inputs.slice(0, 3).map((i) => i.props.accessibilityLabel)).toEqual(['Manufacturer', 'Set', 'Card number']);
  });

  it('picking a suggested match fills the fields; saving sends details, grading and price', async () => {
    const onSave = jest.fn();
    await wrap(<CardForm card={baseCard} onSave={onSave} saving={false} errors={{}} />);
    await fireEvent.press(screen.getByRole('button', { name: /^Use 2018 Topps Topps Chrome Shohei Ohtani #150 Refractor/ }));
    await fireEvent(screen.getByLabelText('Available for trade or sale'), 'valueChange', true);
    await fireEvent.changeText(screen.getByLabelText('Asking price, optional'), '450');
    await fireEvent.press(screen.getByRole('radio', { name: 'Canadian dollars' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save and identify' }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({ manufacturer: 'Topps', setName: 'Topps Chrome', cardNumber: '150', parallel: 'Refractor', year: 2018 }),
        askingPrice: { amountMinor: 45000, currency: 'CAD' },
        forTrade: true,
        grading: { graded: false, company: null, grade: null, certNumber: null },
      }),
    );
  });
});

describe('portfolio', () => {
  it('lists cards with descriptive labels, announces the count, and is accessible', async () => {
    const spy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    mockApi.listCards.mockResolvedValue({ cards: [{ ...baseCard, status: 'identified', description: '2018 Topps Chrome Shohei Ohtani #150 Refractor' }, baseCard], total: 2 });
    const r = await wrap(<PortfolioScreen />);
    await screen.findByRole('button', { name: '2018 Topps Chrome Shohei Ohtani #150 Refractor' });
    expect(screen.getByRole('button', { name: '2018 Shohei Ohtani, Needs details' })).toBeTruthy();
    expect(spy).toHaveBeenCalledWith('2 cards');
    expect(a11yAudit(r.container)).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'Graded only filter' }));
    await waitFor(() => expect(mockApi.listCards).toHaveBeenLastCalledWith(expect.objectContaining({ graded: 'true' })));
  });
});

describe('card detail', () => {
  it('announces when identification finishes', async () => {
    const spy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
    jest.useFakeTimers();
    mockApi.getCard
      .mockResolvedValueOnce({ ...baseCard, status: 'processing', description: 'New card, being identified' })
      .mockResolvedValueOnce({ ...baseCard, status: 'identified', description: '2018 Topps Chrome Shohei Ohtani #150 Refractor' });
    await wrap(<CardDetailScreen id={baseCard.id} />);
    await waitFor(() => expect(spy).toHaveBeenCalledWith('Identifying your card…'));
    await jest.advanceTimersByTimeAsync(1600);
    await waitFor(() => expect(spy).toHaveBeenCalledWith('Card identified: 2018 Topps Chrome Shohei Ohtani #150 Refractor'));
    jest.useRealTimers();
  });
});
