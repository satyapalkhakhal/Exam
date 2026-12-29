// Feature Control end to end against exam_test: Super Admin switches features per
// role; the API refuses a switched-off feature, /me lists what the role has, Super
// Admin can never be switched off, and an HOD with "Send emails" reaches only their
// own department's candidates.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import request from 'supertest';
import type { Express } from 'express';
import { env } from '../../src/infrastructure/config/env.js';
import { prisma } from '../../src/infrastructure/db/prisma.js';
import { getRedis } from '../../src/infrastructure/redis/redis.js';
import { createApp } from '../../src/app.js';
import { FEATURES } from '@exam/shared';
import { createCandidate, createDrive } from './helpers.js';

const SA = { email: 'super@fc.test', password: 'super-pass-123' };
const HOD = { email: 'hod@fc.test', password: 'hod-pass-1234' };
const EV = { email: 'ev@fc.test', password: 'ev-pass-12345' };
let app: Express;
let sa: request.Agent;
let hod: request.Agent;
let ev: request.Agent;
let ownCandidate = '';
let otherCandidate = '';

async function signIn(creds: { email: string; password: string }) {
  const stale = [...(await getRedis().keys('exam:otp:cd:admin_login:*')), ...(await getRedis().keys('exam:rl:*'))];
  if (stale.length > 0) await getRedis().del(...stale);
  const agent = request.agent(app);
  const login = await agent.post('/api/admin/auth/login').send(creds);
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.equal((await agent.post('/api/admin/auth/verify-otp').send({ challengeId: login.body.data.challengeId, code: '123456' })).status, 200);
  return agent;
}

const set = (body: object) => sa.put('/api/admin/feature-control').send(body);

/** Every switch back to its default. */
async function restoreDefaults() {
  for (const f of FEATURES) for (const role of ['HOD', 'EVALUATOR'] as const) await set({ role, feature: f.key, enabled: f.defaults[role] });
}

before(async () => {
  assert.match(env.DATABASE_URL, /\/exam_test(\?|$)/);
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE admin_audit_logs, candidate_login_logs, activity_logs, candidate_status_history, email_dispatches, exam_attempts, project_submissions, candidate_accounts, candidates, questions, drives, colleges, exam_rounds, job_roles, admin_users, departments RESTART IDENTITY CASCADE',
  );
  await prisma.systemConfig.deleteMany({ where: { key: 'access.features' } });
  await getRedis().flushdb();
  const hash = (p: string) => bcrypt.hash(p, 4);
  const tech = await prisma.department.create({ data: { name: 'Technology' } });
  const ops = await prisma.department.create({ data: { name: 'Operations' } });
  await prisma.adminUser.create({ data: { email: SA.email, name: 'Fc Super', role: 'SUPER_ADMIN', passwordHash: await hash(SA.password) } });
  await prisma.adminUser.create({ data: { email: HOD.email, name: 'Fc Hod', role: 'HOD', departmentId: tech.id, mobile: '9876500001', passwordHash: await hash(HOD.password) } });
  await prisma.adminUser.create({ data: { email: EV.email, name: 'Fc Ev', role: 'EVALUATOR', mobile: '9876500002', passwordHash: await hash(EV.password) } });
  const own = await prisma.jobRole.create({ data: { name: 'Backend', departmentId: tech.id } });
  const other = await prisma.jobRole.create({ data: { name: 'Ops Analyst', departmentId: ops.id } });
  ownCandidate = (await createCandidate({ driveId: (await createDrive(own.id)).driveId, candidateCode: 'FC-1', fullName: 'Own One', email: 'own@fc.test' })).id;
  otherCandidate = (await createCandidate({ driveId: (await createDrive(other.id)).driveId, candidateCode: 'FC-2', fullName: 'Other One', email: 'other@fc.test' })).id;
  app = createApp();
  sa = await signIn(SA);
  hod = await signIn(HOD);
  ev = await signIn(EV);
});

after(async () => {
  await prisma.systemConfig.deleteMany({ where: { key: 'access.features' } });
  await prisma.$disconnect();
  await getRedis().quit();
});

