import { test } from 'node:test';
import assert from 'node:assert/strict';
import { adminHome, navFor } from '../src/lib/adminNav.js';

const labels = (role: Parameters<typeof navFor>[0]) => navFor(role).map((n) => n.label);

test('an HOD sees candidates, job profiles, questions, submissions, the leaderboard and feedback only', () => {
  assert.deepEqual(labels('HOD'), ['Candidates', 'Questions', 'Job profiles', 'Submissions', 'Leaderboard', 'Candidate feedback']);
});

test('an Evaluator keeps Dashboard and Submissions', () => {
  assert.deepEqual(labels('EVALUATOR'), ['Dashboard', 'Submissions']);
  assert.ok(!labels('EVALUATOR').includes('Candidate feedback'));
});

test('the Super Admin gets Departments next to Colleges and no duplicate job profile entry', () => {
  const l = labels('SUPER_ADMIN');
  assert.equal(l.indexOf('Departments'), l.indexOf('Colleges') + 1);
  assert.equal(l.filter((x) => x.startsWith('Job profiles')).length, 1);
});

test('the Super Admin sees Candidate feedback after the leaderboard', () => {
  const l = labels('SUPER_ADMIN');
  assert.equal(l.indexOf('Candidate feedback'), l.indexOf('Leaderboard') + 1);
});

test('landing page: HOD goes to job profiles, others to the dashboard', () => {
  assert.equal(adminHome('HOD'), '/admin/settings');
  assert.equal(adminHome('SUPER_ADMIN'), '/admin');
  assert.equal(adminHome('EVALUATOR'), '/admin');
});
