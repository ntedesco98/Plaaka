import { readFileSync } from 'node:fs';
import exifReader from 'exif-reader';
import sharp from 'sharp';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MockCatalogAdapter } from './modules/catalog/adapters/mock.js';
import { ScryfallAdapter } from './modules/catalog/adapters/scryfall.js';
import type { CardClassifier, Classification } from './modules/classifier/classifier.js';
import { processCardImage } from './modules/images/process.js';
import { createHarness, type Harness } from './test/harness.js';
import { cardPhoto, multipart } from './test/images.js';

/** Plays back what the vision model would return for each upload, in order. */
class ScriptedClassifier implements CardClassifier {
  queue: Array<Partial<Classification> | null> = [];
  async classify() {
    const next = this.queue.shift();
    if (next === null || next === undefined) return { classification: null, model: 'scripted', refused: false };
    return { classification: { ...EMPTY, ...next, slab: { ...EMPTY.slab, ...next.slab } }, model: 'scripted', refused: false };
  }
}

const EMPTY: Classification = {
  isTradingCard: true,
  category: 'unknown',
  sportOrGame: null,
  year: null,
  manufacturer: null,
  setName: null,
  subset: null,
  cardNumber: null,
  parallel: null,
  name: null,
  team: null,
  printRun: null,
  serialNumber: null,
  autograph: false,
  relic: false,
  rookie: false,
  slab: { isSlabbed: false, company: null, grade: null, certNumber: null },
  imageIssues: [],
  uncertainFields: [],
};

const scryfallFixture = JSON.parse(readFileSync(new URL('./modules/catalog/__fixtures__/scryfall-2xm-117.json', import.meta.url), 'utf8'));
const stubScryfall = new ScryfallAdapter(async () => new Response(JSON.stringify({ data: [scryfallFixture] })));

let h: Harness;
const classifier = new ScriptedClassifier();
let auth: { authorization: string };
let other: { authorization: string };

beforeAll(async () => {
  h = await createHarness({ classifier, catalogAdapters: [stubScryfall, new MockCatalogAdapter()] });
  const a = await h.signupVerified();
  auth = { authorization: `Bearer ${(await h.loginMobile(a.email, a.password)).accessToken}` };
  const b = await h.signupVerified();
  other = { authorization: `Bearer ${(await h.loginMobile(b.email, b.password)).accessToken}` };
});
afterAll(() => h.close());

async function upload(script: Partial<Classification> | null, headers = auth, gps = false) {
  classifier.queue.push(script);
  const front = await cardPhoto({ lines: ['FRONT'], gps });
  const back = await cardPhoto({ lines: ['BACK'], gps, color: '#e9e2d0' });
  const body = multipart([
    { name: 'front', filename: 'front.jpg', data: front },
    { name: 'back', filename: 'back.jpg', data: back },
  ]);
  const res = await h.req({ method: 'POST', url: '/cards', headers: { ...headers, ...body.headers }, payload: body.payload });
  expect(res.statusCode, res.body).toBe(202);
  await h.app.cards!.queue.idle();
  return (await h.req({ method: 'GET', url: `/cards/${res.json().id}`, headers })).json();
}

describe('image pipeline', () => {
  it('strips all EXIF, including GPS, from stored images (acceptance)', async () => {
    const original = await cardPhoto({ gps: true });
    const before = await sharp(original).metadata();
    expect(exifReader(before.exif!).GPSInfo?.GPSLatitude).toEqual([32, 46, 36]); // the fixture really has GPS

    const card = await upload({ category: 'sports', name: 'Shohei Ohtani' }, auth, true);
    for (const side of ['front', 'back', 'front_thumb', 'back_thumb']) {
      const res = await h.req({ method: 'GET', url: `/cards/${card.id}/images/${side}`, headers: auth });
      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe('image/jpeg');
      const meta = await sharp(res.rawPayload).metadata();
      expect(meta.exif, `${side} has EXIF`).toBeUndefined();
      expect(meta.xmp, `${side} has XMP`).toBeUndefined();
      expect(meta.iptc, `${side} has IPTC`).toBeUndefined();
      expect(res.rawPayload.includes(Buffer.from('PhoneMaker'))).toBe(false);
    }
    // And nothing with GPS exists anywhere in object storage.
    for (const [key, buf] of h.storage.objects) {
      const m = await sharp(buf).metadata();
      expect(m.exif, key).toBeUndefined();
    }
  });

  it('auto-crops the table around the card and makes a thumbnail', async () => {
    const out = await processCardImage(await cardPhoto());
    expect(out.cropped).toBe(true);
    expect(out.height / out.width).toBeGreaterThan(1.3);
    expect(out.height / out.width).toBeLessThan(1.5);
    const thumb = await sharp(out.thumb).metadata();
    expect(Math.max(thumb.width!, thumb.height!)).toBe(480);
  });

  it('rejects non-images by content, not by name', async () => {
    const body = multipart([
      { name: 'front', filename: 'front.jpg', data: 'definitely not an image' },
      { name: 'back', filename: 'back.jpg', data: await cardPhoto() },
    ]);
    const res = await h.req({ method: 'POST', url: '/cards', headers: { ...auth, ...body.headers }, payload: body.payload });
    expect(res.statusCode).toBe(415);
  });

  it('requires both a front and a back', async () => {
    const body = multipart([{ name: 'front', filename: 'front.jpg', data: await cardPhoto() }]);
    const res = await h.req({ method: 'POST', url: '/cards', headers: { ...auth, ...body.headers }, payload: body.payload });
    expect(res.statusCode).toBe(400);
  });

  it('rejects tiny photos with guidance', async () => {
    const tiny = await sharp({ create: { width: 120, height: 160, channels: 3, background: '#fff' } }).jpeg().toBuffer();
    await expect(processCardImage(tiny)).rejects.toMatchObject({ statusCode: 422 });
  });
});

