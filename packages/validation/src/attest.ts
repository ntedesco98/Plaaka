import { z } from 'zod';

/**
 * App attestation on sensitive calls (build prompt §15). The app signs a description of the exact
 * request, so a token can't be lifted onto another request: method, path with query, a SHA-256 of
 * the JSON body ('' when there is none), a timestamp and a single-use nonce.
 */
export const ATTEST_HEADER = 'x-plaaka-attest';

export function attestClientData(r: { method: string; path: string; bodySha256Hex: string; t: number; n: string }): string {
  return `plaaka-attest-v1|${r.method.toUpperCase()}|${r.path}|${r.bodySha256Hex}|${r.t}|${r.n}`;
}

export const attestHeader = z.discriminatedUnion('p', [
  /** iOS App Attest: key id + assertion over the client data. */
  z.object({ p: z.literal('ios'), k: z.string().min(16).max(100), a: z.string().min(16).max(4000), t: z.number().int(), n: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/) }),
  /** Android Play Integrity (standard request) with requestHash = SHA-256 hex of the client data. */
  z.object({ p: z.literal('android'), i: z.string().min(16).max(20000), t: z.number().int(), n: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/) }),
]);
export type AttestHeader = z.infer<typeof attestHeader>;

export const attestChallengeResponse = z.object({ challenge: z.string(), expiresIn: z.number() });
export const iosAttestRequest = z.object({ keyId: z.string().min(16).max(100), attestation: z.string().min(100).max(20000), challenge: z.string().min(16).max(200) });
