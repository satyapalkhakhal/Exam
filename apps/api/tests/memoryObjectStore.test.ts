// memoryObjectStore: the test double for the S3 store. It must behave like the
// real one where tests rely on it: it consumes the body stream and rejects (and
// stores nothing) when that stream errors.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { createMemoryObjectStore } from '../src/infrastructure/storage/memoryObjectStore.js';

async function readAll(r: Readable): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of r) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks);
}

test('memory store: put then get returns the same bytes and size', async () => {
  const store = createMemoryObjectStore();
  const res = await store.put('resumes/a/1.pdf', Readable.from([Buffer.from('%PDF-'), Buffer.from('hello')]), 'application/pdf');
  assert.equal(res.size, 10);
  assert.deepEqual(store.keys(), ['resumes/a/1.pdf']);
  assert.equal((await readAll(await store.get('resumes/a/1.pdf'))).toString(), '%PDF-hello');
});

test('memory store: delete then get rejects', async () => {
  const store = createMemoryObjectStore();
  await store.put('k', Readable.from([Buffer.from('x')]), 'text/plain');
  await store.delete('k');
  await assert.rejects(() => store.get('k'));
  assert.deepEqual(store.keys(), []);
});

test('memory store: a body stream that errors rejects put and stores nothing', async () => {
  const store = createMemoryObjectStore();
  const body = new Readable({ read() {} });
  body.push(Buffer.from('part'));
  setImmediate(() => body.destroy(new Error('client went away')));
  await assert.rejects(() => store.put('k', body, 'application/zip'), /client went away/);
  assert.deepEqual(store.keys(), []);
});