describe('identification per category (acceptance)', () => {
  it('sports: a complete extraction is identified, with alt text', async () => {
    const card = await upload({ category: 'sports', sportOrGame: 'baseball', name: 'Shohei Ohtani', year: 2018, manufacturer: 'Topps', setName: 'Topps Chrome', cardNumber: '150', parallel: 'Refractor', rookie: true, team: 'Los Angeles Angels' });
    expect(card.status).toBe('identified');
    expect(card.catalogCardId).toBeTruthy();
    expect(card.verified).toBe(true);
    expect(card.description).toBe('2018 Topps Chrome Shohei Ohtani #150 Refractor, Rookie');
  });

  it('non-sports: identified', async () => {
    const card = await upload({ category: 'non_sports', sportOrGame: 'marvel', name: 'Spider-Man', year: 1990, manufacturer: 'Impel', setName: 'Marvel Universe', cardNumber: '1' });
    expect(card.status).toBe('identified');
  });

  it('TCG (Magic, via the Scryfall adapter): identified with the right finish', async () => {
    const card = await upload({ category: 'tcg', sportOrGame: 'magic', name: 'Blasphemous Act', year: 2020, manufacturer: 'Wizards of the Coast', setName: 'Double Masters', cardNumber: '117', parallel: 'Foil' });
    expect(card.status).toBe('identified');
    expect(card.details).toMatchObject({ setName: 'Double Masters', cardNumber: '117', parallel: 'Foil' });
  });

  it('TCG (Pokémon): identified', async () => {
    const card = await upload({ category: 'tcg', sportOrGame: 'pokemon', name: 'Charizard', year: 1999, manufacturer: 'Wizards of the Coast', setName: 'Base Set', cardNumber: '4/102', parallel: 'Holo' });
    expect(card.status).toBe('identified');
  });

  it('graded slab: company, grade and cert number are read into grading info', async () => {
    const card = await upload({ category: 'sports', sportOrGame: 'basketball', name: 'LeBron James', year: 2003, manufacturer: 'Topps', setName: 'Topps Chrome', cardNumber: '111', slab: { isSlabbed: true, company: 'PSA', grade: '10', certNumber: '12345678' } });
    expect(card.grading).toEqual({ graded: true, company: 'PSA', grade: '10', certNumber: '12345678' });
    expect(card.description).toContain('PSA 10');
  });

  it('partial extraction falls back to a pre-filled form listing only the missing fields', async () => {
    const card = await upload({ category: 'sports', sportOrGame: 'baseball', name: 'Shohei Ohtani', year: 2018 });
    expect(card.status).toBe('needs_review');
    expect(card.details).toMatchObject({ name: 'Shohei Ohtani', year: 2018 });
    expect(card.missingFields).toEqual(['manufacturer', 'setName', 'cardNumber']);
    expect(card.alternatives.length).toBeGreaterThan(0);
    // The user completes the form → identified.
    const done = await h.req({ method: 'PATCH', url: `/cards/${card.id}`, headers: auth, payload: { details: { manufacturer: 'Topps', setName: 'Topps Chrome', cardNumber: '150', parallel: 'Base' } } });
    expect(done.json()).toMatchObject({ status: 'identified', missingFields: [] });
  });

  it('fields the model marks uncertain are asked for even when filled', async () => {
    const card = await upload({ category: 'sports', name: 'Zion Williamson', year: 2019, manufacturer: 'Panini', setName: 'Prizm', cardNumber: '248', parallel: 'Gold', uncertainFields: ['cardNumber'] });
    expect(card.status).toBe('needs_review');
    expect(card.missingFields).toContain('cardNumber');
  });

  it('an unknown card falls back to the form, and user details create an unverified catalog entry', async () => {
    const card = await upload({ category: 'sports', name: 'Hometown Hero', year: 1988 });
    expect(card.status).toBe('needs_review');
    const res = await h.req({ method: 'PATCH', url: `/cards/${card.id}`, headers: auth, payload: { details: { manufacturer: 'Donruss', setName: 'Donruss', cardNumber: '42' } } });
    expect(res.json()).toMatchObject({ status: 'identified', verified: false });
  });

  it('no classifier result (no API key, refusal, or not a card) → full form, never a guess', async () => {
    const card = await upload(null);
    expect(card.status).toBe('needs_review');
    expect(card.missingFields).toEqual(['year', 'manufacturer', 'setName', 'cardNumber', 'name']);
    expect(card.description).toBe('Unidentified card');
  });
});

