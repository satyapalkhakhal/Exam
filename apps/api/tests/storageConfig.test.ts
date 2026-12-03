// storageConfig: the exam's object-store settings come from STORAGE_* env vars.
// Unset endpoint = storage not configured (the app still boots); a half-set
// configuration refuses to start (design §5).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveStorageConfig } from '../src/infrastructure/storage/storageConfig.js';
import { newObjectKey } from '../src/infrastructure/storage/objectStore.js';

const full = {
  STORAGE_ENDPOINT: 'http://rustfs:9000/',
  STORAGE_BUCKET: 'exam-private',
  STORAGE_ACCESS_KEY_ID: 'ak',
  STORAGE_SECRET_ACCESS_KEY: 'sk',
};

test('storage: unset endpoint means not configured (null)', () => {
  assert.equal(resolveStorageConfig({}), null);
  assert.equal(resolveStorageConfig({ STORAGE_ENDPOINT: '   ' }), null);
});

test('storage: endpoint without bucket refuses to start and names the variable', () => {
  assert.throws(() => resolveStorageConfig({ ...full, STORAGE_BUCKET: undefined }), /STORAGE_BUCKET/);
  assert.throws(
    () => resolveStorageConfig({ STORAGE_ENDPOINT: 'http://x' }),
    /STORAGE_BUCKET.*STORAGE_ACCESS_KEY_ID.*STORAGE_SECRET_ACCESS_KEY/,
  );
});

test('storage: defaults (region us-east-1, path style on) and trailing slash stripped', () => {
  const cfg = resolveStorageConfig(full);
  assert.ok(cfg);
  assert.equal(cfg.endpoint, 'http://rustfs:9000');
  assert.equal(cfg.region, 'us-east-1');
  assert.equal(cfg.forcePathStyle, true);
  assert.equal(cfg.bucket, 'exam-private');
  assert.equal(resolveStorageConfig({ ...full, STORAGE_FORCE_PATH_STYLE: 'false' })?.forcePathStyle, false);
  assert.equal(resolveStorageConfig({ ...full, STORAGE_REGION: 'ap-south-1' })?.region, 'ap-south-1');
});

test('objectKey: a fresh uuid under kind/owner, never a client name', () => {
  assert.match(newObjectKey('resumes', 'acc1', 'pdf'), /^resumes\/acc1\/[0-9a-f-]{36}\.pdf$/);
  assert.match(newObjectKey('projects', 'c1', 'zip'), /^projects\/c1\/[0-9a-f-]{36}\.zip$/);
  assert.notEqual(newObjectKey('resumes', 'a', 'pdf'), newObjectKey('resumes', 'a', 'pdf'));
});
