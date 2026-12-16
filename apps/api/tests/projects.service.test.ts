// Project submissions: the state rules (planChange, run under the row lock) and
// the service around them — window judged on the server clock when the request
// completes, replace order, and the locks (design §7.3–7.4, Review Focus 3, 4).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PassThrough } from 'node:stream';
import type { Request } from 'express';
import { createMemoryObjectStore } from '../src/infrastructure/storage/memoryObjectStore.js';
import type { ObjectStore } from '../src/infrastructure/storage/objectStore.js';
import {
  createProjectsService,
  planChange,
  projectMimeType,
  type ProjectContext,
  type ProjectsRepository,
  type SubmissionChange,
  type SubmissionRow,
} from '../src/modules/projects/projects.service.js';
import { AppError } from '../src/shared/errors.js';

const T0 = new Date('2026-12-10T10:00:00Z');
const DEADLINE = new Date('2026-12-15T18:30:00Z');
const isApp = (status: number, re?: RegExp) => (e: unknown) => e instanceof AppError && e.statusCode === status && (!re || re.test(e.message));

const row = (over: Partial<SubmissionRow> = {}): SubmissionRow => ({
  githubUrl: null,
  fileKey: null,
  fileName: null,
  fileSize: null,
  fileUploadedAt: null,
  submittedAt: T0,
  updatedAt: T0,
  ...over,
});

// ---- planChange: the rules -----------------------------------------------------

test('first part: a new row with submittedAt, status → SUBMITTED', () => {
  const p = planChange({ status: 'NOT_STARTED', result: null, submission: null }, { kind: 'github', url: 'https://github.com/a/b' }, T0);
  assert.equal(p.created, true);
  assert.equal(p.statusToSubmitted, true);
  assert.deepEqual(p.row, row({ githubUrl: 'https://github.com/a/b' }));
  assert.equal(p.previousKey, null);
});

test('later writes keep submittedAt and the status; a new file returns the old key', () => {
  const later = new Date(T0.getTime() + 3_600_000);
  const current = row({ fileKey: 'projects/c/old.zip', fileName: 'old.zip', fileSize: 10, fileUploadedAt: T0 });
  const p = planChange(
    { status: 'SUBMITTED', result: null, submission: current },
    { kind: 'file', key: 'projects/c/new.zip', fileName: 'new.zip', size: 20 },
    later,
  );
  assert.equal(p.created, false);
  assert.equal(p.statusToSubmitted, false);
  assert.equal(p.previousKey, 'projects/c/old.zip');
  assert.deepEqual(p.row, row({ fileKey: 'projects/c/new.zip', fileName: 'new.zip', fileSize: 20, fileUploadedAt: later, updatedAt: later }));
});

test('cannot remove the only part', () => {
  const current = row({ githubUrl: 'https://github.com/a/b' });
  assert.throws(
    () => planChange({ status: 'SUBMITTED', result: null, submission: current }, { kind: 'remove', part: 'github' }, T0),
    isApp(400, /^Keep at least the folder or the GitHub link\.$/),
  );
});

test('removing the file when a link remains clears the file and returns its key', () => {
  const current = row({ githubUrl: 'https://github.com/a/b', fileKey: 'k', fileName: 'p.zip', fileSize: 5, fileUploadedAt: T0 });
  const p = planChange({ status: 'SUBMITTED', result: null, submission: current }, { kind: 'remove', part: 'file' }, T0);
  assert.equal(p.previousKey, 'k');
  assert.deepEqual(p.row, row({ githubUrl: 'https://github.com/a/b' }));
});

test('a decided result locks the submission (409)', () => {
  assert.throws(
    () => planChange({ status: 'SUBMITTED', result: 'SHORTLISTED', submission: row({ githubUrl: 'x' }) }, { kind: 'github', url: 'https://github.com/a/c' }, T0),
    isApp(409, /^Your result is already out, so the submission is locked\.$/),
  );
});

// ---- the service ------------------------------------------------------------------

const BOUNDARY = '----projecttest';
const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(300, 1)]);
function zipReq(body: Buffer = ZIP, name = 'project.zip'): Request {
  const req = new PassThrough() as unknown as Request & PassThrough;
  (req as unknown as { headers: Record<string, string> }).headers = { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` };
  setImmediate(() => {
    req.write(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="${name}"\r\nContent-Type: application/zip\r\n\r\n`);
    req.write(body);
    req.end(`\r\n--${BOUNDARY}--\r\n`);
  });
  return req;
}