describe('portfolio', () => {
  it('edits grading, condition, price and trade flag; alt text follows', async () => {
    const card = await upload({ category: 'sports', name: 'Connor McDavid', year: 2015, manufacturer: 'Upper Deck', setName: 'Upper Deck', cardNumber: '201', subset: 'Young Guns' });
    const res = await h.req({
      method: 'PATCH',
      url: `/cards/${card.id}`,
      headers: auth,
      payload: { grading: { graded: true, company: 'BGS', grade: '9.5', certNumber: '0011223344' }, conditionNote: 'Sharp corners', askingPrice: { amountMinor: 45000, currency: 'CAD' }, forTrade: true },
    });
    expect(res.json()).toMatchObject({ forTrade: true, conditionNote: 'Sharp corners', askingPrice: { amountMinor: 45000, currency: 'CAD' } });
    expect(res.json().description).toBe('2015 Upper Deck Connor McDavid #201, Young Guns, BGS 9.5, asking CA$450');
  });

  it('lists, searches and filters the owner’s cards only', async () => {
    const all = (await h.req({ method: 'GET', url: '/cards', headers: auth })).json();
    expect(all.total).toBeGreaterThan(5);
    const ohtani = (await h.req({ method: 'GET', url: '/cards?q=ohtani', headers: auth })).json();
    expect(ohtani.cards.every((c: { description: string; details: { name?: string } }) => /ohtani/i.test(c.description + c.details.name))).toBe(true);
    const graded = (await h.req({ method: 'GET', url: '/cards?graded=true&gradingCompany=psa', headers: auth })).json();
    expect(graded.cards.map((c: { grading: { company: string } }) => c.grading.company)).toEqual(['PSA']);
    const tcg = (await h.req({ method: 'GET', url: '/cards?category=tcg', headers: auth })).json();
    expect(tcg.total).toBe(2);
    const review = (await h.req({ method: 'GET', url: '/cards?status=needs_review', headers: auth })).json();
    expect(review.cards.every((c: { status: string }) => c.status === 'needs_review')).toBe(true);
    const theirs = (await h.req({ method: 'GET', url: '/cards', headers: other })).json();
    expect(theirs.total).toBe(0);
  });

  it('cards and images are private to their owner', async () => {
    const card = (await h.req({ method: 'GET', url: '/cards?limit=1', headers: auth })).json().cards[0];
    expect((await h.req({ method: 'GET', url: `/cards/${card.id}`, headers: other })).statusCode).toBe(404);
    expect((await h.req({ method: 'GET', url: `/cards/${card.id}/images/front`, headers: other })).statusCode).toBe(404);
    expect((await h.req({ method: 'PATCH', url: `/cards/${card.id}`, headers: other, payload: { forTrade: true } })).statusCode).toBe(404);
    expect((await h.req({ method: 'GET', url: `/cards/${card.id}/images/front` })).statusCode).toBe(401);
  });

  it('deleting a card removes its images', async () => {
    const card = await upload({ category: 'sports', name: 'Patrick Mahomes II' });
    const keysBefore = [...h.storage.objects.keys()].filter((k) => k.includes(card.id));
    expect(keysBefore).toHaveLength(4);
    expect((await h.req({ method: 'DELETE', url: `/cards/${card.id}`, headers: auth })).statusCode).toBe(204);
    expect([...h.storage.objects.keys()].filter((k) => k.includes(card.id))).toEqual([]);
    expect((await h.req({ method: 'GET', url: `/cards/${card.id}`, headers: auth })).statusCode).toBe(404);
  });

  it('account deletion removes every card and image', async () => {
    const u = await h.signupVerified();
    const s = await h.loginMobile(u.email, u.password);
    const a = { authorization: `Bearer ${s.accessToken}` };
    await upload({ category: 'sports', name: 'Shohei Ohtani' }, a);
    expect([...h.storage.objects.keys()].some((k) => k.includes(s.user.id))).toBe(true);
    await h.req({ method: 'DELETE', url: '/me', headers: a, payload: { password: u.password } });
    expect([...h.storage.objects.keys()].some((k) => k.includes(s.user.id))).toBe(false);
    const left = await h.db.selectFrom('cards').select('id').where('user_id', '=', s.user.id).execute();
    expect(left).toEqual([]);
  });
});