test('the matrix starts at the defaults; only Super Admin may read or change it', async () => {
  const m = await sa.get('/api/admin/feature-control');
  assert.equal(m.status, 200, JSON.stringify(m.body));
  const byKey = Object.fromEntries(m.body.data.features.map((f: { key: string; roles: object }) => [f.key, f.roles]));
  assert.equal(m.body.data.features.length, 24);
  assert.deepEqual(byKey.CANDIDATE_EMAILS, { HOD: true, EVALUATOR: false });
  assert.deepEqual(byKey.SUBMISSIONS, { HOD: true, EVALUATOR: true });
  assert.deepEqual(byKey.PROCTORING, { HOD: true, EVALUATOR: false });
  assert.deepEqual(byKey.DASHBOARD, { HOD: false, EVALUATOR: true });
  assert.deepEqual(byKey.ADMIN_USERS, { HOD: false, EVALUATOR: false });
  assert.equal((await hod.get('/api/admin/feature-control')).status, 403);
  assert.equal((await hod.put('/api/admin/feature-control').send({ role: 'HOD', enabled: true })).status, 403);
  assert.equal((await set({ role: 'SUPER_ADMIN', enabled: false })).status, 400, 'Super Admin cannot be switched');
  const me = await hod.get('/api/admin/auth/me');
  assert.deepEqual(me.body.data.admin.features.sort(), [
    'ANALYTICS', 'CANDIDATES', 'CANDIDATE_EMAILS', 'CANDIDATE_IMPORT', 'DECISIONS', 'FEEDBACK', 'JOB_PROFILES', 'LEADERBOARD', 'PROCTORING', 'QUESTIONS', 'QUESTION_IMPORT', 'SECURITY_REPORTS', 'SUBMISSIONS',
  ]);
  assert.equal((await sa.get('/api/admin/auth/me')).body.data.admin.features.length, 24);
});

test('an HOD with "Send emails" reads templates and emails only their own department', async () => {
  assert.equal((await hod.get('/api/admin/email-templates')).status, 200);
  assert.equal((await hod.put('/api/admin/email-templates/SHORTLISTED').send({ subject: 'x' })).status, 403);
  const other = await hod.post('/api/admin/emails/send').send({ template: 'REJECTED', candidateIds: [otherCandidate] });
  assert.equal(other.status, 403, JSON.stringify(other.body));
  const own = await hod.post('/api/admin/emails/send').send({ template: 'REJECTED', candidateIds: [ownCandidate] });
  assert.notEqual(own.status, 403, JSON.stringify(own.body)); // 200, or 409 where email is not configured
  assert.equal((await hod.get('/api/admin/emails')).status, 403, 'an HOD lists one candidate at a time');
  assert.equal((await hod.get('/api/admin/emails').query({ candidateId: ownCandidate })).status, 200);
  assert.equal((await hod.get('/api/admin/emails').query({ candidateId: otherCandidate })).status, 403);
  assert.equal((await ev.get('/api/admin/email-templates')).status, 403, 'evaluators do not email by default');
});

test('switching a feature off closes it for that role only, and is audited', async () => {
  assert.equal((await set({ role: 'HOD', feature: 'CANDIDATE_EMAILS', enabled: false })).status, 200);
  assert.equal((await hod.post('/api/admin/emails/send').send({ template: 'REJECTED', candidateIds: [ownCandidate] })).status, 403);
  assert.equal((await hod.get('/api/admin/email-templates')).status, 403);
  assert.notEqual((await sa.post('/api/admin/emails/send').send({ template: 'REJECTED', candidateIds: [ownCandidate] })).status, 403, 'Super Admin keeps it');

  assert.equal((await set({ role: 'HOD', feature: 'CANDIDATES', enabled: false })).status, 200);
  assert.equal((await hod.get('/api/admin/candidates')).status, 403);
  assert.equal((await sa.get('/api/admin/candidates')).status, 200);

  assert.equal((await set({ role: 'EVALUATOR', enabled: false })).status, 200);
  assert.equal((await ev.get('/api/admin/dashboard')).status, 403);
  assert.equal((await ev.get('/api/admin/submissions')).status, 403);
  assert.deepEqual((await ev.get('/api/admin/auth/me')).body.data.admin.features, []);
  assert.equal((await hod.get('/api/admin/submissions')).status, 200, 'HOD switches are separate');

  assert.equal((await set({ role: 'EVALUATOR', enabled: true })).status, 200);
  assert.equal((await ev.get('/api/admin/dashboard')).status, 200);
  assert.equal((await ev.get('/api/admin/audit')).status, 200, 'All on gives every feature');
  await restoreDefaults();
  assert.equal((await hod.get('/api/admin/candidates')).status, 200);
  assert.equal((await ev.get('/api/admin/audit')).status, 403);
  assert.ok((await prisma.adminAuditLog.count({ where: { action: 'FEATURE_ACCESS_CHANGED' } })) >= 5);
});

