import { sql } from 'kysely';
import type { Redis } from 'ioredis';
import type { CheckoutOptionsResponse, CheckinResponse, LocationFix, PresenceResponse, RegistrationRequest, RegistrationResponse } from '@plaaka/validation';
import type { BusinessConfig, Env } from '../../config.js';
import type { Db } from '../../db/index.js';
import { audit } from '../../lib/audit.js';
import { HttpError } from '../../lib/errors.js';
import { uuidv7 } from '../../lib/uuidv7.js';
import { hashToken, newOpaqueToken } from '../auth/tokens.js';
import { localParts } from '../shows/import/sources.js';
import type { CardPaymentProvider, StoreVerifier } from '../payments/providers.js';

type Rejection = Extract<CheckinResponse, { status: 'rejected' }>;

/**
 * Remembers each user's last accepted fix for a few minutes, for the impossible-travel check.
 * Redis with a TTL in production, so coordinates are never written to the database (§8).
 */
export interface LastFixStore {
  get(userId: string): Promise<{ lat: number; lng: number; at: number } | null>;
  set(userId: string, fix: { lat: number; lng: number; at: number }): Promise<void>;
}
const FIX_TTL_SECONDS = 30 * 60;
export class RedisLastFixStore implements LastFixStore {
  constructor(private readonly redis: Redis) {}
  async get(userId: string) {
    const v = await this.redis.get(`plaaka:lastfix:${userId}`);
    return v ? (JSON.parse(v) as { lat: number; lng: number; at: number }) : null;
  }
  async set(userId: string, fix: { lat: number; lng: number; at: number }) {
    await this.redis.set(`plaaka:lastfix:${userId}`, JSON.stringify(fix), 'EX', FIX_TTL_SECONDS);
  }
}
export class MemoryLastFixStore implements LastFixStore {
  private m = new Map<string, { lat: number; lng: number; at: number; exp: number }>();
  async get(userId: string) {
    const v = this.m.get(userId);
    return v && v.exp > Date.now() ? { lat: v.lat, lng: v.lng, at: v.at } : null;
  }
  async set(userId: string, fix: { lat: number; lng: number; at: number }) {
    this.m.set(userId, { ...fix, exp: Date.now() + FIX_TTL_SECONDS * 1000 });
  }
}

export interface AttendanceDeps {
  db: Db;
  env: Pick<Env, 'PUBLIC_WEB_ORIGIN' | 'ATTESTATION_REQUIRED' | 'NODE_ENV'>;
  business: BusinessConfig;
  cards: CardPaymentProvider | null;
  store: StoreVerifier;
  lastFix: LastFixStore;
  now: () => Date;
}

const MESSAGES: Record<Rejection['reason'], string> = {
  not_registered: 'Register for this show first. It’s free.',
  show_ended: 'This show has ended.',
  show_cancelled: 'This show has been cancelled.',
  not_open: 'Check-in opens during the show’s hours.',
  mock_location: 'Your device is using a simulated location. Turn off mock location apps and try again.',
  low_accuracy: 'Your location isn’t precise enough. Step near a door or window, or turn on Wi-Fi, and try again.',
  stale_fix: 'We couldn’t get a fresh location. Try again.',
  implausible_movement: 'Your location changed too quickly to be real. Try again in a few minutes.',
  attestation_failed: 'We couldn’t verify this device. Update the app and try again.',
  outside_zone: 'You’re not at the show yet. Check in when you arrive.',
};

const reject = (reason: Rejection['reason'], extra: Partial<Rejection> = {}): Rejection => ({
  status: 'rejected',
  reason,
  message: MESSAGES[reason],
  distanceM: null,
  opensAt: null,
  ...extra,
});

export class AttendanceService {
  constructor(private readonly d: AttendanceDeps) {}

  get cardProvider() {
    return this.d.cards;
  }

  // ------------------------------------------------------------------------------------------
  // Registration (free; build prompt §8)
  // ------------------------------------------------------------------------------------------