function setup(over: { ctx?: Partial<ProjectContext>; submission?: SubmissionRow | null; clock?: () => Date; maxConcurrentUploads?: number } = {}) {
  const mem = createMemoryObjectStore();
  const order: string[] = [];
  let submission: SubmissionRow | null = over.submission ?? null;
  let status = 'NOT_STARTED';
  const ctx = (): ProjectContext => ({
    candidateId: 'cand-1',
    roundType: 'PROJECT',
    projectKind: 'CODE',
    status: status as ProjectContext['status'],
    result: null,
    isOpen: true,
    windowStart: null,
    windowEnd: DEADLINE,
    submission,
    ...over.ctx,
  });
  const store: ObjectStore = {
    put: async (k, b, ct) => {
      order.push('put');
      return mem.put(k, b, ct);
    },
    get: (k) => mem.get(k),
    delete: async (k) => {
      order.push(`delete:${k}`);
      return mem.delete(k);
    },
  };
  const commits: SubmissionChange[] = [];
  const repo: ProjectsRepository = {
    context: async () => ctx(),
    commit: async (_id, change, _audit, at) => {
      order.push('db');
      commits.push(change);
      const c = ctx();
      const plan = planChange({ status: c.status, result: c.result, submission: c.submission, projectKind: c.projectKind }, change, at);
      submission = plan.row;
      if (plan.statusToSubmitted) status = 'SUBMITTED';
      return { row: plan.row, previousKey: plan.previousKey };
    },
    fileForAdmin: async () => null,
  };
  let now = over.clock ?? (() => T0);
  const service = createProjectsService({ store: () => store, repo, audit: async () => undefined, warn: () => undefined, now: () => now(), maxConcurrentUploads: over.maxConcurrentUploads });
  return { service, mem, order, commits, setClock: (f: () => Date) => (now = f), getSubmission: () => submission };
}

test('first upload stores projects/<candidateId>/<uuid>.zip and returns the DTO', async () => {
  const { service, mem } = setup();
  const dto = await service.uploadFile('cand-1', zipReq());
  assert.match(mem.keys()[0]!, /^projects\/cand-1\/[0-9a-f-]{36}\.zip$/);
  assert.deepEqual(dto, {
    githubUrl: null,
    file: { fileName: 'project.zip', size: ZIP.length, uploadedAt: T0.toISOString() },
    submittedAt: T0.toISOString(),
    updatedAt: T0.toISOString(),
  });
});

test('second upload: the old object is deleted after the DB update; submittedAt unchanged', async () => {
  const { service, order, mem } = setup();
  await service.uploadFile('cand-1', zipReq());
  const firstKey = mem.keys()[0]!;
  order.length = 0;
  const dto = await service.uploadFile('cand-1', zipReq(ZIP, 'v2.zip'));
  assert.deepEqual(order, ['put', 'db', `delete:${firstKey}`]);
  assert.equal(mem.keys().length, 1);
  assert.equal(dto.submittedAt, T0.toISOString());
});

test('upload finishing after windowEnd is rejected (409) and the prior file is intact', async () => {
  const { service, mem, getSubmission, setClock } = setup();
  await service.uploadFile('cand-1', zipReq());
  const before = getSubmission();
  const keyBefore = mem.keys()[0]!;
  // The clock passes the deadline while the bytes are still arriving.
  let calls = 0;
  setClock(() => (++calls === 1 ? T0 : new Date(DEADLINE.getTime() + 1000)));
  await assert.rejects(() => service.uploadFile('cand-1', zipReq(ZIP, 'late.zip')), (e: unknown) => e instanceof AppError && e.statusCode === 409 && e.code === 'SUBMISSION_CLOSED' && e.message === 'The deadline has passed.');
  assert.deepEqual(mem.keys(), [keyBefore], 'the late object was removed, the old one kept');
  assert.deepEqual(getSubmission(), before);
});

test('closed window: before the start / drive not open → "not open yet"; after the end → "deadline has passed"', async () => {
  const early = setup({ ctx: { windowStart: new Date(T0.getTime() + 60_000) } });
  await assert.rejects(() => early.service.setGithub('cand-1', 'https://github.com/a/b'), isApp(409, /^Submissions are not open yet\.$/));
  const shut = setup({ ctx: { isOpen: false } });
  await assert.rejects(() => shut.service.setGithub('cand-1', 'https://github.com/a/b'), isApp(409, /^Submissions are not open yet\.$/));
  const late = setup({ clock: () => new Date(DEADLINE.getTime() + 1) });
  await assert.rejects(() => late.service.setGithub('cand-1', 'https://github.com/a/b'), isApp(409, /^The deadline has passed\.$/));
  // A project drive with no deadline is never open (it cannot be opened that way, but old data might).
  const noEnd = setup({ ctx: { windowEnd: null } });
  await assert.rejects(() => noEnd.service.setGithub('cand-1', 'https://github.com/a/b'), isApp(409));
});

test('a TEST-round application is 404 on every project call', async () => {
  const { service } = setup({ ctx: { roundType: 'TEST' } });
  await assert.rejects(() => service.get('cand-1'), isApp(404));
  await assert.rejects(() => service.setGithub('cand-1', 'https://github.com/a/b'), isApp(404));
  await assert.rejects(() => service.uploadFile('cand-1', zipReq()), isApp(404));
  await assert.rejects(() => service.removePart('cand-1', 'github'), isApp(404));
});

