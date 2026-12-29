import { test } from 'node:test';
import assert from 'node:assert/strict';
import { featuresFor, FEATURE_KEYS } from '@exam/shared';
import { adminHome, navFor } from '../src/lib/adminNav.js';

// Each role at its Feature Control defaults (nothing switched yet).
const defaults = (role: 'HOD' | 'EVALUATOR' | 'SUPER_ADMIN') => featuresFor(role, null);
const labels = (role: 'HOD' | 'EVALUATOR' | 'SUPER_ADMIN') => navFor(role, defaults(role)).map((n) => n.label);

test('by default an HOD sees candidates, questions, job profiles, submissions, paused exams, the leaderboard, analytics, security reports and feedback', () => {
  assert.deepEqual(labels('HOD'), ['Candidates', 'Questions', 'Job profiles', 'Submissions', 'Paused exams', 'Leaderboard', 'Analytics', 'Security reports', 'Candidate feedback']);
});

test('by default an Evaluator keeps Dashboard and Submissions', () => {
  assert.deepEqual(labels('EVALUATOR'), ['Dashboard', 'Submissions']);
});

test('the Super Admin sees every screen, Departments next to Colleges, and Feature control', () => {
  const l = labels('SUPER_ADMIN');
  assert.equal(l.indexOf('Departments'), l.indexOf('Colleges') + 1);
  assert.equal(l.filter((x) => x.startsWith('Job profiles')).length, 1);
  assert.ok(l.includes('Job profiles & drives'));
  assert.equal(l.at(-1), 'Feature control');
  assert.equal(l.indexOf('Candidate feedback'), l.indexOf('Security reports') + 1);
});

test('Feature control is never shown to another role, even with every feature on', () => {
  assert.ok(!navFor('HOD', FEATURE_KEYS).some((n) => n.label === 'Feature control'));
  assert.ok(navFor('EVALUATOR', FEATURE_KEYS).some((n) => n.label === 'Admin Users'));
});

test('landing page: HOD goes to job profiles, others to their first screen', () => {
  assert.equal(adminHome('HOD', defaults('HOD')), '/admin/settings');
  assert.equal(adminHome('SUPER_ADMIN'), '/admin');
  assert.equal(adminHome('EVALUATOR', defaults('EVALUATOR')), '/admin');
});

test('Feature Control: a switched-off feature leaves the sidebar; the landing page follows', () => {
  assert.deepEqual(navFor('HOD', ['CANDIDATES', 'SUBMISSIONS']).map((n) => n.label), ['Candidates', 'Submissions']);
  assert.deepEqual(navFor('EVALUATOR', ['SUBMISSIONS', 'QUESTION_IMPORT']).map((n) => n.label), ['Questions', 'Submissions']);
  assert.equal(adminHome('EVALUATOR', ['SUBMISSIONS']), '/admin/submissions');
  assert.equal(adminHome('HOD', ['CANDIDATES']), '/admin/candidates');
  assert.equal(adminHome('EVALUATOR', []), '/admin/no-access');
});
