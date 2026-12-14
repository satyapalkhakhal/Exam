// Post-exam candidate feedback (BRD 2.0) end to end against exam_test: the
// candidate's one-per-attempt submit (NOT_SUBMITTED / FEEDBACK_EXISTS), the
// admin report with its cross-candidate summary and CSV, and the HOD scope
// (own department only; an out-of-department filter is 403; evaluators 403).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import type { Express } from 'express';
import { env } from '../../src/infrastructure/config/env.js';
import { prisma } from '../../src/infrastructure/db/prisma.js';
import { getRedis } from '../../src/infrastructure/redis/redis.js';
import { createApp } from '../../src/app.js';
import { createCandidate, createDrive } from './helpers.js';

const PASS = 'feedback-pass-123';
const mobile = () => `9${crypto.randomInt(100_000_000, 999_999_999)}`;
const GOOD = { overallRating: 5, difficulty: 'JUST_RIGHT', timeEnough: true, technicalIssues: false };

let app: Express;
let sa: request.Agent;
let hod: request.Agent;
let evaluator: request.Agent;
let techRoleId = '';
let techDriveId = '';
let opsRoleId = '';
let opsDriveId = '';
const cand: Record<string, { id: string; email: string; attemptId: string | null }> = {};
const agents: Record<string, request.Agent> = {};

async function clearLimits() {
  const stale = [...(await getRedis().keys('exam:otp:cd:*')), ...(await getRedis().keys('exam:rl:*'))];
  if (stale.length > 0) await getRedis().del(...stale);
}

async function adminSignIn(email: string) {
  await clearLimits();
  const agent = request.agent(app);
  const login = await agent.post('/api/admin/auth/login').send({ email, password: PASS });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const verify = await agent.post('/api/admin/auth/verify-otp').send({ challengeId: login.body.data.challengeId, code: '123456' });
  assert.equal(verify.status, 200, JSON.stringify(verify.body));
  return agent;
}

async function candidateSignIn(key: string) {
  const existing = agents[key];
  if (existing) return existing;
  await clearLimits();
  const agent = request.agent(app);
  const identifier = cand[key]!.email;
  assert.equal((await agent.post('/api/candidate/auth/request-otp').send({ identifier })).status, 200);
  assert.equal((await agent.post('/api/candidate/auth/verify-otp').send({ identifier, code: '123456' })).status, 200);
  const loc = await agent.post('/api/candidate/location').send({ stage: 'LOGIN', permission: 'GRANTED', latitude: 26.14, longitude: 91.73 });
  assert.equal(loc.status, 200, JSON.stringify(loc.body));
  agents[key] = agent;
  return agent;
}

async function addCandidate(key: string, driveId: string, status: 'SUBMITTED' | 'AUTO_SUBMITTED' | 'IN_PROGRESS' | 'RESET' | null, minutesAgo = 0) {
  const email = `${key}@feedback.int.test`;
  const c = await createCandidate({ candidateCode: `FB-${key.toUpperCase()}`, fullName: `Fb ${key}`, email, mobile: mobile(), driveId });
  let attemptId: string | null = null;
  if (status) {
    const at = new Date(Date.now() - minutesAgo * 60_000);
    const attempt = await prisma.examAttempt.create({
      data: {
        candidateId: c.id, status, startedAt: new Date(at.getTime() - 3_600_000), endsAt: new Date(at.getTime() + 3_600_000),
        submittedAt: status === 'IN_PROGRESS' || status === 'RESET' ? null : at, activeSessionId: 's', startIp: '10.0.0.1', userAgent: 'test', maxMarks: 10,
      },
    });
    attemptId = attempt.id;
  }
  cand[key] = { id: c.id, email, attemptId };
}

before(async () => {
  assert.match(env.DATABASE_URL, /\/exam_test(\?|$)/);
  assert.match(env.REDIS_URL, /\/15$/);
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE admin_audit_logs, candidate_login_logs, activity_logs, candidate_status_history, email_dispatches, exam_feedback, exam_attempts, project_submissions, candidate_accounts, candidates, questions, drives, colleges, exam_rounds, job_roles, admin_users, departments RESTART IDENTITY CASCADE',
  );
  await getRedis().flushdb();
  const tech = await prisma.department.create({ data: { name: 'Technology' } });
  const ops = await prisma.department.create({ data: { name: 'Operations' } });
  const hash = await bcrypt.hash(PASS, 4);
  await prisma.adminUser.create({ data: { email: 'sa@feedback.int.test', name: 'FB Super', role: 'SUPER_ADMIN', passwordHash: hash } });
  await prisma.adminUser.create({ data: { email: 'hod@feedback.int.test', name: 'FB Hod', role: 'HOD', departmentId: tech.id, passwordHash: hash } });
  await prisma.adminUser.create({ data: { email: 'eval@feedback.int.test', name: 'FB Eval', role: 'EVALUATOR', passwordHash: hash } });
  techRoleId = (await prisma.jobRole.create({ data: { name: 'Backend Engineer', departmentId: tech.id } })).id;
  opsRoleId = (await prisma.jobRole.create({ data: { name: 'Ops Analyst', departmentId: ops.id } })).id;
  techDriveId = (await createDrive(techRoleId, { college: 'FBT' })).driveId;
  opsDriveId = (await createDrive(opsRoleId, { college: 'FBO' })).driveId;
  await addCandidate('a', techDriveId, 'SUBMITTED', 30);
  await addCandidate('b', techDriveId, 'AUTO_SUBMITTED', 20);
  await addCandidate('c', opsDriveId, 'SUBMITTED', 10);
  await addCandidate('running', techDriveId, 'IN_PROGRESS');
  await addCandidate('reset', techDriveId, 'RESET');
  await addCandidate('none', techDriveId, null);
  app = createApp();
  sa = await adminSignIn('sa@feedback.int.test');
  hod = await adminSignIn('hod@feedback.int.test');
  evaluator = await adminSignIn('eval@feedback.int.test');
});

