// infrastructure/storage/index.ts
// The process-wide object store, built once from env. null when STORAGE_* is
// not configured; requireStore() turns that into a 503 for the routes.
// Tests swap in the memory store with setObjectStoreForTests().

import { env } from '../config/env.js';
import { AppError } from '../../shared/errors.js';
import type { ObjectStore } from './objectStore.js';
import { createS3ObjectStore } from './s3ObjectStore.js';
import { resolveStorageConfig } from './storageConfig.js';

export type { ObjectStore } from './objectStore.js';
export { newObjectKey } from './objectStore.js';

const cfg = resolveStorageConfig({
  STORAGE_ENDPOINT: env.STORAGE_ENDPOINT,
  STORAGE_REGION: env.STORAGE_REGION,
  STORAGE_BUCKET: env.STORAGE_BUCKET,
  STORAGE_ACCESS_KEY_ID: env.STORAGE_ACCESS_KEY_ID,
  STORAGE_SECRET_ACCESS_KEY: env.STORAGE_SECRET_ACCESS_KEY,
  STORAGE_FORCE_PATH_STYLE: env.STORAGE_FORCE_PATH_STYLE,
});
let store: ObjectStore | null = cfg ? createS3ObjectStore(cfg) : null;

export function getObjectStore(): ObjectStore | null {
  return store;
}

export function requireStore(): ObjectStore {
  if (!store) throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'File uploads are not available yet.');
  return store;
}

export function setObjectStoreForTests(next: ObjectStore | null): void {
  store = next;
}
