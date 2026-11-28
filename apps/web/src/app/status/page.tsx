import type { Metadata } from 'next';
import { headers } from 'next/headers';

export const metadata: Metadata = { title: 'Service status', robots: { index: false } };
export const dynamic = 'force-dynamic';

type Check = { label: string; ok: boolean; detail: string };

/** Server-side: can this website reach the Plaaka API, and will the API accept sign-ins from it? */
async function runChecks(siteOrigin: string): Promise<Check[]> {
  // Server component: these are read on the server only and never reach the browser bundle.
  // eslint-disable-next-line no-restricted-properties
  const origin = process.env.API_ORIGIN?.replace(/\/+$/, '');
  // eslint-disable-next-line no-restricted-properties
  const direct = process.env.NEXT_PUBLIC_API_URL;
  if (!origin && !direct) {
    return [{ label: 'API address', ok: false, detail: 'Not configured. Set API_ORIGIN in the website’s environment (Vercel → Settings → Environment Variables) to the API’s address, then redeploy.' }];
  }
  const api = origin ?? new URL(direct!).origin;
  const checks: Check[] = [{ label: 'API address', ok: true, detail: `${new URL(api).host}${origin ? ' (through this site’s /api proxy)' : ' (called directly)'}` }];
  try {
    const r = await fetch(`${api}/health`, { cache: 'no-store', signal: AbortSignal.timeout(8000) });
    const type = r.headers.get('content-type') ?? '';
    const body = type.includes('json') ? ((await r.json().catch(() => null)) as { status?: string; version?: string } | null) : null;
    if (r.ok && body?.status === 'ok') checks.push({ label: 'API reachable', ok: true, detail: `Healthy (version ${body.version ?? '?'})` });
    else checks.push({ label: 'API reachable', ok: false, detail: `Answered HTTP ${r.status} (${type || 'no content type'}), which is not the Plaaka API’s health response. Check that API_ORIGIN points at the API service itself, and that it has finished starting.` });
  } catch (e) {
    checks.push({ label: 'API reachable', ok: false, detail: `No answer (${(e as Error).name === 'TimeoutError' ? 'timed out after 8 s; a free-tier API may be waking up, so reload in a minute' : (e as Error).message}).` });
    return checks;
  }
  try {
    // The API only accepts sign-in requests whose Origin is listed in its CORS_ORIGINS.
    const r = await fetch(`${api}/auth/login`, { method: 'OPTIONS', headers: { origin: siteOrigin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' }, signal: AbortSignal.timeout(8000) });
    const allowed = r.headers.get('access-control-allow-origin') === siteOrigin;
    checks.push({ label: 'Sign-in allowed from this site', ok: allowed, detail: allowed ? siteOrigin : `No. Add ${siteOrigin} to CORS_ORIGINS (and set PUBLIC_WEB_ORIGIN to it) in the API’s environment, then restart the API.` });
  } catch {
    checks.push({ label: 'Sign-in allowed from this site', ok: false, detail: 'Couldn’t check.' });
  }
  return checks;
}

export default async function StatusPage() {
  const h = await headers();
  const host = h.get('x-forwarded-host') ?? h.get('host') ?? 'localhost';
  const proto = h.get('x-forwarded-proto') ?? (host.startsWith('localhost') ? 'http' : 'https');
  const checks = await runChecks(`${proto}://${host}`);
  const allOk = checks.every((c) => c.ok);
  return (
    <div className="narrow stack">
      <h1>Service status</h1>
      <p role="status">{allOk ? '✓ Everything is connected.' : '✗ The website isn’t fully connected to the Plaaka API yet.'}</p>
      <ul className="status-list">
        {checks.map((c) => (
          <li key={c.label}>
            <strong>
              {c.ok ? '✓' : '✗'} {c.label}:
            </strong>{' '}
            {c.detail}
          </li>
        ))}
      </ul>
    </div>
  );
}
