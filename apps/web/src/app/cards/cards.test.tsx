import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CardResponse } from '@plaaka/validation';
import { axeViolations } from '@/test/axe';

const push = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ push, replace: push }));
vi.mock('next/navigation', () => ({ useRouter: () => router, usePathname: () => '/cards' }));

const api = vi.hoisted(() => ({
  listCards: vi.fn(),
  getCard: vi.fn(),
  updateCard: vi.fn(),
  deleteCard: vi.fn(),
  uploadCard: vi.fn(),
  imageUrl: (p: string) => `https://api.test${p}`,
}));
vi.mock('@/lib/api', () => ({ api }));

const { Portfolio } = await import('./Portfolio');
const { UploadCard } = await import('./new/UploadCard');
const { CardDetail } = await import('./[id]/CardDetail');
const { CardForm } = await import('@/components/cards/CardForm');

const card: CardResponse = {
  id: '0190b9a4-7c3e-7d2a-9b1e-3f4a5b6c7d8e',
  status: 'needs_review',
  details: { name: 'Shohei Ohtani', year: 2018 },
  catalogCardId: null,
  verified: false,
  matchConfidence: 0.4,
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
const identified = { ...card, status: 'identified' as const, catalogCardId: 'c1', verified: true, missingFields: [], alternatives: [], description: '2018 Topps Chrome Shohei Ohtani #150 Refractor' };

beforeEach(() => vi.clearAllMocks());

describe('portfolio', () => {
  it('lists cards as links named by their description, with grid/list views and filters; accessible', async () => {
    const user = userEvent.setup();
    api.listCards.mockResolvedValue({ cards: [identified, card], total: 2 });
    const { container } = render(<Portfolio />);
    expect(await screen.findByRole('link', { name: '2018 Topps Chrome Shohei Ohtani #150 Refractor' })).toHaveAttribute('href', `/cards/${card.id}`);
    expect(screen.getByRole('link', { name: /2018 Shohei Ohtani.*Needs details/ })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
    await user.selectOptions(screen.getByLabelText('Graded'), 'true');
    await user.type(screen.getByLabelText('Search'), 'ohtani');
    await user.click(screen.getByRole('button', { name: 'Apply' }));
    await waitFor(() => expect(api.listCards).toHaveBeenLastCalledWith(expect.objectContaining({ graded: 'true', q: 'ohtani' })));
    await user.click(screen.getByRole('radio', { name: 'List' }));
    expect(container.querySelector('.card-list')).not.toBeNull();
  });
});

describe('upload', () => {
  it('requires both sides and uploads them as multipart', async () => {
    const user = userEvent.setup();
    globalThis.URL.createObjectURL ??= () => 'blob:x';
    globalThis.URL.revokeObjectURL ??= () => undefined;
    api.uploadCard.mockResolvedValue({ ...card, status: 'processing' });
    const { container } = render(<UploadCard />);
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Upload and identify' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Choose a photo of the front of the card');
    const file = (n: string) => new File([new Uint8Array([0xff, 0xd8, 0xff])], n, { type: 'image/jpeg' });
    await user.upload(screen.getByLabelText('Front of the card'), file('front.jpg'));
    await user.upload(screen.getByLabelText('Back of the card'), file('back.jpg'));
    await user.click(screen.getByRole('button', { name: 'Upload and identify' }));
    await waitFor(() => expect(push).toHaveBeenCalledWith(`/cards/${card.id}`));
    const form = api.uploadCard.mock.calls[0]![0] as FormData;
    expect((form.get('front') as File).name).toBe('front.jpg');
    expect((form.get('back') as File).name).toBe('back.jpg');
  });
});

describe('completion form', () => {
  it('leads with missing fields, keeps what was read, and is accessible', async () => {
    const { container } = render(<CardForm card={card} onSave={vi.fn()} pending={false} errors={{}} />);
    expect(screen.getByText('Missing: Manufacturer, Set, Card number')).toBeInTheDocument();
    expect(screen.getByLabelText(/Player or character/)).toHaveValue('Shohei Ohtani');
    expect(screen.getByLabelText(/^Year/)).toHaveValue('2018');
    const detailInputs = within(screen.getByRole('group', { name: 'Card details' })).getAllByRole('textbox');
    expect(detailInputs.slice(0, 3).map((i) => i.id)).toEqual(['field-details.manufacturer', 'field-details.setName', 'field-details.cardNumber']);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('a suggested match fills the fields; saving sends everything', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    render(<CardForm card={card} onSave={onSave} pending={false} errors={{}} />);
    await user.click(screen.getByRole('button', { name: /Use 2018 · Topps Chrome · Shohei Ohtani · #150 · Refractor/ }));
    await user.click(screen.getByLabelText('Graded (in a slab)'));
    await user.type(screen.getByLabelText(/Grading company/), 'PSA');
    await user.type(screen.getByRole('textbox', { name: /^Grade(?! company)/ }), '10');
    await user.type(screen.getByLabelText(/Asking price/), '450');
    await user.click(screen.getByRole('button', { name: 'Save and identify' }));
    expect(onSave).toHaveBeenCalledWith(
      expect.objectContaining({
        details: expect.objectContaining({ manufacturer: 'Topps', setName: 'Topps Chrome', cardNumber: '150', parallel: 'Refractor', year: 2018 }),
        grading: { graded: true, company: 'PSA', grade: '10', certNumber: null },
        askingPrice: { amountMinor: 45000, currency: 'USD' },
      }),
    );
  });
});

describe('card detail', () => {
  it('announces when identification finishes; images carry the description as alt text', async () => {
    api.getCard.mockResolvedValueOnce({ ...card, status: 'processing', description: 'New card, being identified' }).mockResolvedValueOnce(identified);
    document.body.insertAdjacentHTML('beforeend', '<div id="sr-announcer"></div>');
    const { container } = render(<CardDetail id={card.id} />);
    await screen.findByRole('heading', { name: 'Identifying your card…' });
    await waitFor(() => expect(screen.getByRole('heading', { level: 1, name: identified.description })).toBeInTheDocument(), { timeout: 4000 });
    await waitFor(() => expect(document.getElementById('sr-announcer')).toHaveTextContent(`Card identified: ${identified.description}`));
    expect(screen.getByRole('img', { name: `Front of ${identified.description}` })).toBeInTheDocument();
    expect(await axeViolations(container)).toEqual([]);
  });
});
