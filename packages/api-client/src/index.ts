import type { ApiErrorBody, HealthResponse } from '@plaaka/types';
import { apiErrorBody, healthResponse, type z } from '@plaaka/validation';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface ApiClientOptions {
  baseUrl: string;
  /** Allow http:// only for local development against localhost. */
  allowInsecureLocalhost?: boolean;
  fetch?: typeof fetch;
  /** Returns the current access token, if signed in. */
  getAccessToken?: () => string | undefined | Promise<string | undefined>;
  /** Extra headers, e.g. platform attestation tokens (Phase 6). */
  headers?: () => Record<string, string> | Promise<Record<string, string>>;
}

/**
 * Thin typed client. It holds no secrets and no business logic — every
 * decision (matching, merging, geofence, pricing) lives on the server.
 */
export function createApiClient(opts: ApiClientOptions) {
  const url = new URL(opts.baseUrl);
  const isLocal = ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(opts.allowInsecureLocalhost && isLocal)) {
    throw new Error('Plaaka API must be reached over HTTPS');
  }
  const doFetch = opts.fetch ?? fetch;

  async function request<S extends z.ZodType>(method: string, path: string, schema: S, body?: unknown): Promise<z.infer<S>> {
    const headers: Record<string, string> = { accept: 'application/json', ...(await opts.headers?.()) };
    const token = await opts.getAccessToken?.();
    if (token) headers.authorization = `Bearer ${token}`;
    if (body !== undefined) headers['content-type'] = 'application/json';
    const res = await doFetch(new URL(path, url), {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      credentials: 'include',
    });
    const json: unknown = await res.json().catch(() => undefined);
    if (!res.ok) {
      const parsed = apiErrorBody.safeParse(json);
      const err: ApiErrorBody['error'] = parsed.success ? parsed.data.error : { code: 'unknown', message: 'Request failed' };
      throw new ApiError(res.status, err.code, err.message);
    }
    return schema.parse(json);
  }

  return {
    health: (): Promise<HealthResponse> => request('GET', '/health', healthResponse),
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
