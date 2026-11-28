import { ApiError } from '@plaaka/api-client';
import { conversationKey, fromBase64, generateKeyPair, open, publicKeyFor, seal, toBase64, type ChatPayload, type KeyPair } from '@plaaka/chat-crypto';
import type { ChatMessage, ConversationResponse } from '@plaaka/validation';
import { getRandomBytes } from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { api } from './api';
import { currentFix } from './checkin';

/**
 * Chat keys and encryption on the device (build prompt §11). The secret key lives only in the
 * iOS Keychain / Android Keystore (this device only, never backed up); the server gets the public
 * key. Decrypted messages are kept in memory only, so nothing is left on the phone after a show.
 */
const KEY = 'plaaka.chatkey.v1';
const OPTIONS = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };
const random = (n: number) => getRandomBytes(n);

let cached: { keyId: string; keys: KeyPair } | null = null;

export async function ensureChatKey(): Promise<{ keyId: string; keys: KeyPair }> {
  if (cached) return cached;
  const stored = await SecureStore.getItemAsync(KEY, OPTIONS);
  let keys: KeyPair;
  if (stored) {
    const secretKey = fromBase64(stored);
    keys = { secretKey, publicKey: publicKeyFor(secretKey) };
  } else {
    keys = generateKeyPair(random);
    await SecureStore.setItemAsync(KEY, toBase64(keys.secretKey), OPTIONS);
  }
  // Idempotent: re-registers the same public key, or replaces the old one after a reinstall.
  const { keyId } = await api.setChatKey(toBase64(keys.publicKey));
  cached = { keyId, keys };
  return cached;
}

/** Sign-out and account deletion: forget the key on this device. */
export async function forgetChatKey(): Promise<void> {
  cached = null;
  await SecureStore.deleteItemAsync(KEY, OPTIONS);
}

export type Decrypted = { id: string; mine: boolean; sentAt: string; senderId: string } & ({ ok: true; payload: ChatPayload } | { ok: false });

export function decryptAll(messages: ChatMessage[], conv: ConversationResponse, me: { userId: string; keyId: string; keys: KeyPair }): Decrypted[] {
  const peerKey = conv.peer.key;
  const key = peerKey ? conversationKey(me.keys.secretKey, fromBase64(peerKey.publicKey), conv.id) : null;
  return messages.map((m) => {
    const base = { id: m.id, mine: m.senderId === me.userId, sentAt: m.sentAt, senderId: m.senderId };
    // Messages sealed for an older key (someone reinstalled the app) can't be read on this device.
    const forCurrentKeys = m.senderId === me.userId ? m.senderKeyId === me.keyId && m.recipientKeyId === peerKey?.keyId : m.recipientKeyId === me.keyId && m.senderKeyId === peerKey?.keyId;
    if (!key || !forCurrentKeys) return { ...base, ok: false as const };
    try {
      return { ...base, ok: true as const, payload: open(key, m, { conversationId: conv.id, senderId: m.senderId, senderKeyId: m.senderKeyId, recipientKeyId: m.recipientKeyId }) };
    } catch {
      return { ...base, ok: false as const };
    }
  });
}

export type SendResult = { ok: true; message: ChatMessage } | { ok: false; code: string; message: string };

/** Encrypts on the device, then sends with a fresh location fix (sending needs to be in the zone). */
export async function sendEncrypted(conv: ConversationResponse, me: { userId: string; keyId: string; keys: KeyPair }, payload: ChatPayload): Promise<SendResult> {
  if (!conv.peer.key) return { ok: false, code: 'recipient_has_no_key', message: `${conv.peer.username} hasn’t opened Plaaka chat yet. Try again in a moment.` };
  const fix = await currentFix();
  if ('error' in fix) return { ok: false, code: 'location', message: fix.error };
  const key = conversationKey(me.keys.secretKey, fromBase64(conv.peer.key.publicKey), conv.id);
  const sealed = seal(key, payload, { conversationId: conv.id, senderId: me.userId, senderKeyId: me.keyId, recipientKeyId: conv.peer.key.keyId }, random);
  try {
    const message = await api.sendMessage(conv.id, { fix, senderKeyId: me.keyId, recipientKeyId: conv.peer.key.keyId, ...sealed });
    return { ok: true, message };
  } catch (e) {
    if (e instanceof ApiError) return { ok: false, code: e.code, message: e.message };
    return { ok: false, code: 'network', message: 'Your message wasn’t sent. Check your connection and try again.' };
  }
}

/** Meetup safety tip (build prompt §11): first message in a chat and every meetup proposal. */
export const SAFETY_TIP =
  'Safety tip: meet in a public area of the show floor, never in the parking lot or outside the venue. Check the card closely before you hand over payment.';

export function describeMeetup(p: Extract<ChatPayload, { type: 'meetup' }>): string {
  const t = new Date(p.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return `Meetup proposal: ${t} at ${p.spot}${p.note ? `. ${p.note}` : ''}`;
}