after(async () => {
  await prisma.$disconnect();
  await getRedis().quit();
});

const url = (key: string) => `/api/candidate/exams/${cand[key]!.id}/feedback`;

test('feedback needs a signed-in candidate and their own application', async () => {
  assert.equal((await request(app).post(url('a')).send(GOOD)).status, 401);
  const b = await candidateSignIn('b');
  assert.equal((await b.post(url('a')).send(GOOD)).status, 404);
});

test('no submitted attempt (in progress, reset or none) is 409 NOT_SUBMITTED', async () => {
  for (const key of ['running', 'reset', 'none']) {
    const res = await (await candidateSignIn(key)).post(url(key)).send(GOOD);
    assert.equal(res.status, 409, `${key}: ${JSON.stringify(res.body)}`);
    assert.equal(res.body.error.code, 'NOT_SUBMITTED');
  }
  assert.equal(await prisma.examFeedback.count(), 0);
});

test('the body is validated', async () => {
  const a = await candidateSignIn('a');
  for (const bad of [{ ...GOOD, overallRating: 0 }, { ...GOOD, overallRating: 6 }, { ...GOOD, difficulty: 'EASY' }, { ...GOOD, comments: 'x'.repeat(2001) }, { overallRating: 5 }]) {
    assert.equal((await a.post(url('a')).send(bad)).status, 400, JSON.stringify(bad));
  }
  assert.equal(await prisma.examFeedback.count(), 0);
});

test('a submitted candidate sends feedback once; summary then says feedbackGiven; a repeat is 409 FEEDBACK_EXISTS', async () => {
  const a = await candidateSignIn('a');
  assert.equal((await a.get(`/api/candidate/exams/${cand.a!.id}/summary`)).body.data.feedbackGiven, false);
  const res = await a.post(url('a')).send({ ...GOOD, overallRating: 4, technicalIssues: false, technicalIssueDetails: 'should be dropped', comments: '=HYPERLINK("http://x")' });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  assert.deepEqual(res.body, { success: true, data: { ok: true } });
  const row = await prisma.examFeedback.findUniqueOrThrow({ where: { attemptId: cand.a!.attemptId! } });
  assert.equal(row.candidateId, cand.a!.id);
  assert.equal(row.technicalIssueDetails, null);
  assert.equal((await a.get(`/api/candidate/exams/${cand.a!.id}/summary`)).body.data.feedbackGiven, true);
  const again = await a.post(url('a')).send(GOOD);
  assert.equal(again.status, 409);
  assert.equal(again.body.error.code, 'FEEDBACK_EXISTS');
  assert.equal(await prisma.examFeedback.count(), 1);
});

test('two simultaneous submits: exactly one wins, the other is FEEDBACK_EXISTS', async () => {
  const b = await candidateSignIn('b');
  const [x, y] = await Promise.all([b.post(url('b')).send({ ...GOOD, overallRating: 3 }), b.post(url('b')).send({ ...GOOD, overallRating: 2 })]);
  assert.deepEqual([x.status, y.status].sort(), [201, 409]);
  assert.equal([x, y].find((r) => r.status === 409)!.body.error.code, 'FEEDBACK_EXISTS');
  assert.equal(await prisma.examFeedback.count({ where: { attemptId: cand.b!.attemptId! } }), 1);
  await prisma.examFeedback.update({ where: { attemptId: cand.b!.attemptId! }, data: { overallRating: 3 } });
});

test('the database refuses a rating outside 1..5', async () => {
  await assert.rejects(
    prisma.examFeedback.create({ data: { attemptId: cand.c!.attemptId!, candidateId: cand.c!.id, overallRating: 6, difficulty: 'TOO_HARD', timeEnough: true, technicalIssues: false } }),
  );
});

