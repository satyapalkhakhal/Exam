// MCQ instant result (BRD 2.0): the submitted attempt's auto-marked MCQ score.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mcqResultOf } from '../src/modules/exam/exam.service.js';

const mcq = { total: 10, correct: 7, unanswered: 1, hasWritten: true, marks: 6.5, maxMarks: 10 };

test('submitted with MCQs: score, percentage and counts (wrong = total - correct - unanswered)', () => {
  assert.deepEqual(mcqResultOf({ status: 'SUBMITTED', mcq }), {
    marks: 6.5, maxMarks: 10, percentage: 65, total: 10, correct: 7, wrong: 2, unanswered: 1, hasWritten: true,
  });
});

test('negative total shows as is, percentage floors at 0', () => {
  assert.equal(mcqResultOf({ status: 'AUTO_SUBMITTED', mcq: { ...mcq, marks: -1 } })?.percentage, 0);
});

test('nothing while in progress, without MCQs, or before marking', () => {
  assert.equal(mcqResultOf({ status: 'IN_PROGRESS', mcq }), null);
  assert.equal(mcqResultOf({ status: 'SUBMITTED', mcq: { ...mcq, total: 0 } }), null);
  assert.equal(mcqResultOf({ status: 'SUBMITTED', mcq: { ...mcq, marks: null } }), null);
});
