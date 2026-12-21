import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { CandidateExamDto } from '@exam/shared';
import { examPaths, groupExams } from '../src/lib/examSections.js';

const mk = (id: string, over: Partial<CandidateExamDto> = {}): CandidateExamDto => ({
  applicationId: id,
  candidateCode: `C-${id}`,
  jobRole: { id: `r-${id}`, name: `Role ${id}` },
  jobProfileType: 'PLACEMENT',
  roundNumber: null,
  roundType: 'TEST',
  projectKind: 'CODE',
  project: null,
  cameraRequired: false,
  mcqNegativeMarks: 0,
  progress: 'NOT_STARTED',
  selectedForNextRound: 'AWAITED',
  nearbyCount: null,
  locationExempt: false,
  durationMinutes: 60,
  windowStart: null,
  windowEnd: null,
  isOpen: true,
  instructions: '',
  attempt: null,
  ...over,
});
const NOW = Date.parse('2026-11-03T10:00:00Z');
const ids = (xs: CandidateExamDto[]) => xs.map((x) => x.applicationId);

test('groups every exam into exactly one section', () => {
  const s = groupExams(
    [
      mk('a', { progress: 'IN_PROGRESS' }),
      mk('b'),
      mk('c', { windowStart: '2026-11-04T00:00:00Z' }),
      mk('d', { windowEnd: '2026-11-02T00:00:00Z' }),
      mk('e', { isOpen: false }),
      mk('f', { progress: 'SUBMITTED', isOpen: false }),
    ],
    NOW,
  );
  assert.deepEqual(ids(s.inProgress), ['a']);
  assert.deepEqual(ids(s.available), ['b']);
  assert.deepEqual(ids(s.upcoming), ['c']);
  assert.deepEqual(ids(s.closed), ['d', 'e']);
  assert.deepEqual(ids(s.completed), ['f']);
});

test('an in-progress exam stays in progress after its window closed', () => {
  const s = groupExams([mk('a', { progress: 'IN_PROGRESS', windowEnd: '2026-11-01T00:00:00Z' })], NOW);
  assert.equal(s.inProgress.length, 1);
  assert.equal(s.closed.length, 0);
});

test('the clock decides: the same exam moves from upcoming to available', () => {
  const e = mk('a', { windowStart: '2026-11-03T10:30:00Z' });
  assert.equal(groupExams([e], NOW).upcoming.length, 1);
  assert.equal(groupExams([e], NOW + 31 * 60_000).available.length, 1);
});

test('empty list gives empty sections; paths', () => {
  const s = groupExams([], NOW);
  assert.deepEqual(Object.values(s).map((v) => v.length), [0, 0, 0, 0, 0, 0]);
  assert.equal(examPaths.take('x'), '/exams/x/take');
  assert.equal(examPaths.submitted('x'), '/exams/x/submitted');
});

// ---- PROJECT rounds (spec 2026-12-02 §7.4) -------------------------------------

const sub = { githubUrl: 'https://github.com/a/b', file: null, submittedAt: '2026-11-03T09:00:00Z', updatedAt: '2026-11-03T09:00:00Z' };
const END = '2026-11-05T18:30:00Z';

test('PROJECT: open with a submission stays available (they can replace it)', () => {
  const g = groupExams([mk('p', { roundType: 'PROJECT', progress: 'SUBMITTED', project: sub, windowEnd: END })], NOW);
  assert.deepEqual(ids(g.available), ['p']);
});

test('PROJECT: past the deadline with a submission is completed; without one is closed', () => {
  const after = Date.parse('2026-11-06T00:00:00Z');
  const g = groupExams(
    [
      mk('done', { roundType: 'PROJECT', progress: 'SUBMITTED', project: sub, windowEnd: END }),
      mk('missed', { roundType: 'PROJECT', windowEnd: END }),
    ],
    after,
  );
  assert.deepEqual(ids(g.completed), ['done']);
  assert.deepEqual(ids(g.closed), ['missed']);
});

test('PROJECT: a decided result is completed even before the deadline; no deadline is never available', () => {
  const g = groupExams(
    [
      mk('decided', { roundType: 'PROJECT', progress: 'SUBMITTED', project: sub, windowEnd: END, selectedForNextRound: 'YES' }),
      mk('noEnd', { roundType: 'PROJECT', windowEnd: null }),
    ],
    NOW,
  );
  assert.deepEqual(ids(g.completed), ['decided']);
  assert.deepEqual(ids(g.closed), ['noEnd']);
});

test('examPaths.project', () => {
  assert.equal(examPaths.project('a1'), '/exams/a1/project');
});

test('an interview round goes to its own section, whatever its progress or window', () => {
  const s = groupExams([mk('i1', { roundType: 'INTERVIEW', isOpen: false }), mk('i2', { roundType: 'INTERVIEW', windowEnd: '2026-11-02T00:00:00Z' }), mk('t')], NOW);
  assert.deepEqual(ids(s.interview), ['i1', 'i2']);
  assert.deepEqual(ids(s.available), ['t']);
});
