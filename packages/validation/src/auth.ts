import { z } from 'zod';
import { email, password, postalCode, themePreference, username } from './primitives.js';

/** ISO date YYYY-MM-DD. Used only for the 18+ check; never stored. */
export const dateOfBirth = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Enter your date of birth')
  .refine((s) => {
    const d = new Date(`${s}T00:00:00Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s) && d.getUTCFullYear() >= 1900;
  }, 'Enter a valid date');

/** Whole years between dateOfBirth and `today` (both UTC calendar dates). */
export function ageOn(dob: string, today: Date = new Date()): number {
  const [y, m, d] = dob.split('-').map(Number) as [number, number, number];
  let age = today.getUTCFullYear() - y;
  const beforeBirthday = today.getUTCMonth() + 1 < m || (today.getUTCMonth() + 1 === m && today.getUTCDate() < d);
  if (beforeBirthday) age -= 1;
  return age;
}

export const coordinates = z.object({
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
});

/** Optional home location: city/label, ZIP/postal code, or device coordinates (rounded server-side). */
export const locationInput = z
  .object({
    label: z.string().trim().min(1).max(100).optional(),
    postalCode: postalCode.optional(),
    coords: coordinates.optional(),
  })
  .refine((l) => l.label || l.postalCode || l.coords, 'Enter a city or ZIP/postal code, or use your current location');

export const signupRequest = z.object({
  email,
  username,
  password,
  dateOfBirth,
  acceptTerms: z.literal(true, { error: 'You must accept the Terms and Privacy Policy' }),
  termsVersion: z.string().min(1),
  location: locationInput.optional(),
});

export const clientKind = z.enum(['web', 'mobile']);

export const loginRequest = z.object({
  email,
  password: z.string().min(1).max(256),
  client: clientKind.default('web'),
});

export const tokenRequest = z.object({ token: z.string().min(16).max(256) });
export const emailRequest = z.object({ email });
export const refreshRequest = z.object({ refreshToken: z.string().min(16).max(256).optional() });
export const resetPasswordRequest = z.object({ token: z.string().min(16).max(256), password });
export const changePasswordRequest = z.object({ currentPassword: z.string().min(1).max(256), newPassword: password });
export const deleteAccountRequest = z.object({ password: z.string().min(1).max(256) });

export const updateMeRequest = z
  .object({
    username: username.optional(),
    theme: themePreference.optional(),
    location: locationInput.nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Nothing to update');

export const meResponse = z.object({
  id: z.string(),
  email: z.string(),
  username: z.string(),
  emailVerified: z.boolean(),
  theme: themePreference,
  location: z
    .object({
      label: z.string().nullable(),
      postalCode: z.string().nullable(),
      country: z.enum(['US', 'CA']).nullable(),
      coords: coordinates.nullable(),
    })
    .nullable(),
  createdAt: z.string(),
});

export const sessionResponse = z.object({
  user: meResponse,
  /** Seconds until the access token expires. */
  expiresIn: z.number(),
  /** Mobile clients only: web clients receive HttpOnly cookies instead. */
  accessToken: z.string().optional(),
  refreshToken: z.string().optional(),
});

export const acceptedResponse = z.object({ status: z.string() });
export const availabilityResponse = z.object({ available: z.boolean() });

export type SignupRequest = z.infer<typeof signupRequest>;
export type LoginRequest = z.infer<typeof loginRequest>;
export type UpdateMeRequest = z.infer<typeof updateMeRequest>;
export type MeResponse = z.infer<typeof meResponse>;
export type SessionResponse = z.infer<typeof sessionResponse>;
export type LocationInput = z.infer<typeof locationInput>;