  async register(userId: string, showId: string, body: RegistrationRequest): Promise<RegistrationResponse> {
    const show = await this.showOrThrow(showId);
    if (await this.isEnded(show)) throw new HttpError(410, 'show_ended', 'This show has ended.');
    if (show.status === 'cancelled') throw new HttpError(409, 'show_cancelled', 'This show has been cancelled.');
    const existing = await this.registration(userId, showId);
    if (existing) return this.update(userId, showId, body);
    const id = uuidv7();
    await this.d.db
      .insertInto('show_registrations')
      .values({ id, user_id: userId, show_id: showId, is_vendor: !!body.vendor, table_number: body.vendor?.tableNumber ?? null, prepay_payment_method: null, prepay_consent_at: null, prepay_consent_version: null })
      .onConflict((oc) => oc.columns(['user_id', 'show_id']).doNothing())
      .execute();
    // Default selection: every card marked for trade or sale (build prompt §8).
    const cardIds = body.cardIds ?? (await this.d.db.selectFrom('cards').select('id').where('user_id', '=', userId).where('for_trade', '=', true).execute()).map((c) => c.id);
    await this.setCards(userId, id, cardIds);
    return this.view(userId, showId);
  }

  async update(userId: string, showId: string, body: RegistrationRequest): Promise<RegistrationResponse> {
    const show = await this.showOrThrow(showId);
    const reg = await this.registration(userId, showId);
    if (!reg) throw new HttpError(404, 'not_registered', 'You’re not registered for this show.');
    // Selection can change until the show ends (build prompt §8).
    if (await this.isEnded(show)) throw new HttpError(410, 'show_ended', 'This show has ended.');
    if (body.vendor !== undefined) {
      await this.d.db
        .updateTable('show_registrations')
        .set({ is_vendor: !!body.vendor, table_number: body.vendor?.tableNumber ?? null, updated_at: new Date() })
        .where('id', '=', reg.id)
        .execute();
    }
    if (body.cardIds) await this.setCards(userId, reg.id, body.cardIds);
    return this.view(userId, showId);
  }

  async unregister(userId: string, showId: string): Promise<void> {
    const reg = await this.registration(userId, showId);
    if (!reg) return;
    const pass = await this.d.db.selectFrom('show_passes').select('status').where('user_id', '=', userId).where('show_id', '=', showId).executeTakeFirst();
    if (pass?.status === 'paid') throw new HttpError(409, 'already_entered', 'You’ve already checked in to this show.');
    await this.d.db.deleteFrom('show_registrations').where('id', '=', reg.id).execute();
  }

  private async setCards(userId: string, registrationId: string, cardIds: string[]) {
    // Only the user's own cards can be made visible.
    const owned = cardIds.length
      ? (await this.d.db.selectFrom('cards').select('id').where('user_id', '=', userId).where('id', 'in', [...new Set(cardIds)]).execute()).map((c) => c.id)
      : [];
    if (owned.length !== new Set(cardIds).size) throw new HttpError(400, 'invalid_cards', 'Some of those cards aren’t in your portfolio.');
    await this.d.db.transaction().execute(async (trx) => {
      await trx.deleteFrom('registration_cards').where('registration_id', '=', registrationId).execute();
      if (owned.length) await trx.insertInto('registration_cards').values(owned.map((card_id) => ({ registration_id: registrationId, card_id }))).execute();
      await trx.updateTable('show_registrations').set({ updated_at: new Date() }).where('id', '=', registrationId).execute();
    });
  }

