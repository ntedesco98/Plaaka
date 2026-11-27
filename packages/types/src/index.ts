/** Opaque, non-guessable identifiers (UUIDv7) — see ADR 0004. */
export type Id<Brand extends string> = string & { readonly __brand: Brand };

export type UserId = Id<'User'>;
export type ShowId = Id<'Show'>;
export type CardId = Id<'Card'>;

export type Country = 'US' | 'CA';
export type Currency = 'USD' | 'CAD';
export type ThemePreference = 'system' | 'light' | 'dark';

/** Platforms the API distinguishes for payments and attestation. */
export type ClientPlatform = 'web' | 'ios' | 'android';

/** Every API error has this shape. Never contains stack traces or internals. */
export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    requestId?: string;
  };
}

export interface HealthResponse {
  status: 'ok';
  version: string;
}
