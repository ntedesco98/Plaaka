import { z } from 'zod';
import { uuidV7 } from './primitives.js';

export const registrationRequest = z.object({
  /** Cards visible at this show. Omit to use the default: every card marked for trade or sale. */
  cardIds: z.array(uuidV7).max(5000).optional(),
  /** Vendor badge for this show; null removes it. */
  vendor: z
    .object({ tableNumber: z.string().trim().min(1, 'Enter your table number').max(20, 'Use 20 characters or fewer') })
    .nullable()
    .optional(),
});
export type RegistrationRequest = z.infer<typeof registrationRequest>;

export const passInfo = z.object({
  status: z.enum(['pending', 'paid', 'failed', 'refunded']),
  source: z.enum(['stripe', 'apple', 'google']),
  amountMinor: z.number(),
  currency: z.enum(['USD', 'CAD']),
  failureCode: z.string().nullable(),
});

export const registrationResponse = z.object({
  showId: z.string(),
  registeredAt: z.string(),
  cardIds: z.array(z.string()),
  vendor: z.object({ tableNumber: z.string() }).nullable(),
  /** Web pre-purchase: a saved card that is charged once, on first verified entry. */
  prepay: z.object({ active: z.boolean(), consentedAt: z.string() }).nullable(),
  pass: passInfo.nullable(),
  /** Today's verified entry, if any. */
  today: z.object({ accessUntil: z.string(), lastInZoneAt: z.string() }).nullable(),
  showEnded: z.boolean(),
  /** Store countries where the app may send people to plaaka.com to buy a pass (ADR 0002). */
  webCheckoutStorefronts: z.array(z.enum(['US', 'CA'])),
});
export type RegistrationResponse = z.infer<typeof registrationResponse>;

/** A location fix from the native app. Verified on the server; never stored with the user. */
export const locationFix = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  accuracyM: z.number().min(0).max(100_000),
  /** When the device took the fix (ISO 8601). */
  fixAt: z.string().datetime({ offset: true }),
  /** Android reports mock-location providers; always false on iOS. */
  mocked: z.boolean(),
  platform: z.enum(['ios', 'android']),
  /** App Attest / Play Integrity token (required from Phase 6). */
  attestation: z.string().max(20_000).optional(),
  /** The device's App Store / Play storefront country, for which purchase options are allowed. */
  storefront: z.enum(['US', 'CA']).optional(),
});
export type LocationFix = z.infer<typeof locationFix>;

export const checkinRejection = z.enum([
  'not_registered',
  'show_ended',
  'show_cancelled',
  'not_open',
  'mock_location',
  'low_accuracy',
  'stale_fix',
  'implausible_movement',
  'attestation_failed',
  'outside_zone',
]);

export const checkinResponse = z.discriminatedUnion('status', [
  z.object({ status: z.literal('checked_in'), accessUntil: z.string(), charged: z.boolean() }),
  z.object({
    status: z.literal('payment_required'),
    /** Present a store purchase tied to this entry (Apple/Google "Show Pass"). */
    entryToken: z.string(),
    storeProductId: z.string(),
    price: z.object({ amountMinor: z.number(), currency: z.enum(['USD', 'CAD']) }),
    /** US storefronts only: the app may also link to web checkout (ADR 0002). */
    webPurchaseUrl: z.string().nullable(),
    /** Set when a saved web card was declined. */
    failureCode: z.string().nullable(),
  }),
  z.object({
    status: z.literal('rejected'),
    reason: checkinRejection,
    message: z.string(),
    /** For outside_zone: roughly how far from the show area (never the user's position). */
    distanceM: z.number().nullable(),
    /** For not_open: when today's check-in opens, if it does. */
    opensAt: z.string().nullable(),
  }),
]);
export type CheckinResponse = z.infer<typeof checkinResponse>;

export const presenceResponse = z.object({
  inZone: z.boolean(),
  /** Paid and checked in today, until the end of today's show hours. */
  accessActive: z.boolean(),
  accessUntil: z.string().nullable(),
  /** Messaging needs a fresh in-zone fix (Phase 5). */
  canMessage: z.boolean(),
  reason: checkinRejection.nullable(),
});
export type PresenceResponse = z.infer<typeof presenceResponse>;

export const storePurchaseRequest = z.object({
  platform: z.enum(['ios', 'android']),
  entryToken: z.string().min(16).max(256),
  transactionId: z.string().min(1).max(200),
  /** Platform receipt / purchase token, verified server-side. */
  receipt: z.string().max(200_000).optional(),
});

export const prepayConfirmRequest = z.object({
  setupIntentId: z.string().min(3).max(200),
  /** The user ticked the consent text, whose version is sent back here. */
  consentVersion: z.string().min(1),
});

// ---- Web checkout from the app (ADR 0002, "Buy on plaaka.com") ---------------------------------

/** Web paths the app may hand a signed-in user off to. Only the checkout page, with show ids. */
export const WEB_HANDOFF_PATH = /^\/passes\/checkout(\?shows=[0-9a-f-]{36}(,[0-9a-f-]{36}){0,9})?$/;

export const webHandoffRequest = z.object({
  next: z.string().max(500).regex(WEB_HANDOFF_PATH, 'Unsupported page'),
  /** The device's store country; checkout links are only offered where store rules allow them. */
  storefront: z.enum(['US', 'CA']).nullable(),
});
export type WebHandoffRequest = z.infer<typeof webHandoffRequest>;
export const webHandoffResponse = z.object({ url: z.string().url(), expiresIn: z.number() });
export const webHandoffExchange = z.object({ code: z.string().min(16).max(256) });

const price = z.object({ amountMinor: z.number(), currency: z.enum(['USD', 'CAD']) });

/** Shows the user can buy a pass for on the web: upcoming, not ended, not already paid. */
export const checkoutOptionsResponse = z.object({
  consentVersion: z.string(),
  shows: z.array(
    z.object({
      showId: z.string(),
      name: z.string(),
      firstDay: z.string(),
      lastDay: z.string(),
      city: z.string(),
      region: z.string(),
      price,
      registered: z.boolean(),
      /** A card is already saved for this show. */
      prepaid: z.boolean(),
    }),
  ),
});
export type CheckoutOptionsResponse = z.infer<typeof checkoutOptionsResponse>;

export const passCheckoutRequest = z.object({ showIds: z.array(uuidV7).min(1, 'Choose at least one show').max(10, 'Choose up to 10 shows at a time') });
export const passCheckoutIntent = z.object({ setupIntentId: z.string(), clientSecret: z.string(), consentVersion: z.string(), shows: z.array(z.object({ showId: z.string(), price })) });
export const passCheckoutConfirm = passCheckoutRequest.extend({ setupIntentId: z.string().min(3).max(200), consentVersion: z.string().min(1) });
export const passCheckoutResult = z.object({ showIds: z.array(z.string()) });
