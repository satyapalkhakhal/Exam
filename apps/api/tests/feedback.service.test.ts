// tests/feedback.service.test.ts
// The feedback report (BRD 2.0): summary maths over every matching row, paging
// metadata, the CSV sheet, and HOD scoping (the department always comes from
// the viewer's own account and is never optional for an HOD).

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { AppError } from '../src/shared/errors.js';
import { createFeedbackService, summarise, CSV_HEADERS } from '../src/modules/feedback/feedback.service.js';
import type { FeedbackFilter, FeedbackRecord, FeedbackRepository, TallyRow } from '../src/modules/feedback/feedback.repository.js';
import { csvField } from '../src/modules/results/exports.js';

const tally = (overallRating: number, difficulty: TallyRow['difficulty'], timeEnough: boolean, technicalIssues: boolean, count: number): TallyRow => ({
  overallRating, difficulty, timeEnough, technicalIssues, count,
});

test('summarise: counts, average to 2 decimals, per-answer splits', () => {
  const s = summarise([
    tally(5, 'JUST_RIGHT', true, false, 2),
    tally(4, 'TOO_HARD', false, true, 1),
    tally(1, 'TOO_EASY', true, false, 1),
  ]);
  assert.equal(s.count, 4);
  assert.equal(s.averageRating, 3.75);
  assert.deepEqual(s.ratingCounts, [1, 0, 0, 1, 2]);
  assert.deepEqual(s.difficulty, { TOO_EASY: 1, JUST_RIGHT: 2, TOO_HARD: 1 });
  assert.deepEqual(s.timeEnough, { yes: 3, no: 1 });
  assert.deepEqual(s.technicalIssues, { yes: 1, no: 3 });
  assert.equal(summarise([tally(4, 'JUST_RIGHT', true, false, 1), tally(5, 'JUST_RIGHT', true, false, 2)]).averageRating, 4.67);
});

test('summarise: no rows gives zeroes and a null average', () => {
  assert.deepEqual(summarise([]), {
    count: 0, averageRating: null, ratingCounts: [0, 0, 0, 0, 0],
    difficulty: { TOO_EASY: 0, JUST_RIGHT: 0, TOO_HARD: 0 }, timeEnough: { yes: 0, no: 0 }, technicalIssues: { yes: 0, no: 0 },
  });
});

const record = (n: number, over: Partial<FeedbackRecord> = {}): FeedbackRecord => ({
  id: `f${n}`, createdAt: new Date(`2026-12-0${n}T10:00:00Z`), candidateId: `c${n}`, candidateCode: `C-${n}`, fullName: `Cand ${n}`,
  jobRoleId: 'role', jobRoleName: 'Analyst', roundNumber: 1, driveName: 'Analyst · Round 1 · IITG · B1',
  overallRating: 5, difficulty: 'JUST_RIGHT', timeEnough: true, technicalIssues: false, technicalIssueDetails: null, comments: null, ...over,
});

function fixture(records: FeedbackRecord[] = []) {
  const filters: FeedbackFilter[] = [];
  const pages: Array<[number, number]> = [];
  const repo: FeedbackRepository = {
    tally: async (f) => {
      filters.push(f);
      return records.map((r) => tally(r.overallRating, r.difficulty, r.timeEnough, r.technicalIssues, 1));
    },
    page: async (f, skip, take) => {
      filters.push(f);
      pages.push([skip, take]);
      return records.slice(skip, skip + take);
    },
    all: async (f) => {
      filters.push(f);
      return records;
    },
  };
  return { service: createFeedbackService({ repo }), filters, pages };
}

test('list: summary covers every matching row, items are one page, total is the match count', async () => {
  const f = fixture([record(1), record(2, { overallRating: 3 }), record(3, { overallRating: 4 })]);
  const out = await f.service.list({ role: 'SUPER_ADMIN', departmentId: null }, { page: 2, pageSize: 2 });
  assert.deepEqual(f.pages, [[2, 2]]);
  assert.equal(out.summary.count, 3);
  assert.equal(out.summary.averageRating, 4);
  assert.equal(out.total, 3);
  assert.deepEqual(out.items.map((i) => i.id), ['f3']);
  assert.equal(out.items[0]?.submittedAt, '2026-12-03T10:00:00.000Z');
  assert.deepEqual([out.page, out.pageSize], [2, 2]);
});

test('Super Admin gets the requested filters and no department', async () => {
  const f = fixture();
  await f.service.list({ role: 'SUPER_ADMIN', departmentId: null }, { jobRoleId: 'j', driveId: 'd', page: 1, pageSize: 25 });
  assert.deepEqual(f.filters[0], { jobRoleId: 'j', driveId: 'd' });
});

test("an HOD's department is forced from their own account on every read", async () => {
  const f = fixture([record(1)]);
  const hod = { role: 'HOD', departmentId: 'dept-own' } as const;
  await f.service.list(hod, { page: 1, pageSize: 25 });
  await f.service.exportSheet(hod, { jobRoleId: 'j' });
  assert.ok(f.filters.length >= 3);
  for (const filter of f.filters) assert.equal(filter.departmentId, 'dept-own');
});

test('an HOD without a department is refused, never widened to everything', async () => {
  const f = fixture([record(1)]);
  const denied = (e: unknown) => e instanceof AppError && e.statusCode === 403;
  await assert.rejects(f.service.list({ role: 'HOD', departmentId: null }, { page: 1, pageSize: 25 }), denied);
  await assert.rejects(f.service.exportSheet({ role: 'HOD', departmentId: null }, {}), denied);
  assert.equal(f.filters.length, 0);
});

test('exportSheet: the agreed columns, labels and Yes/No, guarded against formulas', async () => {
  const f = fixture([record(1, { overallRating: 2, difficulty: 'TOO_HARD', timeEnough: false, technicalIssues: true, technicalIssueDetails: 'Froze', comments: '=HYPERLINK("x")' })]);
  const sheet = await f.service.exportSheet({ role: 'SUPER_ADMIN', departmentId: null }, {});
  assert.deepEqual(sheet.columns.map((c) => c.header), [...CSV_HEADERS]);
  assert.deepEqual(CSV_HEADERS, ['Submitted at', 'Candidate code', 'Name', 'Job profile', 'Round', 'Drive', 'Rating', 'Difficulty', 'Time enough', 'Technical issues', 'Issue details', 'Comments']);
  const row = sheet.rows[0]!;
  assert.deepEqual(row.slice(1), ['C-1', 'Cand 1', 'Analyst', 1, 'Analyst · Round 1 · IITG · B1', 2, 'Too hard', 'No', 'Yes', 'Froze', '=HYPERLINK("x")']);
  assert.equal(csvField(row[11]!), `"'=HYPERLINK(""x"")"`);
});