  async view(userId: string, showId: string): Promise<RegistrationResponse> {
    const reg = await this.registration(userId, showId);
    if (!reg) throw new HttpError(404, 'not_registered', 'You’re not registered for this show.');
    const show = await this.showOrThrow(showId);
    const cards = await this.d.db.selectFrom('registration_cards').select('card_id').where('registration_id', '=', reg.id).execute();
    const pass = await this.d.db.selectFrom('show_passes').selectAll().where('user_id', '=', userId).where('show_id', '=', showId).executeTakeFirst();
    const now = this.d.now();
    const today = await this.d.db
      .selectFrom('show_checkins')
      .select(['access_until', 'last_in_zone_at'])
      .where('user_id', '=', userId)
      .where('show_id', '=', showId)
      .where('access_until', '>', now)
      .executeTakeFirst();
    return {
      showId,
      registeredAt: reg.created_at.toISOString(),
      cardIds: cards.map((c) => c.card_id),
      vendor: reg.is_vendor && reg.table_number ? { tableNumber: reg.table_number } : null,
      prepay: reg.prepay_payment_method && reg.prepay_consent_at ? { active: true, consentedAt: reg.prepay_consent_at.toISOString() } : null,
      pass: pass ? { status: pass.status, source: pass.source, amountMinor: pass.amount_minor, currency: pass.currency, failureCode: pass.failure_code } : null,
      today: today && pass?.status === 'paid' ? { accessUntil: today.access_until.toISOString(), lastInZoneAt: today.last_in_zone_at.toISOString() } : null,
      showEnded: await this.isEnded(show),
      webCheckoutStorefronts: this.d.business.webCheckout.storefronts,
    };
  }

  // ------------------------------------------------------------------------------------------
  // Web pre-purchase (ADR 0002): save a card now, charge it once on first verified entry
  // ------------------------------------------------------------------------------------------

  webCheckoutAllowed(storefront: 'US' | 'CA' | null): boolean {
    return !!storefront && this.d.business.webCheckout.storefronts.includes(storefront);
  }

  checkoutUrl(showIds: string[]): string {
    return `${this.d.env.PUBLIC_WEB_ORIGIN}/passes/checkout?shows=${showIds.join(',')}`;
  }

  /** Single-show prepay (show page on the web). Same rules as checkout. */
  async startPrepay(userId: string, showId: string) {
    if (!(await this.registration(userId, showId))) throw new HttpError(404, 'not_registered', 'Register for this show first.');
    const r = await this.startCheckout(userId, [showId]);
    return { ...r, price: r.shows[0]!.price };
  }

  async confirmPrepay(userId: string, showId: string, setupIntentId: string, consentVersion: string, ip: string | null): Promise<RegistrationResponse> {
    await this.confirmCheckout(userId, [showId], setupIntentId, consentVersion, ip);
    return this.view(userId, showId);
  }

  /** Upcoming shows the user can still buy a pass for: registered ones, plus any they asked for. */
  async checkoutOptions(userId: string, extraShowIds: string[]): Promise<CheckoutOptionsResponse> {
    const today = this.d.now().toISOString().slice(0, 10);
    const rows = await this.d.db
      .selectFrom('shows')
      .leftJoin('show_registrations as r', (j) => j.onRef('r.show_id', '=', 'shows.id').on('r.user_id', '=', userId))
      .leftJoin('show_passes as p', (j) => j.onRef('p.show_id', '=', 'shows.id').on('p.user_id', '=', userId))
      .select(['shows.id', 'shows.name', 'shows.first_day', 'shows.last_day', 'shows.city', 'shows.region', 'shows.country', 'r.id as reg_id', 'r.prepay_payment_method', 'p.status as pass_status'])
      .where('shows.hidden', '=', false)
      .where('shows.is_canary', '=', false)
      .where('shows.ended_at', 'is', null)
      .where('shows.status', '=', 'scheduled')
      .where('shows.last_day', '>=', today)
      .where((eb) => eb.or([eb('r.id', 'is not', null), ...(extraShowIds.length ? [eb('shows.id', 'in', extraShowIds)] : [])]))
      .orderBy('shows.first_day')
      .limit(50)
      .execute();
    return {
      consentVersion: this.d.business.prepayConsentVersion,
      shows: rows
        .filter((r) => r.pass_status !== 'paid')
        .map((r) => ({
          showId: r.id,
          name: r.name,
          firstDay: r.first_day,
          lastDay: r.last_day,
          city: r.city,
          region: r.region,
          price: this.d.business.showPassPrice[r.country],
          registered: !!r.reg_id,
          prepaid: !!r.prepay_payment_method,
        })),
    };
  }

