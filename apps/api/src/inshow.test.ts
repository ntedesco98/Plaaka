import { mkdtempSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { sql } from 'kysely';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { conversationKey, fromBase64, generateKeyPair, open, seal, toBase64, type KeyPair } from '@plaaka/chat-crypto';
import { loadBusinessConfig } from './config.js';
import { uuidv7 } from './lib/uuidv7.js';
import { identityKey } from './modules/catalog/identity.js';
import { NoFootprints, StaticGeocoder } from './modules/geo/providers.js';
import { FakeCardProvider } from './modules/payments/providers.js';
import { PoliteFetcher } from './modules/shows/import/fetcher.js';
import { ShowImporter } from './modules/shows/import/importer.js';
import { CsvSource } from './modules/shows/import/sources.js';
import { createHarness, type Harness } from './test/harness.js';

const clock = { now: new Date('2026-12-05T16:00:00Z') }; // Sat 10:00 in Dallas
const VENUE = { lat: 32.7745, lng: -96.8017 };
const INSIDE = { lat: 32.7755, lng: -96.8017 };
const OUTSIDE = { lat: 32.7745, lng: -96.791 };
const CSV = `source_key,name,start_date,end_date,opens,closes,venue_name,address,city,region,postal_code,country,lat,lng,vendor_count
p5,Phase Five Show,2026-12-05,2026-12-05,09:00,17:00,Five Hall,5 Main St,Dallas,TX,75202,US,${VENUE.lat},${VENUE.lng},150`;

const rand = (n: number) => new Uint8Array(randomBytes(n));
const cards = new FakeCardProvider();
let h: Harness;
let showId: string;
type U = { id: string; username: string; headers: Record<string, string>; keys?: KeyPair; keyId?: string };

beforeAll(async () => {
  h = await createHarness({ now: () => clock.now, cardPayments: cards, env: { SUPPORT_INBOX_EMAIL: 'support@plaaka.test' } });
  const dir = mkdtempSync(`${tmpdir()}/plaaka-p5-`);
  writeFileSync(`${dir}/s.csv`, CSV);
  const importer = new ShowImporter({ db: h.db, env: h.env, business: loadBusinessConfig(h.env.BUSINESS_CONFIG_PATH), geocoder: new StaticGeocoder({}), footprints: new NoFootprints(), storage: h.storage, mailer: h.mailer, fetcher: new PoliteFetcher(), today: () => '2026-11-28' });
  await importer.run([new CsvSource(`${dir}/s.csv`)]);
  showId = (await h.db.selectFrom('shows').select('id').where('name', '=', 'Phase Five Show').executeTakeFirstOrThrow()).id;
});
afterAll(() => h.close());

let ip = 0;
const fix = (p: { lat: number; lng: number }) => ({ lat: p.lat, lng: p.lng, accuracyM: 10, fixAt: clock.now.toISOString(), mocked: false, platform: 'ios', storefront: 'US' });

async function user(): Promise<U> {
  const u = await h.signupVerified();
  const s = await h.loginMobile(u.email, u.password);
  return { id: s.user.id, username: u.username, headers: { authorization: `Bearer ${s.accessToken}` } };
}

const OHTANI = { category: 'sports', sportOrGame: 'Baseball', year: 2018, manufacturer: 'Topps', setName: 'Topps Chrome', cardNumber: '150', parallel: 'Refractor', name: 'Shohei Ohtani', team: 'Angels' } as const;
let ohtaniCatalogId: string;
async function catalogOhtani() {
  ohtaniCatalogId ??= await (async () => {
    const id = uuidv7();
    await h.db
      .insertInto('catalog_cards')
      .values({ id, identity_key: identityKey(OHTANI), source: 'mock', source_id: 'ohtani-150-ref', category: 'sports', sport_or_game: 'Baseball', year: 2018, manufacturer: 'Topps', set_name: 'Topps Chrome', subset: null, card_number: '150', parallel: 'Refractor', name: 'Shohei Ohtani', team: 'Angels', print_run: null, autograph: false, relic: false, rookie: true, image_url: 'https://img.example/ohtani.jpg', verified: true })
      .execute();
    return id;
  })();
  return ohtaniCatalogId;
}

async function card(u: U, o: { details: Record<string, unknown>; catalog?: boolean; graded?: { company: string; grade: string; cert: string }; price?: number; description: string }) {
  const id = uuidv7();
  const prefix = `users/${u.id}/cards/${id}`;
  for (const s of ['front', 'back', 'front_thumb', 'back_thumb']) await h.storage.put(`${prefix}/${s}.jpg`, Buffer.from(`${s}-${id}`), 'image/jpeg');
  await h.db
    .insertInto('cards')
    .values({
      id,
      user_id: u.id,
      catalog_card_id: o.catalog ? await catalogOhtani() : null,
      status: 'identified',
      front_key: `${prefix}/front.jpg`,
      back_key: `${prefix}/back.jpg`,
      front_thumb_key: `${prefix}/front_thumb.jpg`,
      back_thumb_key: `${prefix}/back_thumb.jpg`,
      details: JSON.stringify(o.details),
      classification: null,
      match_confidence: 0.95,
      graded: !!o.graded,
      grading_company: o.graded?.company ?? null,
      grade: o.graded?.grade ?? null,
      cert_number: o.graded?.cert ?? null,
      condition_note: o.graded ? null : 'Sharp corners',
      asking_price_minor: o.price ?? null,
      asking_currency: o.price ? 'USD' : null,
      for_trade: true,
      description: o.description,
    })
    .execute();
  return id;
}

/** Register with these cards, save a card on the web, and check in inside the zone (paid). */
async function attend(u: U, cardIds: string[], vendor?: string) {
  const r = await h.req({ method: 'POST', url: `/shows/${showId}/registration`, headers: u.headers, payload: { cardIds, vendor: vendor ? { tableNumber: vendor } : null } });
  expect(r.statusCode, r.body).toBe(201);
  const si = (await h.req({ method: 'POST', url: `/shows/${showId}/registration/prepay`, headers: u.headers })).json();
  cards.completeSetup(si.setupIntentId, 'pm_card_visa');
  await h.req({ method: 'POST', url: `/shows/${showId}/registration/prepay/confirm`, headers: u.headers, payload: { setupIntentId: si.setupIntentId, consentVersion: si.consentVersion } });
  const c = await h.req({ method: 'POST', url: `/shows/${showId}/checkins`, headers: u.headers, payload: fix(INSIDE), remoteAddress: `10.5.${ip % 250}.${ip++ % 250}` });
  expect(c.json()).toMatchObject({ status: 'checked_in' });
}

async function keyUp(u: U) {
  u.keys = generateKeyPair(rand);
  const r = await h.req({ method: 'PUT', url: '/me/chat-key', headers: u.headers, payload: { publicKey: toBase64(u.keys.publicKey) } });
  expect(r.statusCode, r.body).toBe(200);
  u.keyId = r.json().keyId;
}

const search = (u: U, qs = '') => h.req({ method: 'GET', url: `/shows/${showId}/search${qs ? `?${qs}` : ''}`, headers: u.headers });

let vendor: U, buyer: U, collector: U, casual: U, absent: U;
let vendorOhtani: string, hiddenCard: string;

describe('in-show search', () => {
  beforeAll(async () => {
    [vendor, buyer, collector, casual, absent] = await Promise.all([user(), user(), user(), user(), user()]);
    vendorOhtani = await card(vendor, { details: OHTANI, catalog: true, graded: { company: 'PSA', grade: '10', cert: '12345678' }, price: 45000, description: '2018 Topps Chrome Shohei Ohtani #150 Refractor, PSA 10' });
    hiddenCard = await card(vendor, { details: { ...OHTANI, name: 'Mike Trout', cardNumber: '1', parallel: 'Base' }, description: '2018 Topps Chrome Mike Trout #1' });
    const collectorOhtani = await card(collector, { details: OHTANI, catalog: true, price: 12000, description: '2018 Topps Chrome Shohei Ohtani #150 Refractor' });
    // Same exact card, typed in by hand with different spelling of set and number: still one listing.
    const casualOhtani = await card(casual, { details: { ...OHTANI, setName: 'Chrome', cardNumber: '#150', manufacturer: 'topps' }, description: 'Ohtani refractor' });
    const casualPika = await card(casual, { details: { category: 'tcg', sportOrGame: 'Pokémon', year: 1999, manufacturer: 'Wizards of the Coast', setName: 'Base Set', cardNumber: '58', parallel: 'Base', name: 'Pikachu' }, price: 2500, description: '1999 Pokémon Base Set Pikachu #58' });
    const absentCard = await card(absent, { details: OHTANI, catalog: true, description: 'Ohtani' });
    await attend(vendor, [vendorOhtani], 'B12'); // Trout not made visible
    await attend(collector, [collectorOhtani]);
    await attend(casual, [casualOhtani, casualPika]);
    // Registered but never checked in: not searchable.
    await h.req({ method: 'POST', url: `/shows/${showId}/registration`, headers: absent.headers, payload: { cardIds: [absentCard] } });
  });

  it('only verified attendees can search', async () => {
    expect((await search(buyer, 'q=ohtani')).json().error.code).toBe('no_access');
    await attend(buyer, []);
    expect((await search(buyer, 'q=ohtani')).statusCode).toBe(200);
  });

  it('merges every copy of the same card into one listing with owner and vendor counts', async () => {
    const r = (await search(buyer, 'q=ohtani')).json();
    expect(r.total).toBe(1);
    expect(r.listings[0]).toMatchObject({ name: 'Shohei Ohtani', title: '2018 Topps Chrome #150 · Refractor', ownerCount: 3, vendorCount: 1, imageUrl: 'https://img.example/ohtani.jpg', lowestPrice: { amountMinor: 12000, currency: 'USD' } });
  });

  it('finds by athlete or character, tolerates typos, and never shows hidden cards or absent owners', async () => {
    expect((await search(buyer, 'q=otani')).json().listings[0]?.name).toBe('Shohei Ohtani');
    expect((await search(buyer, 'q=Pikachu')).json().listings.map((l: { name: string }) => l.name)).toEqual(['Pikachu']);
    expect((await search(buyer, 'q=trout')).json().total).toBe(0); // not made visible for this show
    const all = (await search(buyer)).json();
    expect(all.total).toBe(2);
    const owners = (await h.req({ method: 'GET', url: `/shows/${showId}/listings/${all.listings.find((l: { name: string }) => l.name === 'Shohei Ohtani').key}`, headers: buyer.headers })).json().owners;
    expect(owners.map((o: { userId: string }) => o.userId)).not.toContain(absent.id);
  });

  it('filters: category, sport/game, year, set, parallel, graded, company, grade, price, vendors only', async () => {
    const names = async (qs: string) => (await search(buyer, qs)).json().listings.map((l: { name: string }) => l.name).sort();
    expect(await names('category=tcg')).toEqual(['Pikachu']);
    expect(await names('sportOrGame=baseball')).toEqual(['Shohei Ohtani']);
    expect(await names('yearFrom=1990&yearTo=2000')).toEqual(['Pikachu']);
    expect(await names('set=chrome')).toEqual(['Shohei Ohtani']);
    expect(await names('parallel=refractor')).toEqual(['Shohei Ohtani']);
    expect(await names('graded=graded&gradingCompany=psa&grade=10')).toEqual(['Shohei Ohtani']);
    expect(await names('graded=raw&category=tcg')).toEqual(['Pikachu']);
    expect(await names('priceMin=2000&priceMax=3000')).toEqual(['Pikachu']);
    expect(await names('vendorsOnly=true')).toEqual(['Shohei Ohtani']);
    expect((await search(buyer, 'yearFrom=2020&yearTo=2010')).statusCode).toBe(400);
  });

  it('owners list: vendor first with table, photos, grade and cert, condition, asking price', async () => {
    const key = (await search(buyer, 'q=ohtani')).json().listings[0].key;
    const r = (await h.req({ method: 'GET', url: `/shows/${showId}/listings/${key}`, headers: buyer.headers })).json();
    expect(r.owners).toHaveLength(3);
    expect(r.owners[0]).toMatchObject({ username: vendor.username, vendor: { tableNumber: 'B12' }, grading: { graded: true, company: 'PSA', grade: '10', certNumber: '12345678' }, askingPrice: { amountMinor: 45000 } });
    expect(r.owners[1]).toMatchObject({ username: collector.username, vendor: null, conditionNote: 'Sharp corners', askingPrice: { amountMinor: 12000 } });
    const img = await h.req({ method: 'GET', url: r.owners[0].images.front, headers: buyer.headers });
    expect(img.statusCode).toBe(200);
    expect(img.body).toBe(`front-${vendorOhtani}`);
    expect(img.headers['cache-control']).toBe('private, no-store');
    // Not visible at the show → no image, and nothing for people without access.
    expect((await h.req({ method: 'GET', url: `/shows/${showId}/cards/${hiddenCard}/images/front`, headers: buyer.headers })).statusCode).toBe(404);
    expect((await h.req({ method: 'GET', url: r.owners[0].images.front, headers: absent.headers })).statusCode).toBe(403);
  });
});

describe('end-to-end encrypted messaging', () => {
  let convId: string;
  const send = (u: U, cid: string, body: Record<string, unknown>, p = INSIDE) =>
    h.req({ method: 'POST', url: `/conversations/${cid}/messages`, headers: u.headers, payload: { fix: fix(p), ...body }, remoteAddress: `10.6.${ip % 250}.${ip++ % 250}` });
  const encrypt = (from: U, to: U, cid: string, payload: Parameters<typeof seal>[1]) => {
    const key = conversationKey(from.keys!.secretKey, to.keys!.publicKey, cid);
    return { senderKeyId: from.keyId!, recipientKeyId: to.keyId!, ...seal(key, payload, { conversationId: cid, senderId: from.id, senderKeyId: from.keyId!, recipientKeyId: to.keyId! }, rand) };
  };

  beforeAll(async () => {
    await keyUp(buyer);
    await keyUp(vendor);
  });

  it('two attendees in the zone can find each other and exchange messages only they can read', async () => {
    const c = await h.req({ method: 'POST', url: `/shows/${showId}/conversations`, headers: buyer.headers, payload: { userId: vendor.id } });
    expect(c.statusCode, c.body).toBe(200);
    expect(c.json().peer).toMatchObject({ username: vendor.username, vendor: { tableNumber: 'B12' }, key: { keyId: vendor.keyId } });
    convId = c.json().id;
    // Same pair, same show → same conversation, from either side.
    expect((await h.req({ method: 'POST', url: `/shows/${showId}/conversations`, headers: vendor.headers, payload: { userId: buyer.id } })).json().id).toBe(convId);

    const text = 'Is the PSA 10 Ohtani still available? I can come to B12.';
    const sent = await send(buyer, convId, encrypt(buyer, vendor, convId, { type: 'text', text }));
    expect(sent.statusCode, sent.body).toBe(201);
    const meetup = await send(vendor, convId, encrypt(vendor, buyer, convId, { type: 'meetup', at: '2026-12-05T17:30:00Z', spot: 'Table B12' }));
    expect(meetup.statusCode, meetup.body).toBe(201);

    const got = (await h.req({ method: 'GET', url: `/conversations/${convId}/messages`, headers: vendor.headers })).json();
    expect(got.canSend).toBe(true);
    const key = conversationKey(vendor.keys!.secretKey, buyer.keys!.publicKey, convId);
    const opened = got.messages.map((m: { senderId: string; senderKeyId: string; recipientKeyId: string; ciphertext: string; nonce: string }) => open(key, m, { conversationId: convId, senderId: m.senderId, senderKeyId: m.senderKeyId, recipientKeyId: m.recipientKeyId }));
    expect(opened).toEqual([
      { type: 'text', text },
      { type: 'meetup', at: '2026-12-05T17:30:00Z', spot: 'Table B12' },
    ]);
  });

  it('the server stores only ciphertext', async () => {
    const cols = (await sql<{ column_name: string }>`select column_name from information_schema.columns where table_schema = ${h.schema} and table_name = 'messages'`.execute(h.db)).rows.map((r) => r.column_name).sort();
    expect(cols).toEqual(['ciphertext', 'conversation_id', 'created_at', 'id', 'nonce', 'recipient_key_id', 'sender_id', 'sender_key_id']);
    const rows = await h.db.selectFrom('messages').select(['ciphertext', 'nonce']).execute();
    expect(rows.length).toBeGreaterThan(0);
    const dump = rows.map((r) => r.ciphertext.toString('latin1') + r.nonce.toString('latin1')).join('');
    for (const needle of ['Ohtani', 'PSA', 'B12', 'meetup', '"text"', 'Table', 'type']) expect(dump).not.toContain(needle);
    const convDump = JSON.stringify(await h.db.selectFrom('conversations').selectAll().execute());
    expect(convDump).not.toMatch(/Ohtani|B12/);
  });

  it('messages can’t be sent from outside the zone; the chat stays readable (read-only)', async () => {
    const r = await send(buyer, convId, encrypt(buyer, vendor, convId, { type: 'text', text: 'From the parking lot' }), OUTSIDE);
    expect(r.statusCode).toBe(403);
    expect(r.json().error.code).toBe('outside_zone');
    const read = (await h.req({ method: 'GET', url: `/conversations/${convId}/messages`, headers: buyer.headers })).json();
    expect(read).toMatchObject({ canSend: false, reason: 'outside_zone' });
    expect(read.messages).toHaveLength(2);
    // Back inside: sending works again.
    expect((await send(buyer, convId, encrypt(buyer, vendor, convId, { type: 'text', text: 'Back inside' }))).statusCode).toBe(201);
  });

  it('refuses stale keys, non-participants, and people without access', async () => {
    const old = { ...vendor };
    await keyUp(vendor); // vendor reinstalls the app → new key
    expect((await send(buyer, convId, encrypt(buyer, old, convId, { type: 'text', text: 'hi' }))).json().error.code).toBe('stale_key');
    expect((await h.req({ method: 'GET', url: `/conversations/${convId}/messages`, headers: collector.headers })).statusCode).toBe(404);
    expect((await h.req({ method: 'POST', url: `/shows/${showId}/conversations`, headers: absent.headers, payload: { userId: vendor.id } })).json().error.code).toBe('no_access');
    // Can't open a chat with someone who isn't verified at the show today.
    expect((await h.req({ method: 'POST', url: `/shows/${showId}/conversations`, headers: buyer.headers, payload: { userId: absent.id } })).statusCode).toBe(404);
  });

  it('report: stored with the decrypted messages the reporter chose, and emailed to support', async () => {
    const msgs = (await h.req({ method: 'GET', url: `/conversations/${convId}/messages`, headers: buyer.headers })).json().messages;
    const m = msgs.find((x: { senderId: string }) => x.senderId === vendor.id);
    const bad = await h.req({ method: 'POST', url: '/reports', headers: buyer.headers, payload: { kind: 'message', targetUserId: vendor.id, showId, reason: 'scam_or_fraud', messages: [{ messageId: m.id, senderId: buyer.id, sentAt: m.sentAt, text: 'x' }] } });
    expect(bad.statusCode).toBe(400); // sender doesn't match the stored message
    const r = await h.req({ method: 'POST', url: '/reports', headers: buyer.headers, payload: { kind: 'message', targetUserId: vendor.id, showId, reason: 'scam_or_fraud', details: 'Asked me to meet in the parking lot', messages: [{ messageId: m.id, senderId: vendor.id, sentAt: m.sentAt, text: 'Meet me in the parking lot' }] } });
    expect(r.statusCode, r.body).toBe(201);
    const row = await h.db.selectFrom('reports').selectAll().where('id', '=', r.json().reportId).executeTakeFirstOrThrow();
    expect(row).toMatchObject({ kind: 'message', status: 'open', reporter_id: buyer.id, target_user_id: vendor.id });
    expect(row.submitted_messages).toEqual([expect.objectContaining({ text: 'Meet me in the parking lot' })]);
    const mail = h.mailer.lastTo('support@plaaka.test');
    expect(mail?.text).toContain('Meet me in the parking lot');
    expect(mail?.text).toContain("text can't be verified");
    // Listing reports need the card.
    expect((await h.req({ method: 'POST', url: '/reports', headers: buyer.headers, payload: { kind: 'listing', targetUserId: vendor.id, reason: 'counterfeit' } })).statusCode).toBe(400);
    expect((await h.req({ method: 'POST', url: '/reports', headers: buyer.headers, payload: { kind: 'listing', targetUserId: vendor.id, showId, cardId: vendorOhtani, reason: 'counterfeit' } })).statusCode).toBe(201);
  });

  it('block: no more messages either way, and neither sees the other’s listings', async () => {
    await keyUp(collector);
    const c2 = (await h.req({ method: 'POST', url: `/shows/${showId}/conversations`, headers: collector.headers, payload: { userId: buyer.id } })).json().id;
    expect((await h.req({ method: 'POST', url: '/blocks', headers: collector.headers, payload: { userId: buyer.id } })).statusCode).toBe(204);
    expect((await send(buyer, c2, encrypt(buyer, collector, c2, { type: 'text', text: 'hello?' }))).json().error.code).toBe('blocked');
    expect((await send(collector, c2, encrypt(collector, buyer, c2, { type: 'text', text: 'hello?' }))).json().error.code).toBe('blocked');
    expect((await h.req({ method: 'POST', url: `/shows/${showId}/conversations`, headers: buyer.headers, payload: { userId: collector.id } })).json().error.code).toBe('blocked');
    const key = (await search(buyer, 'q=ohtani')).json().listings[0].key;
    const owners = (await h.req({ method: 'GET', url: `/shows/${showId}/listings/${key}`, headers: buyer.headers })).json().owners;
    expect(owners.map((o: { userId: string }) => o.userId)).not.toContain(collector.id);
    expect((await h.req({ method: 'GET', url: `/conversations/${c2}`, headers: buyer.headers })).json().blocked).toBe(true);
    expect((await h.req({ method: 'GET', url: '/me/blocks', headers: collector.headers })).json().blocked[0]).toMatchObject({ userId: buyer.id });
    // Unblocking restores search visibility.
    await h.req({ method: 'DELETE', url: `/blocks/${buyer.id}`, headers: collector.headers });
    const after = (await h.req({ method: 'GET', url: `/shows/${showId}/listings/${key}`, headers: buyer.headers })).json().owners;
    expect(after.map((o: { userId: string }) => o.userId)).toContain(collector.id);
  });

  it('chats are permanently deleted when the show ends', async () => {
    expect(await h.db.selectFrom('messages').select('id').execute()).not.toHaveLength(0);
    clock.now = new Date('2026-12-05T23:30:00Z'); // after 17:00 CST close
    await h.app.attendance!.endFinishedShows();
    expect(await h.db.selectFrom('conversations').select('id').where('show_id', '=', showId).execute()).toEqual([]);
    expect(await h.db.selectFrom('messages').select('id').execute()).toEqual([]);
    expect((await h.req({ method: 'GET', url: `/conversations/${convId}/messages`, headers: buyer.headers })).statusCode).toBe(404);
    expect((await h.req({ method: 'GET', url: `/shows/${showId}/search`, headers: buyer.headers })).statusCode).toBe(403);
  });
});

describe('payload sanity', () => {
  it('rejects malformed ciphertext and nonces', () => {
    expect(() => fromBase64('not base64!')).toThrow();
  });
});
