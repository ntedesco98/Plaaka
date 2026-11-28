import { sql } from 'kysely';
import { describeCard, type CardDetails, type CardListQuery, type CardResponse, type UpdateCardRequest } from '@plaaka/validation';
import type { Db } from '../../db/index.js';
import { HttpError } from '../../lib/errors.js';
import { uuidv7 } from '../../lib/uuidv7.js';
import { missingIdentityFields } from '../catalog/identity.js';
import type { CatalogService, MatchResult } from '../catalog/service.js';
import type { CardQuery } from '../catalog/types.js';
import type { CardClassifier, Classification } from '../classifier/classifier.js';
import { forClassifier, processCardImage } from '../images/process.js';
import { cardPrefix, type ObjectStorage } from '../storage/object-storage.js';

type Side = 'front' | 'back' | 'front_thumb' | 'back_thumb';
const IDENTITY_UNCERTAIN = new Set(['year', 'manufacturer', 'setName', 'cardNumber', 'name']);

export interface CardsDeps {
  db: Db;
  storage: ObjectStorage;
  classifier: CardClassifier;
  catalog: CatalogService;
  maxUploadsPerDay: number;
  log?: { error: (o: unknown, msg: string) => void };
}

/** Background work runs in-process with bounded concurrency. (A Redis-backed queue replaces this at scale.) */
class JobQueue {
  private running = 0;
  private pending: Array<() => Promise<void>> = [];
  private idleWaiters: Array<() => void> = [];
  constructor(private readonly concurrency: number) {}
  push(job: () => Promise<void>) {
    this.pending.push(job);
    this.pump();
  }
  private pump() {
    while (this.running < this.concurrency && this.pending.length) {
      const job = this.pending.shift()!;
      this.running++;
      job()
        .catch(() => undefined)
        .finally(() => {
          this.running--;
          this.pump();
          if (!this.running && !this.pending.length) this.idleWaiters.splice(0).forEach((r) => r());
        });
    }
  }
  /** Tests: resolves when all queued jobs finished. */
  idle(): Promise<void> {
    if (!this.running && !this.pending.length) return Promise.resolve();
    return new Promise((r) => this.idleWaiters.push(r));
  }
}

export class CardService {
  readonly queue = new JobQueue(2);
  constructor(private readonly d: CardsDeps) {}

  async create(userId: string, front: Buffer, back: Buffer): Promise<CardResponse> {
    const recent = await this.d.db
      .selectFrom('cards')
      .select(sql<string>`count(*)`.as('n'))
      .where('user_id', '=', userId)
      .where('created_at', '>', new Date(Date.now() - 86_400_000))
      .executeTakeFirstOrThrow();
    if (Number(recent.n) >= this.d.maxUploadsPerDay) {
      throw new HttpError(429, 'daily_limit', 'You’ve added a lot of cards today. Please try again tomorrow.');
    }
    const [f, b] = await Promise.all([processCardImage(front), processCardImage(back)]);
    const id = uuidv7();
    const prefix = cardPrefix(userId, id);
    const keys = { front: `${prefix}front.jpg`, back: `${prefix}back.jpg`, front_thumb: `${prefix}front_thumb.jpg`, back_thumb: `${prefix}back_thumb.jpg` };
    await Promise.all([
      this.d.storage.put(keys.front, f.full, 'image/jpeg'),
      this.d.storage.put(keys.back, b.full, 'image/jpeg'),
      this.d.storage.put(keys.front_thumb, f.thumb, 'image/jpeg'),
      this.d.storage.put(keys.back_thumb, b.thumb, 'image/jpeg'),
    ]);
    await this.d.db
      .insertInto('cards')
      .values({
        id,
        user_id: userId,
        catalog_card_id: null,
        status: 'processing',
        front_key: keys.front,
        back_key: keys.back,
        front_thumb_key: keys.front_thumb,
        back_thumb_key: keys.back_thumb,
        details: '{}',
        classification: null,
        match_confidence: null,
        missing_fields: [],
        grading_company: null,
        grade: null,
        cert_number: null,
        condition_note: null,
        asking_price_minor: null,
        asking_currency: null,
        description: 'New card, being identified',
      })
      .execute();
    this.queue.push(() => this.identify(id, f.full, b.full));
    return this.get(userId, id);
  }

