import { mkdir, readFile, rm, writeFile, readdir } from 'node:fs/promises';
import { dirname, join, resolve, sep } from 'node:path';
import { DeleteObjectsCommand, GetObjectCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';

/**
 * Object storage for card images. All of a user's objects live under `users/<userId>/`
 * so account deletion can purge them with one prefix delete (build prompt §3).
 */
export interface ObjectStorage {
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  deletePrefix(prefix: string): Promise<number>;
}

export const userPrefix = (userId: string) => `users/${userId}/`;
export const cardPrefix = (userId: string, cardId: string) => `users/${userId}/cards/${cardId}/`;

function assertSafeKey(key: string) {
  if (!/^(users|shows)\/[0-9a-f-]{36}\/[a-z0-9/_.-]+$/i.test(key) || key.includes('..')) throw new Error(`Unsafe storage key: ${key}`);
}

/** Tests. */
export class MemoryObjectStorage implements ObjectStorage {
  objects = new Map<string, Buffer>();
  async put(key: string, body: Buffer): Promise<void> {
    assertSafeKey(key);
    this.objects.set(key, body);
  }
  async get(key: string): Promise<Buffer | null> {
    return this.objects.get(key) ?? null;
  }
  async deletePrefix(prefix: string): Promise<number> {
    let n = 0;
    for (const k of [...this.objects.keys()]) if (k.startsWith(prefix)) n += Number(this.objects.delete(k));
    return n;
  }
}

/** Local development without MinIO. */
export class FsObjectStorage implements ObjectStorage {
  private root: string;
  constructor(root: string) {
    this.root = resolve(root);
  }
  private path(key: string) {
    assertSafeKey(key);
    const p = resolve(this.root, key);
    if (!p.startsWith(this.root + sep)) throw new Error('Path escapes storage root');
    return p;
  }
  async put(key: string, body: Buffer): Promise<void> {
    const p = this.path(key);
    await mkdir(dirname(p), { recursive: true });
    await writeFile(p, body);
  }
  async get(key: string): Promise<Buffer | null> {
    return readFile(this.path(key)).catch(() => null);
  }
  async deletePrefix(prefix: string): Promise<number> {
    const dir = resolve(this.root, prefix);
    if (!dir.startsWith(this.root + sep)) return 0;
    const count = await countFiles(dir);
    await rm(dir, { recursive: true, force: true });
    return count;
  }
}

async function countFiles(dir: string): Promise<number> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  let n = 0;
  for (const e of entries) n += e.isDirectory() ? await countFiles(join(dir, e.name)) : 1;
  return n;
}

/** Production: S3 or any S3-compatible store, with server-side encryption at rest (build prompt §14). */
export class S3ObjectStorage implements ObjectStorage {
  private s3: S3Client;
  constructor(
    private readonly bucket: string,
    opts: { endpoint?: string; region?: string; accessKeyId?: string; secretAccessKey?: string },
  ) {
    this.s3 = new S3Client({
      region: opts.region ?? 'us-east-1',
      ...(opts.endpoint ? { endpoint: opts.endpoint, forcePathStyle: true } : {}),
      ...(opts.accessKeyId && opts.secretAccessKey ? { credentials: { accessKeyId: opts.accessKeyId, secretAccessKey: opts.secretAccessKey } } : {}),
    });
  }
  async put(key: string, body: Buffer, contentType: string): Promise<void> {
    assertSafeKey(key);
    await this.s3.send(new PutObjectCommand({ Bucket: this.bucket, Key: key, Body: body, ContentType: contentType, ServerSideEncryption: 'AES256' }));
  }
  async get(key: string): Promise<Buffer | null> {
    try {
      const res = await this.s3.send(new GetObjectCommand({ Bucket: this.bucket, Key: key }));
      return Buffer.from(await res.Body!.transformToByteArray());
    } catch (e) {
      if ((e as { name?: string }).name === 'NoSuchKey') return null;
      throw e;
    }
  }
  async deletePrefix(prefix: string): Promise<number> {
    let deleted = 0;
    let token: string | undefined;
    do {
      const page = await this.s3.send(new ListObjectsV2Command({ Bucket: this.bucket, Prefix: prefix, ContinuationToken: token }));
      const keys = (page.Contents ?? []).map((o) => ({ Key: o.Key! }));
      if (keys.length) {
        await this.s3.send(new DeleteObjectsCommand({ Bucket: this.bucket, Delete: { Objects: keys } }));
        deleted += keys.length;
      }
      token = page.IsTruncated ? page.NextContinuationToken : undefined;
    } while (token);
    return deleted;
  }
}
