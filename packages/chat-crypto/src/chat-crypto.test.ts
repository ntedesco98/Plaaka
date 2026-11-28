import { randomBytes } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { conversationKey, fromBase64, generateKeyPair, open, safetyCode, seal, toBase64, type MessageContext } from './index.js';

const rand = (n: number) => new Uint8Array(randomBytes(n));
const ctx: MessageContext = { conversationId: 'c1', senderId: 'alice', senderKeyId: 'ka', recipientKeyId: 'kb' };

describe('chat crypto', () => {
  const alice = generateKeyPair(rand);
  const bob = generateKeyPair(rand);
  const kA = conversationKey(alice.secretKey, bob.publicKey, 'c1');
  const kB = conversationKey(bob.secretKey, alice.publicKey, 'c1');

  it('both sides derive the same key; a different conversation gets a different key', () => {
    expect(toBase64(kA)).toBe(toBase64(kB));
    expect(toBase64(conversationKey(alice.secretKey, bob.publicKey, 'c2'))).not.toBe(toBase64(kA));
  });

  it('round-trips text and meetup messages; ciphertext reveals neither text nor type', () => {
    const s = seal(kA, { type: 'text', text: 'Is the Ohtani still available?' }, ctx, rand);
    expect(open(kB, s, ctx)).toEqual({ type: 'text', text: 'Is the Ohtani still available?' });
    const raw = Buffer.from(fromBase64(s.ciphertext)).toString('latin1');
    expect(raw).not.toMatch(/Ohtani|text|type/);
    const m = seal(kA, { type: 'meetup', at: '2026-12-05T18:00:00Z', spot: 'Table B12' }, ctx, rand);
    expect(open(kB, m, ctx)).toMatchObject({ type: 'meetup', spot: 'Table B12' });
  });

  it('fresh nonce every message', () => {
    const a = seal(kA, { type: 'text', text: 'hi' }, ctx, rand);
    const b = seal(kA, { type: 'text', text: 'hi' }, ctx, rand);
    expect(a.nonce).not.toBe(b.nonce);
    expect(a.ciphertext).not.toBe(b.ciphertext);
  });

  it('rejects tampering, a wrong key, and replay into another conversation or sender', () => {
    const s = seal(kA, { type: 'text', text: 'hi' }, ctx, rand);
    const bytes = fromBase64(s.ciphertext);
    bytes[0] = bytes[0]! ^ 1;
    expect(() => open(kB, { ...s, ciphertext: toBase64(bytes) }, ctx)).toThrow();
    const eve = generateKeyPair(rand);
    expect(() => open(conversationKey(eve.secretKey, alice.publicKey, 'c1'), s, ctx)).toThrow();
    expect(() => open(kB, s, { ...ctx, conversationId: 'c2' })).toThrow();
    expect(() => open(kB, s, { ...ctx, senderId: 'mallory' })).toThrow();
  });

  it('refuses invalid payloads and low-order public keys', () => {
    expect(() => seal(kA, { type: 'text', text: '   ' }, ctx, rand)).toThrow();
    expect(() => seal(kA, { type: 'meetup', at: 'soon', spot: 'x' }, ctx, rand)).toThrow();
    expect(() => conversationKey(alice.secretKey, new Uint8Array(32), 'c1')).toThrow();
  });

  it('safety code is the same on both sides and changes with the keys', () => {
    const code = safetyCode(alice.publicKey, bob.publicKey);
    expect(code).toMatch(/^\d{4}( \d{4}){5}$/);
    expect(safetyCode(bob.publicKey, alice.publicKey)).toBe(code);
    expect(safetyCode(alice.publicKey, generateKeyPair(rand).publicKey)).not.toBe(code);
  });

  it('base64 matches Node', () => {
    for (const n of [0, 1, 2, 3, 31, 32, 33]) {
      const b = rand(n);
      expect(toBase64(b)).toBe(Buffer.from(b).toString('base64'));
      expect(Buffer.from(fromBase64(toBase64(b)))).toEqual(Buffer.from(b));
    }
  });
});
