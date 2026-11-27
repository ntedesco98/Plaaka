'use client';

import { createApiClient } from '@plaaka/api-client';
import { publicConfig } from '@/config';

/** Browser API client. The session lives in HttpOnly cookies the page can't read. */
export const api = createApiClient({
  baseUrl: publicConfig.apiUrl,
  allowInsecureLocalhost: true,
  auth: { mode: 'cookie' },
});
