import { ApiError } from '@plaaka/api-client';
import * as Localization from 'expo-localization';
import * as WebBrowser from 'expo-web-browser';
import { api } from './api';
import { announce } from './announce';

export type Storefront = 'US' | 'CA';

/**
 * The store country this app was installed from, which decides whether "Buy on plaaka.com" may
 * be shown (ADR 0002). PROVISIONAL: this uses the device region. Before store submission, replace
 * it with the real storefront from the billing library (StoreKit `Storefront.current` on iOS,
 * Play Billing `getBillingConfig().countryCode` on Android; RevenueCat exposes both).
 */
export function currentStorefront(): Storefront | null {
  const region = Localization.getLocales()[0]?.regionCode?.toUpperCase();
  return region === 'US' || region === 'CA' ? region : null;
}

export function webCheckoutAvailable(allowed: readonly Storefront[], storefront = currentStorefront()): boolean {
  return !!storefront && allowed.includes(storefront);
}

/** Where the checkout page sends the user back to; the sheet closes when it navigates here. */
export const RETURN_URL = 'plaaka://shows';

export type WebCheckoutResult = 'completed' | 'closed' | 'unavailable' | 'error';

/**
 * Opens plaaka.com checkout in a native browser sheet (ASWebAuthenticationSession on iOS, Custom
 * Tabs on Android), already signed in through a one-time code. Card details are entered on the
 * website with Stripe and never pass through the app.
 */
export async function openWebCheckout(showIds: string[], browser: Pick<typeof WebBrowser, 'openAuthSessionAsync'> = WebBrowser): Promise<WebCheckoutResult> {
  let url: string;
  try {
    ({ url } = await api.webHandoff({ next: `/passes/checkout?shows=${showIds.join(',')}`, storefront: currentStorefront() }));
  } catch (e) {
    announce(e instanceof ApiError ? e.message : 'We couldn’t open checkout. Check your connection and try again.');
    return e instanceof ApiError && e.code === 'web_checkout_unavailable' ? 'unavailable' : 'error';
  }
  announce('Opening checkout on plaaka.com');
  // Ephemeral: no cookies shared with the system browser, and iOS shows no "wants to sign in" prompt.
  const r = await browser.openAuthSessionAsync(url, RETURN_URL, { preferEphemeralSession: true, showInRecents: false });
  if (r.type === 'success') {
    announce('Payment details saved. You’ll be charged only when you check in.');
    return 'completed';
  }
  return 'closed';
}
