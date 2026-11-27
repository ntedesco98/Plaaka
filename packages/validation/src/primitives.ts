import { z } from 'zod';

export const uuidV7 = z
  .string()
  .regex(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i, 'Invalid id');

export const email = z
  .string()
  .trim()
  .toLowerCase()
  .email({ error: 'Enter a valid email address, like name@example.com' })
  .max(254, 'Use 254 characters or fewer');

/** 3–24 chars, letters/numbers/underscore/period, must start with a letter. */
export const username = z
  .string()
  .trim()
  .min(3, 'Use at least 3 characters')
  .max(24, 'Use 24 characters or fewer')
  .regex(/^[a-zA-Z][a-zA-Z0-9_.]*$/, 'Use letters, numbers, underscores or periods, starting with a letter');

/** NIST 800-63B: length over composition rules. Breach checking happens server-side. */
export const password = z.string().min(12, 'Use at least 12 characters').max(256, 'Use 256 characters or fewer');

export const themePreference = z.enum(['system', 'light', 'dark']);
export const country = z.enum(['US', 'CA']);
export const currency = z.enum(['USD', 'CAD']);

/** US ZIP (5 or 9) or Canadian postal code (A1A 1A1). */
export const postalCode = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^(\d{5}(-\d{4})?|[A-CEGHJ-NPRSTVXY]\d[A-CEGHJ-NPRSTV-Z] ?\d[A-CEGHJ-NPRSTV-Z]\d)$/, 'Enter a ZIP or postal code');

export const healthResponse = z.object({ status: z.literal('ok'), version: z.string() });

export const apiErrorBody = z.object({
  error: z.object({ code: z.string(), message: z.string(), requestId: z.string().optional() }),
});


