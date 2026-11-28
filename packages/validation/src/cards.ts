import { z } from 'zod';

export const cardCategory = z.enum(['sports', 'non_sports', 'tcg']);
const text = (max = 120) => z.string().trim().max(max);

/** Canonical, user-editable card fields (build prompt §4). */
export const cardDetails = z.object({
  category: cardCategory.nullable().optional(),
  sportOrGame: text(60).nullable().optional(),
  year: z.number().int().min(1860).max(2100).nullable().optional(),
  manufacturer: text(80).nullable().optional(),
  setName: text(120).nullable().optional(),
  subset: text(120).nullable().optional(),
  cardNumber: text(40).nullable().optional(),
  parallel: text(80).nullable().optional(),
  name: text(120).nullable().optional(),
  team: text(80).nullable().optional(),
  printRun: z.number().int().positive().max(100000).nullable().optional(),
  serialNumber: z.number().int().positive().max(100000).nullable().optional(),
  autograph: z.boolean().nullable().optional(),
  relic: z.boolean().nullable().optional(),
  rookie: z.boolean().nullable().optional(),
});
export type CardDetails = z.infer<typeof cardDetails>;

export const GRADING_COMPANIES = ['PSA', 'BGS', 'SGC', 'CGC', 'CSG', 'HGA', 'TAG', 'ISA', 'GMA', 'Other'] as const;

export const grading = z.object({
  graded: z.boolean(),
  company: text(40).nullable().optional(),
  grade: text(20).nullable().optional(),
  certNumber: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9-]{0,30}$/, 'Use letters, numbers or dashes')
    .nullable()
    .optional(),
});

export const askingPrice = z.object({
  /** Minor units (cents). */
  amountMinor: z.number().int().min(0).max(100_000_000),
  currency: z.enum(['USD', 'CAD']),
});

export const updateCardRequest = z
  .object({
    details: cardDetails.optional(),
    grading: grading.optional(),
    conditionNote: text(500).nullable().optional(),
    askingPrice: askingPrice.nullable().optional(),
    forTrade: z.boolean().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');
export type UpdateCardRequest = z.infer<typeof updateCardRequest>;

export const cardStatus = z.enum(['processing', 'needs_review', 'identified', 'failed']);

export const cardResponse = z.object({
  id: z.string(),
  status: cardStatus,
  details: cardDetails,
  catalogCardId: z.string().nullable(),
  verified: z.boolean(),
  matchConfidence: z.number().nullable(),
  /** Identity fields the user still needs to fill in (fallback form). */
  missingFields: z.array(z.string()),
  /** Possible catalog matches to choose from on the review form. */
  alternatives: z.array(cardDetails.extend({ imageUrl: z.string().nullable().optional() })),
  grading,
  conditionNote: z.string().nullable(),
  askingPrice: askingPrice.nullable(),
  forTrade: z.boolean(),
  /** Alt text / accessible description. */
  description: z.string(),
  images: z.object({ front: z.string(), back: z.string(), frontThumb: z.string(), backThumb: z.string() }),
  createdAt: z.string(),
});
export type CardResponse = z.infer<typeof cardResponse>;

export const cardListResponse = z.object({ cards: z.array(cardResponse), total: z.number() });

export const cardListQuery = z.object({
  q: z.string().trim().max(100).optional(),
  category: cardCategory.optional(),
  sportOrGame: z.string().trim().max(60).optional(),
  year: z.coerce.number().int().optional(),
  setName: z.string().trim().max(120).optional(),
  parallel: z.string().trim().max(80).optional(),
  graded: z.enum(['true', 'false']).optional(),
  gradingCompany: z.string().trim().max(40).optional(),
  status: cardStatus.optional(),
  forTrade: z.enum(['true', 'false']).optional(),
  sort: z.enum(['newest', 'oldest', 'name', 'year', 'price']).default('newest'),
  limit: z.coerce.number().int().min(1).max(200).default(60),
  offset: z.coerce.number().int().min(0).default(0),
});
export type CardListQuery = z.infer<typeof cardListQuery>;

export function formatPrice(p: { amountMinor: number; currency: 'USD' | 'CAD' }): string {
  const value = p.amountMinor % 100 === 0 ? String(p.amountMinor / 100) : (p.amountMinor / 100).toFixed(2);
  return p.currency === 'CAD' ? `CA$${value}` : `$${value}`;
}

const BASE_PARALLELS = new Set(['base', 'none', 'nonfoil', 'non-foil']);

/**
 * Human-readable description used as alt text (build prompt §4, §12), e.g.
 * "2018 Topps Chrome Shohei Ohtani #150 Refractor, PSA 10, asking $450".
 */
export function describeCard(input: {
  details: CardDetails;
  grading?: { graded: boolean; company?: string | null; grade?: string | null } | null;
  askingPrice?: { amountMinor: number; currency: 'USD' | 'CAD' } | null;
}): string {
  const d = input.details;
  const setIncludesMaker = d.setName && d.manufacturer && d.setName.toLowerCase().startsWith(d.manufacturer.toLowerCase());
  const set = setIncludesMaker ? d.setName : [d.manufacturer, d.setName].filter(Boolean).join(' ');
  const parallel = d.parallel && !BASE_PARALLELS.has(d.parallel.toLowerCase()) ? d.parallel : null;
  const number = d.cardNumber ? `#${String(d.cardNumber).replace(/^#/, '')}` : null;
  const head = [d.year, set || null, d.name, number, parallel].filter(Boolean).join(' ');
  const serial = d.printRun ? (d.serialNumber ? `numbered ${d.serialNumber}/${d.printRun}` : `numbered /${d.printRun}`) : null;
  const extras = [d.subset, d.rookie ? 'Rookie' : null, d.autograph ? 'Autograph' : null, d.relic ? 'Relic' : null, serial].filter(Boolean);
  const parts = [head || 'Unidentified card', ...extras];
  const g = input.grading;
  if (g?.graded) parts.push([g.company, g.grade].filter(Boolean).join(' ') || 'graded');
  if (input.askingPrice) parts.push(`asking ${formatPrice(input.askingPrice)}`);
  return parts.join(', ');
}
