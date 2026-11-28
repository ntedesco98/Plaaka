import type { ChatMessage, ConversationResponse, MessagesResponse, ReportRequest, SendMessageRequest } from '@plaaka/validation';
import type { Env } from '../../config.js';
import type { Db } from '../../db/index.js';
import { audit } from '../../lib/audit.js';
import { HttpError } from '../../lib/errors.js';
import { uuidv7 } from '../../lib/uuidv7.js';
import type { AttendanceService } from '../attendance/service.js';
import type { Mailer } from '../mail/mailer.js';

/**
 * End-to-end encrypted 1:1 chat (build prompt §11). The server is a key directory and a relay for
 * ciphertext: it can't read messages or tell a text from a meetup proposal. It does enforce who may
 * send: only attendees verified inside the zone right now, never across a block.
 */
export class ChatService {
  constructor(
    private readonly d: { db: Db; attendance: AttendanceService; mailer: Mailer; env: Pick<Env, 'SUPPORT_INBOX_EMAIL'> },
  ) {}

  // ---- Key directory ----------------------------------------------------------------------

  async setKey(userId: string, publicKeyB64: string) {
    const pk = Buffer.from(publicKeyB64, 'base64');
    if (pk.length !== 32) throw new HttpError(400, 'invalid_key', 'Expected a 32-byte public key');
    const current = await this.activeKey(userId);
    if (current && current.public_key.equals(pk)) return { keyId: current.id, publicKey: publicKeyB64 };
    const id = uuidv7();
    await this.d.db.transaction().execute(async (trx) => {
      await trx.updateTable('user_keys').set({ revoked_at: new Date() }).where('user_id', '=', userId).where('revoked_at', 'is', null).execute();
      await trx.insertInto('user_keys').values({ id, user_id: userId, public_key: pk, revoked_at: null }).execute();
    });
    return { keyId: id, publicKey: pk.toString('base64') };
  }

  private activeKey(userId: string) {
    return this.d.db.selectFrom('user_keys').select(['id', 'public_key']).where('user_id', '=', userId).where('revoked_at', 'is', null).executeTakeFirst();
  }

  // ---- Conversations ----------------------------------------------------------------------

  async start(showId: string, viewerId: string, peerId: string): Promise<ConversationResponse> {
    if (peerId === viewerId) throw new HttpError(400, 'invalid_peer', 'You can’t message yourself.');
    const me = await this.d.attendance.access(viewerId, showId);
    if (!me.active) throw new HttpError(403, 'no_access', 'Check in at the show to message other attendees.');
    if (await this.isBlocked(viewerId, peerId)) throw new HttpError(403, 'blocked', 'You can’t message this person.');
    // You can start a chat with anyone verified at the show today (that's who search shows).
    const peer = await this.d.attendance.access(peerId, showId);
    if (!peer.active) throw new HttpError(404, 'not_found', 'This person isn’t at the show right now.');
    const [a, b] = [viewerId, peerId].sort() as [string, string];
    await this.d.db
      .insertInto('conversations')
      .values({ id: uuidv7(), show_id: showId, user_a: a, user_b: b, last_message_at: null })
      .onConflict((oc) => oc.columns(['show_id', 'user_a', 'user_b']).doNothing())
      .execute();
    const c = await this.d.db.selectFrom('conversations').selectAll().where('show_id', '=', showId).where('user_a', '=', a).where('user_b', '=', b).executeTakeFirstOrThrow();
    return this.view(c, viewerId);
  }

  async list(showId: string, viewerId: string): Promise<ConversationResponse[]> {
    const rows = await this.d.db
      .selectFrom('conversations')
      .selectAll()
      .where('show_id', '=', showId)
      .where((eb) => eb.or([eb('user_a', '=', viewerId), eb('user_b', '=', viewerId)]))
      .orderBy('last_message_at', (o) => o.desc().nullsLast())
      .execute();
    return Promise.all(rows.map((c) => this.view(c, viewerId)));
  }

  async get(conversationId: string, viewerId: string): Promise<ConversationResponse> {
    return this.view(await this.participantOrThrow(conversationId, viewerId), viewerId);
  }

  private async view(c: { id: string; show_id: string; user_a: string; user_b: string; last_message_at: Date | null }, viewerId: string): Promise<ConversationResponse> {
    const peerId = c.user_a === viewerId ? c.user_b : c.user_a;
    const peer = await this.d.db.selectFrom('users').select(['id', 'username']).where('id', '=', peerId).executeTakeFirstOrThrow();
    const reg = await this.d.db.selectFrom('show_registrations').select(['is_vendor', 'table_number']).where('user_id', '=', peerId).where('show_id', '=', c.show_id).executeTakeFirst();
    const key = await this.activeKey(peerId);
    return {
      id: c.id,
      showId: c.show_id,
      peer: {
        userId: peer.id,
        username: peer.username,
        vendor: reg?.is_vendor && reg.table_number ? { tableNumber: reg.table_number } : null,
        key: key ? { keyId: key.id, publicKey: key.public_key.toString('base64') } : null,
      },
      lastMessageAt: c.last_message_at?.toISOString() ?? null,
      blocked: await this.isBlocked(viewerId, peerId),
    };
  }

