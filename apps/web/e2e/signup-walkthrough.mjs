#!/usr/bin/env node
/**
 * Phase 1 acceptance: keyboard-only, screen-reader-oriented walkthrough of the web
 * sign-up → verify → sign-in → settings → delete-account flow against a real API.
 *
 * - Every step is driven with the keyboard only (Tab / Shift+Tab / Enter / Space / arrows).
 * - At every step we assert where focus is and what the live region announced,
 *   run axe-core in a real browser (so colour contrast is checked too), and save
 *   the accessibility tree (what a screen reader reads) to docs/accessibility/.
 *
 * Usage: WEB_URL=http://localhost:3100 MAIL_LOG=/path/to/api.log node e2e/signup-walkthrough.mjs
 * (MAIL_LOG is the API's stdout when it runs with the console mailer.)
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomBytes } from 'node:crypto';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../../..');
const WEB = process.env.WEB_URL ?? 'http://localhost:3100';
const MAIL_LOG = process.env.MAIL_LOG;
const SHOTS = process.env.SHOTS_DIR;
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');

const id = randomBytes(3).toString('hex');
const user = { email: `walkthrough_${id}@example.com`, username: `walker_${id}`, password: 'correct horse battery staple' };
const transcript = [];
let failures = 0;

function check(cond, msg) {
  if (cond) console.log(`  ✓ ${msg}`);
  else {
    failures++;
    console.log(`  ✗ ${msg}`);
  }
}

async function focused(page) {
  return page.evaluate(() => {
    const el = document.activeElement;
    if (!el || el === document.body) return { role: 'body', name: '' };
    const label = el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`) : null;
    const name = (el.getAttribute('aria-label') || label?.textContent || el.textContent || '').replace(/\s+/g, ' ').trim();
    return { tag: el.tagName.toLowerCase(), role: el.getAttribute('role') || el.getAttribute('type') || el.tagName.toLowerCase(), name, id: el.id };
  });
}

/** Press Tab until the predicate matches the focused element (max 60 presses). */
async function tabTo(page, pred, label) {
  for (let i = 0; i < 60; i++) {
    await page.keyboard.press('Tab');
    const f = await focused(page);
    if (pred(f)) return f;
  }
  throw new Error(`Could not reach ${label} with Tab`);
}

async function announced(page) {
  await page.waitForTimeout(150);
  return (await page.locator('#sr-announcer').textContent())?.trim() ?? '';
}

async function axe(page, step) {
  await page.addScriptTag({ content: axeSource });
  const res = await page.evaluate(async () => {
    // eslint-disable-next-line no-undef
    const r = await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } });
    return r.violations.map((v) => `${v.id}: ${v.help} → ${v.nodes.map((n) => n.target.join(' ')).join(', ')}`);
  });
  check(res.length === 0, `axe (WCAG 2.2 AA incl. contrast) on "${step}"${res.length ? `:\n      ${res.join('\n      ')}` : ''}`);
}

