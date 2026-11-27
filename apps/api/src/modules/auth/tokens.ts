import { createHash, randomBytes } from 'node:crypto';
import { SignJWT, jwtVerify } from 'jose';

export interface AccessClaims {
  sub: string;
  sid: string;
}

/** Short-lived JWT access tokens (HS256) plus opaque, hashed one-time and refresh tokens. */
export class TokenService {
  private key: Uint8Array;
  constructor(
    signingKeyBase64: string | undefined,
    readonly accessTtlSeconds: number,
  ) {
    this.key = signingKeyBase64 ? Buffer.from(signingKeyBase64, 'base64') : randomBytes(32);
    if (this.key.length < 32) throw new Error('JWT_SIGNING_KEY must be at least 32 bytes');
  }

  async signAccess(claims: AccessClaims): Promise<string> {
    return new SignJWT({ sid: claims.sid })
      .setProtectedHeader({ alg: 'HS256', typ: 'at+jwt' })
      .setSubject(claims.sub)
      .setIssuer('plaaka')
      .setAudience('plaaka-api')
      .setIssuedAt()
      .setExpirationTime(`${this.accessTtlSeconds}s`)
      .sign(this.key);
  }

  async verifyAccess(token: string): Promise<AccessClaims | null> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        issuer: 'plaaka',
        audience: 'plaaka-api',
        algorithms: ['HS256'],
        typ: 'at+jwt',
      });
      if (typeof payload.sub !== 'string' || typeof payload.sid !== 'string') return null;
      return { sub: payload.sub, sid: payload.sid };
    } catch {
      return null;
    }
  }
}

/** 256-bit random token; only its SHA-256 is stored, so a database leak can't be replayed. */
export function newOpaqueToken(): { token: string; hash: Buffer } {
  const token = randomBytes(32).toString('base64url');
  return { token, hash: hashToken(token) };
}

export const hashToken = (token: string) => createHash('sha256').update(token).digest();
