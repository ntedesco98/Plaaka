import { describe, expect, it } from 'vitest';
import { email, password, postalCode, username, uuidV7 } from './index.js';

describe('validation', () => {
  it('accepts US ZIP and Canadian postal codes', () => {
    for (const ok of ['90210', '10001-1234', 'M5V 3L9', 'h2x1y4']) expect(postalCode.safeParse(ok).success).toBe(true);
    for (const bad of ['1234', 'D5V 3L9', 'ABCDE']) expect(postalCode.safeParse(bad).success).toBe(false);
  });
  it('normalises email', () => expect(email.parse('  Me@Example.COM ')).toBe('me@example.com'));
  it('enforces username rules', () => {
    expect(username.safeParse('card_fan.99').success).toBe(true);
    expect(username.safeParse('9lives').success).toBe(false);
    expect(username.safeParse('ab').success).toBe(false);
  });
  it('requires 12+ char passwords', () => expect(password.safeParse('short').success).toBe(false));
  it('only accepts UUIDv7', () => {
    expect(uuidV7.safeParse('0190b9a4-7c3e-7d2a-9b1e-3f4a5b6c7d8e').success).toBe(true);
    expect(uuidV7.safeParse('550e8400-e29b-41d4-a716-446655440000').success).toBe(false); // v4
  });
});
