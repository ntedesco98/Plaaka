#!/usr/bin/env node
// Fails if anything secret-looking is present in a client bundle (web or mobile).
// Build prompt §14: "No API keys or secrets in any front-end bundle."
//
// Two checks:
//  1. Known secret formats (Stripe, AWS, Anthropic/OpenAI, Google, GitHub, Slack, private keys).
//  2. Canary values: CI builds the clients with every server-only env var from .env.example set to a
//     unique canary string. If any canary shows up in a bundle, a server secret leaked into client code.
import { readFileSync, readdirSync, statSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { tmpdir } from 'node:os';

const ROOT = new URL('..', import.meta.url).pathname;
const DEFAULT_DIRS = ['apps/web/.next/static', 'apps/web/.next/server/app', 'apps/mobile/dist'];
const TEXT_EXT = /\.(js|mjs|cjs|hbc|html|json|map|css|txt)$/;
const PUBLIC_PREFIXES = ['NEXT_PUBLIC_', 'EXPO_PUBLIC_'];
// Server-side but non-secret settings (and values the build itself needs to be real).
const NON_SECRET = new Set(['NODE_ENV', 'PORT', 'APP_VERSION', 'CORS_ORIGINS', 'FORCE_HTTPS', 'TRUST_PROXY', 'HSTS_MAX_AGE_SECONDS', 'PUBLIC_WEB_ORIGIN', 'S3_ENDPOINT', 'S3_BUCKET', 'MAIL_FROM', 'ACCESS_TOKEN_TTL_SECONDS', 'REFRESH_TOKEN_TTL_DAYS', 'TEST_DATABASE_URL', 'STORAGE_DRIVER', 'STORAGE_FS_ROOT', 'S3_REGION', 'CLASSIFIER_MODEL', 'GEOCODER_URL', 'OVERPASS_URL', 'SHOW_SOURCES_FILE', 'RUN_SHOW_IMPORTS', 'SHOW_IMPORT_EVERY_HOURS', 'ATTESTATION_REQUIRED', 'APPLE_TEAM_ID', 'IOS_BUNDLE_ID', 'APP_ATTEST_ROOT_CA_PATH', 'APP_ATTEST_ALLOW_DEVELOPMENT', 'ANDROID_PACKAGE_NAME', 'PLAY_INTEGRITY_REQUIRE_LICENSED']);

const SECRET_PATTERNS = [
  ['Stripe secret key', /\b[sr]k_(live|test)_[0-9a-zA-Z]{10,}/],
  ['Stripe webhook secret', /\bwhsec_[0-9a-zA-Z]{10,}/],
  ['AWS access key', /\b(AKIA|ASIA)[0-9A-Z]{16}\b/],
  ['Anthropic API key', /\bsk-ant-[0-9a-zA-Z_-]{20,}/],
  ['OpenAI API key', /\bsk-(proj-)?[0-9a-zA-Z]{32,}/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['GitHub token', /\bgh[pousr]_[0-9A-Za-z]{36}\b/],
  ['Slack token', /\bxox[abpr]-[0-9A-Za-z-]{10,}/],
  ['Private key', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['RevenueCat secret key', /\bsk_[0-9a-zA-Z]{24,}\b/],
];

export function serverOnlyEnvNames(envExamplePath = join(ROOT, '.env.example')) {
  return readFileSync(envExamplePath, 'utf8')
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && l.includes('='))
    .map((l) => l.slice(0, l.indexOf('=')))
    .filter((n) => !PUBLIC_PREFIXES.some((p) => n.startsWith(p)) && !NON_SECRET.has(n));
}

export const canaryFor = (name) => `plaaka-canary-${name.toLowerCase().replace(/_/g, '-')}-7f3a`;

function* walk(dir) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const e of entries) {
    const p = join(dir, e);
    const s = statSync(p);
    if (s.isDirectory()) yield* walk(p);
    else if (TEXT_EXT.test(e)) yield p;
  }
}

export function scan(dirs, canaries = []) {
  const findings = [];
  let files = 0;
  for (const dir of dirs) {
    for (const file of walk(dir)) {
      files++;
      const text = readFileSync(file, 'latin1');
      for (const [label, re] of SECRET_PATTERNS) if (re.test(text)) findings.push(`${label} in ${relative(ROOT, file)}`);
      for (const c of canaries) if (text.includes(c)) findings.push(`Server env canary "${c}" in ${relative(ROOT, file)}`);
    }
  }
  return { files, findings };
}

function selfTest() {
  const dir = mkdtempSync(join(tmpdir(), 'plaaka-scan-'));
  const fakeKey = ['sk', 'live', 'abcdefghijklmnopqrstuvwx'].join('_');
  writeFileSync(join(dir, 'leak.js'), `const k="${fakeKey}";const d="${canaryFor('DATABASE_URL')}";`);
  writeFileSync(join(dir, 'clean.js'), 'console.log("hello")');
  const { findings } = scan([dir], [canaryFor('DATABASE_URL')]);
  rmSync(dir, { recursive: true });
  if (findings.length !== 2) {
    console.error('self-test FAILED, findings:', findings);
    process.exit(1);
  }
  console.log('self-test passed: scanner detects secret patterns and env canaries');
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  if (process.argv.includes('--self-test')) selfTest();
  else if (process.argv.includes('--print-canary-env')) {
    for (const n of serverOnlyEnvNames()) console.log(`${n}=${canaryFor(n)}`);
  } else {
    const dirs = DEFAULT_DIRS.map((d) => join(ROOT, d));
    const canaries = serverOnlyEnvNames().map(canaryFor);
    const { files, findings } = scan(dirs, canaries);
    if (files === 0) {
      console.error('No client bundle files found. Build web and export mobile first.');
      process.exit(1);
    }
    if (findings.length) {
      console.error(`✗ ${findings.length} secret(s) found in client bundles:\n  ${findings.join('\n  ')}`);
      process.exit(1);
    }
    console.log(`✓ Scanned ${files} client bundle files: no secrets, no server env canaries.`);
  }
}