test('Super Admin sees every row newest first with a summary over all of them', async () => {
  const c = await candidateSignIn('c');
  assert.equal((await c.post(url('c')).send({ overallRating: 1, difficulty: 'TOO_HARD', timeEnough: false, technicalIssues: true, technicalIssueDetails: 'Page froze' })).status, 201);
  const res = await sa.get('/api/admin/feedback').query({ page: 1, pageSize: 2 });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.data;
  assert.equal(d.total, 3);
  assert.equal(d.items.length, 2);
  assert.deepEqual([d.page, d.pageSize], [1, 2]);
  assert.equal(d.items[0].candidateCode, 'FB-C');
  assert.equal(d.items[0].candidateId, cand.c!.id);
  assert.equal(d.items[0].roundNumber, 1);
  assert.equal(d.items[0].jobRoleName, 'Ops Analyst');
  assert.match(d.items[0].driveName, /^Ops Analyst · Round 1 · FBO · /);
  assert.equal(d.items[0].technicalIssueDetails, 'Page froze');
  assert.equal(d.summary.count, 3);
  assert.equal(d.summary.averageRating, 2.67);
  assert.deepEqual(d.summary.ratingCounts, [1, 0, 1, 1, 0]);
  assert.deepEqual(d.summary.difficulty, { TOO_EASY: 0, JUST_RIGHT: 2, TOO_HARD: 1 });
  assert.deepEqual(d.summary.timeEnough, { yes: 2, no: 1 });
  assert.deepEqual(d.summary.technicalIssues, { yes: 1, no: 2 });
  const page2 = await sa.get('/api/admin/feedback').query({ page: 2, pageSize: 2 });
  assert.equal(page2.body.data.items.length, 1);
  assert.equal(page2.body.data.summary.count, 3);
  const filtered = await sa.get('/api/admin/feedback').query({ jobRoleId: techRoleId });
  assert.equal(filtered.body.data.total, 2);
  assert.equal((await sa.get('/api/admin/feedback').query({ driveId: opsDriveId })).body.data.total, 1);
});

test('CSV export: BOM, agreed columns, labels, formula guard', async () => {
  const res = await sa.get('/api/admin/feedback/export.csv').buffer(true).parse((r, cb) => {
    let s = '';
    r.setEncoding('utf8');
    r.on('data', (c: string) => (s += c));
    r.on('end', () => cb(null, s));
  });
  assert.equal(res.status, 200);
  assert.match(res.headers['content-type']!, /^text\/csv/);
  assert.match(res.headers['content-disposition']!, /^attachment; filename="exam-feedback-\d{4}-\d{2}-\d{2}\.csv"$/);
  const text = res.body as string;
  assert.ok(text.startsWith('﻿'));
  const lines = text.slice(1).trimEnd().split('\r\n');
  assert.equal(lines[0], 'Submitted at,Candidate code,Name,Job profile,Round,Drive,Rating,Difficulty,Time enough,Technical issues,Issue details,Comments');
  assert.equal(lines.length, 4);
  assert.match(lines[1]!, /,FB-C,Fb c,Ops Analyst,1,.+,1,Too hard,No,Yes,Page froze,$/);
  assert.ok(text.includes(`"'=HYPERLINK(""http://x"")"`), 'the formula in comments is neutralised');
  const filtered = await sa.get('/api/admin/feedback/export.csv').query({ jobRoleId: opsRoleId });
  assert.equal(filtered.text.trimEnd().split('\r\n').length, 2);
});

test('an HOD sees only their own department; summary and CSV are scoped too', async () => {
  const res = await hod.get('/api/admin/feedback');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.total, 2);
  assert.deepEqual(res.body.data.items.map((i: { candidateCode: string }) => i.candidateCode).sort(), ['FB-A', 'FB-B']);
  assert.equal(res.body.data.summary.count, 2);
  assert.equal((await hod.get('/api/admin/feedback').query({ jobRoleId: techRoleId, driveId: techDriveId })).body.data.total, 2);
  const csv = await hod.get('/api/admin/feedback/export.csv');
  assert.equal(csv.status, 200);
  assert.ok(!csv.text.includes('FB-C'));
  assert.ok(csv.text.includes('FB-A'));
});

test('an HOD filtering by another department job profile or drive is 403 (both endpoints)', async () => {
  for (const path of ['/api/admin/feedback', '/api/admin/feedback/export.csv']) {
    assert.equal((await hod.get(path).query({ jobRoleId: opsRoleId })).status, 403, path);
    assert.equal((await hod.get(path).query({ driveId: opsDriveId })).status, 403, path);
  }
});

test('evaluators are 403, anonymous is 401', async () => {
  assert.equal((await evaluator.get('/api/admin/feedback')).status, 403);
  assert.equal((await evaluator.get('/api/admin/feedback/export.csv')).status, 403);
  assert.equal((await request(app).get('/api/admin/feedback')).status, 401);
});
