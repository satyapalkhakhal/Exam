// HOD module (BRD 2.0) end to end against exam_test: departments, HOD users,
// department-scoped job profiles, rounds, questions and leaderboard, and the
// rule that only a department's HOD qualifies its candidates (an interview
// round needs no evaluation; HODs send emails only while Feature Control allows it).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import request from 'supertest';
import type { Express } from 'express';
import { env } from '../../src/infrastructure/config/env.js';
import { prisma } from '../../src/infrastructure/db/prisma.js';
import { getRedis } from '../../src/infrastructure/redis/redis.js';
import { createApp } from '../../src/app.js';
import { createCandidate, createDrive } from './helpers.js';

const SA = { email: 'super@hod.test', password: 'super-pass-123' };
const HOD = { email: 'hod@hod.test', password: 'hod-pass-1234' };
let app: Express;
let sa: request.Agent;
let hod: request.Agent;
let techId = '';
let opsId = '';

async function signIn(creds: { email: string; password: string }) {
  const stale = [...(await getRedis().keys('exam:otp:cd:admin_login:*')), ...(await getRedis().keys('exam:rl:*'))];
  if (stale.length > 0) await getRedis().del(...stale);
  const agent = request.agent(app);
  const login = await agent.post('/api/admin/auth/login').send(creds);
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const verify = await agent.post('/api/admin/auth/verify-otp').send({ challengeId: login.body.data.challengeId, code: '123456' });
  assert.equal(verify.status, 200, JSON.stringify(verify.body));
  return agent;
}

before(async () => {
  assert.match(env.DATABASE_URL, /\/exam_test(\?|$)/);
  assert.match(env.REDIS_URL, /\/15$/);
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE admin_audit_logs, candidate_login_logs, activity_logs, candidate_status_history, email_dispatches, exam_attempts, project_submissions, candidate_accounts, candidates, questions, drives, colleges, exam_rounds, job_roles, admin_users, departments RESTART IDENTITY CASCADE',
  );
  await getRedis().flushdb();
  await prisma.adminUser.create({ data: { email: SA.email, name: 'Hod Super', role: 'SUPER_ADMIN', passwordHash: await bcrypt.hash(SA.password, 4) } });
  app = createApp();
  sa = await signIn(SA);
});

after(async () => {
  await prisma.$disconnect();
  await getRedis().quit();
});

test('Super Admin manages departments; names are unique case-insensitively', async () => {
  const tech = await sa.post('/api/admin/departments').send({ name: 'Technology' });
  assert.equal(tech.status, 201, JSON.stringify(tech.body));
  techId = tech.body.data.id;
  opsId = (await sa.post('/api/admin/departments').send({ name: 'Operations' })).body.data.id;
  assert.equal((await sa.post('/api/admin/departments').send({ name: 'technology' })).status, 409);
  const list = await sa.get('/api/admin/departments');
  assert.deepEqual(list.body.data.map((d: { name: string }) => d.name), ['Operations', 'Technology']);
});

test('an HOD needs a department; /me carries it; the department cannot be deactivated while the HOD is active', async () => {
  const base = { name: 'Tech HOD', email: HOD.email, mobile: '9876543210', password: HOD.password, role: 'HOD' };
  assert.equal((await sa.post('/api/admin/users').send(base)).status, 400);
  const created = await sa.post('/api/admin/users').send({ ...base, departmentId: techId });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.deepEqual(created.body.data.department, { id: techId, name: 'Technology' });
  hod = await signIn(HOD);
  const me = await hod.get('/api/admin/auth/me');
  assert.deepEqual(me.body.data.admin.department, { id: techId, name: 'Technology' });
  assert.equal((await sa.patch(`/api/admin/departments/${techId}`).send({ active: false })).status, 409);
  const mine = await hod.get('/api/admin/departments');
  assert.deepEqual(mine.body.data.map((d: { id: string }) => d.id), [techId]);
  assert.equal((await hod.post('/api/admin/departments').send({ name: 'X' })).status, 403);
});

let ownRoleId = '';
let otherRoleId = '';

