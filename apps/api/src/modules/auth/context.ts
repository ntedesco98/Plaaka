import type { FastifyReply, FastifyRequest } from 'fastify';
import type { Env } from '../../config.js';
import type { Db } from '../../db/index.js';
import type { Mailer } from '../mail/mailer.js';
import type { ObjectStorage } from '../storage/object-storage.js';
import type { SessionService } from './sessions.js';
import type { TokenService } from './tokens.js';

export interface AccountContext {
  env: Env;
  db: Db;
  mailer: Mailer;
  storage: ObjectStorage;
  tokens: TokenService;
  sessions: SessionService;
  requireAuth: (req: FastifyRequest, reply: FastifyReply) => Promise<void>;
  /** Clean-up at external providers when an account is deleted (e.g. saved cards at Stripe). */
  onAccountDeleted: Array<(user: { id: string; stripeCustomerId: string | null }) => Promise<void>>;
}
