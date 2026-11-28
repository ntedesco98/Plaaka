import { importPKCS8, SignJWT } from 'jose';
import { AttestError } from './apple.js';

/** The verdict fields Plaaka checks (Play Integrity standard request, decoded by Google). */
export interface IntegrityPayload {
  requestDetails?: { requestPackageName?: string; requestHash?: string; timestampMillis?: string };
  appIntegrity?: { appRecognitionVerdict?: string; packageName?: string };
  deviceIntegrity?: { deviceRecognitionVerdict?: string[] };
  accountDetails?: { appLicensingVerdict?: string };
}

export interface IntegrityDecoder {
  decode(token: string): Promise<IntegrityPayload>;
}

/**
 * Decodes tokens with Google's server API (playintegrity.googleapis.com …:decodeIntegrityToken),
 * authenticating as a service account. The host must be allowed by the API's network policy.
 */
export class GooglePlayIntegrityDecoder implements IntegrityDecoder {
  private token: { value: string; exp: number } | null = null;
  private readonly sa: { client_email: string; private_key: string; token_uri?: string };

  constructor(
    serviceAccountJson: string,
    private readonly packageName: string,
    private readonly fetchFn: typeof fetch = fetch,
  ) {
    this.sa = JSON.parse(serviceAccountJson);
    if (!this.sa.client_email || !this.sa.private_key) throw new Error('PLAY_INTEGRITY_SERVICE_ACCOUNT_JSON is missing client_email/private_key');
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.exp > Date.now() + 60_000) return this.token.value;
    const aud = this.sa.token_uri ?? 'https://oauth2.googleapis.com/token';
    const jwt = await new SignJWT({ scope: 'https://www.googleapis.com/auth/playintegrity' })
      .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
      .setIssuer(this.sa.client_email)
      .setAudience(aud)
      .setIssuedAt()
      .setExpirationTime('10m')
      .sign(await importPKCS8(this.sa.private_key, 'RS256'));
    const res = await this.fetchFn(aud, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }) });
    if (!res.ok) throw new Error(`Google OAuth failed: ${res.status}`);
    const j = (await res.json()) as { access_token: string; expires_in: number };
    this.token = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
    return j.access_token;
  }

  async decode(token: string): Promise<IntegrityPayload> {
    const res = await this.fetchFn(`https://playintegrity.googleapis.com/v1/${encodeURIComponent(this.packageName)}:decodeIntegrityToken`, {
      method: 'POST',
      headers: { authorization: `Bearer ${await this.accessToken()}`, 'content-type': 'application/json' },
      body: JSON.stringify({ integrity_token: token }),
    });
    if (res.status === 400) throw new AttestError('bad_integrity_token');
    if (!res.ok) throw new Error(`Play Integrity decode failed: ${res.status}`);
    return ((await res.json()) as { tokenPayloadExternal: IntegrityPayload }).tokenPayloadExternal;
  }
}

/** Checks a decoded verdict against this exact request (build prompt §15: reject unattested clients). */
export function checkVerdict(p: IntegrityPayload, expect: { packageName: string; requestHash: string; now: number; maxAgeMs: number; requireLicensed: boolean }) {
  const d = p.requestDetails;
  if (d?.requestPackageName !== expect.packageName || p.appIntegrity?.packageName !== expect.packageName) throw new AttestError('package_mismatch');
  if (d?.requestHash !== expect.requestHash) throw new AttestError('request_hash_mismatch');
  const ts = Number(d?.timestampMillis);
  if (!Number.isFinite(ts) || Math.abs(expect.now - ts) > expect.maxAgeMs) throw new AttestError('stale_token');
  if (p.appIntegrity?.appRecognitionVerdict !== 'PLAY_RECOGNIZED') throw new AttestError('app_not_recognized');
  if (!p.deviceIntegrity?.deviceRecognitionVerdict?.includes('MEETS_DEVICE_INTEGRITY')) throw new AttestError('device_integrity');
  if (expect.requireLicensed && p.accountDetails?.appLicensingVerdict !== 'LICENSED') throw new AttestError('unlicensed');
}
