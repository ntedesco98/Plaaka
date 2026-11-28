import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import type { Redis } from 'ioredis';
import { PoliteFetcher, type FetchLike } from './fetcher.js';
import { CsvSource, IcsFeedSource, JsonLdEventSource } from './sources.js';
import type { ShowSource } from './types.js';
import type { ShowImporter, ImportStats } from './importer.js';

/**
 * Which sources to import (config/show-sources*.json). Only sources whose robots.txt and terms
 * allow automated use, or that gave written permission, may be listed (ADR 0006).
 */
const sourcesFile = z.object({
  ics: z.array(z.object({ url: z.string().url(), name: z.string().optional(), priority: z.number().optional(), permission: z.string() })).default([]),
  jsonld: z.array(z.object({ url: z.string().url(), name: z.string().optional(), priority: z.number().optional(), permission: z.string() })).default([]),
  csv: z.array(z.object({ path: z.string(), name: z.string().optional(), priority: z.number().optional() })).default([]),
});

export async function loadSources(file: string, fetchImpl?: FetchLike): Promise<ShowSource[]> {
  const cfg = sourcesFile.parse(JSON.parse(await readFile(file, 'utf8')));
  const fetcher = new PoliteFetcher(fetchImpl);
  const base = dirname(resolve(file));
  return [
    ...cfg.csv.map((c) => new CsvSource(resolve(base, c.path), c.name, c.priority)),
    ...cfg.jsonld.map((c) => new JsonLdEventSource(c.url, fetcher, c.priority, c.name)),
    ...cfg.ics.map((c) => new IcsFeedSource(c.url, fetcher, c.priority, c.name)),
  ];
}

/**
 * Runs the import at most once per `everyHours` across all API instances (Redis lock), so it can
 * be started from every instance or from a single worker without double runs (build prompt §6: at least daily).
 */
export function scheduleImports(opts: { importer: ShowImporter; sources: () => Promise<ShowSource[]>; redis?: Redis; everyHours: number; log: { info: (o: unknown, m: string) => void; error: (o: unknown, m: string) => void } }) {
  const lockKey = 'plaaka:show-import:lock';
  const tick = async () => {
    if (opts.redis) {
      const got = await opts.redis.set(lockKey, String(Date.now()), 'PX', opts.everyHours * 3_600_000, 'NX');
      if (!got) return;
    }
    try {
      const stats: ImportStats = await opts.importer.run(await opts.sources());
      opts.log.info({ stats }, 'show import finished');
    } catch (err) {
      opts.log.error({ err }, 'show import failed');
    }
  };
  void tick();
  const timer = setInterval(tick, 3_600_000);
  timer.unref();
  return () => clearInterval(timer);
}
