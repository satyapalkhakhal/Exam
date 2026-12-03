// resumes service on the memory store and a fake repo: where the file goes,
// what the account row gets, the replace order (new object → DB → old object
// deleted), and that a failed cleanup never fails the upload (design §5, §7.1).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import type { Request } from 'express';
import { createMemoryObjectStore } from '../src/infrastructure/storage/memoryObjectStore.js';
import type { ObjectStore } from '../src/infrastructure/storage/objectStore.js';
import { createResumesService, type ResumesRepository, type ResumeWrite } from '../src/modules/resumes/resumes.service.js';
import type { AuditRecord } from '../src/modules/audit/index.js';
import { AppError } from '../src/shared/errors.js';

const BOUNDARY = '----resumetest';
function uploadReq(filename: string, body: Buffer): Request {
  const req = new PassThrough() as unknown as Request & PassThrough;
  (req as unknown as { headers: Record<string, string> }).headers = { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` };
  setImmediate(() => {
    req.write(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="${filename}"\r\nContent-Type: application/pdf\r\n\r\n`);
    req.write(body);
    req.end(`\r\n--${BOUNDARY}--\r\n`);
  });
  return req;
}
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(100, 0x41)]);
const NOW = new Date('2026-12-02T10:00:00Z');

function setup(opts: { previousKey?: string | null; store?: ObjectStore | null; failDelete?: boolean } = {}) {
  const mem = createMemoryObjectStore();
  const order: string[] = [];
  const writes: { accountId: string; data: ResumeWrite; audit: AuditRecord }[] = [];
  const warnings: unknown[] = [];
  const store: ObjectStore = {
    put: async (k, b, ct) => {
      order.push(`put:${k.split('/')[0]}`);
      return mem.put(k, b, ct);
    },
    get: (k) => mem.get(k),
    delete: async (k) => {
      order.push(`delete:${k}`);
      if (opts.failDelete) throw new Error('rustfs down');
      return mem.delete(k);
    },
  };
  const repo: ResumesRepository = {
    setResume: async (accountId, data, audit) => {
      order.push('db');
      writes.push({ accountId, data, audit });
      return { previousKey: opts.previousKey ?? null };
    },
    resumeForCandidate: async () => null,
  };
  const service = createResumesService({
    store: () => {
      if (opts.store === null) throw new AppError(503, 'STORAGE_NOT_CONFIGURED', 'File uploads are not available yet.');
      return opts.store ?? store;
    },
    repo,
    audit: async () => undefined,
    warn: (msg, meta) => warnings.push({ msg, meta }),
    now: () => NOW,
  });
  return { service, mem, order, writes, warnings };
}

test('upload stores under resumes/<accountId>/, sets the five columns and audits RESUME_UPLOADED with name + size', async () => {
  const { service, mem, writes } = setup();
  const dto = await service.upload('acc-1', uploadReq('My CV.pdf', PDF));
  assert.deepEqual(dto, { fileName: 'My CV.pdf', size: 109, uploadedAt: NOW.toISOString() });
  assert.equal(mem.keys().length, 1);
  assert.match(mem.keys()[0]!, /^resumes\/acc-1\/[0-9a-f-]{36}\.pdf$/);
  assert.equal(writes.length, 1);
  assert.deepEqual(writes[0]!.data, { key: mem.keys()[0], fileName: 'My CV.pdf', mimeType: 'application/pdf', size: 109, uploadedAt: NOW });
  assert.deepEqual(writes[0]!.audit, {
    adminId: null,
    action: 'RESUME_UPLOADED',
    entity: 'candidate_account',
    entityId: 'acc-1',
    metadata: { fileName: 'My CV.pdf', size: 109 },
  });
});

test('replace deletes the old object only after the DB update', async () => {
  const { service, order } = setup({ previousKey: 'resumes/acc-1/old.pdf' });
  await service.upload('acc-1', uploadReq('new.pdf', PDF));
  assert.deepEqual(order, ['put:resumes', 'db', 'delete:resumes/acc-1/old.pdf']);
});

test('a failed delete of the old object is logged and the upload still succeeds', async () => {
  const { service, warnings } = setup({ previousKey: 'resumes/acc-1/old.pdf', failDelete: true });
  const dto = await service.upload('acc-1', uploadReq('new.pdf', PDF));
  assert.equal(dto.fileName, 'new.pdf');
  assert.equal(warnings.length, 1);
});

test('a rejected file writes nothing to the DB', async () => {
  const { service, writes, mem } = setup();
  await assert.rejects(() => service.upload('acc-1', uploadReq('cv.exe', PDF)), (e: AppError) => e.code === 'INVALID_FILE_TYPE');
  assert.equal(writes.length, 0);
  assert.deepEqual(mem.keys(), []);
});

test('storage not configured → 503 STORAGE_NOT_CONFIGURED', async () => {
  const { service } = setup({ store: null });
  await assert.rejects(() => service.upload('acc-1', uploadReq('cv.pdf', PDF)), (e: AppError) => e.statusCode === 503 && e.code === 'STORAGE_NOT_CONFIGURED');
});

test('admin download of a candidate without a resume is 404', async () => {
  const { service } = setup();
  await assert.rejects(() => service.openForAdmin('cand-1', { id: 'admin', ip: null }), (e: AppError) => e.statusCode === 404 && e.message === 'No resume uploaded.');
});
