// streamUpload: one multipart file streamed straight into a sink (the object
// store) without buffering it. Bad type, too big, a lying client and an
// aborted upload all reject and leave nothing stored (Review Focus 1, 2).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import type { Request } from 'express';
import { receiveSingleFile } from '../src/shared/middleware/streamUpload.js';
import { createMemoryObjectStore } from '../src/infrastructure/storage/memoryObjectStore.js';
import { AppError } from '../src/shared/errors.js';

const BOUNDARY = '----examtestboundary';
const PDF_OPTS = { field: 'file' as const, maxBytes: 5 * 1024 * 1024, allowedExts: ['.pdf', '.doc', '.docx'], allowedKinds: ['pdf', 'ole', 'zip'] as const };

function part(field: string, filename: string, body: Buffer): Buffer {
  return Buffer.concat([
    Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="${field}"; filename="${filename}"\r\nContent-Type: application/octet-stream\r\n\r\n`),
    body,
    Buffer.from('\r\n'),
  ]);
}
const closing = Buffer.from(`--${BOUNDARY}--\r\n`);

/** A request-like stream carrying `chunks`; `end: false` leaves it open (to abort later). */
function fakeReq(chunks: Buffer[], end = true): Request & PassThrough {
  const req = new PassThrough() as unknown as Request & PassThrough;
  (req as unknown as { headers: Record<string, string> }).headers = { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` };
  setImmediate(() => {
    for (const c of chunks) req.write(c);
    if (end) req.end();
  });
  return req;
}

const pdf = (n = 64) => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(n, 0x41)]);

async function putInto(store: ReturnType<typeof createMemoryObjectStore>, req: Request) {
  return receiveSingleFile(req, PDF_OPTS, async (f) => {
    const { size } = await store.put(`resumes/a/1.${f.ext}`, f.stream, 'application/pdf');
    return { size, name: f.originalName, ext: f.ext };
  });
}

const isApp = (status: number, code: string) => (e: unknown) => e instanceof AppError && e.statusCode === status && e.code === code;

test('a valid pdf is streamed into the store', async () => {
  const store = createMemoryObjectStore();
  const res = await putInto(store, fakeReq([part('file', 'My CV.pdf', pdf(1000)), closing]));
  assert.deepEqual(res, { size: 1009, name: 'My CV.pdf', ext: 'pdf' });
  assert.deepEqual(store.keys(), ['resumes/a/1.pdf']);
});

test('a .exe is 400 INVALID_FILE_TYPE and nothing is stored', async () => {
  const store = createMemoryObjectStore();
  await assert.rejects(() => putInto(store, fakeReq([part('file', 'tool.exe', Buffer.from('MZ\x90\x00\x03\x00\x00\x00rest')), closing])), isApp(400, 'INVALID_FILE_TYPE'));
  assert.deepEqual(store.keys(), []);
});

test('a .pdf whose bytes are a zip is 400 INVALID_FILE_TYPE when zip is not allowed', async () => {
  const store = createMemoryObjectStore();
  const zipBytes = Buffer.from([0x50, 0x4b, 0x03, 0x04, 1, 2, 3, 4, 5, 6]);
  await assert.rejects(
    () =>
      receiveSingleFile(fakeReq([part('file', 'cv.pdf', zipBytes), closing]), { ...PDF_OPTS, allowedKinds: ['pdf'] }, (f) =>
        store.put('k', f.stream, 'application/pdf'),
      ),
    isApp(400, 'INVALID_FILE_TYPE'),
  );
  assert.deepEqual(store.keys(), []);
});

test('stops at the byte limit: 4096 bytes against a 1024 limit is 413 and nothing is stored', async () => {
  const store = createMemoryObjectStore();
  await assert.rejects(
    () =>
      receiveSingleFile(fakeReq([part('file', 'big.pdf', pdf(4096)), closing]), { ...PDF_OPTS, maxBytes: 1024 }, (f) =>
        store.put('k', f.stream, 'application/pdf'),
      ),
    isApp(413, 'PAYLOAD_TOO_LARGE'),
  );
  assert.deepEqual(store.keys(), []);
});

test('aborted stream leaves no object and rejects', async () => {
  const store = createMemoryObjectStore();
  const head = Buffer.concat([
    Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="cv.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
    pdf(2048),
  ]);
  const req = fakeReq([head], false);
  setTimeout(() => req.destroy(), 20);
  await assert.rejects(() => putInto(store, req));
  assert.deepEqual(store.keys(), []);
});

test('no file part is 400, and a second file part is 400', async () => {
  const store = createMemoryObjectStore();
  const fieldOnly = Buffer.from(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="note"\r\n\r\nhello\r\n`);
  await assert.rejects(() => putInto(store, fakeReq([fieldOnly, closing])), isApp(400, 'VALIDATION_ERROR'));
  await assert.rejects(() => putInto(store, fakeReq([part('file', 'a.pdf', pdf()), part('file', 'b.pdf', pdf()), closing])), isApp(400, 'VALIDATION_ERROR'));
});

test('a file under another field name is 400', async () => {
  const store = createMemoryObjectStore();
  await assert.rejects(() => putInto(store, fakeReq([part('other', 'a.pdf', pdf()), closing])), isApp(400, 'VALIDATION_ERROR'));
  assert.deepEqual(store.keys(), []);
});

test('a non-multipart request is 400', async () => {
  const req = new PassThrough() as unknown as Request;
  (req as unknown as { headers: Record<string, string> }).headers = { 'content-type': 'application/json' };
  setImmediate(() => (req as unknown as PassThrough).end('{}'));
  await assert.rejects(() => receiveSingleFile(req, PDF_OPTS, async () => 1), isApp(400, 'VALIDATION_ERROR'));
});
