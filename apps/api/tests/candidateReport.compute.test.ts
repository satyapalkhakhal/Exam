// Consolidated candidate report (BRD 2.0): order, rank and status of a round's
// candidates, and one candidate's figures before and after evaluation.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildReport, questionSheet, rankRound, summarySheet } from '../src/modules/analytics/candidateReport.compute.js';
import type { ReportCandidate, ReportIndexRow } from '../src/modules/analytics/analytics.repository.js';

const T0 = Date.parse('2026-12-01T09:00:00Z');
const at = (min: number) => new Date(T0 + min * 60_000);

const idx = (id: string, p: Partial<ReportIndexRow> = {}): ReportIndexRow => ({
  id, candidateCode: id, fullName: id, driveId: 'over', isOpen: false, windowEnd: at(1), attemptStatus: 'SUBMITTED', totalMarks: null, ...p,
});

test('rankRound: evaluated by marks (ties share a rank), then by status', () => {
  const r = rankRound(
    [
      idx('absent', { attemptStatus: null }), idx('later', { attemptStatus: null, driveId: 'open', isOpen: true, windowEnd: null }),
      idx('b', { totalMarks: 7 }), idx('c', { totalMarks: 7 }), idx('waiting'), idx('a', { totalMarks: 9 }), idx('paused', { attemptStatus: 'PAUSED' }),
    ],
    at(100),
  );
  assert.equal(r.evaluated, 3);
  assert.deepEqual(r.rows.map((x) => [x.id, x.rank, x.examStatus]), [
    ['a', 1, 'SUBMITTED'], ['b', 2, 'SUBMITTED'], ['c', 2, 'SUBMITTED'], ['waiting', null, 'SUBMITTED'],
    ['paused', null, 'PAUSED'], ['later', null, 'NOT_YET_APPEARED'], ['absent', null, 'ABSENT'],
  ]);
});

const mcq = (order: number, selectedOption: number | null) => ({
  id: `q${order}`, order, typeSnapshot: 'MCQ', textSnapshot: `Q${order}`, maxMarksSnapshot: 1, correctSnapshot: 0, autoMarks: selectedOption === 0 ? 1 : 0,
  answer: { selectedOption, wordCount: 0 }, evaluation: null, aiScores: [],
});
const written = (order: number, marks: number, ai: number | null) => ({
  id: `q${order}`, order, typeSnapshot: 'WRITTEN', textSnapshot: `Q${order}`, maxMarksSnapshot: 10, correctSnapshot: null, autoMarks: null,
  answer: { selectedOption: null, wordCount: 12 }, evaluation: { marks, comment: 'Good' }, aiScores: ai === null ? [] : [{ marks: ai }],
});
const candidate = (evaluated: boolean, questions: unknown[], submitted = true): ReportCandidate =>
  ({
    id: 'c1', candidateCode: 'C-1', fullName: 'Asha', email: 'a@x.test', mobile: null, rollNumber: null, programme: null, discipline: null, xPercentage: 90, xiiPercentage: null, majorCpi: 8.1, result: null,
    drive: { batch: 'B1', college: { id: 'k', name: 'K', shortCode: 'KK' } },
    attempts: [{
      id: 'att', startedAt: at(0), submittedAt: submitted ? at(30) : null, totalMarks: 9, maxMarks: 23, percentage: 39.13, mcqMarks: 1, mcqMaxMarks: 3,
      evaluation: { status: evaluated ? 'SUBMITTED' : 'DRAFT' }, questions,
    }],
  }) as unknown as ReportCandidate;
const place = { rank: 3, examStatus: 'SUBMITTED' as const };
const paper = [mcq(1, 0), mcq(2, 1), mcq(3, null), written(4, 5, 6), written(5, 3, 4)];

test('buildReport: an evaluated candidate has every figure', () => {
  const events = [
    { eventType: 'QUESTION_VIEWED', questionId: 'q1', createdAt: at(0), metadata: {} },
    { eventType: 'EXAM_PAUSED', questionId: null, createdAt: at(10), metadata: {} },
    { eventType: 'EXAM_RESUMED', questionId: null, createdAt: at(20), metadata: {} },
  ];
  const { row, questions } = buildReport(candidate(true, paper), place, events);
  assert.deepEqual([row.mcqCorrect, row.mcqIncorrect, row.mcqUnattempted, row.mcqAccuracyPct], [1, 1, 1, 50]);
  assert.deepEqual([row.aiMarks, row.examinerMarks, row.writtenMaxMarks, row.totalMarks], [10, 8, 20, 9]);
  assert.deepEqual([row.questionCount, row.answeredCount, row.minutesTaken], [5, 4, 20]);
  assert.deepEqual(questions.map((q) => q.outcome), ['CORRECT', 'INCORRECT', 'UNATTEMPTED', 'ANSWERED', 'ANSWERED']);
  assert.equal(questions[0]!.seconds, 1200);
  assert.equal(questions[1]!.seconds, null);
});

test('buildReport: draft examiner marks and comments never show; a missing AI score leaves no AI total', () => {
  const { row, questions } = buildReport(candidate(false, [mcq(1, 0), written(2, 5, 6), written(3, 3, null)]), place, []);
  assert.deepEqual([row.examinerMarks, row.totalMarks, row.percentage, row.aiMarks], [null, null, null, null]);
  assert.equal(row.mcqMarks, 1);
  assert.deepEqual([questions[1]!.marks, questions[1]!.comment], [null, null]);
});

test('buildReport: an exam still running shows no answers or marks', () => {
  const { row, questions } = buildReport(candidate(false, paper, false), { rank: null, examStatus: 'IN_PROGRESS' }, []);
  assert.equal(questions.length, 0);
  assert.deepEqual([row.mcqCorrect, row.mcqMarks, row.minutesTaken, row.submittedAt], [null, null, null, null]);
});

test('sheets: every row is as wide as its header', () => {
  const rows = [{ ...buildReport(candidate(true, paper), place, []), email: 'a@x.test', mobile: null }];
  for (const s of [summarySheet({ jobRoleName: 'R', roundNumber: 1 }, rows), questionSheet(rows)]) {
    assert.ok(s.rows.length > 0);
    for (const r of s.rows) assert.equal(r.length, s.columns.length, s.name);
  }
});