test('HOD creates job profiles in their own department only and sees only those', async () => {
  const own = await hod.post('/api/admin/roles').send({ description: 'Build and run backend services with Node.js, PostgreSQL and Redis for the hiring team.', name: 'Backend Engineer', type: 'PLACEMENT' });
  assert.equal(own.status, 201, JSON.stringify(own.body));
  assert.equal(own.body.data.department.id, techId);
  ownRoleId = own.body.data.id;
  assert.equal((await hod.post('/api/admin/roles').send({ description: 'Build and run backend services with Node.js, PostgreSQL and Redis for the hiring team.', name: 'Ops Analyst', type: 'PLACEMENT', departmentId: opsId })).status, 403);
  const other = await sa.post('/api/admin/roles').send({ description: 'Build and run backend services with Node.js, PostgreSQL and Redis for the hiring team.', name: 'Ops Analyst', type: 'PLACEMENT', departmentId: opsId });
  assert.equal(other.status, 201);
  otherRoleId = other.body.data.id;
  await sa.post('/api/admin/roles').send({ description: 'Build and run backend services with Node.js, PostgreSQL and Redis for the hiring team.', name: 'Legacy', type: 'PLACEMENT' });

  const list = await hod.get('/api/admin/roles');
  assert.deepEqual(list.body.data.map((r: { name: string }) => r.name), ['Backend Engineer']);
  assert.equal((await sa.get('/api/admin/roles')).body.data.length, 3);
  assert.equal((await hod.patch(`/api/admin/roles/${otherRoleId}`).send({ name: 'Mine now' })).status, 403);
  assert.equal((await hod.patch(`/api/admin/roles/${ownRoleId}`).send({ name: 'Backend Developer' })).status, 200);
  assert.equal((await hod.patch(`/api/admin/roles/${ownRoleId}`).send({ departmentId: opsId })).status, 403);
});

test('HOD adds rounds (incl. an interview round) and questions in their department only', async () => {
  const r2 = await hod.post(`/api/admin/roles/${ownRoleId}/rounds`).send({ name: 'Technical test' });
  assert.equal(r2.status, 201, JSON.stringify(r2.body));
  const r3 = await hod.post(`/api/admin/roles/${ownRoleId}/rounds`).send({ name: 'Face-to-face', type: 'INTERVIEW' });
  assert.equal(r3.status, 201);
  assert.equal(r3.body.data.type, 'INTERVIEW');
  assert.equal((await hod.post(`/api/admin/roles/${otherRoleId}/rounds`).send({})).status, 403);

  const q = { roundId: r2.body.data.id, type: 'WRITTEN', questionText: 'Explain database indexes.', maxMarks: 10 };
  const created = await hod.post('/api/admin/questions').send(q);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal((await hod.get('/api/admin/questions').query({ roundId: r2.body.data.id })).status, 200);
  assert.equal((await hod.post('/api/admin/questions').send({ ...q, roundId: r3.body.data.id })).status, 409);
  const otherRound = await prisma.examRound.findFirstOrThrow({ where: { jobRoleId: otherRoleId } });
  assert.equal((await hod.post('/api/admin/questions').send({ ...q, roundId: otherRound.id })).status, 403);
  assert.equal((await hod.get('/api/admin/questions').query({ roundId: otherRound.id })).status, 403);
});

test('HR-only areas stay closed to an HOD', async () => {
  assert.equal((await hod.post('/api/admin/colleges').send({ name: 'X College', shortCode: 'XC' })).status, 403);
  assert.equal((await hod.post('/api/admin/email-templates/SHORTLISTED/reset')).status, 403);
  assert.equal((await hod.get('/api/admin/dashboard')).status, 403);
});

test('a Super Admin decides whether an HOD may add drives: off-campus only, own department only', async () => {
  const hodRow = await prisma.adminUser.findUniqueOrThrow({ where: { email: HOD.email } });
  const ownRound = await prisma.examRound.findFirstOrThrow({ where: { jobRoleId: ownRoleId, roundNumber: 1 } });
  const otherRound = await prisma.examRound.findFirstOrThrow({ where: { jobRoleId: otherRoleId, roundNumber: 1 } });
  const offCampus = { collegeId: null, batch: 'Hod Dec 2026' };

  // Off by default.
  const denied = await hod.post(`/api/admin/rounds/${ownRound.id}/drives`).send(offCampus);
  assert.equal(denied.status, 403, JSON.stringify(denied.body));
  assert.equal((await hod.get('/api/admin/auth/me')).body.data.admin.canAddDrives, false);

  const granted = await sa.patch(`/api/admin/users/${hodRow.id}`).send({ canAddDrives: true });
  assert.equal(granted.status, 200, JSON.stringify(granted.body));
  assert.equal(granted.body.data.canAddDrives, true);
  assert.equal((await hod.get('/api/admin/auth/me')).body.data.admin.canAddDrives, true);

  const created = await hod.post(`/api/admin/rounds/${ownRound.id}/drives`).send(offCampus);
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.data.college, null);
  // A college drive stays with HR; another department's round stays closed.
  const college = await sa.post('/api/admin/colleges').send({ name: 'Hod Test College', shortCode: 'HTC' });
  assert.equal(college.status, 201, JSON.stringify(college.body));
  assert.equal((await hod.post(`/api/admin/rounds/${ownRound.id}/drives`).send({ collegeId: college.body.data.id, batch: 'Hod Dec 2026' })).status, 403);
  assert.equal((await hod.post(`/api/admin/rounds/${otherRound.id}/drives`).send(offCampus)).status, 403);
  // Editing drives stays with HR.
  assert.equal((await hod.patch(`/api/admin/drives/${created.body.data.id}`).send({ isOpen: true })).status, 403);

  // Revoked: refused on the very next request; leaving HOD clears the flag too.
  await sa.patch(`/api/admin/users/${hodRow.id}`).send({ canAddDrives: false });
  assert.equal((await hod.post(`/api/admin/rounds/${ownRound.id}/drives`).send({ collegeId: null, batch: 'Hod Jan 2027' })).status, 403);
  const evaluator = await sa.post('/api/admin/users').send({ name: 'Ev', email: 'ev-drives@hod.test', mobile: '9876543211', password: 'ev-pass-1234', role: 'EVALUATOR', canAddDrives: true });
  assert.equal(evaluator.status, 201, JSON.stringify(evaluator.body));
  assert.equal(evaluator.body.data.canAddDrives, false);
});

