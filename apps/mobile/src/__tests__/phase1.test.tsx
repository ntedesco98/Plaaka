import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { AccessibilityInfo } from 'react-native';
import { privacyPolicy, TERMS_VERSION } from '@plaaka/legal';
import { ApiError } from '@plaaka/api-client';
import { SessionProvider } from '@/lib/session';
import { ThemeProvider } from '@/theme/ThemeProvider';
import { a11yAudit } from './a11y';

const mockRouter = { push: jest.fn(), replace: jest.fn() };
jest.mock('expo-router', () => ({ useRouter: () => mockRouter }));
jest.mock('expo-secure-store', () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: jest.fn(async () => null),
  setItemAsync: jest.fn(async () => undefined),
  deleteItemAsync: jest.fn(async () => undefined),
}));
jest.mock('expo-location', () => ({
  Accuracy: { Low: 2 },
  requestForegroundPermissionsAsync: jest.fn(async () => ({ status: 'granted' })),
  getCurrentPositionAsync: jest.fn(async () => ({ coords: { latitude: 32.7767, longitude: -96.797 } })),
}));
const mockApi = {
  signup: jest.fn(),
  login: jest.fn(),
  me: jest.fn(),
  updateMe: jest.fn(),
  deleteAccount: jest.fn(),
  logout: jest.fn(async () => undefined),
  resendVerification: jest.fn(async () => ({ status: 'ok' })),
  requestPasswordReset: jest.fn(),
};
jest.mock('@/lib/api', () => ({
  // Getter: the factory can run (via hoisted imports) before mockApi is initialised.
  get api() {
    return mockApi;
  },
  secureTokenStore: { get: jest.fn(async () => null), set: jest.fn() },
  setSessionExpiredHandler: jest.fn(),
}));

/* eslint-disable @typescript-eslint/no-require-imports */
const { SignupScreen } = require('@/screens/SignupScreen');
const { LoginScreen } = require('@/screens/LoginScreen');
const { SettingsScreen } = require('@/screens/SettingsScreen');
const { LegalScreen } = require('@/screens/LegalScreen');
const session = require('@/lib/session');
/* eslint-enable @typescript-eslint/no-require-imports */

const me = { id: 'u1', email: 'fan@example.com', username: 'cardfan', emailVerified: true, theme: 'system', location: null, createdAt: '2026-11-27T00:00:00Z' };
const wrap = (ui: React.ReactElement) => render(<ThemeProvider><SessionProvider>{ui}</SessionProvider></ThemeProvider>);
let announceSpy: jest.SpyInstance;

beforeEach(() => {
  jest.clearAllMocks();
  announceSpy = jest.spyOn(AccessibilityInfo, 'announceForAccessibility');
  mockApi.logout.mockResolvedValue(undefined);
  mockApi.resendVerification.mockResolvedValue({ status: 'ok' });
});

async function fillAccount(age = 30) {
  await fireEvent.changeText(screen.getByLabelText('Email'), 'fan@example.com');
  await fireEvent.changeText(screen.getByLabelText('Username'), 'cardfan');
  await fireEvent.changeText(screen.getByLabelText('Password'), 'correct horse battery');
  await fireEvent.changeText(screen.getByLabelText('Birth month'), '5');
  await fireEvent.changeText(screen.getByLabelText('Birth day'), '17');
  await fireEvent.changeText(screen.getByLabelText('Birth year'), String(new Date().getUTCFullYear() - age));
  await fireEvent.press(screen.getByRole('checkbox', { name: /I’m 18 or older/ }));
}

