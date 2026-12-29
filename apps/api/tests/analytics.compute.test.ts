// HR analytics numbers (BRD 2.0): attendance, completion time without camera
// pauses, MCQ / written question figures, and the ranking by marks.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse, attendance, cutTop, rankByMarks, spread, type AnalyticsAttempt, type AnalyticsQuestion } from '../src/modules/analytics/analytics.compute.js';

const T0 = Date.parse('2026-12-01T09:00:00Z');
const at = (min: number) => new Date(T0 + min * 60_000);
const now = at(600);

const mcq = (id: string, selected: number | null, correct = 0): AnalyticsQuestion => ({
  id: `${id}-aq`, questionId: id, type: 'MCQ', text: id, maxMarks: 1, correctOption: correct, selectedOption: selected, wordCount: 0, marks: null,
});
const written = (id: string, words: number, marks: number | null): AnalyticsQuestion => ({
  id: `${id}-aq`, questionId: id, type: 'WRITTEN', text: id, maxMarks: 10, correctOption: null, selectedOption: null, wordCount: words, marks,
});
const attempt = (p: Partial<AnalyticsAttempt>): AnalyticsAttempt => ({ startedAt: at(0), submittedAt: at(30), evaluated: true, percentage: 50, questions: [], events: [], ...p });

test('attendance: absent only once the drive is over', () => {
  const d = { candidates: 10, appeared: 6 };
  const r = (isOpen: boolean, windowEnd: Date | null, appeared = 6) => attendance([{ ...d, appeared, isOpen, windowEnd }], now);
  assert.deepEqual(r(true, at(60)), { candidates: 10, appeared: 6, absent: 4, notYetAppeared: 0 });
  assert.equal(r(true, at(700)).notYetAppeared, 4);
  assert.equal(r(true, null).absent, 0);
  assert.equal(r(false, null).absent, 4, 'closed by hand after the exam');
  assert.equal(r(false, null, 0).notYetAppeared, 10, 'not opened yet');
});

test('attendance: drives add up, each by its own state', () => {
  const over = { candidates: 5, appeared: 3, isOpen: true, windowEnd: at(1) };
  const open = { candidates: 4, appeared: 1, isOpen: true, windowEnd: null };
  assert.deepEqual(attendance([over, open], now), { candidates: 9, appeared: 4, absent: 2, notYetAppeared: 3 });
});

test('spread: empty is all null', () => {
  assert.deepEqual(spread([]), { lowest: null, average: null, highest: null });
  assert.deepEqual(spread([1, 2, 6]), { lowest: 1, average: 3, highest: 6 });
});

test('analyse: completion time leaves camera pauses out', () => {
  const events = [
    { eventType: 'EXAM_PAUSED', questionId: null, createdAt: at(10), metadata: {} },
    { eventType: 'EXAM_RESUMED', questionId: null, createdAt: at(20), metadata: {} },
  ];
  const r = analyse([attempt({ events }), attempt({ submittedAt: at(40) })]);
  assert.deepEqual(r.completionMinutes, { lowest: 20, average: 30, highest: 40 });
});

test('analyse: scores come from evaluated attempts only', () => {
  const r = analyse([attempt({ percentage: 80 }), attempt({ percentage: 40 }), attempt({ evaluated: false, percentage: 10 })]);
  assert.equal(r.submitted, 3);
  assert.equal(r.evaluated, 2);
  assert.deepEqual(r.scorePct, { lowest: 40, average: 60, highest: 80 });
});

test('analyse: MCQ accuracy is over those who answered; totals count unattempted', () => {
  const r = analyse([0, 0, 2, null].map((s) => attempt({ questions: [mcq('q', s)] })));
  assert.deepEqual(r.mcq, { correct: 2, incorrect: 1, unattempted: 1 });
  const q = r.questions[0]!;
  assert.deepEqual([q.shown, q.answered, q.correct, q.incorrect, q.accuracyPct, q.averageMarksPct], [4, 3, 2, 1, 66.7, null]);
});

test('analyse: written marks count only once the evaluation is submitted; time averages those who opened it', () => {
  const view = [{ eventType: 'QUESTION_VIEWED', questionId: 'w-aq', createdAt: at(0), metadata: {} }];
  const r = analyse([
    attempt({ questions: [written('w', 20, 8)], submittedAt: at(2), events: view }),
    attempt({ questions: [written('w', 0, 2)], evaluated: false }),
  ]);
  const q = r.questions[0]!;
  assert.deepEqual([q.shown, q.answered, q.correct, q.accuracyPct, q.averageMarksPct, q.averageSeconds], [2, 1, null, null, 80, 120]);
  assert.deepEqual(r.mcq, { correct: 0, incorrect: 0, unattempted: 0 });
});

test('ranking: equal marks share a rank and a tie at the cut stays in', () => {
  const ranked = rankByMarks([9, 8, 8, 7].map((totalMarks) => ({ totalMarks })));
  assert.deepEqual(ranked.map((r) => r.rank), [1, 2, 2, 4]);
  assert.equal(cutTop(ranked, 2).length, 3);
  assert.equal(cutTop(ranked, 3).length, 3);
  assert.equal(cutTop(ranked, 4).length, 4);
});