test('an invalid GitHub link is 400 and nothing is written', async () => {
  const { service, commits } = setup();
  await assert.rejects(() => service.setGithub('cand-1', 'https://gitlab.com/a/b'), isApp(400));
  assert.equal(commits.length, 0);
});

test('uploads beyond the concurrency cap get 503 UPLOADS_BUSY; the slot frees when one finishes or fails', async () => {
  const { service } = setup({ maxConcurrentUploads: 1 });
  // A request whose body has not finished arriving yet.
  const slow = new PassThrough() as unknown as Request & PassThrough;
  (slow as unknown as { headers: Record<string, string> }).headers = { 'content-type': `multipart/form-data; boundary=${BOUNDARY}` };
  const first = service.uploadFile('cand-1', slow);
  await new Promise((r) => setImmediate(r));
  await assert.rejects(
    () => service.uploadFile('cand-1', zipReq()),
    (e: unknown) => e instanceof AppError && e.statusCode === 503 && e.code === 'UPLOADS_BUSY',
  );
  slow.write(`--${BOUNDARY}\r\nContent-Disposition: form-data; name="file"; filename="a.zip"\r\nContent-Type: application/zip\r\n\r\n`);
  slow.write(ZIP);
  slow.end(`\r\n--${BOUNDARY}--\r\n`);
  await first;
  await service.uploadFile('cand-1', zipReq());
  // A failed upload releases its slot too.
  await assert.rejects(() => service.uploadFile('cand-1', zipReq(Buffer.from('not a zip at all'), 'x.zip')));
  await service.uploadFile('cand-1', zipReq());
});

// ---- DOCUMENT rounds (non-tech job profiles) -----------------------------------------

const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200, 2)]);
const OLE = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(200, 3)]);

test('document round: a PDF is stored under its own extension', async () => {
  const { service, mem } = setup({ ctx: { projectKind: 'DOCUMENT' } });
  const dto = await service.uploadFile('cand-1', zipReq(PDF, 'pitch.pdf'));
  assert.match(mem.keys()[0]!, /^projects\/cand-1\/[0-9a-f-]{36}\.pdf$/);
  assert.equal(dto.file?.fileName, 'pitch.pdf');
});

test('document round: Office files are accepted when their bytes match the extension', async () => {
  const { service, mem } = setup({ ctx: { projectKind: 'DOCUMENT' } });
  await service.uploadFile('cand-1', zipReq(ZIP, 'plan.pptx'));
  assert.match(mem.keys()[0]!, /\.pptx$/);
  await service.uploadFile('cand-1', zipReq(OLE, 'model.xls'));
  assert.match(mem.keys()[0]!, /\.xls$/);
});

test('document round: a .zip, or a file whose bytes do not match its extension, is refused and nothing is kept', async () => {
  const { service, mem } = setup({ ctx: { projectKind: 'DOCUMENT' } });
  const badType = (e: unknown) => e instanceof AppError && e.statusCode === 400 && e.code === 'INVALID_FILE_TYPE';
  await assert.rejects(() => service.uploadFile('cand-1', zipReq(ZIP, 'project.zip')), badType);
  await assert.rejects(() => service.uploadFile('cand-1', zipReq(ZIP, 'renamed.pdf')), badType);
  await assert.rejects(() => service.uploadFile('cand-1', zipReq(PDF, 'fake.docx')), badType);
  assert.deepEqual(mem.keys(), []);
});

test('code round: a document is refused', async () => {
  const { service } = setup();
  await assert.rejects(() => service.uploadFile('cand-1', zipReq(PDF, 'pitch.pdf')), (e: unknown) => e instanceof AppError && e.code === 'INVALID_FILE_TYPE');
});

test('document round: no GitHub link, and the only file is replaced rather than removed', async () => {
  const { service } = setup({ ctx: { projectKind: 'DOCUMENT' } });
  await assert.rejects(() => service.setGithub('cand-1', 'https://github.com/a/b'), isApp(400, /^This round takes a document, not a GitHub link\.$/));
  assert.throws(
    () => planChange({ status: 'NOT_STARTED', result: null, submission: null, projectKind: 'DOCUMENT' }, { kind: 'github', url: 'https://github.com/a/b' }, T0),
    isApp(400),
  );
  const current = row({ fileKey: 'k.pdf', fileName: 'a.pdf', fileSize: 5, fileUploadedAt: T0 });
  assert.throws(
    () => planChange({ status: 'SUBMITTED', result: null, submission: current, projectKind: 'DOCUMENT' }, { kind: 'remove', part: 'file' }, T0),
    isApp(400, /^Upload a new file to replace this one\.$/),
  );
});

test('projectMimeType follows the stored extension', () => {
  assert.equal(projectMimeType('projects/c/x.zip'), 'application/zip');
  assert.equal(projectMimeType('projects/c/x.pdf'), 'application/pdf');
  assert.equal(projectMimeType('projects/c/x.PPTX'), 'application/vnd.openxmlformats-officedocument.presentationml.presentation');
  assert.equal(projectMimeType('projects/c/x'), 'application/octet-stream');
});