  /**
   * Web checkout for one or more shows: one SetupIntent saves a card that is charged once per
   * show, on that show's first verified entry (build prompt §8). Nothing is charged now.
   */
  async startCheckout(userId: string, showIds: string[]) {
    if (!this.d.cards) throw new HttpError(503, 'payments_unavailable', 'Card payments aren’t available yet.');
    const ids = [...new Set(showIds)].sort();
    const shows = await Promise.all(ids.map((id) => this.checkoutShow(userId, id)));
    const user = await this.d.db.selectFrom('users').select(['email', 'stripe_customer_id']).where('id', '=', userId).executeTakeFirstOrThrow();
    const customer = await this.d.cards.ensureCustomer({ id: userId, email: user.email, existingCustomerId: user.stripe_customer_id });
    if (customer !== user.stripe_customer_id) await this.d.db.updateTable('users').set({ stripe_customer_id: customer }).where('id', '=', userId).execute();
    // Stripe metadata values are capped at 500 characters: 10 ids fit.
    const si = await this.d.cards.createSetupIntent(customer, { plaaka_user_id: userId, plaaka_show_ids: ids.join(',') });
    return {
      setupIntentId: si.id,
      clientSecret: si.clientSecret,
      consentVersion: this.d.business.prepayConsentVersion,
      shows: shows.map((s) => ({ showId: s.id, price: this.d.business.showPassPrice[s.country] })),
    };
  }

  async confirmCheckout(userId: string, showIds: string[], setupIntentId: string, consentVersion: string, ip: string | null): Promise<{ showIds: string[] }> {
    if (!this.d.cards) throw new HttpError(503, 'payments_unavailable', 'Card payments aren’t available yet.');
    if (consentVersion !== this.d.business.prepayConsentVersion) throw new HttpError(409, 'consent_outdated', 'Please review and accept the latest payment terms.');
    const ids = [...new Set(showIds)].sort();
    for (const id of ids) await this.checkoutShow(userId, id);
    const user = await this.d.db.selectFrom('users').select('stripe_customer_id').where('id', '=', userId).executeTakeFirstOrThrow();
    const si = await this.d.cards.getSetupIntent(setupIntentId);
    // The SetupIntent must belong to this user and exactly these shows, and be completed in the browser.
    if (si.status !== 'succeeded' || !si.paymentMethodId || si.customerId !== user.stripe_customer_id || si.metadata.plaaka_user_id !== userId || si.metadata.plaaka_show_ids !== ids.join(',')) {
      throw new HttpError(400, 'setup_incomplete', 'We couldn’t save that card. Please try again.');
    }
    for (const id of ids) {
      // Buying a pass registers you (free) with the default card selection if you weren't already.
      if (!(await this.registration(userId, id))) await this.register(userId, id, {});
      await this.d.db
        .updateTable('show_registrations')
        .set({ prepay_payment_method: si.paymentMethodId, prepay_consent_at: this.d.now(), prepay_consent_version: consentVersion, updated_at: new Date() })
        .where('user_id', '=', userId)
        .where('show_id', '=', id)
        .execute();
      await audit(this.d.db, 'prepay_saved', { userId, ip, meta: { showId: id, consentVersion } });
    }
    return { showIds: ids };
  }

  private async checkoutShow(userId: string, showId: string) {
    const show = await this.showOrThrow(showId);
    if (await this.isEnded(show)) throw new HttpError(410, 'show_ended', 'This show has ended.');
    if (show.status === 'cancelled') throw new HttpError(409, 'show_cancelled', 'This show has been cancelled.');
    const pass = await this.d.db.selectFrom('show_passes').select('status').where('user_id', '=', userId).where('show_id', '=', showId).executeTakeFirst();
    if (pass?.status === 'paid') throw new HttpError(409, 'already_paid', 'You already have a pass for this show.');
    return show;
  }

  // ------------------------------------------------------------------------------------------
  // Check-in (build prompt §8)
  // ------------------------------------------------------------------------------------------

