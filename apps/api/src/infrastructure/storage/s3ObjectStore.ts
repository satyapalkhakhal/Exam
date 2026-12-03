// infrastructure/storage/s3ObjectStore.ts
// ObjectStore over the S3 protocol, pointed at the self-hosted RustFS (no
// request reaches AWS). put streams with a multipart Upload so a 100 MB zip is
// never held in memory; if the body stream errors (client aborted, size limit
// hit) the multipart upload is aborted so no partial object is left behind.

import { Transform, type Readable } from 'node:stream';
import { DeleteObjectCommand, GetObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { Upload } from '@aws-sdk/lib-storage';
import { notFound } from '../../shared/errors.js';
import type { ObjectStore } from './objectStore.js';
import type { StorageConfig } from './storageConfig.js';

/** lib-storage buffers queueSize + 1 parts per upload: 5 MiB (the S3 minimum) x 2 ≈ 10 MiB each. */
export const UPLOAD_PART_SIZE = 5 * 1024 * 1024;
export const UPLOAD_QUEUE_SIZE = 1;

export function createS3ObjectStore(cfg: StorageConfig): ObjectStore {
  const client = new S3Client({
    endpoint: cfg.endpoint,
    region: cfg.region,
    forcePathStyle: cfg.forcePathStyle,
    credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
  });
  const Bucket = cfg.bucket;

  return {
    async put(key, body, contentType) {
      // Count bytes through a Transform rather than a 'data' listener on body,
      // which would switch it to flowing mode before Upload starts reading.
      let size = 0;
      let streamError: unknown = null;
      const counted = new Transform({
        transform(chunk: Buffer, _enc, cb) {
          size += chunk.length;
          cb(null, chunk);
        },
      });
      const upload = new Upload({
        client,
        params: { Bucket, Key: key, Body: counted, ContentType: contentType },
        partSize: UPLOAD_PART_SIZE,
        queueSize: UPLOAD_QUEUE_SIZE,
        leavePartsOnError: false,
      });
      const onError = (err: unknown) => {
        streamError ??= err;
        counted.destroy(err as Error);
        void upload.abort().catch(() => undefined);
      };
      body.once('error', onError);
      body.pipe(counted);
      try {
        await upload.done();
      } catch (err) {
        throw streamError ?? err;
      } finally {
        body.off('error', onError);
      }
      if (streamError) {
        // The stream failed after the last part was sent: do not keep the object.
        await client.send(new DeleteObjectCommand({ Bucket, Key: key })).catch(() => undefined);
        throw streamError;
      }
      return { size };
    },

    async get(key) {
      try {
        const res = await client.send(new GetObjectCommand({ Bucket, Key: key }));
        if (!res.Body) throw new Error('Object store returned no body');
        return res.Body as Readable;
      } catch (err) {
        const name = (err as { name?: string }).name;
        if (name === 'NoSuchKey' || name === 'NotFound') throw notFound('Stored file not found');
        throw err;
      }
    },

    async delete(key) {
      await client.send(new DeleteObjectCommand({ Bucket, Key: key }));
    },
  };
}
