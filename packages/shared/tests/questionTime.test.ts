import { test } from 'node:test';
import assert from 'node:assert/strict';
import { eventTimeMs, pausedMs, questionTimesMs, toSeconds } from '../src/questionTime.js';

const S = 1000;
const ev = (type: string, questionId: string | null, sec: number) => ({ type, questionId, at: sec * S });

test('questionTimesMs: time goes to the open question until the next event and to the end', () => {
  const m = questionTimesMs([ev('QUESTION_VIEWED', 'a', 0), ev('QUESTION_VIEWED', 'b', 30), ev('PASTE_ATTEMPT', 'b', 40)], { start: 0, end: 100 * S });
  assert.equal(m.get('a'), 30 * S);
  assert.equal(m.get('b'), 70 * S);
});

test('questionTimesMs: hidden tab and closed page are not counted', () => {
  const m = questionTimesMs(
    [
      ev('QUESTION_VIEWED', 'a', 0),
      ev('TAB_HIDDEN', 'a', 10),
      ev('TAB_VISIBLE', 'a', 25),
      ev('PAGE_UNLOAD', 'a', 30),
      ev('QUESTION_VIEWED', 'a', 50),
    ],
    { start: 0, end: 60 * S },
  );
  assert.equal(m.get('a'), (10 + 5 + 10) * S);
});

test('questionTimesMs: events are sorted and clamped to the window; unopened questions are absent', () => {
  const m = questionTimesMs([ev('QUESTION_VIEWED', 'b', 20), ev('QUESTION_VIEWED', 'a', -5)], { start: 0, end: 30 * S });
  assert.equal(m.get('a'), 20 * S);
  assert.equal(m.get('b'), 10 * S);
  assert.equal(m.has('c'), false);
  assert.equal(questionTimesMs([ev('QUESTION_VIEWED', 'a', 0)], { start: 10, end: 10 }).size, 0);
});

test('toSeconds and eventTimeMs', () => {
  assert.equal(toSeconds(undefined), null);
  assert.equal(toSeconds(1499), 1);
  const created = new Date('2026-12-01T10:00:05Z');
  assert.equal(eventTimeMs(created, { clientAt: '2026-12-01T10:00:00Z' }), Date.parse('2026-12-01T10:00:00Z'));
  assert.equal(eventTimeMs(created, { clientAt: 'junk' }), created.getTime());
  assert.equal(eventTimeMs(created, null), created.getTime());
});

test('questionTimesMs: a camera pause is not counted, even if the candidate returns to the tab during it', () => {
  const m = questionTimesMs(
    [ev('QUESTION_VIEWED', 'a', 0), ev('EXAM_PAUSED', null, 10), ev('TAB_HIDDEN', 'a', 15), ev('TAB_VISIBLE', 'a', 20), ev('EXAM_RESUMED', null, 40)],
    { start: 0, end: 60 * S },
  );
  assert.equal(m.get('a'), 30 * S);
});

test('pausedMs: pauses add up; one never resumed runs to the end; none is 0', () => {
  const w = { start: 0, end: 100 * S };
  assert.equal(pausedMs([ev('EXAM_PAUSED', null, 10), ev('EXAM_RESUMED', null, 30), ev('EXAM_PAUSED', null, 90)], w), 30 * S);
  assert.equal(pausedMs([ev('QUESTION_VIEWED', 'a', 0)], w), 0);
});
