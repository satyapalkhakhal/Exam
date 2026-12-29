import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyticsQuery, duration, marksOf, topLimit, withUnit } from '../src/lib/analytics.js';

test('query strings carry only what is set', () => {
  assert.equal(analyticsQuery({ roundId: 'r' }), '?roundId=r');
  assert.equal(analyticsQuery({ roundId: 'r', driveId: 'd' }, { limit: 50, q: '' }), '?roundId=r&driveId=d&limit=50');
});

test('labels: units, durations and nothing measured', () => {
  assert.equal(withUnit(42.5, '%'), '42.5%');
  assert.equal(withUnit(0, '%'), '0%');
  assert.equal(withUnit(null, '%'), '-');
  assert.equal(marksOf(0, 10), '0 / 10');
  assert.equal(marksOf(null, 10), '-');
  assert.deepEqual([45, 120, 125, null].map(duration), ['45 s', '2 min', '2 min 5 s', '-']);
});

test('top N: junk and zero fall back to the default, large values are capped', () => {
  assert.deepEqual(['100', '', 'abc', '0', '9999'].map(topLimit), [100, 50, 50, 50, 500]);
});