test('any feature can be given to any role; Super-Admin-only areas follow their switch', async () => {
  assert.equal((await ev.get('/api/admin/audit')).status, 403);
  assert.equal((await ev.get('/api/admin/candidates')).status, 403);
  assert.equal((await set({ role: 'EVALUATOR', feature: 'AUDIT_LOG', enabled: true })).status, 200);
  assert.equal((await set({ role: 'EVALUATOR', feature: 'CANDIDATES', enabled: true })).status, 200);
  assert.equal((await ev.get('/api/admin/audit')).status, 200);
  assert.equal((await ev.get('/api/admin/candidates')).status, 200);
  assert.equal((await hod.get('/api/admin/dashboard')).status, 403);
  assert.equal((await set({ role: 'HOD', feature: 'DASHBOARD', enabled: true })).status, 200);
  assert.equal((await hod.get('/api/admin/dashboard')).status, 200);
  assert.equal((await hod.post('/api/admin/colleges').send({ name: 'Y College', shortCode: 'YC' })).status, 403);
  assert.equal((await hod.post('/api/admin/questions/import/confirm').send({})).status, 400, 'question import is on for HODs by default');
  assert.equal((await set({ role: 'HOD', feature: 'QUESTION_IMPORT', enabled: false })).status, 200);
  assert.equal((await hod.post('/api/admin/questions/import/confirm').send({})).status, 403);
  // Feature Control itself never moves.
  assert.equal((await ev.get('/api/admin/feature-control')).status, 403);
  await set({ role: 'EVALUATOR', feature: 'AUDIT_LOG', enabled: false });
  await set({ role: 'EVALUATOR', feature: 'CANDIDATES', enabled: false });
  await set({ role: 'HOD', feature: 'DASHBOARD', enabled: false });
  await set({ role: 'HOD', feature: 'QUESTION_IMPORT', enabled: true });
});

test('"Admin users" never lets a role create, promote to or edit a Super Admin, or edit itself', async () => {
  assert.equal((await set({ role: 'HOD', feature: 'ADMIN_USERS', enabled: true })).status, 200);
  const base = { name: 'New Ev', email: 'new-ev@fc.test', mobile: '9876500009', password: 'new-ev-pass-1' };
  assert.equal((await hod.post('/api/admin/users').send({ ...base, role: 'SUPER_ADMIN' })).status, 403);
  const made = await hod.post('/api/admin/users').send({ ...base, role: 'EVALUATOR' });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal((await hod.patch(`/api/admin/users/${made.body.data.id}`).send({ role: 'SUPER_ADMIN' })).status, 403);
  const saRow = await prisma.adminUser.findUniqueOrThrow({ where: { email: SA.email } });
  const hodRow = await prisma.adminUser.findUniqueOrThrow({ where: { email: HOD.email } });
  assert.equal((await hod.patch(`/api/admin/users/${saRow.id}`).send({ name: 'Renamed' })).status, 403);
  assert.equal((await hod.patch(`/api/admin/users/${hodRow.id}`).send({ name: 'Me' })).status, 403);
  assert.equal((await hod.patch(`/api/admin/users/${made.body.data.id}`).send({ name: 'Renamed Ev' })).status, 200);
  await set({ role: 'HOD', feature: 'ADMIN_USERS', enabled: false });
  assert.equal((await hod.get('/api/admin/users')).status, 403);
});