  /** Server-side AI classification + catalog matching (build prompt §4, §15). */
  async identify(cardId: string, front: Buffer, back: Buffer): Promise<void> {
    try {
      const [fc, bc] = await Promise.all([forClassifier(front), forClassifier(back)]);
      const { classification, model, refused } = await this.d.classifier.classify(fc, bc);
      const details = classification ? detailsFrom(classification) : {};
      const slab = classification?.slab;
      // Fields the model is unsure about are shown pre-filled but never used to decide a match.
      const uncertainAll = new Set<string>(classification?.uncertainFields ?? []);
      const trusted = Object.fromEntries(Object.entries(details).filter(([k]) => !uncertainAll.has(k))) as CardDetails;
      const match: MatchResult | null =
        classification?.isTradingCard && trusted.name ? await this.d.catalog.match(toQuery(trusted)) : null;

      const identified = !!match?.catalogCardId;
      const merged = identified ? { ...details, ...canonicalFromMatch(match) } : details;
      const uncertain = (classification?.uncertainFields ?? []).filter((f) => IDENTITY_UNCERTAIN.has(f));
      const missing = identified ? [] : [...new Set([...missingIdentityFields(toQuery(merged)), ...uncertain])];
      const grading = slab?.isSlabbed ? { graded: true, company: slab.company, grade: slab.grade } : { graded: false };

      await this.d.db
        .updateTable('cards')
        .set({
          status: identified ? 'identified' : 'needs_review',
          catalog_card_id: match?.catalogCardId ?? null,
          details: JSON.stringify(merged),
          match_confidence: match?.confidence ?? null,
          missing_fields: missing,
          classification: JSON.stringify({
            model,
            refused,
            raw: classification,
            alternatives: (match?.alternatives ?? []).map(candidateToDetails),
          }),
          graded: !!slab?.isSlabbed,
          grading_company: slab?.isSlabbed ? slab.company : null,
          grade: slab?.isSlabbed ? slab.grade : null,
          cert_number: slab?.isSlabbed ? slab.certNumber : null,
          description: describeCard({ details: merged, grading }),
          updated_at: new Date(),
        })
        .where('id', '=', cardId)
        .where('status', '=', 'processing')
        .execute();
    } catch (err) {
      this.d.log?.error({ err, cardId }, 'card identification failed');
      // Never leave a card stuck: the user can always complete it by hand.
      await this.d.db
        .updateTable('cards')
        .set({ status: 'needs_review', missing_fields: ['year', 'manufacturer', 'setName', 'cardNumber', 'name'], description: 'Unidentified card', updated_at: new Date() })
        .where('id', '=', cardId)
        .where('status', '=', 'processing')
        .execute();
    }
  }

  async update(userId: string, cardId: string, body: UpdateCardRequest): Promise<CardResponse> {
    const card = await this.owned(userId, cardId);
    const set: Record<string, unknown> = { updated_at: new Date() };
    let details = card.details as CardDetails;
    if (body.details) {
      details = { ...details, ...body.details };
      const r = await this.d.catalog.resolveUserConfirmed(toQuery(details));
      set.details = JSON.stringify(details);
      set.catalog_card_id = r.catalogCardId;
      set.status = r.catalogCardId ? 'identified' : 'needs_review';
      set.missing_fields = r.missing;
      set.match_confidence = r.confidence;
    }
    let graded = card.graded;
    let company = card.grading_company;
    let grade = card.grade;
    if (body.grading) {
      graded = body.grading.graded;
      company = graded ? (body.grading.company ?? null) : null;
      grade = graded ? (body.grading.grade ?? null) : null;
      Object.assign(set, { graded, grading_company: company, grade, cert_number: graded ? (body.grading.certNumber ?? null) : null });
    }
    if (body.conditionNote !== undefined) set.condition_note = body.conditionNote;
    let price = card.asking_price_minor !== null && card.asking_currency ? { amountMinor: card.asking_price_minor, currency: card.asking_currency } : null;
    if (body.askingPrice !== undefined) {
      price = body.askingPrice;
      set.asking_price_minor = price?.amountMinor ?? null;
      set.asking_currency = price?.currency ?? null;
    }
    if (body.forTrade !== undefined) set.for_trade = body.forTrade;
    set.description = describeCard({ details, grading: { graded, company, grade }, askingPrice: price });
    await this.d.db.updateTable('cards').set(set).where('id', '=', cardId).where('user_id', '=', userId).execute();
    return this.get(userId, cardId);
  }

  async remove(userId: string, cardId: string): Promise<void> {
    await this.owned(userId, cardId);
    await this.d.db.deleteFrom('cards').where('id', '=', cardId).where('user_id', '=', userId).execute();
    await this.d.storage.deletePrefix(cardPrefix(userId, cardId));
  }

  async image(userId: string, cardId: string, side: Side): Promise<Buffer> {
    const card = await this.owned(userId, cardId);
    const key = { front: card.front_key, back: card.back_key, front_thumb: card.front_thumb_key, back_thumb: card.back_thumb_key }[side];
    const buf = await this.d.storage.get(key);
    if (!buf) throw new HttpError(404, 'not_found', 'Image not found');
    return buf;
  }

  async get(userId: string, cardId: string): Promise<CardResponse> {
    const row = await this.baseQuery(userId).where('cards.id', '=', cardId).executeTakeFirst();
    if (!row) throw new HttpError(404, 'not_found', 'Card not found');
    return toResponse(row);
  }