test('only the HOD qualifies an interview-round candidate; Super Admin gets HOD_DECIDES; no evaluation needed', async () => {
  const interview = await prisma.examRound.findFirstOrThrow({ where: { jobRoleId: ownRoleId, type: 'INTERVIEW' } });
  const { driveId } = await createDrive(ownRoleId, { roundNumber: interview.roundNumber, college: 'HOD' });
  const c = await createCandidate({ driveId, candidateCode: 'HOD-0001', fullName: 'Asha Rao', email: 'asha@hod.test' });

  const board = await hod.get('/api/admin/leaderboard').query({ driveId });
  assert.equal(board.status, 200, JSON.stringify(board.body));
  assert.deepEqual(board.body.data.items.map((r: { candidateCode: string }) => r.candidateCode), ['HOD-0001']);

  const bySa = await sa.post('/api/admin/candidates/bulk/result').send({ candidateIds: [c.id], decision: 'SHORTLISTED', sendEmail: false });
  assert.equal(bySa.body.data.updated, 0);
  assert.equal(bySa.body.data.skipped[0].reason, 'HOD_DECIDES');
  assert.equal((await sa.post(`/api/admin/candidates/${c.id}/decision`).send({ decision: 'SHORTLISTED' })).status, 403);

  assert.equal((await sa.put('/api/admin/feature-control').send({ role: 'HOD', feature: 'CANDIDATE_EMAILS', enabled: false })).status, 200);
  assert.equal((await hod.post('/api/admin/candidates/bulk/result').send({ candidateIds: [c.id], decision: 'SHORTLISTED', sendEmail: true })).status, 400);
  assert.equal((await sa.put('/api/admin/feature-control').send({ role: 'HOD', feature: 'CANDIDATE_EMAILS', enabled: true })).status, 200);
  const ok = await hod.post(`/api/admin/candidates/${c.id}/decision`).send({ decision: 'SHORTLISTED' });
  assert.equal(ok.status, 200, JSON.stringify(ok.body));
  assert.equal((await prisma.candidate.findUniqueOrThrow({ where: { id: c.id } })).result, 'SHORTLISTED');
});

test("an HOD cannot see or decide another department's candidates", async () => {
  const { driveId } = await createDrive(otherRoleId, { college: 'OPS' });
  const c = await createCandidate({ driveId, candidateCode: 'OPS-0001', fullName: 'Ravi K', email: 'ravi@hod.test' });
  const list = await hod.get('/api/admin/candidates').query({ pageSize: 100 });
  assert.equal(list.status, 200, JSON.stringify(list.body));
  assert.ok(list.body.data.items.every((r: { id: string }) => r.id !== c.id));
  assert.equal((await hod.get(`/api/admin/candidates/${c.id}`)).status, 403);
  assert.equal((await hod.patch(`/api/admin/candidates/${c.id}`).send({ fullName: 'Changed Name' })).status, 403);
  assert.equal((await hod.get(`/api/admin/candidates/${c.id}/contact`)).status, 403);
  assert.equal((await hod.get(`/api/admin/candidates/${c.id}/project.zip`)).status, 403);
  assert.equal((await hod.get(`/api/admin/candidates/${c.id}/project/document`)).status, 403);
  assert.equal((await hod.get(`/api/admin/candidates/${c.id}/project/download`)).status, 403);
  assert.equal((await hod.get(`/api/admin/candidates/${c.id}/project/files`)).status, 403);
  assert.equal((await hod.get(`/api/admin/candidates/${c.id}/project/file`).query({ path: 'a.txt' })).status, 403);
  assert.equal((await hod.post('/api/admin/candidates').send({ fullName: 'Off Dept', email: 'off@hod.test', driveId })).status, 403);
  const own = await createDrive(ownRoleId, { college: 'OWN' });
  assert.equal((await hod.post('/api/admin/candidates/bulk/move').send({ candidateIds: [c.id], driveId: own.driveId })).status, 403);
  assert.equal((await hod.get('/api/admin/leaderboard').query({ driveId })).status, 403);
  assert.equal((await hod.post(`/api/admin/candidates/${c.id}/decision`).send({ decision: 'REJECTED' })).status, 403);
  const bulk = await hod.post('/api/admin/candidates/bulk/result').send({ candidateIds: [c.id], decision: 'REJECTED', sendEmail: false });
  assert.equal(bulk.body.data.skipped[0].reason, 'OTHER_DEPARTMENT');
});