  async checkIn(userId: string, showId: string, fix: LocationFix, ip: string | null): Promise<CheckinResponse> {
    const gate = await this.verify(userId, showId, fix, ip, { requireRegistration: true });
    if (gate.status === 'rejected') return gate;
    const { show, window, now } = gate;

    // Record today's verified entry (no coordinates stored).
    await this.d.db
      .insertInto('show_checkins')
      .values({ id: uuidv7(), user_id: userId, show_id: showId, show_day: window.day, verified_at: now, access_until: window.closes, last_in_zone_at: now, platform: fix.platform })
      .onConflict((oc) => oc.columns(['user_id', 'show_id', 'show_day']).doUpdateSet({ last_in_zone_at: now, in_zone: true }))
      .execute();
    await audit(this.d.db, 'checkin', { userId, ip, meta: { showId, day: window.day, platform: fix.platform } });

    // Charged exactly once per (user, show), on the first verified entry (build prompt §8).
    const pass = await this.d.db.selectFrom('show_passes').select(['status']).where('user_id', '=', userId).where('show_id', '=', showId).executeTakeFirst();
    if (pass?.status === 'paid') return { status: 'checked_in', accessUntil: window.closes.toISOString(), charged: false };

    const reg = (await this.registration(userId, showId))!;
    let failureCode: string | null = null;
    if (reg.prepay_payment_method) {
      const r = await this.chargeSavedCard(userId, showId, show.country, reg.prepay_payment_method, ip);
      if (r.ok) return { status: 'checked_in', accessUntil: window.closes.toISOString(), charged: r.charged };
      failureCode = r.code;
    }
    const token = newOpaqueToken();
    await this.d.db
      .insertInto('entry_tokens')
      .values({ token_hash: token.hash, user_id: userId, show_id: showId, expires_at: new Date(now.getTime() + this.d.business.checkin.entryTokenMinutes * 60_000), used_at: null })
      .execute();
    return {
      status: 'payment_required',
      entryToken: token.token,
      storeProductId: this.d.business.storeProducts[show.country],
      price: this.d.business.showPassPrice[show.country],
      // Web checkout links only where store rules allow them (ADR 0002; config webCheckout.storefronts).
      webPurchaseUrl: this.webCheckoutAllowed(fix.storefront ?? null) ? this.checkoutUrl([showId]) : null,
      failureCode,
    };
  }

  /** Periodic re-check while the app is open (build prompt §8). Messaging needs a fresh in-zone fix. */
  async presence(userId: string, showId: string, fix: LocationFix, ip: string | null): Promise<PresenceResponse> {
    const gate = await this.verify(userId, showId, fix, ip, { requireRegistration: true });
    const now = this.d.now();
    const checkin = await this.d.db
      .selectFrom('show_checkins')
      .select(['id', 'access_until', 'last_in_zone_at'])
      .where('user_id', '=', userId)
      .where('show_id', '=', showId)
      .where('access_until', '>', now)
      .executeTakeFirst();
    const paid = (await this.d.db.selectFrom('show_passes').select('status').where('user_id', '=', userId).where('show_id', '=', showId).executeTakeFirst())?.status === 'paid';
    const inZone = gate.status !== 'rejected';
    if (checkin) await this.d.db.updateTable('show_checkins').set(inZone ? { last_in_zone_at: now, in_zone: true } : { in_zone: false }).where('id', '=', checkin.id).execute();
    const accessActive = !!checkin && paid;
    return {
      inZone,
      accessActive,
      accessUntil: accessActive ? checkin!.access_until.toISOString() : null,
      canMessage: accessActive && inZone,
      reason: gate.status === 'rejected' ? gate.reason : null,
    };
  }

