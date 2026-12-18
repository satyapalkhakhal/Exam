import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionAccess, decisionWords } from '../src/lib/decisionRules.js';

test('an HOD always decides; a Super Admin without a department or in the one they lead', () => {
  assert.equal(decisionAccess('HOD', 'd1', 'd1'), 'DECIDE');
  assert.equal(decisionAccess('SUPER_ADMIN', null), 'DECIDE');
  assert.equal(decisionAccess('SUPER_ADMIN', 'd1'), 'READ_ONLY');
  assert.equal(decisionAccess('SUPER_ADMIN', 'd1', 'd1'), 'DECIDE');
  assert.equal(decisionAccess('SUPER_ADMIN', 'd1', 'd2'), 'READ_ONLY');
  assert.equal(decisionAccess('SUPER_ADMIN', null, 'd2'), 'DECIDE');
  assert.equal(decisionAccess('EVALUATOR', null), 'READ_ONLY');
  assert.equal(decisionAccess(undefined, null), 'READ_ONLY');
});

test('interview rounds say Selected instead of Shortlisted', () => {
  assert.equal(decisionWords('SHORTLISTED', true).verb, 'Select');
  assert.equal(decisionWords('SHORTLISTED', true).done, 'selected');
  assert.equal(decisionWords('SHORTLISTED', false).verb, 'Shortlist');
  assert.equal(decisionWords('REJECTED', true).verb, 'Reject');
});
