// Memory per in-flight upload (final review, Important 3): lib-storage holds
// queueSize + 1 parts; 5 MiB (the S3 minimum) x 2 keeps a deadline burst bounded.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { UPLOAD_PART_SIZE, UPLOAD_QUEUE_SIZE } from '../src/infrastructure/storage/s3ObjectStore.js';

test('multipart uploads use 5 MiB parts with one in flight', () => {
  assert.equal(UPLOAD_PART_SIZE, 5 * 1024 * 1024);
  assert.equal(UPLOAD_QUEUE_SIZE, 1);
});
