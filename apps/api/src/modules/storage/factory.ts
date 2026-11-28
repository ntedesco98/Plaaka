import type { Env } from '../../config.js';
import { FsObjectStorage, MemoryObjectStorage, S3ObjectStorage, type ObjectStorage } from './object-storage.js';

export function buildStorage(env: Env): ObjectStorage {
  if (env.STORAGE_DRIVER === 's3') {
    return new S3ObjectStorage(env.S3_BUCKET, { endpoint: env.S3_ENDPOINT, region: env.S3_REGION, accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY });
  }
  return env.STORAGE_DRIVER === 'fs' ? new FsObjectStorage(env.STORAGE_FS_ROOT) : new MemoryObjectStorage();
}
