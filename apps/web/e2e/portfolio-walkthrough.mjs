#!/usr/bin/env node
/**
 * Phase 2 acceptance (web, real API + Postgres):
 * sign in → upload a front/back photo that carries GPS EXIF → the card falls back to the
 * pre-filled completion form (no classifier key in this environment) → complete it with the
 * keyboard → identified → portfolio lists it. Asserts the stored images have no EXIF/GPS and
 * runs axe (WCAG 2.2 AA incl. contrast) on every screen.
 *
 * Usage: WEB_URL=http://localhost:3100 API_URL=http://localhost:4100 MAIL_LOG=/path/api.log node e2e/portfolio-walkthrough.mjs
 */
import { readFileSync, mkdtempSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const sharp = require('sharp');
const WEB = process.env.WEB_URL ?? 'http://localhost:3100';
const API = process.env.API_URL ?? 'http://localhost:4100';
const SHOTS = process.env.SHOTS_DIR;
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
let failures = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? '✓' : '✗'} ${msg}`);
  if (!ok) failures++;
};

async function photo(label, color) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1400" height="1400"><rect width="1400" height="1400" fill="#2f6b3a"/><rect x="385" y="259" width="630" height="882" rx="18" fill="${color}"/><text x="420" y="340" font-size="44" font-family="sans-serif" fill="#111">${label}</text></svg>`;
  return sharp(Buffer.from(svg))
    .jpeg({ quality: 90 })
    .withExif({ IFD0: { Make: 'PhoneMaker' }, IFD3: { GPSLatitudeRef: 'N', GPSLatitude: '32/1 46/1 3600/100', GPSLongitudeRef: 'W', GPSLongitude: '96/1 47/1 4800/100' } })
    .toBuffer();
}

async function axe(page, step) {
  await page.addScriptTag({ content: axeSource });
  const v = await page.evaluate(async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } })).violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).join(', ')}`));
  check(v.length === 0, `axe on "${step}"${v.length ? `: ${v.join('; ')}` : ''}`);
}
const shot = async (page, name) => SHOTS && page.screenshot({ path: `${SHOTS}/${name}.png`, fullPage: true });

// 1. A verified user (through the real API + console mailer).
const id = randomBytes(3).toString('hex');
const user = { email: `portfolio_${id}@example.com`, username: `collector_${id}`, password: 'correct horse battery staple' };
await fetch(`${API}/auth/signup`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ ...user, dateOfBirth: '1990-05-17', acceptTerms: true, termsVersion: (await import('@plaaka/legal')).TERMS_VERSION }),
});
await new Promise((r) => setTimeout(r, 300));
const token = [...readFileSync(process.env.MAIL_LOG, 'utf8').matchAll(/verify-email\?token=([\w%-]+)/g)].at(-1)[1];
await fetch(`${API}/auth/verify-email`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: decodeURIComponent(token) }) });

const dir = mkdtempSync(join(tmpdir(), 'plaaka-e2e-'));
writeFileSync(join(dir, 'front.jpg'), await photo('FRONT', '#f4efe4'));
writeFileSync(join(dir, 'back.jpg'), await photo('BACK', '#e9e2d0'));

const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.on('pageerror', (e) => check(false, `page error: ${e.message}`));

console.log('\n=== Portfolio walkthrough ===');
await page.goto(`${WEB}/login`);
await page.getByLabel('Email').fill(user.email);
await page.getByLabel('Password', { exact: true }).fill(user.password);
await page.keyboard.press('Enter');
await page.waitForURL(`${WEB}/settings`);
await page.goto(`${WEB}/cards`);
await page.getByText('No cards match').waitFor();
await axe(page, 'Empty portfolio');

// 2. Upload with the keyboard-reachable file inputs.
await page.getByRole('link', { name: 'Add a card', exact: true }).click();
await page.getByRole('heading', { name: 'Add a card' }).waitFor();
await axe(page, 'Upload');
await page.getByLabel('Front of the card').setInputFiles(join(dir, 'front.jpg'));
await page.getByLabel('Back of the card').setInputFiles(join(dir, 'back.jpg'));
await shot(page, 'upload');
await page.getByRole('button', { name: 'Upload and identify' }).click();
await page.waitForURL(/\/cards\/[0-9a-f-]{36}$/);
const cardId = page.url().split('/').pop();

// 3. Fallback form.
await page.getByRole('heading', { name: 'We need a few details' }).waitFor({ timeout: 20000 });
check(true, 'card without a classifier result falls back to the completion form');
await page.waitForFunction(() => /need a few details/i.test(document.getElementById('sr-announcer')?.textContent ?? ''), null, { timeout: 3000 }).catch(() => undefined);
const announced = await page.locator('#sr-announcer').textContent();
check(/need a few details/i.test(announced ?? ''), `outcome announced: "${announced}"`);
await axe(page, 'Completion form');
await shot(page, 'completion-form');

// 4. Complete with the keyboard and save.
const fill = async (label, value) => {
  await page.getByRole('textbox', { name: label }).focus();
  await page.keyboard.type(value);
};
await fill(/^Player or character/, 'Hometown Hero');
await fill(/^Year/, '1988');
await fill(/^Manufacturer/, 'Donruss');
await fill(/^Set/, 'Donruss');
await fill(/^Card number/, '42');
await page.getByRole('button', { name: 'Save and identify' }).focus();
await page.keyboard.press('Enter');
await page.getByRole('heading', { level: 1, name: '1988 Donruss Hometown Hero #42' }).waitFor();
check(true, 'completed card is identified with a generated description');
check(await page.evaluate(() => document.activeElement?.id === 'card-heading'), 'focus returns to the card heading after saving');
check((await page.getByRole('img', { name: 'Front of 1988 Donruss Hometown Hero #42' }).count()) === 1, 'card image alt text is the description');
await axe(page, 'Identified card');
await shot(page, 'card-detail');

// 5. Stored images: no EXIF, no GPS.
const cookies = await page.context().cookies();
const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');
for (const side of ['front', 'back', 'front_thumb', 'back_thumb']) {
  const res = await fetch(`${API}/cards/${cardId}/images/${side}`, { headers: { cookie: cookieHeader } });
  const buf = Buffer.from(await res.arrayBuffer());
  const meta = await sharp(buf).metadata();
  check(res.status === 200 && !meta.exif && !buf.includes(Buffer.from('PhoneMaker')), `stored ${side} image has no EXIF/GPS`);
}

// 6. Portfolio lists it.
await page.goto(`${WEB}/cards`);
await page.getByRole('link', { name: '1988 Donruss Hometown Hero #42' }).waitFor();
check(true, 'portfolio lists the card by its description');
await axe(page, 'Portfolio');
await shot(page, 'portfolio');

await browser.close();
console.log(`\n${failures === 0 ? '✓ Portfolio walkthrough passed' : `✗ ${failures} check(s) failed`}`);
process.exit(failures ? 1 : 0);
