// tests/exam.feedback.test.ts
// Post-exam feedback submit (BRD 2.0) on an in-memory repository that behaves
// like the real one: the latest SUBMITTED/AUTO_SUBMITTED attempt only, one row
// per attempt (the unique index), issue details dropped when there were no issues.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ExamFeedbackSchema } from '@exam/shared';
import { AppError } from '../src/shared/errors.js';
import { createExamService } from '../src/modules/exam/exam.service.js';
import type { ExamRepository } from '../src/modules/exam/exam.repository.js';

type Created = Parameters<ExamRepository['createFeedback']>[0];

function fixture(attemptId: string | null) {
  const rows = new Map<string, Created>();
  const repo = {
    findSubmittedAttempt: async () => (attemptId ? { id: attemptId } : null),
    createFeedback: async (input: Created) => {
      if (rows.has(input.attemptId)) return false;
      rows.set(input.attemptId, input);
      return true;
    },
  } as unknown as ExamRepository;
  const service = createExamService({
    repo,
    getDriveSettings: async () => null,
    recordStartLocation: async () => {},
    queue: { enqueue: async () => {}, remove: async () => {} },
    bindFamily: async () => {},
  });
  return { service, rows };
}

const body = (over: Record<string, unknown> = {}) =>
  ExamFeedbackSchema.parse({ overallRating: 4, difficulty: 'JUST_RIGHT', timeEnough: true, technicalIssues: false, ...over });
const code = (c: string, status: number) => (e: unknown) => e instanceof AppError && e.statusCode === status && e.code === c;

test('no submitted attempt is 409 NOT_SUBMITTED and nothing is stored', async () => {
  const f = fixture(null);
  await assert.rejects(f.service.submitFeedback('app-1', body()), code('NOT_SUBMITTED', 409));
  assert.equal(f.rows.size, 0);
});

test('feedback is stored against the attempt and the application', async () => {
  const f = fixture('att-1');
  await f.service.submitFeedback('app-1', body({ comments: '  Smooth.  ' }));
  assert.deepEqual(f.rows.get('att-1'), {
    attemptId: 'att-1', candidateId: 'app-1', overallRating: 4, difficulty: 'JUST_RIGHT', timeEnough: true,
    technicalIssues: false, technicalIssueDetails: null, comments: 'Smooth.',
  });
});

test('a second feedback for the same attempt is 409 FEEDBACK_EXISTS and keeps the first', async () => {
  const f = fixture('att-1');
  await f.service.submitFeedback('app-1', body({ overallRating: 5 }));
  await assert.rejects(f.service.submitFeedback('app-1', body({ overallRating: 1 })), code('FEEDBACK_EXISTS', 409));
  assert.equal(f.rows.get('att-1')?.overallRating, 5);
});

test('issue details are dropped when there were no technical issues, kept when there were', async () => {
  const none = fixture('att-1');
  await none.service.submitFeedback('app-1', body({ technicalIssues: false, technicalIssueDetails: 'stale text' }));
  assert.equal(none.rows.get('att-1')?.technicalIssueDetails, null);
  const some = fixture('att-2');
  await some.service.submitFeedback('app-1', body({ technicalIssues: true, technicalIssueDetails: 'Page froze' }));
  assert.equal(some.rows.get('att-2')?.technicalIssueDetails, 'Page froze');
});
