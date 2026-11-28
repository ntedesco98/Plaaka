/** Small HTTP helper for catalog adapters: timeouts, a polite User-Agent, per-host pacing, and a TTL cache. */
export type FetchLike = (url: string, init?: RequestInit) => Promise<Response>;

export const USER_AGENT = 'Plaaka/0.1 (+https://plaaka.com)';

export class PacedClient {
  private last = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private cache = new Map<string, { at: number; value: unknown }>();
  constructor(
    private readonly minIntervalMs: number,
    private readonly fetchImpl: FetchLike = (u, i) => fetch(u, i),
    private readonly cacheTtlMs = 6 * 3_600_000,
    private readonly timeoutMs = 10_000,
  ) {}

  /** GET JSON. 404 resolves to null (most catalog APIs use 404 for "no results"). */
  async getJson<T>(url: string): Promise<T | null> {
    const hit = this.cache.get(url);
    if (hit && Date.now() - hit.at < this.cacheTtlMs) return hit.value as T | null;
    const run = async () => {
      const wait = this.last + this.minIntervalMs - Date.now();
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      this.last = Date.now();
      const res = await this.fetchImpl(url, {
        headers: { 'user-agent': USER_AGENT, accept: 'application/json' },
        signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (res.status === 404 || res.status === 400) return null;
      if (!res.ok) throw new Error(`Catalog source returned ${res.status} for ${new URL(url).host}`);
      return (await res.json()) as T;
    };
    // Serialise requests per client so the source's rate limit is never exceeded.
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    const value = await p;
    this.cache.set(url, { at: Date.now(), value });
    return value;
  }
}