  /** For Phase 5: may this user see inventories / send messages at this show right now? */
  async access(userId: string, showId: string): Promise<{ active: boolean; canMessage: boolean }> {
    const now = this.d.now();
    const show = await this.showOrThrow(showId);
    if (await this.isEnded(show)) return { active: false, canMessage: false };
    const row = await this.d.db
      .selectFrom('show_checkins')
      .innerJoin('show_passes', (j) => j.onRef('show_passes.user_id', '=', 'show_checkins.user_id').onRef('show_passes.show_id', '=', 'show_checkins.show_id'))
      .select(['show_checkins.last_in_zone_at', 'show_checkins.in_zone'])
      .where('show_checkins.user_id', '=', userId)
      .where('show_checkins.show_id', '=', showId)
      .where('show_checkins.access_until', '>', now)
      .where('show_passes.status', '=', 'paid')
      .executeTakeFirst();
    if (!row) return { active: false, canMessage: false };
    const fresh = now.getTime() - row.last_in_zone_at.getTime() <= this.d.business.checkin.presenceFreshSeconds * 1000;
    return { active: true, canMessage: fresh && row.in_zone };
  }

  /** All server-side checks shared by check-in and presence. */
  private async verify(userId: string, showId: string, fix: LocationFix, ip: string | null, _opts: { requireRegistration: boolean }) {
    const now = this.d.now();
    const show = await this.showOrThrow(showId);
    if (!(await this.registration(userId, showId))) return reject('not_registered');
    if (await this.isEnded(show)) return reject('show_ended');
    if (show.status === 'cancelled') return reject('show_cancelled');

    const window = await this.todayWindow(show, now);
    if (!window || now < window.opens || now >= window.closes) {
      return reject('not_open', { opensAt: window && now < window.opens ? window.opens.toISOString() : null });
    }

    // Anti-spoofing (build prompt §8). All decisions are made here, on the server.
    if (fix.mocked) {
      await audit(this.d.db, 'checkin_rejected', { userId, ip, meta: { showId, reason: 'mock_location' } });
      return reject('mock_location');
    }
    if (this.d.env.ATTESTATION_REQUIRED && !fix.attestation) return reject('attestation_failed');
    if (fix.accuracyM > this.d.business.geofence.maxAccuracyMeters) return reject('low_accuracy');
    const fixAt = new Date(fix.fixAt).getTime();
    if (now.getTime() - fixAt > this.d.business.checkin.fixMaxAgeSeconds * 1000 || fixAt - now.getTime() > 30_000) return reject('stale_fix');
    const last = await this.d.lastFix.get(userId);
    if (last && fixAt > last.at) {
      const km = haversineKm(last, fix);
      const hours = (fixAt - last.at) / 3_600_000;
      if (km > 1 && km / hours > this.d.business.geofence.maxPlausibleSpeedKmh) {
        await audit(this.d.db, 'checkin_rejected', { userId, ip, meta: { showId, reason: 'implausible_movement' } });
        return reject('implausible_movement');
      }
    }
    await this.d.lastFix.set(userId, { lat: fix.lat, lng: fix.lng, at: fixAt });

    const pt = sql`ST_SetSRID(ST_MakePoint(${fix.lng}, ${fix.lat}), 4326)`;
    const z = await this.d.db
      .selectFrom('shows')
      .select([sql<boolean>`ST_Covers(zone, ${pt})`.as('inside'), sql<number>`ST_Distance(zone::geography, ${pt}::geography)`.as('meters')])
      .where('id', '=', showId)
      .executeTakeFirstOrThrow();
    if (!z.inside) return reject('outside_zone', { distanceM: Math.round(Number(z.meters) / 50) * 50 });
    return { status: 'ok' as const, show, window, now };
  }

  /** Today's opening window in the show's own time zone, as instants (build prompt §8). */
  private async todayWindow(show: { id: string; timezone: string }, now: Date) {
    const localDay = localParts(now, show.timezone).date;
    const day = await this.d.db.selectFrom('show_days').selectAll().where('show_id', '=', show.id).where('day', '=', localDay).executeTakeFirst();
    if (!day) return null;
    const c = this.d.business.checkin;
    const opens = (day.opens_at ?? `${c.defaultOpens}:00`).slice(0, 8);
    const closes = (day.closes_at ?? `${c.defaultCloses}:00`).slice(0, 8);
    const r = await sql<{ opens: Date; closes: Date }>`
      select ((${localDay}::date + ${opens}::time) at time zone ${show.timezone}) - make_interval(mins => ${c.earlyMinutes}) as opens,
             (${localDay}::date + ${closes}::time) at time zone ${show.timezone} as closes`.execute(this.d.db);
    return { day: localDay, opens: new Date(r.rows[0]!.opens), closes: new Date(r.rows[0]!.closes) };
  }