test("an HOD manages their own department's candidates, incl. off-campus sources", async () => {
  const { driveId } = await createDrive(ownRoleId, { college: 'REF' });
  const created = await hod
    .post('/api/admin/candidates')
    .send({ fullName: 'Neha Lateral', email: 'neha@hod.test', driveId, source: 'INTERNAL_REFERENCE', sourceDetail: 'EMP-1042' });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.equal(created.body.data.source, 'INTERNAL_REFERENCE');
  assert.equal(created.body.data.sourceDetail, 'EMP-1042');
  assert.equal(created.body.data.xPercentage, null);

  const list = await hod.get('/api/admin/candidates').query({ source: 'INTERNAL_REFERENCE' });
  assert.equal(list.status, 200);
  assert.deepEqual(list.body.data.items.map((r: { id: string }) => r.id), [created.body.data.id]);
  assert.equal((await hod.get(`/api/admin/candidates/${created.body.data.id}`)).status, 200);

  const back = await hod.patch(`/api/admin/candidates/${created.body.data.id}`).send({ source: 'CAMPUS' });
  assert.equal(back.status, 200, JSON.stringify(back.body));
  assert.equal(back.body.data.sourceDetail, null);
  assert.equal((await hod.get('/api/admin/colleges')).status, 200);
});

test('a Super Admin may lead a department: listed as its head and qualifies its candidates', async () => {
  const lead = { email: 'lead@hod.test', password: 'lead-pass-1234' };
  const created = await sa
    .post('/api/admin/users')
    .send({ name: 'Ops Lead', email: lead.email, mobile: '9876543299', password: lead.password, role: 'SUPER_ADMIN', departmentId: opsId });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  assert.deepEqual(created.body.data.department, { id: opsId, name: 'Operations' });
  const depts = await sa.get('/api/admin/departments');
  const ops = depts.body.data.find((d: { id: string }) => d.id === opsId);
  assert.deepEqual(ops.hods.map((h: { name: string }) => h.name), ['Ops Lead']);

  const leader = await signIn(lead);
  const { driveId } = await createDrive(otherRoleId, { college: 'OPL' });
  const c = await createCandidate({ driveId, candidateCode: 'OPL-0001', fullName: 'Meera S', email: 'meera@hod.test' });
  // Not yet decidable (no evaluation), but the department rule lets the leading Super Admin through.
  const byLead = await leader.post('/api/admin/candidates/bulk/result').send({ candidateIds: [c.id], decision: 'SHORTLISTED', sendEmail: false });
  assert.equal(byLead.status, 200, JSON.stringify(byLead.body));
  assert.ok(!['HOD_DECIDES', 'OTHER_DEPARTMENT'].includes(byLead.body.data.skipped[0]?.reason), JSON.stringify(byLead.body));
  const bySa = await sa.post('/api/admin/candidates/bulk/result').send({ candidateIds: [c.id], decision: 'SHORTLISTED', sendEmail: false });
  assert.equal(bySa.body.data.skipped[0].reason, 'HOD_DECIDES');
  // A leading Super Admin keeps full access to other departments' candidates.
  assert.equal((await leader.get('/api/admin/candidates').query({ pageSize: 100 })).status, 200);

  // null: stops leading. An Evaluator can never lead one.
  const cleared = await sa.patch(`/api/admin/users/${created.body.data.id}`).send({ departmentId: null });
  assert.equal(cleared.status, 200, JSON.stringify(cleared.body));
  assert.equal(cleared.body.data.department, null);
  const demoted = await sa.patch(`/api/admin/users/${created.body.data.id}`).send({ departmentId: opsId, role: 'EVALUATOR' });
  assert.equal(demoted.status, 200, JSON.stringify(demoted.body));
  assert.equal(demoted.body.data.department, null);
});
