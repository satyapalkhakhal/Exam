// infrastructure/storage/memoryObjectStore.ts
// In-memory ObjectStore for tests. Mirrors the S3 store where tests depend on
// it: put consumes the stream and rejects, storing nothing, when it errors.

import { Readable } from 'node:stream';
import { notFound } from '../../shared/errors.js';
import type { ObjectStore } from './objectStore.js';

export function createMemoryObjectStore(): ObjectStore & { keys(): string[]; contentType(key: string): string | undefined } {
  const objects = new Map<string, { bytes: Buffer; contentType: string }>();
  return {
    async put(key, body, contentType) {
      const chunks: Buffer[] = [];
      for await (const c of body) chunks.push(Buffer.from(c as Buffer));
      const bytes = Buffer.concat(chunks);
      objects.set(key, { bytes, contentType });
      return { size: bytes.length };
    },
    async get(key) {
      const o = objects.get(key);
      if (!o) throw notFound('Stored file not found');
      return Readable.from([o.bytes]);
    },
    async delete(key) {
      objects.delete(key);
    },
    keys: () => [...objects.keys()],
    contentType: (key) => objects.get(key)?.contentType,
  };
}