  private async participantOrThrow(conversationId: string, viewerId: string) {
    const c = await this.d.db
      .selectFrom('conversations')
      .selectAll()
      .where('id', '=', conversationId)
      .where((eb) => eb.or([eb('user_a', '=', viewerId), eb('user_b', '=', viewerId)]))
      .executeTakeFirst();
    // Ended shows have no chats left (deleted), so this is also the "show ended" answer.
    if (!c) throw new HttpError(404, 'not_found', 'This chat is no longer available.');
    return c;
  }

  // ---- Messages ---------------------------------------------------------------------------

  /** Readable by both participants until the show ends, in or out of the zone (read-only outside). */
  async messages(conversationId: string, viewerId: string, after?: string): Promise<MessagesResponse> {
    const c = await this.participantOrThrow(conversationId, viewerId);
    let q = this.d.db.selectFrom('messages').selectAll().where('conversation_id', '=', c.id).orderBy('id').limit(200);
    if (after) q = q.where('id', '>', after);
    const rows = await q.execute();
    const peerId = c.user_a === viewerId ? c.user_b : c.user_a;
    const access = await this.d.attendance.access(viewerId, c.show_id);
    const blocked = await this.isBlocked(viewerId, peerId);
    return {
      messages: rows.map(toMessage),
      canSend: access.canMessage && !blocked,
      reason: blocked ? 'blocked' : !access.active ? 'no_access' : !access.canMessage ? 'outside_zone' : null,
    };
  }

  async send(conversationId: string, viewerId: string, body: SendMessageRequest, ip: string | null): Promise<ChatMessage> {
    const c = await this.participantOrThrow(conversationId, viewerId);
    const peerId = c.user_a === viewerId ? c.user_b : c.user_a;
    if (await this.isBlocked(viewerId, peerId)) throw new HttpError(403, 'blocked', 'You can’t message this person.');
    // Sending needs a fresh location fix inside the zone (build prompt §8, §11).
    const p = await this.d.attendance.presence(viewerId, c.show_id, body.fix, ip);
    if (p.reason === 'show_ended') throw new HttpError(410, 'show_ended', 'This show has ended. Its chats have been deleted.');
    if (!p.accessActive) throw new HttpError(403, 'no_access', 'Check in at the show to send messages.');
    if (!p.canMessage) throw new HttpError(403, 'outside_zone', 'You’re outside the show zone. Messaging is paused until you’re back inside.');
    const [mine, theirs] = await Promise.all([this.activeKey(viewerId), this.activeKey(peerId)]);
    if (!theirs) throw new HttpError(409, 'recipient_has_no_key', 'This person hasn’t opened Plaaka chat yet. Try again in a moment.');
    if (!mine || mine.id !== body.senderKeyId || theirs.id !== body.recipientKeyId) throw new HttpError(409, 'stale_key', 'Encryption keys changed. Refresh the chat and send again.');
    const row = {
      id: uuidv7(),
      conversation_id: c.id,
      sender_id: viewerId,
      sender_key_id: body.senderKeyId,
      recipient_key_id: body.recipientKeyId,
      ciphertext: Buffer.from(body.ciphertext, 'base64'),
      nonce: Buffer.from(body.nonce, 'base64'),
      created_at: new Date(),
    };
    if (row.nonce.length !== 24) throw new HttpError(400, 'invalid_nonce', 'Invalid nonce');
    await this.d.db.insertInto('messages').values(row).execute();
    await this.d.db.updateTable('conversations').set({ last_message_at: row.created_at }).where('id', '=', c.id).execute();
    return toMessage(row);
  }

  // ---- Block and report -------------------------------------------------------------------

  async isBlocked(a: string, b: string): Promise<boolean> {
    const r = await this.d.db
      .selectFrom('blocks')
      .select('blocker_id')
      .where((eb) => eb.or([eb.and([eb('blocker_id', '=', a), eb('blocked_id', '=', b)]), eb.and([eb('blocker_id', '=', b), eb('blocked_id', '=', a)])]))
      .executeTakeFirst();
    return !!r;
  }

