import type { ApiErrorBody, HealthResponse } from '@plaaka/types';
import {
  acceptedResponse,
  apiErrorBody,
  availabilityResponse,
  cardListResponse,
  showDetail,
  registrationResponse,
  checkoutOptionsResponse,
  passCheckoutIntent,
  passCheckoutResult,
  webHandoffResponse,
  attestChallengeResponse,
  showSearchResponse,
  listingOwnersResponse,
  publicKeyResponse,
  conversationResponse,
  conversationListResponse,
  messagesResponse,
  chatMessage,
  type ShowSearchQuery,
  type SendMessageRequest,
  type ReportRequest,
  type WebHandoffRequest,
  checkinResponse,
  presenceResponse,
  type RegistrationRequest,
  type LocationFix,
  showsWeekResponse,
  type ShowsQuery,
  cardResponse,
  healthResponse,
  meResponse,
  sessionResponse,
  type LoginRequest,
  type MeResponse,
  type SessionResponse,
  type SignupRequest,
  type UpdateMeRequest,
  type CardListQuery,
  type CardResponse,
  type UpdateCardRequest,
  z,
} from '@plaaka/validation';

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** Field-level messages keyed by field path, for invalid_input errors. */
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface TokenStore {
  get(): Promise<{ accessToken: string; refreshToken: string } | null>;
  set(tokens: { accessToken: string; refreshToken: string } | null): Promise<void>;
}

export interface ApiClientOptions {
  baseUrl: string;
  /** Allow http:// only for local development against localhost. */
  allowInsecureLocalhost?: boolean;
  fetch?: typeof fetch;
  /**
   * 'cookie' (web): the API keeps the session in HttpOnly cookies the page can't read.
   * 'bearer' (mobile): tokens are kept in the platform keychain through `tokenStore`.
   */
  auth: { mode: 'cookie' } | { mode: 'bearer'; tokenStore: TokenStore };
  /**
   * Extra headers per request, e.g. the device id and App Attest / Play Integrity tokens, which sign
   * this exact request (method, path with query, and the JSON body as sent).
   */
  headers?: (req: { method: string; path: string; body: string | undefined }) => Record<string, string> | Promise<Record<string, string>>;
  /** Called when the session can't be refreshed, so the app can show the sign-in screen. */
  onSessionExpired?: () => void;
}

const errorWithFields = apiErrorBody.extend({
  error: apiErrorBody.shape.error.extend({ fields: z.record(z.string(), z.string()).optional() }),
});

/**
 * Thin typed client. It holds no secrets and no business logic: every
 * decision (matching, merging, geofence, pricing) lives on the server.
 */
const UNREACHABLE = 'We can’t reach Plaaka right now. Please try again in a few minutes.';

