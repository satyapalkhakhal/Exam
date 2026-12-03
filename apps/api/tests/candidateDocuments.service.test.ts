import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import type { CandidateDocumentKind } from '@exam/shared';
import {
  canPreview,
  createCandidateDocumentsService,
  objectKeyFor,
  type CandidateDocumentsRepository,
  type DocumentRow,
} from '../src/modules/candidateDocuments/candidateDocuments.service.js';
import type { ObjectStore } from '../src/infrastructure/storage/objectStore.js';
import { AppError } from '../src/shared/errors.js';

const PDF = Buffer.from('%PDF-1.7 resume body');
const DOCX = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from('docx body')]);

function fakes(opts: { shortlisted?: boolean; storage?: boolean } = {}) {
  const rows = new Map<string, DocumentRow>();
  const objects = new Map<string, { body: Buffer; type: string }>();
  const audits: string[] = [];
  const k = (a: string, kind: CandidateDocumentKind) => `${a}|${kind}`;
  const repo: CandidateDocumentsRepository = {
    list: async (a) => [...rows.entries()].filter(([key]) => key.startsWith(`${a}|`)).map(([, r]) => r),
    find: async (a, kind) => rows.get(k(a, kind)) ?? null,
    upsert: async (r) => {
      const row: DocumentRow = { kind: r.kind, objectKey: r.objectKey, fileName: r.fileName, mimeType: r.mimeType, size: r.size, updatedAt: new Date() };
      rows.set(k(r.accountId, r.kind), row);
      return row;
    },
    isShortlistedForRound2: async () => opts.shortlisted ?? false,
    accountIdOfCandidate: async (id) => (id === 'cand-1' ? 'acc-1' : null),
  };
  const store: ObjectStore = {
    isEnabled: () => opts.storage ?? true,
    put: async (key, body, type) => {
      objects.set(key, { body, type });
    },
    get: async (key) => {
      const o = objects.get(key)!;
      return { stream: Readable.from(o.body), size: o.body.length, contentType: o.type };
    },
  };
  const service = createCandidateDocumentsService({ repo, store, audit: async (e) => void audits.push(e.action) });
  return { service, rows, objects, audits };
}

const file = (name: string, buffer: Buffer) => ({ originalname: name, buffer, size: buffer.length });

test('a second resume replaces the first: one row, one object, same key', async () => {
  const f = fakes();
  await f.service.upload('acc-1', 'RESUME', file('old.pdf', PDF), '1.1.1.1');
  const dto = await f.service.upload('acc-1', 'RESUME', file('new.docx', DOCX), '1.1.1.1');
  assert.equal(f.rows.size, 1);
  assert.equal(f.objects.size, 1);
  assert.equal(dto.fileName, 'new.docx');
  assert.equal(f.objects.get(objectKeyFor('acc-1', 'RESUME'))!.body, DOCX);
  assert.deepEqual(f.audits, ['CANDIDATE_DOCUMENT_UPLOADED', 'CANDIDATE_DOCUMENT_REPLACED']);
});

test('project upload is refused unless the student is shortlisted for Round 2', async () => {
  const f = fakes({ shortlisted: false });
  await assert.rejects(f.service.upload('acc-1', 'PROJECT', file('p.zip', DOCX), null), (e: AppError) => e.code === 'PROJECT_NOT_ALLOWED' && e.statusCode === 403);
  assert.equal(f.objects.size, 0);
  const g = fakes({ shortlisted: true });
  const dto = await g.service.upload('acc-1', 'PROJECT', file('p.zip', DOCX), null);
  assert.equal(dto.kind, 'PROJECT');
  assert.equal((await g.service.list('acc-1')).projectAllowed, true);
});

test('rejects a wrong type, a mismatched body, an empty file and missing storage', async () => {
  const f = fakes();
  await assert.rejects(f.service.upload('a', 'RESUME', file('r.zip', DOCX), null), /cannot be uploaded/);
  await assert.rejects(f.service.upload('a', 'RESUME', file('r.pdf', DOCX), null), /does not match/);
  await assert.rejects(f.service.upload('a', 'RESUME', file('r.pdf', Buffer.alloc(0)), null), /Choose a file/);
  await assert.rejects(fakes({ storage: false }).service.upload('a', 'RESUME', file('r.pdf', PDF), null), (e: AppError) => e.code === 'STORAGE_NOT_CONFIGURED');
});

test('list and download return only the account own files', async () => {
  const f = fakes();
  await f.service.upload('acc-1', 'RESUME', file('cv.pdf', PDF), null);
  const mine = await f.service.list('acc-1');
  assert.equal(mine.resume?.fileName, 'cv.pdf');
  assert.equal(mine.project, null);
  assert.equal((await f.service.list('acc-2')).resume, null);
  const dl = await f.service.download('acc-1', 'RESUME');
  assert.equal(dl.size, PDF.length);
  await assert.rejects(f.service.download('acc-2', 'RESUME'), /No file/);
});

test('admin view resolves the account from the application and is audited', async () => {
  const f = fakes();
  await f.service.upload('acc-1', 'RESUME', file('cv.pdf', PDF), null);
  const dl = await f.service.downloadForCandidate('cand-1', 'RESUME', 'admin-1', null);
  assert.equal(dl.fileName, 'cv.pdf');
  assert.equal(f.audits.at(-1), 'CANDIDATE_DOCUMENT_VIEWED');
  await assert.rejects(f.service.downloadForCandidate('nope', 'RESUME', 'admin-1', null), /Candidate not found/);
});

test('only PDFs are previewed inline', () => {
  assert.equal(canPreview('application/pdf'), true);
  assert.equal(canPreview('application/msword'), false);
  assert.equal(canPreview('application/zip'), false);
});
