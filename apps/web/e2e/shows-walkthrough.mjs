#!/usr/bin/env node
/**
 * Phase 3 acceptance (web, real API + DEMO data): the calendar can be fully operated with the
 * keyboard and a screen reader. Keyboard only: change weeks, switch to the list view, open a
 * show, go back. Checks the announcements, day headings, and the accessibility tree, and runs axe
 * (incl. colour contrast) in light and dark mode. Also checks the "no location → major shows" mode.
 *
 * Usage: WEB_URL=http://localhost:3100 API_URL=http://localhost:4100 MAIL_LOG=… node e2e/shows-walkthrough.mjs
 * Requires the DEMO shows: pnpm --filter @plaaka/api import:shows -- config/show-sources.dev.json
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const WEB = process.env.WEB_URL ?? 'http://localhost:3100';
const API = process.env.API_URL ?? 'http://localhost:4100';
const SHOTS = process.env.SHOTS_DIR;
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const transcript = [];
let failures = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? '✓' : '✗'} ${msg}`);
  if (!ok) failures++;
};
async function axe(page, step) {
  await page.addScriptTag({ content: axeSource });
  const v = await page.evaluate(async () => (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } })).violations.map((x) => `${x.id}: ${x.nodes.map((n) => n.target.join(' ')).join(', ')}`));
  check(v.length === 0, `axe on "${step}"${v.length ? `: ${v.join('; ')}` : ''}`);
}
const focused = (page) =>
  page.evaluate(() => {
    const el = document.activeElement;
    const label = el?.labels?.[0]?.textContent;
    return (el?.getAttribute('aria-label') || label || el?.textContent || '').replace(/\s+/g, ' ').trim();
  });
async function tabTo(page, pred, label) {
  for (let i = 0; i < 80; i++) {
    await page.keyboard.press('Tab');
    if (pred(await focused(page))) return;
  }
  throw new Error(`Could not reach ${label} with Tab`);
}
const announced = async (page, re) => {
  await page.waitForFunction((src) => new RegExp(src).test(document.getElementById('sr-announcer')?.textContent ?? ''), re.source, { timeout: 4000 }).catch(() => undefined);
  return (await page.locator('#sr-announcer').textContent()) ?? '';
};
const snap = async (page, step) => {
  transcript.push(`### ${step}\n\n\`\`\`yaml\n${await page.locator('main').ariaSnapshot()}\n\`\`\`\n`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${step.replace(/\W+/g, '-').toLowerCase()}.png`, fullPage: true });
};

const browser = await chromium.launch();

console.log('\n=== Signed out: major shows mode ===');
{
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await page.goto(`${WEB}/shows?week=2026-12-13`);
  await page.getByText(/shows? this week/).waitFor();
  check(await page.getByText('Showing major shows across the USA and Canada.').isVisible(), 'no location → major shows across the USA and Canada');
  const names = await page.locator('.show-name').allTextContents();
  check(names.includes('DEMO Toronto Card & Memorabilia Expo') && !names.includes('DEMO Mississauga Card Show'), `only major shows listed (${[...new Set(names)].join(', ')})`);
  for (const scheme of ['light', 'dark']) {
    await page.emulateMedia({ colorScheme: scheme });
    await axe(page, `Calendar, major mode (${scheme})`);
  }
  await page.close();
}

console.log('\n=== Signed in with a location: keyboard-only walkthrough ===');
const id = randomBytes(3).toString('hex');
const user = { email: `shows_${id}@example.com`, username: `fan_${id}`, password: 'correct horse battery staple' };
const terms = (await import('@plaaka/legal')).TERMS_VERSION;
await fetch(`${API}/auth/signup`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ ...user, dateOfBirth: '1990-05-17', acceptTerms: true, termsVersion: terms, location: { label: 'Dallas', coords: { lat: 32.78, lng: -96.8 } } }),
});
await new Promise((r) => setTimeout(r, 300));
const token = [...readFileSync(process.env.MAIL_LOG, 'utf8').matchAll(/verify-email\?token=([\w%-]+)/g)].at(-1)[1];
await fetch(`${API}/auth/verify-email`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: decodeURIComponent(token) }) });

const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.on('pageerror', (e) => check(false, `page error: ${e.message}`));
await page.goto(`${WEB}/login`);
await page.getByLabel('Email').fill(user.email);
await page.getByLabel('Password', { exact: true }).fill(user.password);
await page.keyboard.press('Enter');
await page.waitForURL(`${WEB}/settings`);

await page.goto(`${WEB}/shows?week=2026-11-29`);
await page.getByText(/shows? this week/).waitFor();
check(await page.getByText(/Shows within 100 mi of your location, nearest first/).isVisible(), 'saved location → nearby shows within 100 mi');
const dayHeadings = await page.locator('main h3').allTextContents();
check(dayHeadings.length === 7 && dayHeadings[0].startsWith('Sun, Nov 29'), `seven day headings (${dayHeadings.join(' | ')})`);
await snap(page, 'Calendar week of Nov 29');

// Keyboard: Next week.
await tabTo(page, (t) => t.startsWith('Next week'), 'Next week button');
await page.keyboard.press('Enter');
await page.waitForURL(/week=2026-12-06/);
const a1 = await announced(page, /Dec 6–12, 2026: \d+ shows?/);
check(/Dec 6–12, 2026: 2 shows/.test(a1), `week change announced: "${a1}"`);
const sunday = page.getByRole('region', { name: 'Sun, Dec 6' });
const sundayShows = await sunday.locator('.show-name').allTextContents();
check(sundayShows[0] === 'DEMO Lone Star Card Expo' && sundayShows[1] === 'DEMO Fort Worth Sunday Card Show', `nearest first on Sunday (${sundayShows.join(' → ')})`);
await axe(page, 'Calendar, nearby mode');
await snap(page, 'Calendar week of Dec 6');

// Keyboard: switch to List view (radio group, arrow keys).
await tabTo(page, (t) => t === 'Calendar', 'view radio');
await page.keyboard.press('ArrowRight');
await page.waitForURL(/view=list/);
await page.getByRole('list', { name: 'Dec 6–12, 2026' }).waitFor();
const rows = await page.getByRole('list', { name: 'Dec 6–12, 2026' }).getByRole('link').allTextContents();
check(rows.length === 2 && rows[0].includes('Dec 5–7, 2026'), `list view: each show once with full dates (${rows.length} rows)`);
await axe(page, 'List view');
await snap(page, 'List view Dec 6');

// Keyboard: open a show.
await tabTo(page, (t) => t.startsWith('DEMO Lone Star Card Expo'), 'show link');
await page.keyboard.press('Enter');
await page.getByRole('heading', { level: 1, name: 'DEMO Lone Star Card Expo' }).waitFor();
check(await page.getByText('Times are local to the show (CST).').isVisible(), 'hours are labelled with the show’s time zone');
check(await page.getByText('$4.99 USD').isVisible(), 'price shown by the show’s country');
await tabTo(page, (t) => t === 'Show map', 'Show map');
await page.keyboard.press('Enter');
check((await page.getByTitle('Map of DEMO Expo Hall').count()) === 1, 'map loads on request, with a title');
await axe(page, 'Show detail');
await snap(page, 'Show detail');
await page.goBack();
await page.getByRole('list', { name: 'Dec 6–12, 2026' }).waitFor();
check(true, 'Back returns to the same week and view');

await browser.close();
mkdirSync(resolve(root, 'docs/accessibility'), { recursive: true });
writeFileSync(resolve(root, 'docs/accessibility/web-shows-walkthrough.md'), `# Web show calendar: screen-reader walkthrough (automated)\n\nGenerated by \`apps/web/e2e/shows-walkthrough.mjs\`. Each block is the accessibility tree a screen reader reads inside \`<main>\`.\n\n${transcript.join('\n')}`);
console.log(`\n${failures === 0 ? '✓ Show calendar walkthrough passed' : `✗ ${failures} check(s) failed`}`);
process.exit(failures ? 1 : 0);
