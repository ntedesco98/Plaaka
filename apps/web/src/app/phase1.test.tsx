import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { privacyPolicy, termsOfService, TERMS_VERSION } from '@plaaka/legal';
import { ApiError } from '@plaaka/api-client';
import { axeViolations } from '@/test/axe';
import { LegalDocumentView } from '@/components/LegalDocumentView';

const push = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ push, replace: push }));
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams('token=abcdefghijklmnopqrstuvwxyz'),
}));

const api = vi.hoisted(() => ({
  signup: vi.fn(),
  usernameAvailable: vi.fn(),
  resendVerification: vi.fn(),
  login: vi.fn(),
  verifyEmail: vi.fn(),
  me: vi.fn(),
  updateMe: vi.fn(),
  deleteAccount: vi.fn(),
  logout: vi.fn(),
  changePassword: vi.fn(),
  requestPasswordReset: vi.fn(),
  confirmPasswordReset: vi.fn(),
}));
vi.mock('@/lib/api', () => ({ api }));

const { SignupForm } = await import('./signup/SignupForm');
const { LoginForm } = await import('./login/LoginForm');
const { Settings } = await import('./settings/Settings');
const { VerifyEmail } = await import('./verify-email/VerifyEmail');

const me = { id: 'u1', email: 'fan@example.com', username: 'cardfan', emailVerified: true, theme: 'system' as const, location: null, createdAt: '2026-11-27T00:00:00Z' };

beforeEach(() => {
  vi.clearAllMocks();
  api.usernameAvailable.mockResolvedValue({ available: true });
  api.resendVerification.mockResolvedValue({ status: 'sent_if_unverified' });
});

async function fillAccountStep(user: ReturnType<typeof userEvent.setup>, overrides: { dob?: string } = {}) {
  await user.type(screen.getByLabelText('Email'), 'fan@example.com');
  await user.type(screen.getByLabelText('Username'), 'cardfan');
  await user.type(screen.getByLabelText('Password'), 'correct horse battery');
  await user.type(screen.getByLabelText('Date of birth'), overrides.dob ?? '1990-05-17');
  await user.click(screen.getByRole('checkbox', { name: /I’m 18 or older/ }));
}