async function snapshot(page, step) {
  const tree = await page.locator('main').ariaSnapshot();
  transcript.push(`### ${step}\n\nFocus: ${JSON.stringify(await focused(page))}\n\n\`\`\`yaml\n${tree}\n\`\`\`\n`);
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${step.replace(/\W+/g, '-').toLowerCase()}.png`, fullPage: true });
}

async function stepChecks(page, step) {
  await axe(page, step);
  await snapshot(page, step);
}

const browser = await chromium.launch();
for (const scheme of ['light', 'dark']) {
  console.log(`\n=== Color scheme: ${scheme} ===`);
  const page = await browser.newPage({ colorScheme: scheme, viewport: { width: 390, height: 844 } });
  page.on('pageerror', (e) => {
    failures++;
    console.log(`  ✗ page error: ${e.message}`);
  });
  for (const path of ['/', '/signup', '/login', '/forgot-password', '/privacy', '/terms']) {
    await page.goto(WEB + path);
    await axe(page, `${path} (${scheme})`);
  }
  await page.close();
}

console.log('\n=== Keyboard-only walkthrough ===');
const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
page.on('pageerror', (e) => {
  failures++;
  console.log(`  ✗ page error: ${e.message}`);
});

// 1. Sign-up, step 1
await page.goto(`${WEB}/signup`);
await page.keyboard.press('Tab');
check((await focused(page)).name === 'Skip to main content', 'first Tab reaches the skip link');
await page.keyboard.press('Enter');
await tabTo(page, (f) => f.id === 'field-email', 'Email');
await page.keyboard.press('Enter');
const summaryFocus = await focused(page);
check(summaryFocus.role === 'alert', 'submitting empty form moves focus to the error summary');
await snapshot(page, 'Sign-up errors');
await tabTo(page, (f) => f.id === 'field-email', 'Email');
await page.keyboard.type(user.email);
await tabTo(page, (f) => f.id === 'field-username', 'Username');
await page.keyboard.type(user.username);
await tabTo(page, (f) => f.id === 'field-password', 'Password');
await page.keyboard.type(user.password);
await tabTo(page, (f) => f.id === 'field-dateOfBirth', 'Date of birth');
await page.keyboard.type('05171990');
await tabTo(page, (f) => f.id === 'field-acceptTerms', 'Terms checkbox');
await page.keyboard.press('Space');
await stepChecks(page, 'Sign-up step 1 filled');
await tabTo(page, (f) => f.name === 'Continue', 'Continue');
await page.keyboard.press('Enter');

// 2. Sign-up, step 2 (optional location)
await page.waitForSelector('#location-heading');
await page.waitForFunction(() => document.activeElement?.id === 'location-heading');
check(true, 'focus moves to the step 2 heading');
check((await announced(page)).includes('Step 2 of 2'), `live region announced "${await announced(page)}"`);
check(await page.getByText('it helps us suggest card shows near you').isVisible(), 'location prompt copy is shown with a Skip option');
await stepChecks(page, 'Sign-up step 2 location');
await tabTo(page, (f) => f.name === 'Skip for now', 'Skip for now');
await page.keyboard.press('Enter');
await page.waitForFunction(() => document.activeElement?.id === 'done-heading');
check(true, 'after Skip, focus moves to "Check your email"');
check((await announced(page)).includes('Check your email to confirm'), `live region announced "${await announced(page)}"`);
await stepChecks(page, 'Sign-up confirmation');

// 3. Verify email (link from the API's console mailer)
let link;
if (MAIL_LOG) {
  for (let i = 0; i < 20 && !link; i++) {
    const log = readFileSync(MAIL_LOG, 'utf8');
    const m = [...log.matchAll(/https?:\/\/\S+\/verify-email\?token=[\w%-]+/g)].map((x) => x[0]);
    const mine = log.lastIndexOf(user.email);
    link = mine >= 0 ? m.at(-1) : undefined;
    if (!link) await page.waitForTimeout(250);
  }
}
check(!!link, 'verification email received');
await page.goto(link.replace(/^https?:\/\/[^/]+/, WEB));
await page.waitForFunction(() => document.activeElement?.id === 'verified-heading');
check(true, 'verification result heading receives focus');
await stepChecks(page, 'Email confirmed');

// 4. Sign in with the keyboard
await page.goto(`${WEB}/login`);
await tabTo(page, (f) => f.id === 'field-email', 'Email');
await page.keyboard.type(user.email);
await tabTo(page, (f) => f.id === 'field-password', 'Password');
await page.keyboard.type(user.password);
await page.keyboard.press('Enter');
await page.waitForURL(`${WEB}/settings`);
await page.getByRole('heading', { name: 'Settings', level: 1 }).waitFor();
check(true, 'signing in lands on Settings');
await stepChecks(page, 'Settings');

// 5. Theme saved per user via keyboard (radio group + arrow keys)
const lightRadio = page.locator('input[name="settings-theme"][value="system"]');
await lightRadio.focus();
await page.keyboard.press('ArrowRight');
await page.keyboard.press('ArrowRight');
await page.waitForFunction(() => document.documentElement.getAttribute('data-theme') === 'dark');
check((await announced(page)).includes('Dark theme saved'), 'theme change announced and applied');
await page.reload();
await page.getByRole('heading', { name: 'Settings', level: 1 }).waitFor();
check(await page.locator('input[name="settings-theme"][value="dark"]').isChecked(), 'dark theme persisted to the account');
await axe(page, 'Settings (dark)');

// 6. Delete the account with the keyboard
await tabTo(page, (f) => f.name === 'Delete my account…', 'Delete my account');
await page.keyboard.press('Enter');
const dialogOpen = await page.locator('dialog[open]').count();
check(dialogOpen === 1, 'delete confirmation opens as a modal dialog');
const inDialog = await page.evaluate(() => !!document.activeElement?.closest('dialog'));
check(inDialog, 'focus moves into the dialog');
await stepChecks(page, 'Delete dialog');
await tabTo(page, (f) => f.id === 'field-deletePassword', 'Password in dialog');
await page.keyboard.type(user.password);
await tabTo(page, (f) => f.name === 'Permanently delete account', 'Permanently delete');
await page.keyboard.press('Enter');
await page.waitForURL(`${WEB}/?deleted=1`);
check(true, 'account deleted; returned to home');
// From inside the page, the API is reached the way the site reaches it: its same-origin /api proxy.
const meStatus = await page.evaluate(async (api) => (await fetch(`${api}/me`, { credentials: 'include' })).status, process.env.PAGE_API_URL ?? `${WEB}/api`);
check(meStatus === 401, 'session is gone after deletion (GET /me → 401)');

await browser.close();

mkdirSync(resolve(root, 'docs/accessibility'), { recursive: true });
writeFileSync(
  resolve(root, 'docs/accessibility/web-signup-walkthrough.md'),
  `# Web sign-up: screen-reader walkthrough (automated)\n\nGenerated by \`apps/web/e2e/signup-walkthrough.mjs\`. Each block is the accessibility tree a screen reader reads inside \`<main>\`, plus where keyboard focus is.\n\n${transcript.join('\n')}`,
);
console.log(`\n${failures === 0 ? '✓ Walkthrough passed' : `✗ ${failures} check(s) failed`}`);
process.exit(failures ? 1 : 0);
