import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { CheckoutOptionsResponse } from '@plaaka/validation';
import { ApiError } from '@plaaka/api-client';
import { axeViolations } from '@/test/axe';

const replace = vi.hoisted(() => vi.fn());
const search = vi.hoisted(() => ({ value: new URLSearchParams('') }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: replace, replace }), useSearchParams: () => search.value, usePathname: () => '/passes/checkout' }));
const api = vi.hoisted(() => ({ checkoutOptions: vi.fn(), startCheckout: vi.fn(), confirmCheckout: vi.fn(), exchangeWebHandoff: vi.fn() }));
vi.mock('@/lib/api', () => ({ api }));
// Stripe isn't loaded in tests; the step with the card form is covered by the API tests and e2e.
vi.mock('@/config', () => ({ publicConfig: { apiUrl: 'https://api.test', stripePublishableKey: 'pk_test_x' } }));
vi.mock('@stripe/stripe-js', () => ({ loadStripe: async () => null }));
vi.mock('@stripe/react-stripe-js', () => ({ Elements: ({ children }: { children: React.ReactNode }) => children, PaymentElement: () => <div>Card fields</div>, useStripe: () => null, useElements: () => null }));

const { CheckoutView } = await import('./checkout/CheckoutView');
const { HandoffView } = await import('../handoff/HandoffView');

const options: CheckoutOptionsResponse = {
  consentVersion: 'v1',
  shows: [
    { showId: '01900000-0000-7000-8000-000000000001', name: 'Lone Star Card Expo', firstDay: '2026-12-05', lastDay: '2026-12-06', city: 'Dallas', region: 'TX', price: { amountMinor: 499, currency: 'USD' }, registered: true, prepaid: false },
    { showId: '01900000-0000-7000-8000-000000000002', name: 'Toronto Card Fest', firstDay: '2026-12-12', lastDay: '2026-12-12', city: 'Toronto', region: 'ON', price: { amountMinor: 699, currency: 'CAD' }, registered: false, prepaid: false },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  search.value = new URLSearchParams('');
});

describe('web checkout ("Buy on plaaka.com")', () => {
  it('preselects the show the app sent; lists price, dates and the free registration note; accessible', async () => {
    search.value = new URLSearchParams(`shows=${options.shows[1]!.showId}`);
    api.checkoutOptions.mockResolvedValue(options);
    const { container } = render(<CheckoutView />);
    const toronto = await screen.findByRole('checkbox', { name: 'Toronto Card Fest, CA$6.99 CAD' });
    expect(toronto).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Lone Star Card Expo, $4.99 USD' })).not.toBeChecked();
    expect(toronto).toHaveAccessibleDescription(/Dec 12, 2026 · Toronto, ON · Registers you \(free\)/);
    expect(api.checkoutOptions).toHaveBeenCalledWith([options.shows[1]!.showId]);
    expect(await axeViolations(container)).toEqual([]);
  });

  it('requires a show, then moves to the card step with consent naming every show and price', async () => {
    api.checkoutOptions.mockResolvedValue({ ...options, shows: options.shows.map((s) => ({ ...s, prepaid: true })) });
    api.startCheckout.mockResolvedValue({ setupIntentId: 'seti_1', clientSecret: 'cs', consentVersion: 'v1', shows: [] });
    const user = userEvent.setup();
    render(<CheckoutView />);
    await user.click(await screen.findByRole('button', { name: 'Continue' }));
    expect(await screen.findByRole('link', { name: 'Shows: Choose at least one show' })).toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: /Lone Star/ }));
    await user.click(screen.getByRole('checkbox', { name: /Toronto/ }));
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { name: 'Save a card' });
    expect(api.startCheckout).toHaveBeenCalledWith(options.shows.map((s) => s.showId));
    expect(screen.getByRole('checkbox', { name: /charge this card once for each show.*Lone Star Card Expo \(\$4\.99 USD\); Toronto Card Fest \(CA\$6\.99 CAD\)\. If I never check in/ })).toBeInTheDocument();
  });

  it('signed out: offers sign-in that comes back to the same checkout', async () => {
    search.value = new URLSearchParams(`shows=${options.shows[0]!.showId}`);
    api.checkoutOptions.mockRejectedValue(new ApiError(401, 'unauthenticated', 'Sign in'));
    render(<CheckoutView />);
    const link = await screen.findByRole('link', { name: 'Sign in' });
    expect(link).toHaveAttribute('href', `/login?next=${encodeURIComponent(`/passes/checkout?shows=${options.shows[0]!.showId}`)}`);
  });
});

describe('app → web handoff page', () => {
  it('reads the code from the fragment, clears it from the address bar, and opens checkout signed in', async () => {
    window.history.replaceState(null, '', '/handoff#code=abcdefghijklmnopqrstuvwxyz');
    api.exchangeWebHandoff.mockResolvedValue({ user: {}, expiresIn: 900, next: `/passes/checkout?shows=${options.shows[0]!.showId}` });
    render(<HandoffView />);
    expect(screen.getByRole('status')).toHaveTextContent('Opening secure checkout…');
    expect(window.location.hash).toBe('');
    await waitFor(() => expect(replace).toHaveBeenCalledWith(`/passes/checkout?shows=${options.shows[0]!.showId}`));
    expect(api.exchangeWebHandoff).toHaveBeenCalledWith('abcdefghijklmnopqrstuvwxyz');
  });

  it('never redirects anywhere but checkout', async () => {
    window.history.replaceState(null, '', '/handoff#code=abcdefghijklmnopqrstuvwxyz');
    api.exchangeWebHandoff.mockResolvedValue({ user: {}, expiresIn: 900, next: '//evil.example' });
    render(<HandoffView />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/passes/checkout'));
  });

  it('expired links explain what to do', async () => {
    window.history.replaceState(null, '', '/handoff#code=abcdefghijklmnopqrstuvwxyz');
    api.exchangeWebHandoff.mockRejectedValue(new ApiError(400, 'handoff_expired', 'This link has expired. Go back to the app and tap “Buy on plaaka.com” again.'));
    render(<HandoffView />);
    expect(await screen.findByRole('alert')).toHaveTextContent('This link has expired');
  });
});
