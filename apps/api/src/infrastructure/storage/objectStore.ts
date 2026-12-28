// infrastructure/storage/objectStore.ts
// The one interface the resume and project modules use. Keys are always built
// here from ids and a fresh uuid: a client-sent filename never touches a key.

import crypto from 'node:crypto';
import type { Readable } from 'node:stream';

export interface ObjectStore {
  /** Consumes `body` fully. Rejects (and leaves no object) if the stream errors. */
  put(key: string, body: Readable, contentType: string): Promise<{ size: number }>;
  /** Rejects with a 404 AppError when the object does not exist. */
  get(key: string): Promise<Readable>;
  /** Idempotent: deleting a missing object succeeds. */
  delete(key: string): Promise<void>;
}

export type ObjectKind = 'resumes' | 'projects' | 'proctoring';

export function newObjectKey(kind: ObjectKind, ownerId: string, ext: string): string {
  return `${kind}/${ownerId}/${crypto.randomUUID()}.${ext}`;
}
