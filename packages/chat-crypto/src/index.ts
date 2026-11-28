/**
 * End-to-end encryption for Plaaka chats (build prompt §11; ADR 0007).
 *
 * The same construction as libsodium's `crypto_box_curve25519xchacha20poly1305`, built from the
 * audited, pure-JS @noble libraries so it runs under Hermes without native code or WebAssembly:
 *
 *   key   = HKDF-SHA256(X25519(mySecret, theirPublic), salt = conversationId, info = "plaaka-dm-v1")
 *   box   = XChaCha20-Poly1305(key, random 24-byte nonce, AAD = version|conversation|sender|keys)
 *
 * Each device keeps its secret key in the Keychain / Keystore; only public keys reach the server.
 * The server stores and relays opaque ciphertext. Message type (text or meetup) is inside it.
 */
import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { x25519 } from '@noble/curves/ed25519.js';
import { hkdf } from '@noble/hashes/hkdf.js';
import { sha256 } from '@noble/hashes/sha2.js';

export type RandomBytes = (n: number) => Uint8Array;

export interface KeyPair {
  publicKey: Uint8Array;
  secretKey: Uint8Array;
}

export type ChatPayload =
  | { type: 'text'; text: string }
  /** "Propose a meetup": a time and an on-floor spot (table number or landmark). */
  | { type: 'meetup'; at: string; spot: string; note?: string };

export interface Sealed {
  /** base64 */
  ciphertext: string;
  /** base64, 24 bytes */
  nonce: string;
}

export interface MessageContext {
  conversationId: string;
  senderId: string;
  senderKeyId: string;
  recipientKeyId: string;
}

const VERSION = 'plaaka-dm-v1';
export const MAX_TEXT_LENGTH = 2000;
const enc = new TextEncoder();
const dec = new TextDecoder();

export function generateKeyPair(random: RandomBytes): KeyPair {
  const seed = random(32);
  if (seed.length !== 32) throw new Error('random source returned the wrong length');
  const { secretKey, publicKey } = x25519.keygen(seed);
  return { secretKey, publicKey };
}

export function publicKeyFor(secretKey: Uint8Array): Uint8Array {
  return x25519.getPublicKey(secretKey);
}

/** Both participants derive the same key, so each can read the whole conversation. */
export function conversationKey(mySecret: Uint8Array, theirPublic: Uint8Array, conversationId: string): Uint8Array {
  // noble rejects low-order public keys (an all-zero shared secret), so a bad key can't force a known key.
  const shared = x25519.getSharedSecret(mySecret, theirPublic);
  return hkdf(sha256, shared, enc.encode(conversationId), enc.encode(VERSION), 32);
}

const aad = (c: MessageContext) => enc.encode(`${VERSION}|${c.conversationId}|${c.senderId}|${c.senderKeyId}|${c.recipientKeyId}`);

export function seal(key: Uint8Array, payload: ChatPayload, ctx: MessageContext, random: RandomBytes): Sealed {
  validatePayload(payload);
  const nonce = random(24);
  if (nonce.length !== 24) throw new Error('random source returned the wrong length');
  const ct = xchacha20poly1305(key, nonce, aad(ctx)).encrypt(enc.encode(JSON.stringify(payload)));
  return { ciphertext: toBase64(ct), nonce: toBase64(nonce) };
}

/** Throws if the message was altered, sent under another context, or encrypted for another key. */
export function open(key: Uint8Array, sealed: Sealed, ctx: MessageContext): ChatPayload {
  const pt = xchacha20poly1305(key, fromBase64(sealed.nonce), aad(ctx)).decrypt(fromBase64(sealed.ciphertext));
  const payload = JSON.parse(dec.decode(pt)) as ChatPayload;
  validatePayload(payload);
  return payload;
}

function validatePayload(p: ChatPayload) {
  if (p.type === 'text') {
    if (typeof p.text !== 'string' || !p.text.trim() || p.text.length > MAX_TEXT_LENGTH) throw new Error('invalid text message');
  } else if (p.type === 'meetup') {
    if (Number.isNaN(Date.parse(p.at)) || typeof p.spot !== 'string' || !p.spot.trim() || p.spot.length > 120 || (p.note && p.note.length > 500)) throw new Error('invalid meetup');
  } else {
    throw new Error('unknown message type');
  }
}

/**
 * A short code both people can compare in person to confirm no one swapped their keys
 * (the server hands out public keys, so this is the check against a malicious server).
 */
export function safetyCode(a: Uint8Array, b: Uint8Array): string {
  const [x, y] = [toBase64(a), toBase64(b)].sort();
  const h = sha256(enc.encode(`${VERSION}|${x}|${y}`));
  let digits = '';
  for (let i = 0; i < 12; i++) digits += (((h[i * 2]! << 8) | h[i * 2 + 1]!) % 100).toString().padStart(2, '0');
  return digits.match(/.{4}/g)!.join(' ');
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
export function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | ((bytes[i + 1] ?? 0) << 8) | (bytes[i + 2] ?? 0);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (i + 1 < bytes.length ? B64[(n >> 6) & 63]! : '=') + (i + 2 < bytes.length ? B64[n & 63]! : '=');
  }
  return out;
}
export function fromBase64(s: string): Uint8Array {
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(s) || s.length % 4) throw new Error('invalid base64');
  const clean = s.replace(/=+$/, '');
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const n = (B64.indexOf(clean[i]!) << 18) | (B64.indexOf(clean[i + 1] ?? 'A') << 12) | (B64.indexOf(clean[i + 2] ?? 'A') << 6) | B64.indexOf(clean[i + 3] ?? 'A');
    out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}
