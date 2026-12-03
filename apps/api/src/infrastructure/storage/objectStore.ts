// infrastructure/storage/objectStore.ts
// MinIO (S3-compatible) object storage for student uploads. Off when
// MINIO_ENDPOINT is unset: isEnabled() is false and the callers answer with
// STORAGE_NOT_CONFIGURED instead of failing at boot. The bucket is created on
// first use if it does not exist yet.

import type { Readable } from 'node:stream';
import { Client } from 'minio';
import { env } from '../config/env.js';

export interface StoredObject {
  stream: Readable;
  size: number;
  contentType: string;
}

export interface ObjectStore {
  isEnabled(): boolean;
  /** Writes (or overwrites) the object at key. */
  put(key: string, body: Buffer, contentType: string): Promise<void>;
  get(key: string): Promise<StoredObject>;
}

let client: Client | null = null;
let bucketReady: Promise<void> | null = null;

function endpoint(): string {
  return env.MINIO_ENDPOINT?.trim() ?? '';
}

function getClient(): Client {
  if (!client) {
    client = new Client({
      endPoint: endpoint(),
      port: env.MINIO_PORT,
      useSSL: env.MINIO_USE_SSL,
      accessKey: env.MINIO_ACCESS_KEY,
      secretKey: env.MINIO_SECRET_KEY,
    });
  }
  return client;
}

function ensureBucket(): Promise<void> {
  if (!bucketReady) {
    const c = getClient();
    bucketReady = c
      .bucketExists(env.MINIO_BUCKET)
      .then(async (exists) => {
        if (!exists) await c.makeBucket(env.MINIO_BUCKET);
      })
      .catch((err: unknown) => {
        bucketReady = null; // retry on the next call
        throw err;
      });
  }
  return bucketReady;
}

export const objectStore: ObjectStore = {
  isEnabled: () => endpoint() !== '',

  async put(key, body, contentType) {
    await ensureBucket();
    await getClient().putObject(env.MINIO_BUCKET, key, body, body.length, { 'Content-Type': contentType });
  },

  async get(key) {
    const c = getClient();
    const stat = await c.statObject(env.MINIO_BUCKET, key);
    const stream = await c.getObject(env.MINIO_BUCKET, key);
    return { stream, size: stat.size, contentType: String(stat.metaData?.['content-type'] ?? 'application/octet-stream') };
  },
};