  // ------------------------------------------------------------------------------------------
  // Payments: exactly once per (user, show)
  // ------------------------------------------------------------------------------------------

  private async chargeSavedCard(userId: string, showId: string, country: 'US' | 'CA', paymentMethodId: string, ip: string | null) {
    const price = this.d.business.showPassPrice[country];
    const passId = uuidv7();
    // Claim the (user, show) pass row first. The unique constraint makes a concurrent or repeated
    // entry find the existing row instead of starting a second charge.
    const claimed = await this.d.db
      .insertInto('show_passes')
      .values({ id: passId, user_id: userId, show_id: showId, source: 'stripe', status: 'pending', amount_minor: price.amountMinor, currency: price.currency, provider_ref: null, failure_code: null, paid_at: null })
      .onConflict((oc) => oc.columns(['user_id', 'show_id']).doNothing())
      .returning('id')
      .executeTakeFirst();
    let id = claimed?.id;
    if (!id) {
      // Existing row: only a previously failed card charge may be retried, and only by one request.
      const retry = await this.d.db
        .updateTable('show_passes')
        .set({ status: 'pending', failure_code: null })
        .where('user_id', '=', userId)
        .where('show_id', '=', showId)
        .where('status', '=', 'failed')
        .where('source', '=', 'stripe')
        .returning('id')
        .executeTakeFirst();
      if (!retry) {
        const existing = await this.d.db.selectFrom('show_passes').select('status').where('user_id', '=', userId).where('show_id', '=', showId).executeTakeFirstOrThrow();
        return existing.status === 'paid' ? { ok: true as const, charged: false } : { ok: false as const, code: 'payment_in_progress' };
      }
      id = retry.id;
    }
    const user = await this.d.db.selectFrom('users').select(['email', 'stripe_customer_id']).where('id', '=', userId).executeTakeFirstOrThrow();
    const result = await this.d.cards!.chargeOffSession({
      customerId: user.stripe_customer_id!,
      paymentMethodId,
      amountMinor: price.amountMinor,
      currency: price.currency,
      // Same pass + same card = same key: a retried request can never charge twice.
      idempotencyKey: `show-pass:${id}:${paymentMethodId}`,
      receiptEmail: user.email,
      description: 'Plaaka show pass',
      metadata: { plaaka_user_id: userId, plaaka_show_id: showId, plaaka_pass_id: id },
    });
    if (result.ok) {
      await this.d.db.updateTable('show_passes').set({ status: 'paid', provider_ref: result.id, paid_at: this.d.now() }).where('id', '=', id).execute();
      await audit(this.d.db, 'payment_succeeded', { userId, ip, meta: { showId, source: 'stripe', amountMinor: price.amountMinor, currency: price.currency, ref: result.id } });
      return { ok: true as const, charged: true };
    }
    await this.d.db.updateTable('show_passes').set({ status: 'failed', failure_code: result.code }).where('id', '=', id).execute();
    await audit(this.d.db, 'payment_failed', { userId, ip, meta: { showId, source: 'stripe', code: result.code } });
    return { ok: false as const, code: result.code };
  }

