import type { FastifyInstance } from 'fastify';
import type { HealthResponse } from '@plaaka/types';

export async function healthRoutes(app: FastifyInstance, version: string): Promise<void> {
  app.get('/health', { config: { rateLimit: false } }, async (): Promise<HealthResponse> => ({ status: 'ok', version }));
}
