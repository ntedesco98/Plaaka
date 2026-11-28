import { z } from 'zod';
import { cardCategory, grading } from './cards.js';
import { locationFix } from './attendance.js';
import { uuidV7 } from './primitives.js';

// ---- In-show search (build prompt §9) -----------------------------------------------------------

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : undefined));
const optInt = (min: number, max: number) => z.coerce.number().int().min(min).max(max).optional();

export const showSearchQuery = z
  .object({
    /** Athlete, character or any name. */
    q: optText(100),
    category: cardCategory.optional(),
    sportOrGame: optText(60),
    yearFrom: optInt(1860, 2100),
    yearTo: optInt(1860, 2100),
    set: optText(120),
    parallel: optText(80),
    graded: z.enum(['graded', 'raw']).optional(),
    gradingCompany: optText(40),
    grade: optText(20),
    /** Minor units in the show's currency. */
    priceMin: optInt(0, 100_000_000),
    priceMax: optInt(0, 100_000_000),
    vendorsOnly: z
      .union([z.boolean(), z.enum(['true', 'false'])])
      .optional()
      .transform((v) => v === true || v === 'true'),
    limit: z.coerce.number().int().min(1).max(50).default(20),
    offset: z.coerce.number().int().min(0).max(10_000).default(0),
  })
  .refine((v) => v.yearFrom === undefined || v.yearTo === undefined || v.yearFrom <= v.yearTo, { message: '“From” year must be before “to” year', path: ['yearTo'] })
  .refine((v) => v.priceMin === undefined || v.priceMax === undefined || v.priceMin <= v.priceMax, { message: 'Minimum price must be below maximum', path: ['priceMax'] });
export type ShowSearchQuery = z.input<typeof showSearchQuery>;

const money = z.object({ amountMinor: z.number(), currency: z.enum(['USD', 'CAD']) });

/** Every copy of the same catalog card at the show, merged into one listing. */
export const showListing = z.object({
  /** Opaque; used to fetch the owners. */
  key: z.string(),
  name: z.string(),
  /** "2018 Topps Chrome #150 · Refractor" */
  title: z.string(),
  category: cardCategory.nullable(),
  sportOrGame: z.string().nullable(),
  year: z.number().nullable(),
  imageUrl: z.string().nullable(),
  ownerCount: z.number(),
  vendorCount: z.number(),
  lowestPrice: money.nullable(),
});
export type ShowListing = z.infer<typeof showListing>;

export const showSearchResponse = z.object({ listings: z.array(showListing), total: z.number(), limit: z.number(), offset: z.number() });
export type ShowSearchResponse = z.infer<typeof showSearchResponse>;

export const listingOwner = z.object({
  userId: z.string(),
  username: z.string(),
  vendor: z.object({ tableNumber: z.string() }).nullable(),
  cardId: z.string(),
  description: z.string(),
  /** Show-scoped image paths (only visible to verified attendees while the show is on). */
  images: z.object({ front: z.string(), back: z.string(), frontThumb: z.string(), backThumb: z.string() }),
  grading,
  conditionNote: z.string().nullable(),
  askingPrice: money.nullable(),
});
export type ListingOwner = z.infer<typeof listingOwner>;
export const listingOwnersResponse = z.object({ listing: showListing, owners: z.array(listingOwner) });
export type ListingOwnersResponse = z.infer<typeof listingOwnersResponse>;

// ---- Messaging (build prompt §11) ---------------------------------------------------------------

const b64 = (maxLen: number) => z.string().max(maxLen).regex(/^[A-Za-z0-9+/]*={0,2}$/, 'Invalid encoding');

export const publicKeyRequest = z.object({ publicKey: b64(64).length(44, 'Expected a 32-byte key') });
export const publicKeyResponse = z.object({ keyId: z.string(), publicKey: z.string() });

export const startConversationRequest = z.object({ userId: uuidV7 });

export const conversationResponse = z.object({
  id: z.string(),
  showId: z.string(),
  peer: z.object({
    userId: z.string(),
    username: z.string(),
    vendor: z.object({ tableNumber: z.string() }).nullable(),
    /** The peer's current public key; null if they haven't opened chat on a device yet. */
    key: publicKeyResponse.nullable(),
  }),
  lastMessageAt: z.string().nullable(),
  /** Either side has blocked the other; sending is refused. */
  blocked: z.boolean(),
});
export type ConversationResponse = z.infer<typeof conversationResponse>;
export const conversationListResponse = z.object({ conversations: z.array(conversationResponse) });

export const chatMessage = z.object({
  id: z.string(),
  senderId: z.string(),
  senderKeyId: z.string(),
  recipientKeyId: z.string(),
  ciphertext: z.string(),
  nonce: z.string(),
  sentAt: z.string(),
});
export type ChatMessage = z.infer<typeof chatMessage>;

export const sendBlocked = z.enum(['outside_zone', 'no_access', 'blocked', 'show_ended', 'recipient_has_no_key', 'stale_key']);

export const messagesResponse = z.object({
  messages: z.array(chatMessage),
  /** Sending needs a fresh in-zone location fix; this is the last known state. */
  canSend: z.boolean(),
  reason: sendBlocked.nullable(),
});
export type MessagesResponse = z.infer<typeof messagesResponse>;

export const sendMessageRequest = z.object({
  fix: locationFix,
  senderKeyId: uuidV7,
  recipientKeyId: uuidV7,
  /** XChaCha20-Poly1305 ciphertext, base64. About 8 KB at most. */
  ciphertext: b64(12_000).min(24),
  nonce: b64(32).length(32, 'Expected a 24-byte nonce'),
});
export type SendMessageRequest = z.infer<typeof sendMessageRequest>;

export const blockRequest = z.object({ userId: uuidV7 });

export const REPORT_REASONS = ['scam_or_fraud', 'harassment', 'counterfeit', 'unsafe_meetup', 'inappropriate', 'other'] as const;
export const reportRequest = z
  .object({
    kind: z.enum(['message', 'listing', 'user']),
    targetUserId: uuidV7,
    showId: uuidV7.optional(),
    cardId: uuidV7.optional(),
    reason: z.enum(REPORT_REASONS),
    details: z.string().trim().max(2000).optional(),
    /** Decrypted messages the reporter chose to include (chats are E2E encrypted). */
    messages: z
      .array(z.object({ messageId: z.string().max(64), senderId: z.string().max(64), sentAt: z.string().max(40), text: z.string().max(3000) }))
      .max(50)
      .default([]),
  })
  .refine((r) => r.kind !== 'listing' || !!r.cardId, { message: 'Choose the listing to report', path: ['cardId'] })
  .refine((r) => r.kind !== 'message' || r.messages.length > 0, { message: 'Choose at least one message to include', path: ['messages'] });
export type ReportRequest = z.input<typeof reportRequest>;