  /** App Store / Google Play "Show Pass" bought after a verified entry. */
  async redeemStorePurchase(userId: string, input: { platform: 'ios' | 'android'; entryToken: string; transactionId: string; receipt?: string }, ip: string | null) {
    const now = this.d.now();
    const tok = await this.d.db
      .updateTable('entry_tokens')
      .set({ used_at: now })
      .where('token_hash', '=', hashToken(input.entryToken))
      .where('user_id', '=', userId)
      .where('used_at', 'is', null)
      .where('expires_at', '>', now)
      .returning('show_id')
      .executeTakeFirst();
    if (!tok) throw new HttpError(400, 'invalid_entry_token', 'Please check in again before buying a pass.');
    const show = await this.showOrThrow(tok.show_id);
    const productId = this.d.business.storeProducts[show.country];
    const v = await this.d.store.verify({ platform: input.platform, transactionId: input.transactionId, receipt: input.receipt, expectedProductId: productId, appAccountToken: input.entryToken });
    if (!v.valid) throw new HttpError(402, v.reason ?? 'purchase_invalid', 'We couldn’t verify that purchase.');
    const price = this.d.business.showPassPrice[show.country];
    const source = input.platform === 'ios' ? 'apple' : 'google';
    const inserted = await this.d.db
      .insertInto('show_passes')
      .values({ id: uuidv7(), user_id: userId, show_id: show.id, source, status: 'paid', amount_minor: price.amountMinor, currency: price.currency, provider_ref: input.transactionId, failure_code: null, paid_at: now })
      .onConflict((oc) => oc.columns(['user_id', 'show_id']).doUpdateSet({ source, status: 'paid', provider_ref: input.transactionId, failure_code: null, paid_at: now }).where('show_passes.status', '!=', 'paid'))
      .returning('id')
      .executeTakeFirst();
    if (!inserted) {
      // Already paid (e.g. a web charge succeeded meanwhile): flag the store purchase for a refund.
      await audit(this.d.db, 'duplicate_purchase_refund_needed', { userId, ip, meta: { showId: show.id, source, transactionId: input.transactionId } });
      return { status: 'already_paid' as const };
    }
    await audit(this.d.db, 'payment_succeeded', { userId, ip, meta: { showId: show.id, source, amountMinor: price.amountMinor, currency: price.currency, ref: input.transactionId } });
    return { status: 'paid' as const };
  }

  // ------------------------------------------------------------------------------------------
  // End of show (build prompt §8: the event is nullified)
  // ------------------------------------------------------------------------------------------

  /** Marks shows whose last day has closed as ended. Returns the ids so Phase 5 can delete their chats. */
  async endFinishedShows(): Promise<string[]> {
    const now = this.d.now();
    const c = this.d.business.checkin;
    const rows = await sql<{ id: string }>`
      update shows s set ended_at = ${now}
      where s.ended_at is null and exists (
        select 1 from show_days d where d.show_id = s.id and d.day = s.last_day
          and ((d.day + coalesce(d.closes_at, ${`${c.defaultCloses}:00`}::time)) at time zone s.timezone) <= ${now}
      )
      returning s.id`.execute(this.d.db);
    const ids = rows.rows.map((r) => r.id);
    if (ids.length) {
      await this.d.db.deleteFrom('entry_tokens').where('show_id', 'in', ids).execute();
      // All chats tied to an ended show are deleted permanently (build prompt §11); messages cascade.
      await this.d.db.deleteFrom('conversations').where('show_id', 'in', ids).execute();
    }
    return ids;
  }

  private async isEnded(show: { id: string; ended_at: Date | null; last_day: string; timezone: string }): Promise<boolean> {
    if (show.ended_at) return true;
    const ended = await this.endFinishedShows();
    return ended.includes(show.id);
  }

  private async showOrThrow(id: string) {
    const s = await this.d.db
      .selectFrom('shows')
      .select(['id', 'status', 'country', 'timezone', 'ended_at', 'last_day'])
      .where('id', '=', id)
      .where('hidden', '=', false)
      .where('is_canary', '=', false)
      .executeTakeFirst();
    if (!s) throw new HttpError(404, 'not_found', 'Show not found');
    return s;
  }

  private registration(userId: string, showId: string) {
    return this.d.db.selectFrom('show_registrations').selectAll().where('user_id', '=', userId).where('show_id', '=', showId).executeTakeFirst();
  }
}

function haversineKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const s = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(s));
}
