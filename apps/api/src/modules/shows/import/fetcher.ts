/**
 * Polite HTTP fetching for show importers (build prompt §6: respect robots.txt and rate limits).
 * - Fetches and obeys robots.txt for our user agent (longest-match Allow/Disallow, Crawl-delay).
 * - At most one request per host at a time, spaced by max(Crawl-delay, minIntervalMs).
 * - Identifies itself with a descriptive User-Agent.
 */
export const IMPORTER_AGENT = 'PlaakaShowImporter';
export const IMPORTER_UA = `${IMPORTER_AGENT}/0.1 (+https://plaaka.com/bot)`;

export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export interface Robots {
  allowed(path: string): boolean;
  crawlDelayMs: number | null;
}

/** Minimal robots.txt parser (RFC 9309 matching: longest rule wins, Allow wins ties, * and $ wildcards). */
export function parseRobots(text: string, agent = IMPORTER_AGENT): Robots {
  type Group = { agents: string[]; rules: Array<{ allow: boolean; pattern: string }>; delay: number | null };
  const groups: Group[] = [];
  let cur: Group | null = null;
  let lastWasAgent = false;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.replace(/#.*$/, '').trim();
    const m = /^([A-Za-z-]+)\s*:\s*(.*)$/.exec(line);
    if (!m) continue;
    const key = m[1]!.toLowerCase();
    const value = m[2]!.trim();
    if (key === 'user-agent') {
      if (!cur || !lastWasAgent) {
        cur = { agents: [], rules: [], delay: null };
        groups.push(cur);
      }
      cur.agents.push(value.toLowerCase());
      lastWasAgent = true;
      continue;
    }
    lastWasAgent = false;
    if (!cur) continue;
    if (key === 'allow' || key === 'disallow') {
      if (value) cur.rules.push({ allow: key === 'allow', pattern: value });
      else if (key === 'disallow') cur.rules.push({ allow: true, pattern: '/' }); // "Disallow:" = allow all
    } else if (key === 'crawl-delay') {
      const n = Number(value);
      if (Number.isFinite(n)) cur.delay = n * 1000;
    }
  }
  const a = agent.toLowerCase();
  const group = groups.find((g) => g.agents.some((x) => x !== '*' && a.includes(x))) ?? groups.find((g) => g.agents.includes('*'));
  const toRegex = (p: string) => new RegExp(`^${p.replace(/[.+?^{}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\\\$$/, '$')}`);
  return {
    crawlDelayMs: group?.delay ?? null,
    allowed(path: string) {
      if (!group) return true;
      let best: { allow: boolean; len: number } | null = null;
      for (const r of group.rules) {
        if (!toRegex(r.pattern).test(path)) continue;
        const len = r.pattern.length;
        if (!best || len > best.len || (len === best.len && r.allow)) best = { allow: r.allow, len };
      }
      return best ? best.allow : true;
    },
  };
}

export class RobotsDisallowedError extends Error {}

export class PoliteFetcher {
  private robots = new Map<string, Promise<Robots>>();
  private nextAt = new Map<string, number>();
  constructor(
    private readonly fetchImpl: FetchLike = (u, i) => fetch(u, i),
    private readonly minIntervalMs = 2000,
  ) {}

  private async robotsFor(origin: string): Promise<Robots> {
    let p = this.robots.get(origin);
    if (!p) {
      p = (async () => {
        try {
          const res = await this.fetchImpl(`${origin}/robots.txt`, { headers: { 'user-agent': IMPORTER_UA }, signal: AbortSignal.timeout(10_000) });
          if (res.status === 404 || res.status === 410) return parseRobots(''); // no robots.txt → allowed
          // 401/403/429 or a challenge page: automated access isn't welcome, so stay out (conservative).
          if (res.status >= 400 && res.status < 500) return parseRobots('User-agent: *\nDisallow: /');
          if (!res.ok) return parseRobots('User-agent: *\nDisallow: /'); // server error → be conservative
          const type = res.headers.get('content-type') ?? '';
          // A bot challenge (HTML) instead of robots.txt means automated access isn't welcome.
          if (type.includes('text/html')) return parseRobots('User-agent: *\nDisallow: /');
          return parseRobots(await res.text());
        } catch {
          return parseRobots('User-agent: *\nDisallow: /');
        }
      })();
      this.robots.set(origin, p);
    }
    return p;
  }

  async get(url: string, accept = 'text/html,application/json,text/calendar;q=0.9,*/*;q=0.5'): Promise<Response> {
    const u = new URL(url);
    if (u.protocol !== 'https:') throw new Error(`Importers only fetch over HTTPS: ${url}`);
    const robots = await this.robotsFor(u.origin);
    if (!robots.allowed(u.pathname + u.search)) throw new RobotsDisallowedError(`robots.txt disallows ${u.pathname} on ${u.host}`);
    const interval = Math.max(this.minIntervalMs, robots.crawlDelayMs ?? 0);
    const now = Date.now();
    const at = Math.max(now, this.nextAt.get(u.host) ?? 0);
    this.nextAt.set(u.host, at + interval);
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
    return this.fetchImpl(url, { headers: { 'user-agent': IMPORTER_UA, accept }, signal: AbortSignal.timeout(20_000), redirect: 'follow' });
  }
}
