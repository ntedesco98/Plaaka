import { describe, expect, it } from 'vitest';
import { ageOn, dateOfBirth, locationInput, signupRequest } from './index.js';

describe('age', () => {
  const today = new Date('2026-11-27T12:00:00Z');
  it('turns 18 on the birthday, not before', () => {
    expect(ageOn('2008-11-27', today)).toBe(18);
    expect(ageOn('2008-11-28', today)).toBe(17);
    expect(ageOn('2008-12-01', today)).toBe(17);
  });
  it('rejects impossible dates', () => {
    expect(dateOfBirth.safeParse('2001-02-30').success).toBe(false);
    expect(dateOfBirth.safeParse('1990-13-01').success).toBe(false);
    expect(dateOfBirth.safeParse('1990-06-15').success).toBe(true);
  });
});

describe('signup', () => {
  const base = { email: 'a@b.co', username: 'collector1', password: 'correct horse battery', dateOfBirth: '1990-01-01', termsVersion: 'v1' };
  it('requires accepting terms', () => {
    expect(signupRequest.safeParse({ ...base, acceptTerms: false }).success).toBe(false);
    expect(signupRequest.safeParse({ ...base, acceptTerms: true }).success).toBe(true);
  });
  it('location is optional but must not be empty when given', () => {
    expect(locationInput.safeParse({}).success).toBe(false);
    expect(locationInput.safeParse({ postalCode: 'M5V 3L9' }).success).toBe(true);
  });
});