describe('sign-up (screen-reader walkthrough)', () => {
  it('every control on every step is labelled, has a role, and meets 44pt', async () => {
    mockApi.signup.mockResolvedValue({ status: 'verification_sent' });
    const r = await wrap(<SignupScreen />);
    expect(a11yAudit(r.container)).toEqual([]);
    await fillAccount();
    expect(screen.getByRole('checkbox', { name: /I’m 18 or older/ }).props.accessibilityState).toMatchObject({ checked: true });
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('header', { name: 'Where do you usually go to card shows?' })).toBeTruthy();
    expect(announceSpy).toHaveBeenCalledWith('Step 2 of 2: add your location, optional');
    expect(a11yAudit(r.container)).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'Skip for now' }));
    await screen.findByRole('header', { name: 'Check your email' });
    expect(announceSpy).toHaveBeenCalledWith('Account created. Check your email to confirm your address.');
    expect(a11yAudit(r.container)).toEqual([]);
    expect(mockApi.signup).toHaveBeenCalledWith(expect.objectContaining({ email: 'fan@example.com', termsVersion: TERMS_VERSION, acceptTerms: true }));
    expect(mockApi.signup.mock.calls[0][0].location).toBeUndefined();
  });

  it('announces validation errors and labels invalid fields', async () => {
    await wrap(<SignupScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    expect(screen.getByRole('alert')).toBeTruthy();
    expect(announceSpy).toHaveBeenCalledWith(expect.stringContaining('There’s a problem'));
    expect(screen.getByLabelText(/^Email, error:/)).toBeTruthy();
  });

  it('blocks under-18 users without calling the API', async () => {
    await wrap(<SignupScreen />);
    await fillAccount(17);
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    expect(announceSpy).toHaveBeenCalledWith(expect.stringContaining('You must be 18 or older'));
    expect(mockApi.signup).not.toHaveBeenCalled();
  });

  it('"Use my current location" sends device coordinates', async () => {
    mockApi.signup.mockResolvedValue({ status: 'verification_sent' });
    await wrap(<SignupScreen />);
    await fillAccount();
    await fireEvent.press(screen.getByRole('button', { name: 'Continue' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Use my current location' }));
    await waitFor(() => expect(announceSpy).toHaveBeenCalledWith('Location added. We only keep an approximate area.'));
    await fireEvent.press(screen.getByRole('button', { name: 'Save and create account' }));
    await screen.findByRole('header', { name: 'Check your email' });
    expect(mockApi.signup.mock.calls[0][0].location).toEqual({ label: 'Current location', coords: { lat: 32.7767, lng: -96.797 } });
  });
});

describe('sign-in', () => {
  it('is accessible and offers to resend confirmation', async () => {
    mockApi.login.mockRejectedValue(new ApiError(403, 'email_not_verified', 'Confirm your email address first.'));
    const r = await wrap(<LoginScreen />);
    expect(a11yAudit(r.container)).toEqual([]);
    await fireEvent.changeText(screen.getByLabelText('Email'), 'fan@example.com');
    await fireEvent.changeText(screen.getByLabelText('Password'), 'pw');
    await fireEvent.press(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('button', { name: 'Resend confirmation email' });
    expect(announceSpy).toHaveBeenCalledWith(expect.stringContaining('Confirm your email address first.'));
  });

  it('password reveal toggle is a labelled button', async () => {
    await wrap(<LoginScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Show password' }));
    expect(screen.getByRole('button', { name: 'Hide password' })).toBeTruthy();
    expect(screen.getByLabelText('Password').props.secureTextEntry).toBe(false);
  });
});

describe('settings', () => {
  function withSession(ui: React.ReactElement) {
    jest.spyOn(session, 'useSession').mockReturnValue({ me, loading: false, setMe: jest.fn(), signOut: jest.fn() });
    return render(<ThemeProvider>{ui}</ThemeProvider>);
  }

  it('is accessible; theme is a radio group saved to the account', async () => {
    mockApi.updateMe.mockImplementation(async (b: object) => ({ ...me, ...b }));
    const r = await withSession(<SettingsScreen />);
    expect(a11yAudit(r.container)).toEqual([]);
    await fireEvent.press(screen.getByRole('radio', { name: 'Dark' }));
    expect(mockApi.updateMe).toHaveBeenCalledWith({ theme: 'dark' });
    expect(screen.getByRole('radio', { name: 'Dark' }).props.accessibilityState).toMatchObject({ checked: true });
    await waitFor(() => expect(announceSpy).toHaveBeenCalledWith('Dark theme saved'));
  });

  it('deletes the account in-app after password confirmation (Apple 5.1.1(v))', async () => {
    mockApi.deleteAccount.mockResolvedValue(undefined);
    const r = await withSession(<SettingsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Delete my account…' }));
    expect(announceSpy).toHaveBeenCalledWith('Confirm account deletion. Enter your password.');
    expect(a11yAudit(r.container)).toEqual([]);
    await fireEvent.press(screen.getByRole('button', { name: 'Permanently delete account' }));
    expect(mockApi.deleteAccount).not.toHaveBeenCalled();
    await fireEvent.changeText(screen.getByLabelText(/Enter your password to confirm/), 'correct horse battery');
    await fireEvent.press(screen.getByRole('button', { name: 'Permanently delete account' }));
    await waitFor(() => expect(mockApi.deleteAccount).toHaveBeenCalledWith('correct horse battery'));
    await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/'));
    expect(announceSpy).toHaveBeenCalledWith('Your account has been deleted');
  });
});

describe('legal', () => {
  it('shows the draft notice and uses headings', async () => {
    await render(<ThemeProvider><LegalScreen doc={privacyPolicy} /></ThemeProvider>);
    expect(screen.getByText('DRAFT — requires review by a lawyer before launch.')).toBeTruthy();
    expect(screen.getByRole('header', { name: 'Privacy Policy' })).toBeTruthy();
    expect(screen.getAllByRole('header').length).toBe(privacyPolicy.sections.length + 1);
  });
});
