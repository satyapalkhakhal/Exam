import { test } from 'node:test';
import assert from 'node:assert/strict';
import { distributionBars, feedbackDefaults, feedbackQueryString, formatAverage, formatPercent, ratingBars, toFeedbackPayload, truncateText } from '../src/lib/feedback.js';
import { ExamFeedbackSchema } from '@exam/shared';

test('payload drops issue details when no issues were reported', () => {
  const p = toFeedbackPayload({ overallRating: 4, difficulty: 'JUST_RIGHT', timeEnough: true, technicalIssues: false, technicalIssueDetails: 'stale', comments: '  ' });
  assert.equal(p.technicalIssueDetails, null);
  assert.equal(p.comments, null);
  assert.equal(ExamFeedbackSchema.safeParse(p).success, true);
});

test('payload keeps trimmed details and comments when issues were reported', () => {
  const p = toFeedbackPayload({ overallRating: 2, difficulty: 'TOO_HARD', timeEnough: false, technicalIssues: true, technicalIssueDetails: ' lag ', comments: ' ok ' });
  assert.equal(p.technicalIssueDetails, 'lag');
  assert.equal(p.comments, 'ok');
});

test('the untouched defaults do not pass validation', () => {
  assert.equal(ExamFeedbackSchema.safeParse(toFeedbackPayload(feedbackDefaults())).success, false);
});

test('percent and average formatting', () => {
  assert.equal(formatPercent(1, 3), '33%');
  assert.equal(formatPercent(0, 0), '-');
  assert.equal(formatAverage(4.256), '4.26 / 5');
  assert.equal(formatAverage(null), '-');
});

test('rating bars list 5 stars first and use shares of the total', () => {
  const bars = ratingBars({ count: 4, averageRating: 4, ratingCounts: [0, 0, 1, 1, 2], difficulty: { TOO_EASY: 0, JUST_RIGHT: 0, TOO_HARD: 0 }, timeEnough: { yes: 0, no: 0 }, technicalIssues: { yes: 0, no: 0 } });
  assert.deepEqual(bars.map((b) => [b.label, b.count, b.widthPct]), [['5 stars', 2, 50], ['4 stars', 1, 25], ['3 stars', 1, 25], ['2 stars', 0, 0], ['1 star', 0, 0]]);
});

test('bars with no responses are empty', () => {
  assert.equal(distributionBars([{ label: 'a', count: 0 }], 0)[0]?.widthPct, 0);
});

test('query string only carries set filters', () => {
  assert.equal(feedbackQueryString({}), '');
  assert.equal(feedbackQueryString({ jobRoleId: 'r', page: 2, pageSize: 25 }), '?jobRoleId=r&page=2&pageSize=25');
});

test('truncateText', () => {
  assert.deepEqual(truncateText('short', 10), { text: 'short', truncated: false });
  assert.deepEqual(truncateText('abcdefghij', 4), { text: 'abcd…', truncated: true });
});
