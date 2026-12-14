import { test } from 'node:test';
import assert from 'node:assert/strict';
import { decisionAccess, decisionWords } from '../src/lib/decisionRules.js';

test('an HOD always decides; the Super Admin only without a department', () => {
  assert.equal(decisionAccess('HOD', true), 'DECIDE');
  assert.equal(decisionAccess('SUPER_ADMIN', false), 'DECIDE');
  assert.equal(decisionAccess('SUPER_ADMIN', true), 'READ_ONLY');
  assert.equal(decisionAccess('EVALUATOR', false), 'READ_ONLY');
  assert.equal(decisionAccess(undefined, false), 'READ_ONLY');
});

test('interview rounds say Selected instead of Shortlisted', () => {
  assert.equal(decisionWords('SHORTLISTED', true).verb, 'Select');
  assert.equal(decisionWords('SHORTLISTED', true).done, 'selected');
  assert.equal(decisionWords('SHORTLISTED', false).verb, 'Shortlist');
  assert.equal(decisionWords('REJECTED', true).verb, 'Reject');
});
