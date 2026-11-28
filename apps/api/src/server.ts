import { Redis } from 'ioredis';
import { buildApp } from './app.js';
import { loadBusinessConfig, loadEnv } from './config.js';
import { createDb } from './db/index.js';
import { ConsoleMailer, SmtpMailer } from './modules/mail/mailer.js';
import { FsObjectStorage, MemoryObjectStorage, S3ObjectStorage } from './modules/storage/object-storage.js';

const env = loadEnv();
const app = await buildApp({
  env,
  business: loadBusinessConfig(env.BUSINESS_CONFIG_PATH),
  ...(env.DATABASE_URL ? { db: createDb(env.DATABASE_URL) } : {}),
  ...(env.REDIS_URL ? { redis: new Redis(env.REDIS_URL, { maxRetriesPerRequest: 1 }) } : {}),
  mailer: env.SMTP_URL ? new SmtpMailer(env.SMTP_URL, env.MAIL_FROM) : new ConsoleMailer(),
  storage:
    env.STORAGE_DRIVER === 's3'
      ? new S3ObjectStorage(env.S3_BUCKET, { endpoint: env.S3_ENDPOINT, region: env.S3_REGION, accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY })
      : env.STORAGE_DRIVER === 'fs'
        ? new FsObjectStorage(env.STORAGE_FS_ROOT)
        : new MemoryObjectStorage(),
});
await app.listen({ host: env.HOST, port: env.PORT });
