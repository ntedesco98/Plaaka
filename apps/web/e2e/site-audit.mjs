#!/usr/bin/env node
/**
 * Phase 6 acceptance: WCAG 2.2 AA audit of every web page (real API + DEMO data).
 *
 * For each page, signed out and signed in, in light and dark mode, at desktop width and at
 * 320 CSS px (reflow, SC 1.4.10):
 *   - axe-core with the WCAG 2.0/2.1/2.2 A and AA rules (contrast included)
 *   - page title and language (2.4.2, 3.1.1)
 *   - no horizontal scrolling at 320 px (1.4.10)
 *   - target size ≥ 24×24 for controls (2.5.8, new in 2.2)
 *   - a visible focus indicator on keyboard focus (2.4.7) that isn't hidden by sticky content (2.4.11, new in 2.2)
 *   - help in the same place on every page (3.2.6, new in 2.2)
 *   - sign-in fields allow paste and password managers (3.3.8, new in 2.2; 1.3.5)
 * Writes docs/accessibility/web-audit.md.
 *
 * Usage: WEB_URL=http://localhost:3100 API_URL=http://localhost:4100 MAIL_LOG=/path/api.log node e2e/site-audit.mjs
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
const axeSource = readFileSync(require.resolve('axe-core/axe.min.js'), 'utf8');
const rows = [];
let failures = 0;

// A verified user, through the real API and the console mailer.
const id = randomBytes(3).toString('hex');
const user = { email: `audit_${id}@example.com`, username: `audit_${id}`, password: 'correct horse battery staple' };
await fetch(`${API}/auth/signup`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ ...user, dateOfBirth: '1990-05-17', acceptTerms: true, termsVersion: (await import('@plaaka/legal')).TERMS_VERSION }),
});
await new Promise((r) => setTimeout(r, 300));
const token = [...readFileSync(process.env.MAIL_LOG, 'utf8').matchAll(/verify-email\?token=([\w%-]+)/g)].at(-1)[1];
await fetch(`${API}/auth/verify-email`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: decodeURIComponent(token) }) });
const anyShow = (await (await fetch(`${API}/shows?mode=all`)).json()).shows[0];

const PUBLIC = [
  ['Home', '/'],
  ['Show calendar', '/shows'],
  ...(anyShow ? [['Show page', `/shows/${anyShow.id}`]] : []),
  ['Sign in', '/login'],
  ['Create account', '/signup'],
  ['Forgot password', '/forgot-password'],
  ['Reset password', '/reset-password?token=expired-token-for-audit'],
  ['Verify email', '/verify-email?token=expired-token-for-audit'],
  ['Privacy Policy', '/privacy'],
  ['Terms of Service', '/terms'],
  ['Buy passes (signed out)', '/passes/checkout'],
  ['App handoff (expired link)', '/handoff#code=expired-code-for-the-audit'],
  ['Not found', '/no-such-page'],
];
const PRIVATE = [
  ['Settings', '/settings'],
  ['Portfolio', '/cards'],
  ['Add a card', '/cards/new'],
  ['Buy passes', '/passes/checkout'],
  ...(anyShow ? [['Show page (signed in)', `/shows/${anyShow.id}`]] : []),
];

async function audit(page, name, path, scheme, width) {
  const problems = [];
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ colorScheme: scheme, reducedMotion: 'reduce' });
  await page.goto(`${WEB}${path}`, { waitUntil: 'load' });
  // Client components fetch after load; wait for loading placeholders to settle.
  await page.waitForFunction(() => !document.querySelector('[role=status]')?.textContent?.match(/Loading|Preparing|Opening/), null, { timeout: 8000 }).catch(() => undefined);
  await page.waitForTimeout(400);

  await page.addScriptTag({ content: axeSource });
  const violations = await page.evaluate(async () =>
    (await axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] } })).violations.map((v) => `${v.id} (${v.nodes.length})`),
  );
  problems.push(...violations.map((v) => `axe ${v}`));

  const facts = await page.evaluate(() => {
    const vis = (el) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== 'hidden' && s.display !== 'none';
    };
    // 2.5.8: controls at least 24×24 (inline links in a sentence are exempt).
    const small = [...document.querySelectorAll('button, [role=button], input:not([type=hidden]), select, textarea, nav a, header a, footer a, a.button')]
      .filter(vis)
      .filter((el) => !el.closest('.visually-hidden'))
      .filter((el) => {
        // A control's target includes its label when clicking the label activates it.
        const label = el.closest('label') ?? (el.id ? document.querySelector(`label[for="${el.id}"]`) : null);
        const r = (label ?? el).getBoundingClientRect();
        return r.width < 24 || r.height < 24;
      })
      .map((el) => el.getAttribute('aria-label') || el.textContent?.trim().slice(0, 30) || el.tagName);
    const help = [...document.querySelectorAll('footer a')].some((a) => a.getAttribute('href') === 'mailto:support@plaaka.com');
    const pw = [...document.querySelectorAll('input[type=password]')].map((i) => ({ ac: i.getAttribute('autocomplete'), blocksPaste: !!i.getAttribute('onpaste') }));
    const email = [...document.querySelectorAll('input[type=email]')].map((i) => i.getAttribute('autocomplete'));
    return { title: document.title, lang: document.documentElement.lang, scrollW: document.documentElement.scrollWidth, small, help, pw, email };
  });
  if (!facts.title || !/Plaaka/.test(facts.title)) problems.push(`title "${facts.title}"`);
  if (facts.lang !== 'en') problems.push('missing lang');
  if (width <= 320 && facts.scrollW > width + 1) problems.push(`horizontal scroll at ${width}px (${facts.scrollW}px wide)`);
  if (facts.small.length) problems.push(`targets under 24px: ${facts.small.slice(0, 5).join(', ')}`);
  if (!facts.help) problems.push('no help link in footer');
  for (const p of facts.pw) if (!p.ac || p.blocksPaste) problems.push('password field blocks paste/autofill');
  for (const a of facts.email) if (a !== 'email' && a !== 'username') problems.push('email field without autocomplete');

  // 2.4.7 / 2.4.11: Tab through the first controls; each shows a focus indicator and stays in view.
  await page.keyboard.press('Tab');
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(60); // let the skip link finish moving in/out
    const f = await page.evaluate(() => {
      const el = document.activeElement;
      if (!el || el === document.body) return null;
      const s = getComputedStyle(el);
      // Obscured = the focused element isn't what's drawn at its centre (e.g. under a sticky bar).
      el.scrollIntoView({ block: 'nearest' });
      const c = el.getBoundingClientRect();
      const top = document.elementFromPoint(Math.min(innerWidth - 1, Math.max(0, c.left + c.width / 2)), Math.min(innerHeight - 1, Math.max(0, c.top + c.height / 2)));
      return {
        label: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 30),
        ring: (s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) >= 2) || (s.boxShadow && s.boxShadow !== 'none'),
        obscured: !!top && !(el === top || el.contains(top) || top.contains(el) || el.closest('label')?.contains(top)),
      };
    });
    if (f && !f.ring) problems.push(`no visible focus on "${f.label}"`);
    if (f && f.obscured) problems.push(`focus hidden behind sticky content: "${f.label}"`);
    await page.keyboard.press('Tab');
  }
  const ok = problems.length === 0;
  if (!ok) failures++;
  rows.push({ name, scheme, width, ok, problems: [...new Set(problems)] });
  console.log(`  ${ok ? '✓' : '✗'} ${name} · ${scheme} · ${width}px${ok ? '' : `: ${[...new Set(problems)].join('; ')}`}`);
}

const browser = await chromium.launch();
const ctx = await browser.newContext();
const page = await ctx.newPage();
page.on('pageerror', (e) => console.log(`  ! page error: ${e.message}`));

console.log('\n=== Web accessibility audit (WCAG 2.2 AA) ===');
for (const [name, path] of PUBLIC) for (const scheme of ['light', 'dark']) for (const width of [1280, 320]) await audit(page, name, path, scheme, width);

await page.setViewportSize({ width: 1280, height: 900 });
await page.goto(`${WEB}/login`);
await page.getByLabel('Email').fill(user.email);
await page.getByLabel('Password', { exact: true }).fill(user.password);
await page.keyboard.press('Enter');
await page.waitForURL(`${WEB}/settings`);
for (const [name, path] of PRIVATE) for (const scheme of ['light', 'dark']) for (const width of [1280, 320]) await audit(page, name, path, scheme, width);
await browser.close();

mkdirSync(resolve(root, 'docs/accessibility'), { recursive: true });
const md = [
  '# Web accessibility audit (automated, WCAG 2.2 AA)',
  '',
  `Generated by \`apps/web/e2e/site-audit.mjs\` against the real API with DEMO data. ${rows.length} page states: every page, signed out and signed in, light and dark, 1280 px and 320 px.`,
  '',
  'Checks: axe-core (WCAG 2.0/2.1/2.2 A+AA, including contrast), title and language, reflow at 320 px, target size ≥ 24 px (2.5.8), visible and unobscured keyboard focus (2.4.7, 2.4.11), consistent help (3.2.6), paste/autofill on sign-in fields (3.3.8, 1.3.5).',
  '',
  '| Page | Theme | Width | Result |',
  '|---|---|---|---|',
  ...rows.map((r) => `| ${r.name} | ${r.scheme} | ${r.width}px | ${r.ok ? '✅ pass' : `❌ ${r.problems.join('; ')}`} |`),
  '',
  'Manual checks that automation can\'t cover are in `docs/accessibility-testing.md` and the audit summary `docs/accessibility/wcag-2.2-audit.md`.',
  '',
].join('\n');
writeFileSync(resolve(root, 'docs/accessibility/web-audit.md'), md);
console.log(`\n${rows.length - failures}/${rows.length} page states pass.`);
process.exit(failures ? 1 : 0);
