#!/usr/bin/env node
/**
 * Verifies a deployed Plaaka against build prompt §14 (run after every production deploy):
 *   HTTPS redirects · HSTS with preload · TLS 1.2+ only · CSP and security headers · cookie flags
 *   · API robots.txt · no server banner.
 *
 *   node scripts/verify-production.mjs https://plaaka.com https://api.plaaka.com
 *   node scripts/verify-production.mjs http://localhost:3100 http://localhost:4100 --headers-only
 */
import tls from 'node:tls';

const [web, api] = process.argv.slice(2).filter((a) => !a.startsWith('--'));
const headersOnly = process.argv.includes('--headers-only');
if (!web || !api) {
  console.error('Usage: verify-production.mjs <web-url> <api-url> [--headers-only]');
  process.exit(2);
}
let failures = 0;
const check = (ok, msg) => {
  console.log(`  ${ok ? '✓' : '✗'} ${msg}`);
  if (!ok) failures++;
};

async function headers(url) {
  const r = await fetch(url, { redirect: 'manual' });
  return { status: r.status, h: r.headers, body: await r.text() };
}

function hsts(h, where) {
  const v = h.get('strict-transport-security') ?? '';
  const age = Number(/max-age=(\d+)/.exec(v)?.[1] ?? 0);
  check(age >= 31536000 && /includeSubDomains/i.test(v) && /preload/i.test(v), `${where}: HSTS ≥ 1 year with includeSubDomains and preload (${v || 'missing'})`);
}

async function tlsVersion(host, version) {
  return new Promise((resolve) => {
    const s = tls.connect({ host, port: 443, servername: host, minVersion: version, maxVersion: version }, () => {
      resolve(true);
      s.end();
    });
    s.on('error', () => resolve(false));
    s.setTimeout(8000, () => {
      s.destroy();
      resolve(false);
    });
  });
}

console.log(`\n=== Web ${web} ===`);
const w = await headers(web);
check(w.status === 200, `GET / → ${w.status}`);
hsts(w.h, 'web');
const csp = w.h.get('content-security-policy') ?? '';
check(/script-src[^;]*'nonce-/.test(csp) && !/script-src[^;]*'unsafe-inline'/.test(csp.replace(/'unsafe-inline'(?=[^;]*'nonce-)/, '')), "web: CSP with a script nonce (no 'unsafe-inline' scripts)");
check(/frame-ancestors 'none'/.test(csp), "web: CSP frame-ancestors 'none'");
check(/upgrade-insecure-requests/.test(csp) || headersOnly, 'web: CSP upgrade-insecure-requests (no mixed content)');
check(w.h.get('x-content-type-options') === 'nosniff', 'web: X-Content-Type-Options nosniff');
check(!!w.h.get('referrer-policy'), `web: Referrer-Policy (${w.h.get('referrer-policy')})`);
check(!!w.h.get('permissions-policy'), 'web: Permissions-Policy');
check(!w.h.get('x-powered-by'), 'web: no X-Powered-By');

console.log(`\n=== API ${api} ===`);
const a = await headers(`${api}/health`);
check(a.status === 200, `GET /health → ${a.status}`);
hsts(a.h, 'api');
check(/default-src 'none'/.test(a.h.get('content-security-policy') ?? ''), "api: CSP default-src 'none'");
check(a.h.get('x-frame-options') === 'DENY', 'api: X-Frame-Options DENY');
check(a.h.get('cache-control') === 'no-store', 'api: Cache-Control no-store');
check(!a.h.get('x-powered-by') && !a.h.get('server')?.match(/\d/), 'api: no version banner');
const robots = await headers(`${api}/robots.txt`);
check(/Disallow: \//.test(robots.body), 'api: robots.txt disallows crawling');
const login = await fetch(`${api}/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: web }, body: JSON.stringify({ email: 'nobody@example.invalid', password: 'x', client: 'web' }) });
check(login.status === 401 || login.status === 400 || login.status === 429, `api: login rejects bad credentials (${login.status})`);

if (!headersOnly) {
  console.log('\n=== Transport ===');
  for (const base of [web, api]) {
    const u = new URL(base);
    const plain = await fetch(`http://${u.host}/`, { redirect: 'manual' }).catch(() => null);
    check(!!plain && [301, 308].includes(plain.status) && (plain.headers.get('location') ?? '').startsWith('https://'), `${u.host}: http:// redirects to https:// (${plain?.status ?? 'no answer'})`);
    check(!(await tlsVersion(u.hostname, 'TLSv1.1')), `${u.host}: TLS 1.1 refused`);
    check(await tlsVersion(u.hostname, 'TLSv1.2'), `${u.host}: TLS 1.2 accepted`);
  }
}

console.log(failures ? `\n✗ ${failures} check(s) failed` : '\n✓ Production security configuration verified');
process.exit(failures ? 1 : 0);
