import type { Db } from '../../db/index.js';
import { audit } from '../../lib/audit.js';
import { uuidv7 } from '../../lib/uuidv7.js';
import { hashToken, newOpaqueToken, type TokenService } from './tokens.js';

export interface IssuedSession {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  userId: string;
  refreshTokenId: string;
}

export class SessionService {
  constructor(
    private db: Db,
    private tokens: TokenService,
    private refreshTtlDays: number,
  ) {}

  async create(userId: string, client: 'web' | 'mobile', familyId: string = uuidv7()): Promise<IssuedSession> {
    const { token, hash } = newOpaqueToken();
    const id = uuidv7();
    await this.db
      .insertInto('refresh_tokens')
      .values({
        id,
        user_id: userId,
        family_id: familyId,
        token_hash: hash,
        client,
        expires_at: new Date(Date.now() + this.refreshTtlDays * 86_400_000),
      })
      .execute();
    return {
      accessToken: await this.tokens.signAccess({ sub: userId, sid: familyId }),
      refreshToken: token,
      expiresIn: this.tokens.accessTtlSeconds,
      userId,
      refreshTokenId: id,
    };
  }

  /**
   * Rotating refresh tokens with reuse detection: each refresh token works once.
   * Presenting an already-rotated token means it was stolen, so the whole family
   * (every token descended from that login) is revoked.
   */
  async rotate(refreshToken: string, ip: string | null): Promise<IssuedSession | null> {
    const row = await this.db
      .selectFrom('refresh_tokens')
      .innerJoin('users', 'users.id', 'refresh_tokens.user_id')
      .select([
        'refresh_tokens.id',
        'refresh_tokens.user_id',
        'refresh_tokens.family_id',
        'refresh_tokens.client',
        'refresh_tokens.expires_at',
        'refresh_tokens.revoked_at',
        'refresh_tokens.replaced_by',
        'users.banned_at',
      ])
      .where('refresh_tokens.token_hash', '=', hashToken(refreshToken))
      .executeTakeFirst();
    if (!row) return null;

    if (row.replaced_by) {
      // Already rotated: a copy of this token is being replayed.
      await this.revokeFamily(row.family_id);
      await audit(this.db, 'refresh_token_reuse', { userId: row.user_id, ip, meta: { familyId: row.family_id } });
      return null;
    }
    if (row.revoked_at || row.expires_at < new Date() || row.banned_at) return null;

    const next = await this.create(row.user_id, row.client, row.family_id);
    // Mark the old token as replaced only if nobody else rotated it concurrently.
    const updated = await this.db
      .updateTable('refresh_tokens')
      .set({ replaced_by: next.refreshTokenId, revoked_at: new Date() })
      .where('id', '=', row.id)
      .where('replaced_by', 'is', null)
      .executeTakeFirst();
    if (Number(updated.numUpdatedRows) !== 1) {
      await this.revokeFamily(row.family_id);
      return null;
    }
    return next;
  }

  async revokeFamily(familyId: string): Promise<void> {
    await this.db.updateTable('refresh_tokens').set({ revoked_at: new Date() }).where('family_id', '=', familyId).where('revoked_at', 'is', null).execute();
  }

  async revokeAllForUser(userId: string): Promise<void> {
    await this.db.updateTable('refresh_tokens').set({ revoked_at: new Date() }).where('user_id', '=', userId).where('revoked_at', 'is', null).execute();
  }

  async isFamilyActive(familyId: string): Promise<boolean> {
    const row = await this.db
      .selectFrom('refresh_tokens')
      .select('id')
      .where('family_id', '=', familyId)
      .where('revoked_at', 'is', null)
      .executeTakeFirst();
    return !!row;
  }
}