  async list(userId: string, q: CardListQuery): Promise<{ cards: CardResponse[]; total: number }> {
    let query = this.baseQuery(userId);
    const detail = (k: string) => sql<string>`cards.details->>${k}`;
    if (q.q) {
      const like = `%${q.q.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
      query = query.where(sql<boolean>`(cards.description ilike ${like} or ${detail('name')} ilike ${like} or ${detail('team')} ilike ${like})`);
    }
    if (q.category) query = query.where(detail('category'), '=', q.category);
    if (q.sportOrGame) query = query.where(sql`lower(${detail('sportOrGame')})`, '=', q.sportOrGame.toLowerCase());
    if (q.year) query = query.where(sql`(cards.details->>'year')::int`, '=', q.year);
    if (q.setName) query = query.where(detail('setName'), 'ilike', `%${q.setName}%`);
    if (q.parallel) query = query.where(detail('parallel'), 'ilike', `%${q.parallel}%`);
    if (q.graded) query = query.where('cards.graded', '=', q.graded === 'true');
    if (q.gradingCompany) query = query.where(sql`upper(cards.grading_company)`, '=', q.gradingCompany.toUpperCase());
    if (q.status) query = query.where('cards.status', '=', q.status);
    if (q.forTrade) query = query.where('cards.for_trade', '=', q.forTrade === 'true');
    const total = await query.clearSelect().select(sql<string>`count(*)`.as('n')).executeTakeFirstOrThrow();
    const order = {
      newest: sql`cards.created_at desc`,
      oldest: sql`cards.created_at asc`,
      name: sql`lower(cards.details->>'name') asc nulls last`,
      year: sql`(cards.details->>'year')::int desc nulls last`,
      price: sql`cards.asking_price_minor desc nulls last`,
    }[q.sort];
    const rows = await query.orderBy(order).limit(q.limit).offset(q.offset).execute();
    return { cards: rows.map(toResponse), total: Number(total.n) };
  }

  private baseQuery(userId: string) {
    return this.d.db
      .selectFrom('cards')
      .leftJoin('catalog_cards', 'catalog_cards.id', 'cards.catalog_card_id')
      .selectAll('cards')
      .select(sql<boolean>`coalesce(catalog_cards.verified, false)`.as('verified'))
      .where('cards.user_id', '=', userId);
  }

  private async owned(userId: string, cardId: string) {
    const row = await this.d.db.selectFrom('cards').selectAll().where('id', '=', cardId).where('user_id', '=', userId).executeTakeFirst();
    // Same 404 for "doesn't exist" and "not yours": no probing other users' card ids.
    if (!row) throw new HttpError(404, 'not_found', 'Card not found');
    return row;
  }
}

function detailsFrom(c: Classification): CardDetails {
  return {
    category: c.category === 'unknown' ? null : c.category,
    sportOrGame: c.sportOrGame,
    year: c.year,
    manufacturer: c.manufacturer,
    setName: c.setName,
    subset: c.subset,
    cardNumber: c.cardNumber,
    parallel: c.parallel,
    name: c.name,
    team: c.team,
    printRun: c.printRun,
    serialNumber: c.serialNumber,
    autograph: c.autograph,
    relic: c.relic,
    rookie: c.rookie,
  };
}

function toQuery(d: CardDetails): CardQuery {
  return { ...d, category: d.category ?? null };
}

function canonicalFromMatch(m: MatchResult | null): Partial<CardDetails> {
  const b = m?.best;
  if (!b) return {};
  return { category: b.category, sportOrGame: b.sportOrGame, year: b.year, manufacturer: b.manufacturer, setName: b.setName, cardNumber: b.cardNumber, parallel: b.parallel, name: b.name, team: b.team ?? undefined };
}

function candidateToDetails(c: MatchResult['alternatives'][number]) {
  return { category: c.category, sportOrGame: c.sportOrGame, year: c.year, manufacturer: c.manufacturer, setName: c.setName, subset: c.subset, cardNumber: c.cardNumber, parallel: c.parallel, name: c.name, team: c.team, imageUrl: c.imageUrl };
}

type Row = Awaited<ReturnType<ReturnType<CardService['baseQuery']>['executeTakeFirstOrThrow']>>;

function toResponse(r: Row): CardResponse {
  const cls = (r.classification ?? {}) as { alternatives?: CardResponse['alternatives'] };
  const base = `/cards/${r.id}/images`;
  return {
    id: r.id,
    status: r.status,
    details: r.details as CardDetails,
    catalogCardId: r.catalog_card_id,
    verified: r.verified,
    matchConfidence: r.match_confidence,
    missingFields: r.missing_fields,
    alternatives: r.status === 'identified' ? [] : (cls.alternatives ?? []),
    grading: { graded: r.graded, company: r.grading_company, grade: r.grade, certNumber: r.cert_number },
    conditionNote: r.condition_note,
    askingPrice: r.asking_price_minor !== null && r.asking_currency ? { amountMinor: r.asking_price_minor, currency: r.asking_currency } : null,
    forTrade: r.for_trade,
    description: r.description,
    images: { front: `${base}/front`, back: `${base}/back`, frontThumb: `${base}/front_thumb`, backThumb: `${base}/back_thumb` },
    createdAt: r.created_at.toISOString(),
  };
}