  async block(viewerId: string, targetId: string) {
    if (viewerId === targetId) throw new HttpError(400, 'invalid_target', 'You can’t block yourself.');
    const exists = await this.d.db.selectFrom('users').select('id').where('id', '=', targetId).executeTakeFirst();
    if (!exists) throw new HttpError(404, 'not_found', 'User not found');
    await this.d.db.insertInto('blocks').values({ blocker_id: viewerId, blocked_id: targetId }).onConflict((oc) => oc.doNothing()).execute();
    await audit(this.d.db, 'user_blocked', { userId: viewerId, meta: { target: targetId } });
  }

  async unblock(viewerId: string, targetId: string) {
    await this.d.db.deleteFrom('blocks').where('blocker_id', '=', viewerId).where('blocked_id', '=', targetId).execute();
  }

  async blocks(viewerId: string) {
    const rows = await this.d.db.selectFrom('blocks').innerJoin('users', 'users.id', 'blocks.blocked_id').select(['users.id', 'users.username', 'blocks.created_at']).where('blocker_id', '=', viewerId).orderBy('blocks.created_at', 'desc').execute();
    return { blocked: rows.map((r) => ({ userId: r.id, username: r.username, since: r.created_at.toISOString() })) };
  }

  async report(viewerId: string, body: ReportRequest & { messages: NonNullable<ReportRequest['messages']> }, ip: string | null) {
    if (body.targetUserId === viewerId) throw new HttpError(400, 'invalid_target', 'You can’t report yourself.');
    const target = await this.d.db.selectFrom('users').select(['id', 'username']).where('id', '=', body.targetUserId).executeTakeFirst();
    if (!target) throw new HttpError(404, 'not_found', 'User not found');
    // Submitted messages must exist in one of the reporter's chats with the reported person.
    // Their text can't be verified (chats are E2E encrypted); the report says so.
    let verified = 0;
    if (body.messages.length) {
      const ids = body.messages.map((m) => m.messageId);
      const rows = await this.d.db
        .selectFrom('messages')
        .innerJoin('conversations', 'conversations.id', 'messages.conversation_id')
        .select(['messages.id', 'messages.sender_id'])
        .where('messages.id', 'in', ids)
        .where((eb) => eb.or([eb.and([eb('user_a', '=', viewerId), eb('user_b', '=', target.id)]), eb.and([eb('user_b', '=', viewerId), eb('user_a', '=', target.id)])]))
        .execute();
      const known = new Map(rows.map((r) => [r.id, r.sender_id]));
      if (body.messages.some((m) => known.get(m.messageId) !== m.senderId)) throw new HttpError(400, 'invalid_messages', 'Those messages aren’t from your chat with this person.');
      verified = rows.length;
    }
    const id = uuidv7();
    const reporter = await this.d.db.selectFrom('users').select('username').where('id', '=', viewerId).executeTakeFirstOrThrow();
    await this.d.db
      .insertInto('reports')
      .values({
        id,
        reporter_id: viewerId,
        target_user_id: target.id,
        show_id: body.showId ?? null,
        kind: body.kind,
        card_id: body.cardId ?? null,
        reason: body.reason,
        details: body.details ?? null,
        submitted_messages: JSON.stringify(body.messages),
        resolution: null,
        reviewed_at: null,
      })
      .execute();
    await audit(this.d.db, 'report_submitted', { userId: viewerId, ip, meta: { reportId: id, kind: body.kind, target: target.id } });
    if (this.d.env.SUPPORT_INBOX_EMAIL) {
      const transcript = body.messages.map((m) => `[${m.sentAt}] ${m.senderId === target.id ? target.username : reporter.username}: ${m.text}`).join('\n');
      await this.d.mailer
        .send({
          to: this.d.env.SUPPORT_INBOX_EMAIL,
          subject: `Plaaka report ${id.slice(-8)}: ${body.reason} (${body.kind})`,
          text: `Report ${id}\nReporter: ${reporter.username}\nReported: ${target.username} (${target.id})\nKind: ${body.kind}\nReason: ${body.reason}\nShow: ${body.showId ?? '-'}\nCard: ${body.cardId ?? '-'}\n\nDetails:\n${body.details ?? '-'}\n\nMessages submitted by the reporter (${verified} of ${body.messages.length} confirmed to exist; text can't be verified because chats are end-to-end encrypted):\n${transcript || '-'}\n\nReview: pnpm --filter @plaaka/api reports:review -- --id ${id}`,
        })
        .catch(() => undefined);
    }
    return { reportId: id };
  }
}

function toMessage(r: { id: string; sender_id: string; sender_key_id: string; recipient_key_id: string; ciphertext: Buffer; nonce: Buffer; created_at: Date }): ChatMessage {
  return {
    id: r.id,
    senderId: r.sender_id,
    senderKeyId: r.sender_key_id,
    recipientKeyId: r.recipient_key_id,
    ciphertext: r.ciphertext.toString('base64'),
    nonce: r.nonce.toString('base64'),
    sentAt: r.created_at.toISOString(),
  };
}
