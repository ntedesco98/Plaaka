import type { FastifyInstance } from 'fastify';
import { cardListQuery, updateCardRequest } from '@plaaka/validation';
import { HttpError } from '../../lib/errors.js';
import { uuidV7 } from '@plaaka/validation';
import type { AccountContext } from '../auth/context.js';
import { MAX_UPLOAD_BYTES } from '../images/process.js';
import type { CardService } from './service.js';

const SIDES = new Set(['front', 'back', 'front_thumb', 'back_thumb']);

export async function cardRoutes(app: FastifyInstance, ctx: AccountContext, cards: CardService): Promise<void> {
  const auth = { preHandler: ctx.requireAuth };
  const id = (raw: string) => {
    if (!uuidV7.safeParse(raw).success) throw new HttpError(404, 'not_found', 'Card not found');
    return raw;
  };

  /** Upload a new card: multipart with exactly two image parts, `front` and `back`. */
  app.post('/cards', { ...auth, config: { rateLimit: { max: 60, timeWindow: '1 hour' } } }, async (req, reply) => {
    if (!req.isMultipart()) throw new HttpError(415, 'multipart_required', 'Send the front and back photos as multipart form data');
    const files: Record<string, Buffer> = {};
    for await (const part of req.parts({ limits: { fileSize: MAX_UPLOAD_BYTES, files: 2, fields: 0, parts: 2 } })) {
      if (part.type !== 'file' || (part.fieldname !== 'front' && part.fieldname !== 'back') || files[part.fieldname]) {
        throw new HttpError(400, 'bad_upload', 'Send exactly one front and one back photo');
      }
      const buf = await part.toBuffer();
      if (part.file.truncated) throw new HttpError(413, 'image_too_large', 'Photos must be 15 MB or smaller');
      files[part.fieldname] = buf;
    }
    if (!files.front || !files.back) throw new HttpError(400, 'bad_upload', 'Every card needs a front and a back photo');
    const card = await cards.create(req.userId!, files.front, files.back);
    return reply.code(202).send(card);
  });

  app.get('/cards', auth, async (req) => cards.list(req.userId!, cardListQuery.parse(req.query)));

  app.get<{ Params: { id: string } }>('/cards/:id', auth, async (req) => cards.get(req.userId!, id(req.params.id)));

  app.patch<{ Params: { id: string } }>('/cards/:id', auth, async (req) => cards.update(req.userId!, id(req.params.id), updateCardRequest.parse(req.body)));

  app.delete<{ Params: { id: string } }>('/cards/:id', auth, async (req, reply) => {
    await cards.remove(req.userId!, id(req.params.id));
    return reply.code(204).send();
  });

  /** Owner-only image access. Images are never public URLs. */
  app.get<{ Params: { id: string; side: string } }>('/cards/:id/images/:side', { ...auth, config: { rateLimit: { max: 1200, timeWindow: '1 minute' } } }, async (req, reply) => {
    if (!SIDES.has(req.params.side)) throw new HttpError(404, 'not_found', 'Image not found');
    const buf = await cards.image(req.userId!, id(req.params.id), req.params.side as 'front');
    return reply.header('content-type', 'image/jpeg').header('cache-control', 'private, max-age=300').send(buf);
  });
}
