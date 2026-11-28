import Stripe from 'stripe';

/** Card payments for the web pre-purchase path (ADR 0002). */
export interface CardPaymentProvider {
  readonly name: string;
  ensureCustomer(user: { id: string; email: string; existingCustomerId: string | null }): Promise<string>;
  /** Saves a card for a later off-session charge (Stripe SetupIntent). */
  createSetupIntent(customerId: string, metadata: Record<string, string>): Promise<{ id: string; clientSecret: string }>;
  getSetupIntent(id: string): Promise<{ status: string; paymentMethodId: string | null; customerId: string | null; metadata: Record<string, string> }>;
  /**
   * Charges a saved card without the user present. `idempotencyKey` makes retries of the same
   * attempt safe: the provider returns the original result instead of charging again.
   */
  chargeOffSession(input: {
    customerId: string;
    paymentMethodId: string;
    amountMinor: number;
    currency: 'USD' | 'CAD';
    idempotencyKey: string;
    receiptEmail: string;
    description: string;
    metadata: Record<string, string>;
  }): Promise<{ ok: true; id: string } | { ok: false; id: string | null; code: string }>;
  /** Account deletion: remove the customer and saved cards at the provider. */
  deleteCustomer(customerId: string): Promise<void>;
}

export class StripeCardProvider implements CardPaymentProvider {
  readonly name = 'stripe';
  private stripe: Stripe;
  constructor(secretKey: string) {
    this.stripe = new Stripe(secretKey, { maxNetworkRetries: 2, appInfo: { name: 'Plaaka' } });
  }

  async ensureCustomer(user: { id: string; email: string; existingCustomerId: string | null }) {
    if (user.existingCustomerId) return user.existingCustomerId;
    const c = await this.stripe.customers.create({ email: user.email, metadata: { plaaka_user_id: user.id } }, { idempotencyKey: `customer:${user.id}` });
    return c.id;
  }

  async createSetupIntent(customerId: string, metadata: Record<string, string>) {
    const si = await this.stripe.setupIntents.create({ customer: customerId, usage: 'off_session', metadata });
    return { id: si.id, clientSecret: si.client_secret! };
  }

  async deleteCustomer(customerId: string) {
    await this.stripe.customers.del(customerId);
  }

  async getSetupIntent(id: string) {
    const si = await this.stripe.setupIntents.retrieve(id);
    const pm = typeof si.payment_method === 'string' ? si.payment_method : (si.payment_method?.id ?? null);
    const customer = typeof si.customer === 'string' ? si.customer : (si.customer?.id ?? null);
    return { status: si.status, paymentMethodId: pm, customerId: customer, metadata: (si.metadata ?? {}) as Record<string, string> };
  }

  async chargeOffSession(input: Parameters<CardPaymentProvider['chargeOffSession']>[0]) {
    try {
      const pi = await this.stripe.paymentIntents.create(
        {
          amount: input.amountMinor,
          currency: input.currency.toLowerCase(),
          customer: input.customerId,
          payment_method: input.paymentMethodId,
          off_session: true,
          confirm: true,
          receipt_email: input.receiptEmail,
          description: input.description,
          metadata: input.metadata,
        },
        { idempotencyKey: input.idempotencyKey },
      );
      return pi.status === 'succeeded' ? { ok: true as const, id: pi.id } : { ok: false as const, id: pi.id, code: pi.status };
    } catch (e) {
      const err = e as { code?: string; decline_code?: string; payment_intent?: { id?: string } };
      return { ok: false as const, id: err.payment_intent?.id ?? null, code: err.decline_code ?? err.code ?? 'charge_failed' };
    }
  }
}

/**
 * Deterministic stand-in for development and tests (no network). Payment methods whose id
 * contains "decline" fail. It records every charge so tests can assert "charged exactly once".
 */
export class FakeCardProvider implements CardPaymentProvider {
  readonly name = 'fake';
  charges: Array<{ key: string; amountMinor: number; currency: string; paymentMethodId: string }> = [];
  private results = new Map<string, { ok: true; id: string } | { ok: false; id: string | null; code: string }>();
  private setupIntents = new Map<string, { customerId: string; metadata: Record<string, string>; paymentMethodId: string | null }>();
  private n = 0;

  deletedCustomers: string[] = [];
  async ensureCustomer(user: { id: string; existingCustomerId: string | null }) {
    return user.existingCustomerId ?? `cus_fake_${user.id.slice(-8)}`;
  }
  async deleteCustomer(customerId: string) {
    this.deletedCustomers.push(customerId);
  }
  async createSetupIntent(customerId: string, metadata: Record<string, string>) {
    const id = `seti_fake_${++this.n}`;
    this.setupIntents.set(id, { customerId, metadata, paymentMethodId: null });
    return { id, clientSecret: `${id}_secret` };
  }
  /** Test helper: what Stripe.js does in the browser when the user enters a card. */
  completeSetup(id: string, paymentMethodId = 'pm_card_visa') {
    const si = this.setupIntents.get(id);
    if (si) si.paymentMethodId = paymentMethodId;
  }
  async getSetupIntent(id: string) {
    const si = this.setupIntents.get(id);
    return si
      ? { status: si.paymentMethodId ? 'succeeded' : 'requires_payment_method', paymentMethodId: si.paymentMethodId, customerId: si.customerId, metadata: si.metadata }
      : { status: 'canceled', paymentMethodId: null, customerId: null, metadata: {} };
  }
  async chargeOffSession(input: Parameters<CardPaymentProvider['chargeOffSession']>[0]) {
    const seen = this.results.get(input.idempotencyKey);
    if (seen) return seen; // same as Stripe: replaying an idempotency key never charges twice
    const result = input.paymentMethodId.includes('decline')
      ? { ok: false as const, id: `pi_fake_${++this.n}`, code: 'card_declined' }
      : { ok: true as const, id: `pi_fake_${++this.n}` };
    if (result.ok) this.charges.push({ key: input.idempotencyKey, amountMinor: input.amountMinor, currency: input.currency, paymentMethodId: input.paymentMethodId });
    this.results.set(input.idempotencyKey, result);
    return result;
  }
}

/** Store purchase verification (Apple / Google "Show Pass" consumable). */
export interface StoreVerifier {
  verify(input: { platform: 'ios' | 'android'; transactionId: string; receipt?: string; expectedProductId: string; appAccountToken: string }): Promise<{ valid: boolean; reason?: string }>;
}

/**
 * No store integration configured yet (RevenueCat or the App Store Server / Play Developer APIs
 * are an owner decision; ADR 0002). Refuses every purchase rather than trusting the client.
 */
export class UnconfiguredStoreVerifier implements StoreVerifier {
  async verify() {
    return { valid: false, reason: 'store_billing_not_configured' };
  }
}