export function createApiClient(opts: ApiClientOptions) {
  // A relative base ('/api') means "this site, through its same-origin proxy" (web). It resolves
  // against the page in the browser; during server rendering nothing is fetched, so any https
  // origin will do.
  const pageOrigin = typeof location !== 'undefined' && location.origin && location.origin !== 'null' ? location.origin : 'https://localhost';
  const url = new URL(opts.baseUrl, pageOrigin);
  const prefix = url.pathname.replace(/\/+$/, '');
  /** Paths are absolute ('/auth/signup'), so keep the base's own path ('/api') in front. */
  const at = (path: string) => new URL(prefix + path, url);
  const isLocal = ['localhost', '127.0.0.1', '10.0.2.2'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(opts.allowInsecureLocalhost && isLocal)) {
    throw new Error('Plaaka API must be reached over HTTPS');
  }
  const doFetch = opts.fetch ?? ((...a: Parameters<typeof fetch>) => fetch(...a));
  const client = opts.auth.mode === 'cookie' ? 'web' : 'mobile';
  let refreshing: Promise<boolean> | null = null;

  async function raw(method: string, path: string, body?: unknown, withAuth = true): Promise<Response> {
    const isForm = typeof FormData !== 'undefined' && body instanceof FormData;
    const json = body === undefined || isForm ? undefined : JSON.stringify(body);
    const target = at(path);
    const headers: Record<string, string> = { accept: 'application/json', ...(await opts.headers?.({ method, path: target.pathname + target.search, body: json })) };
    if (withAuth && opts.auth.mode === 'bearer') {
      const t = await opts.auth.tokenStore.get();
      if (t) headers.authorization = `Bearer ${t.accessToken}`;
    }
    // For multipart, the runtime sets the content-type with its boundary.
    if (json !== undefined) headers['content-type'] = 'application/json';
    return doFetch(target, {
      method,
      headers,
      body: isForm ? (body as FormData) : json,
      credentials: opts.auth.mode === 'cookie' ? 'include' : 'omit',
    });
  }

  async function refresh(): Promise<boolean> {
    refreshing ??= (async () => {
      try {
        let body: unknown = {};
        if (opts.auth.mode === 'bearer') {
          const t = await opts.auth.tokenStore.get();
          if (!t) return false;
          body = { refreshToken: t.refreshToken };
        }
        const res = await raw('POST', '/auth/refresh', body, false);
        if (!res.ok) {
          if (opts.auth.mode === 'bearer') await opts.auth.tokenStore.set(null);
          return false;
        }
        await storeSession(sessionResponse.parse(await res.json()));
        return true;
      } finally {
        refreshing = null;
      }
    })();
    return refreshing;
  }

  async function storeSession(s: SessionResponse) {
    if (opts.auth.mode === 'bearer' && s.accessToken && s.refreshToken) {
      await opts.auth.tokenStore.set({ accessToken: s.accessToken, refreshToken: s.refreshToken });
    }
  }

  async function request<S extends z.ZodType>(
    method: string,
    path: string,
    schema: S | null,
    body?: unknown,
    { auth = true, retry = true } = {},
  ): Promise<z.infer<S>> {
    const diagnose = (why: string, r?: Response) =>
      console.error(`[plaaka] ${method} ${at(path).pathname}: ${why}${r ? ` (HTTP ${r.status}, ${r.headers.get('content-type') ?? 'no content-type'})` : ''}. Open /status on the website to check the API connection.`);
    let res: Response;
    try {
      res = await raw(method, path, body, auth);
      if (res.status === 401 && auth && retry) {
        if (await refresh()) res = await raw(method, path, body, auth);
        else opts.onSessionExpired?.();
      }
    } catch (e) {
      // DNS, TLS, refused connection, offline: the server never answered.
      diagnose(`no response (${(e as Error)?.message ?? e})`);
      throw new ApiError(0, 'unreachable', UNREACHABLE);
    }
    if (res.status === 204) return undefined as z.infer<S>;
    const isJson = (res.headers.get('content-type') ?? '').includes('json');
    const json: unknown = isJson ? await res.json().catch(() => undefined) : undefined;
    // Anything that isn't the Plaaka API's JSON (an HTML page, a proxy error) means the site isn't
    // connected to the API: misconfigured API_ORIGIN, or the API is down or still starting.
    if (!isJson || json === undefined) {
      diagnose('the response is not from the Plaaka API', res);
      throw new ApiError(res.status || 502, 'unreachable', UNREACHABLE);
    }
    if (!res.ok) {
      const parsed = errorWithFields.safeParse(json);
      const err: ApiErrorBody['error'] & { fields?: Record<string, string> } = parsed.success
        ? parsed.data.error
        : res.status >= 500 || res.status === 404
          ? { code: 'unreachable', message: UNREACHABLE }
          : { code: 'network', message: 'Something went wrong. Please try again.' };
      throw new ApiError(res.status, err.code, err.message, err.fields ?? {});
    }
    if (!schema) return json as z.infer<S>;
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      diagnose('unexpected response shape (website and API versions may differ)', res);
      throw new ApiError(502, 'bad_response', 'Something went wrong on our side. Please try again in a few minutes.');
    }
    return parsed.data;
  }

  const noAuth = { auth: false, retry: false };

  return {
    health: (): Promise<HealthResponse> => request('GET', '/health', healthResponse, undefined, noAuth),

    signup: (b: SignupRequest) => request('POST', '/auth/signup', acceptedResponse, b, noAuth),
    usernameAvailable: (name: string) =>
      request('GET', `/auth/username-available/${encodeURIComponent(name)}`, availabilityResponse, undefined, noAuth),
    verifyEmail: (token: string) => request('POST', '/auth/verify-email', acceptedResponse, { token }, noAuth),
    resendVerification: (email: string) => request('POST', '/auth/resend-verification', acceptedResponse, { email }, noAuth),
    requestPasswordReset: (email: string) => request('POST', '/auth/password-reset/request', acceptedResponse, { email }, noAuth),
    confirmPasswordReset: (token: string, password: string) =>
      request('POST', '/auth/password-reset/confirm', acceptedResponse, { token, password }, noAuth),

    async login(b: Omit<LoginRequest, 'client'>): Promise<MeResponse> {
      const s = await request('POST', '/auth/login', sessionResponse, { ...b, client }, noAuth);
      await storeSession(s);
      return s.user;
    },
    async logout(): Promise<void> {
      try {
        await request('POST', '/auth/logout', null, undefined, { retry: false });
      } finally {
        if (opts.auth.mode === 'bearer') await opts.auth.tokenStore.set(null);
      }
    },

    me: (): Promise<MeResponse> => request('GET', '/me', meResponse),
    updateMe: (b: UpdateMeRequest): Promise<MeResponse> => request('PATCH', '/me', meResponse, b),
    async changePassword(currentPassword: string, newPassword: string): Promise<void> {
      await request('POST', '/me/password', null, { currentPassword, newPassword });
      if (opts.auth.mode === 'bearer') await opts.auth.tokenStore.set(null);
    },
    listShows: (q: Partial<ShowsQuery> = {}) => {
      const params = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]));
      // Sends the session if there is one, so the saved location is used; works signed out too.
      return request('GET', `/shows${params.size ? `?${params}` : ''}`, showsWeekResponse, undefined, { retry: false });
    },
    getShow: (id: string) => request('GET', `/shows/${encodeURIComponent(id)}`, showDetail, undefined, { retry: false }),
    requestShowCorrection: (id: string, b: { kind: 'correction' | 'removal'; message: string; email?: string }) =>
      request('POST', `/shows/${encodeURIComponent(id)}/corrections`, acceptedResponse, b, { auth: false, retry: false }),

    getRegistration: (showId: string) => request('GET', `/shows/${encodeURIComponent(showId)}/registration`, registrationResponse),
    register: (showId: string, b: RegistrationRequest = {}) => request('POST', `/shows/${encodeURIComponent(showId)}/registration`, registrationResponse, b),
    updateRegistration: (showId: string, b: RegistrationRequest) => request('PATCH', `/shows/${encodeURIComponent(showId)}/registration`, registrationResponse, b),
    unregister: async (showId: string) => {
      await request('DELETE', `/shows/${encodeURIComponent(showId)}/registration`, null);
    },
    startPrepay: (showId: string) =>
      request(
        'POST',
        `/shows/${encodeURIComponent(showId)}/registration/prepay`,
        z.object({ setupIntentId: z.string(), clientSecret: z.string(), consentVersion: z.string(), price: z.object({ amountMinor: z.number(), currency: z.enum(['USD', 'CAD']) }) }),
      ),
    confirmPrepay: (showId: string, setupIntentId: string, consentVersion: string) =>
      request('POST', `/shows/${encodeURIComponent(showId)}/registration/prepay/confirm`, registrationResponse, { setupIntentId, consentVersion }),
    /** App attestation (iOS): a single-use challenge, then the Apple-signed key attestation. */
    attestChallenge: () => request('POST', '/attest/challenge', attestChallengeResponse, {}, { retry: false }),
    registerIosKey: (b: { keyId: string; attestation: string; challenge: string }) => request('POST', '/attest/ios', z.object({ ok: z.literal(true) }), b, { retry: false }),
    /** App only: a one-time link that opens plaaka.com checkout already signed in. */
    webHandoff: (b: WebHandoffRequest) => request('POST', '/auth/web-handoff', webHandoffResponse, b, { retry: false }),
    /** Web only: swap the one-time code for a web session (cookies). */
    exchangeWebHandoff: (code: string) => request('POST', '/auth/web-handoff/exchange', sessionResponse.extend({ next: z.string() }), { code }, { auth: false, retry: false }),
    checkoutOptions: (showIds: string[] = []) => request('GET', `/passes/checkout${showIds.length ? `?shows=${showIds.map(encodeURIComponent).join(',')}` : ''}`, checkoutOptionsResponse),
    startCheckout: (showIds: string[]) => request('POST', '/passes/checkout', passCheckoutIntent, { showIds }),
    confirmCheckout: (b: { showIds: string[]; setupIntentId: string; consentVersion: string }) => request('POST', '/passes/checkout/confirm', passCheckoutResult, b),
    checkIn: (showId: string, fix: LocationFix) => request('POST', `/shows/${encodeURIComponent(showId)}/checkins`, checkinResponse, fix),
    presence: (showId: string, fix: LocationFix) => request('POST', `/shows/${encodeURIComponent(showId)}/presence`, presenceResponse, fix),
    redeemStorePurchase: (b: { platform: 'ios' | 'android'; entryToken: string; transactionId: string; receipt?: string }) =>
      request('POST', '/passes/store', z.object({ status: z.enum(['paid', 'already_paid']) }), b),

    // ---- In-show search and messaging (Phase 5; mobile) ----
    searchShow: (showId: string, q: Partial<ShowSearchQuery> = {}) => {
      const params = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '' && v !== false).map(([k, v]) => [k, String(v)]));
      return request('GET', `/shows/${encodeURIComponent(showId)}/search${params.size ? `?${params}` : ''}`, showSearchResponse, undefined, { retry: false });
    },
    listingOwners: (showId: string, key: string) => request('GET', `/shows/${encodeURIComponent(showId)}/listings/${encodeURIComponent(key)}`, listingOwnersResponse),
    setChatKey: (publicKey: string) => request('PUT', '/me/chat-key', publicKeyResponse, { publicKey }),
    startConversation: (showId: string, userId: string) => request('POST', `/shows/${encodeURIComponent(showId)}/conversations`, conversationResponse, { userId }),
    listConversations: (showId: string) => request('GET', `/shows/${encodeURIComponent(showId)}/conversations`, conversationListResponse),
    getConversation: (id: string) => request('GET', `/conversations/${encodeURIComponent(id)}`, conversationResponse),
    listMessages: (id: string, after?: string) => request('GET', `/conversations/${encodeURIComponent(id)}/messages${after ? `?after=${encodeURIComponent(after)}` : ''}`, messagesResponse, undefined, { retry: false }),
    sendMessage: (id: string, b: SendMessageRequest) => request('POST', `/conversations/${encodeURIComponent(id)}/messages`, chatMessage, b, { retry: false }),
    block: async (userId: string) => {
      await request('POST', '/blocks', null, { userId });
    },
    unblock: async (userId: string) => {
      await request('DELETE', `/blocks/${encodeURIComponent(userId)}`, null);
    },
    report: (b: ReportRequest) => request('POST', '/reports', z.object({ reportId: z.string() }), b),

    /** Upload a card's front and back photos. `form` must contain `front` and `back` file parts. */
    uploadCard: (form: FormData): Promise<CardResponse> => request('POST', '/cards', cardResponse, form),
    listCards: (q: Partial<CardListQuery> = {}) => {
      const params = new URLSearchParams(Object.entries(q).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => [k, String(v)]));
      return request('GET', `/cards${params.size ? `?${params}` : ''}`, cardListResponse);
    },
    getCard: (id: string): Promise<CardResponse> => request('GET', `/cards/${encodeURIComponent(id)}`, cardResponse),
    updateCard: (id: string, b: UpdateCardRequest): Promise<CardResponse> => request('PATCH', `/cards/${encodeURIComponent(id)}`, cardResponse, b),
    deleteCard: async (id: string): Promise<void> => {
      await request('DELETE', `/cards/${encodeURIComponent(id)}`, null);
    },
    /** Absolute URL for a card image path returned by the API (e.g. card.images.frontThumb). */
    imageUrl: (path: string) => at(path).toString(),
    /** Mobile only: headers needed to load protected images (web uses the session cookie). */
    async imageHeaders(): Promise<Record<string, string>> {
      if (opts.auth.mode !== 'bearer') return {};
      const t = await opts.auth.tokenStore.get();
      return t ? { authorization: `Bearer ${t.accessToken}` } : {};
    },

    async deleteAccount(password: string): Promise<void> {
      await request('DELETE', '/me', null, { password });
      if (opts.auth.mode === 'bearer') await opts.auth.tokenStore.set(null);
    },
  };
}

export type ApiClient = ReturnType<typeof createApiClient>;