describe('sign-up', () => {
  it('has no axe violations on either step or the confirmation', async () => {
    const user = userEvent.setup();
    api.signup.mockResolvedValue({ status: 'verification_sent' });
    const { container } = render(<SignupForm />);
    expect(await axeViolations(container)).toEqual([]);
    await fillAccountStep(user);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Skip for now' }));
    await screen.findByRole('heading', { name: 'Check your email' });
    expect(await axeViolations(container)).toEqual([]);
  });

  it('shows a focused error summary linking to each invalid field', async () => {
    const user = userEvent.setup();
    render(<SignupForm />);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    const summary = screen.getByRole('alert');
    expect(summary).toHaveFocus();
    expect(within(summary).getByRole('link', { name: /Email/ })).toHaveAttribute('href', '#field-email');
    expect(screen.getByLabelText('Email')).toHaveAttribute('aria-invalid', 'true');
    expect(within(summary).getByRole('link', { name: /Terms/ })).toBeInTheDocument();
  });

  it('blocks under-18 users before anything is sent', async () => {
    const user = userEvent.setup();
    render(<SignupForm />);
    await fillAccountStep(user, { dob: `${new Date().getUTCFullYear() - 17}-06-01` });
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('alert')).toHaveTextContent('You must be 18 or older');
    expect(api.signup).not.toHaveBeenCalled();
  });

  it('location is optional: Skip creates the account without one, and focus moves to each new step', async () => {
    const user = userEvent.setup();
    api.signup.mockResolvedValue({ status: 'verification_sent' });
    render(<SignupForm />);
    await fillAccountStep(user);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: /Where do you usually go/ })).toHaveFocus());
    expect(screen.getByText(/it helps us suggest card shows near you/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Skip for now' }));
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Check your email' })).toHaveFocus());
    expect(api.signup).toHaveBeenCalledWith(expect.not.objectContaining({ location: expect.anything() }));
    expect(api.signup.mock.calls[0]![0]).toMatchObject({ email: 'fan@example.com', termsVersion: TERMS_VERSION, acceptTerms: true });
  });

  it('sends a typed ZIP/postal code when provided', async () => {
    const user = userEvent.setup();
    api.signup.mockResolvedValue({ status: 'verification_sent' });
    render(<SignupForm />);
    await fillAccountStep(user);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.type(screen.getByLabelText(/ZIP or postal code/), 'M5V 3L9');
    await user.click(screen.getByRole('button', { name: 'Save and create account' }));
    await screen.findByRole('heading', { name: 'Check your email' });
    expect(api.signup.mock.calls[0]![0].location).toEqual({ postalCode: 'M5V 3L9' });
  });

  it('returns to step 1 and flags the field when the username is taken', async () => {
    const user = userEvent.setup();
    api.signup.mockRejectedValue(new ApiError(409, 'username_taken', 'That username is taken'));
    render(<SignupForm />);
    await fillAccountStep(user);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await user.click(screen.getByRole('button', { name: 'Skip for now' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('That username is taken');
  });
});

describe('login', () => {
  it('is accessible and offers to resend confirmation for unverified emails', async () => {
    const user = userEvent.setup();
    api.login.mockRejectedValue(new ApiError(403, 'email_not_verified', 'Confirm your email address first.'));
    const { container } = render(<LoginForm />);
    expect(await axeViolations(container)).toEqual([]);
    await user.type(screen.getByLabelText('Email'), 'fan@example.com');
    await user.type(screen.getByLabelText('Password'), 'whatever password');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Confirm your email address first.');
    await user.click(screen.getByRole('button', { name: 'Resend confirmation email' }));
    expect(api.resendVerification).toHaveBeenCalledWith('fan@example.com');
  });

  it('password visibility toggle exposes its state', async () => {
    const user = userEvent.setup();
    render(<LoginForm />);
    const toggle = screen.getByRole('button', { name: 'Show password' });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    expect(screen.getByRole('button', { name: 'Hide password' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByLabelText('Password')).toHaveAttribute('type', 'text');
  });
});

describe('verify email', () => {
  it('confirms the token and moves focus to the result', async () => {
    api.verifyEmail.mockResolvedValue({ status: 'verified' });
    render(<VerifyEmail />);
    await waitFor(() => expect(screen.getByRole('heading', { name: 'Email confirmed' })).toHaveFocus());
    expect(api.verifyEmail).toHaveBeenCalledWith('abcdefghijklmnopqrstuvwxyz');
  });
});

describe('settings', () => {
  it('is accessible and saves the theme to the account', async () => {
    const user = userEvent.setup();
    api.me.mockResolvedValue(me);
    api.updateMe.mockImplementation(async (b) => ({ ...me, ...b }));
    const { container } = render(<Settings />);
    await screen.findByRole('heading', { name: 'Settings', level: 1 });
    expect(await axeViolations(container)).toEqual([]);
    await user.click(screen.getByRole('radio', { name: 'Dark' }));
    expect(api.updateMe).toHaveBeenCalledWith({ theme: 'dark' });
    await waitFor(() => expect(document.documentElement.getAttribute('data-theme')).toBe('dark'));
  });

  it('deletes the account after password confirmation in an accessible dialog', async () => {
    const user = userEvent.setup();
    api.me.mockResolvedValue(me);
    api.deleteAccount.mockResolvedValue(undefined);
    HTMLDialogElement.prototype.showModal ??= function (this: HTMLDialogElement) {
      this.setAttribute('open', '');
    };
    HTMLDialogElement.prototype.close ??= function (this: HTMLDialogElement) {
      this.removeAttribute('open');
    };
    render(<Settings />);
    await user.click(await screen.findByRole('button', { name: 'Delete my account…' }));
    const dialog = screen.getByRole('dialog', { name: 'Delete your account?' });
    await user.click(within(dialog).getByRole('button', { name: 'Permanently delete account' }));
    expect(within(dialog).getByRole('alert')).toHaveTextContent('Enter your password to confirm');
    expect(api.deleteAccount).not.toHaveBeenCalled();
    await user.type(within(dialog).getByLabelText('Enter your password to confirm'), 'correct horse battery');
    await user.click(within(dialog).getByRole('button', { name: 'Permanently delete account' }));
    expect(api.deleteAccount).toHaveBeenCalledWith('correct horse battery');
    await waitFor(() => expect(push).toHaveBeenCalledWith('/?deleted=1'));
  });

  it('sends signed-out users to sign in', async () => {
    api.me.mockRejectedValue(new ApiError(401, 'unauthenticated', 'Sign in'));
    render(<Settings />);
    await waitFor(() => expect(push).toHaveBeenCalledWith('/login'));
  });
});

describe('legal pages', () => {
  it.each([privacyPolicy, termsOfService])('$title is accessible and marked as a draft', async (doc) => {
    const { container } = render(<LegalDocumentView doc={doc} />);
    expect(screen.getByRole('note')).toHaveTextContent('DRAFT — requires review by a lawyer before launch.');
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(await axeViolations(container)).toEqual([]);
  });
});
