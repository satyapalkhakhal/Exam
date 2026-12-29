// HR analytics (BRD 2.0) against exam_test: one round across two colleges, the
// drive filter, attendance rules, the ranking and its CSV, and the HOD scope.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import ExcelJS from 'exceljs';
import request from 'supertest';
import type { Express } from 'express';
import { env } from '../../src/infrastructure/config/env.js';
import { prisma } from '../../src/infrastructure/db/prisma.js';
import { getRedis } from '../../src/infrastructure/redis/redis.js';
import { createApp } from '../../src/app.js';
import { createCandidate, createDrive } from './helpers.js';

const PASS = 'analytics-pass-123';
let app: Express;
let sa: request.Agent;
let hod: request.Agent;
let evaluator: request.Agent;
let roundId = '';
let driveA = '';
let driveB = '';
let opsRound = '';
let opsDrive = '';
let mcqId = '';

async function signIn(email: string) {
  const stale = [...(await getRedis().keys('exam:otp:cd:*')), ...(await getRedis().keys('exam:rl:*'))];
  if (stale.length > 0) await getRedis().del(...stale);
  const agent = request.agent(app);
  const login = await agent.post('/api/admin/auth/login').send({ email, password: PASS });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.equal((await agent.post('/api/admin/auth/verify-otp').send({ challengeId: login.body.data.challengeId, code: '123456' })).status, 200);
  return agent;
}

async function add(code: string, driveId: string, marks: number | null, extra: { status?: 'SUBMITTED' | 'RESET' | 'IN_PROGRESS'; none?: boolean; eligible?: boolean; atsRequired?: boolean } = {}) {
  const c = await createCandidate({
    candidateCode: code, fullName: `Name ${code}`, email: `${code.toLowerCase()}@analytics.int.test`, mobile: `9${crypto.randomInt(100_000_000, 999_999_999)}`, driveId,
    xPercentage: 91.5, eligible: extra.eligible ?? true, atsRequired: extra.atsRequired ?? false,
  });
  if (extra.none) return;
  const status = extra.status ?? 'SUBMITTED';
  const startedAt = new Date(Date.now() - 3_600_000);
  await prisma.examAttempt.create({
    data: {
      candidateId: c.id, status, startedAt, endsAt: new Date(startedAt.getTime() + 3_600_000), submittedAt: status === 'SUBMITTED' ? new Date(startedAt.getTime() + 1_200_000) : null,
      activeSessionId: 's', startIp: '10.0.0.1', userAgent: 'test', maxMarks: 10, totalMarks: marks, percentage: marks === null ? null : marks * 10,
      ...(marks === null ? {} : { evaluation: { create: { status: 'SUBMITTED' } } }),
      questions: {
        create: [{
          questionId: mcqId, order: 1, typeSnapshot: 'MCQ', textSnapshot: 'Pick A', optionsSnapshot: ['A', 'B', 'C', 'D'], correctSnapshot: 0, maxMarksSnapshot: 10,
          answer: { create: { selectedOption: marks !== null && marks > 5 ? 0 : 1 } },
        }],
      },
    },
  });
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
  const passwordHash = await bcrypt.hash(PASS, 4);
  await prisma.adminUser.create({ data: { email: 'sa@analytics.int.test', name: 'S', role: 'SUPER_ADMIN', passwordHash } });
  await prisma.adminUser.create({ data: { email: 'hod@analytics.int.test', name: 'H', role: 'HOD', departmentId: tech.id, passwordHash } });
  await prisma.adminUser.create({ data: { email: 'ev@analytics.int.test', name: 'E', role: 'EVALUATOR', passwordHash } });
  const role = await prisma.jobRole.create({ data: { name: 'Backend Engineer', departmentId: tech.id } });
  const opsRole = await prisma.jobRole.create({ data: { name: 'Ops Analyst', departmentId: ops.id } });
  const a = await createDrive(role.id, { college: 'ANA', isOpen: true, windowEnd: new Date(Date.now() - 60_000) });
  const b = await createDrive(role.id, { college: 'ANB', isOpen: true });
  const o = await createDrive(opsRole.id, { college: 'ANO' });
  [roundId, driveA, driveB, opsRound, opsDrive] = [a.roundId, a.driveId, b.driveId, o.roundId, o.driveId];
  mcqId = (await prisma.question.create({ data: { roundId, type: 'MCQ', text: 'Pick A', options: ['A', 'B', 'C', 'D'], correctOption: 0, normalizedTextHash: 'h1', maxMarks: 10 } })).id;
  await add('AN-1', driveA, 9);
  await add('AN-2', driveB, 7);
  await add('AN-3', driveA, 7);
  await add('AN-4', driveB, 2);
  await add('AN-5', driveB, null);
  await add('AN-6', driveB, null, { status: 'IN_PROGRESS' });
  await add('AN-7', driveA, null, { none: true });
  await add('AN-8', driveB, null, { status: 'RESET' });
  await add('AN-9', driveA, null, { none: true, eligible: false });
  await add('AN-10', driveA, null, { none: true, atsRequired: true });
  app = createApp();
  sa = await signIn('sa@analytics.int.test');
  hod = await signIn('hod@analytics.int.test');
  evaluator = await signIn('ev@analytics.int.test');
});

after(async () => {
  await prisma.$disconnect();
  await getRedis().quit();
});

test('a round across colleges: attendance, scores, MCQ totals and question figures', async () => {
  const res = await sa.get('/api/admin/analytics').query({ roundId });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.data;
  // AN-9 (not eligible) and AN-10 (resume not screened) could never sit it; AN-8 was reset.
  assert.deepEqual([d.candidates, d.appeared, d.absent, d.notYetAppeared], [8, 6, 1, 1]);
  assert.deepEqual([d.submitted, d.evaluated], [5, 4]);
  assert.deepEqual(d.scorePct, { lowest: 20, average: 62.5, highest: 90 });
  assert.deepEqual(d.completionMinutes, { lowest: 20, average: 20, highest: 20 });
  assert.deepEqual(d.mcq, { correct: 3, incorrect: 2, unattempted: 0 });
  assert.equal(d.questions.length, 1);
  assert.equal(d.questions[0].accuracyPct, 60);
});

test('with ATS switched off, a candidate waiting for resume screening counts too', async () => {
  const candidates = async () => (await sa.get('/api/admin/analytics').query({ roundId })).body.data.candidates;
  const reported = async () => (await sa.get('/api/admin/analytics/report').query({ roundId })).body.data;
  try {
    assert.equal((await sa.put('/api/admin/ats-setting').send({ enabled: false })).status, 200);
    assert.equal(await candidates(), 9);
    assert.match(JSON.stringify(await reported()), /AN-10/);
  } finally {
    assert.equal((await sa.put('/api/admin/ats-setting').send({ enabled: true })).status, 200);
  }
  assert.equal(await candidates(), 8);
  assert.doesNotMatch(JSON.stringify(await reported()), /AN-10/);
});

test('a drive filter narrows it; a drive of another round is 404', async () => {
  const res = await sa.get('/api/admin/analytics').query({ roundId, driveId: driveA });
  assert.deepEqual([res.body.data.candidates, res.body.data.appeared, res.body.data.absent], [3, 2, 1]);
  assert.equal((await sa.get('/api/admin/analytics').query({ roundId, driveId: opsDrive })).status, 404);
  assert.equal((await sa.get('/api/admin/analytics')).status, 400);
});

test('top candidates: across colleges, ties share a rank, academics alongside', async () => {
  const res = await sa.get('/api/admin/analytics/top').query({ roundId, limit: 2 });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const { items, evaluated } = res.body.data;
  assert.equal(evaluated, 4);
  assert.deepEqual(items.map((i: { rank: number; candidateCode: string; collegeShortCode: string }) => [i.rank, i.candidateCode, i.collegeShortCode]), [[1, 'AN-1', 'ANA'], [2, 'AN-2', 'ANB'], [2, 'AN-3', 'ANA']]);
  assert.equal(items[0].xPercentage, 91.5);
  assert.equal(items[0].email, undefined);
  assert.equal((await sa.get('/api/admin/analytics/top').query({ roundId, limit: 0 })).status, 400);
});

test('top CSV: a row per listed candidate', async () => {
  const res = await sa.get('/api/admin/analytics/top.csv').query({ roundId, limit: 1 });
  assert.equal(res.status, 200);
  assert.match(res.headers['content-disposition']!, /filename="top-backend-engineer-round-1-\d{4}-\d{2}-\d{2}\.csv"/);
  const lines = res.text.trimEnd().split('\r\n');
  assert.equal(lines.length, 2);
  assert.match(lines[1]!, /^1,AN-1,Name AN-1,/);
});

const idOf = async (code: string) => (await prisma.candidate.findUniqueOrThrow({ where: { candidateCode: code } })).id;
const binary = (r: request.Response, cb: (err: Error | null, body: Buffer) => void) => {
  const chunks: Buffer[] = [];
  (r as unknown as NodeJS.ReadableStream).on('data', (c: Buffer) => chunks.push(c)).on('end', () => cb(null, Buffer.concat(chunks)));
};

test('candidate report: everyone who could sit it, ranked across the round; search, paging and drive filter', async () => {
  const get = async (q: object) => (await sa.get('/api/admin/analytics/report').query({ roundId, ...q })).body.data;
  const all = await get({});
  assert.deepEqual(all.items.map((i: { candidateCode: string; rank: number | null; examStatus: string }) => [i.candidateCode, i.rank, i.examStatus]), [
    ['AN-1', 1, 'SUBMITTED'], ['AN-2', 2, 'SUBMITTED'], ['AN-3', 2, 'SUBMITTED'], ['AN-4', 4, 'SUBMITTED'], ['AN-5', null, 'SUBMITTED'],
    ['AN-6', null, 'IN_PROGRESS'], ['AN-8', null, 'NOT_YET_APPEARED'], ['AN-7', null, 'ABSENT'],
  ]);
  assert.deepEqual([all.items[0].mcqAccuracyPct, all.items[0].minutesTaken, all.items[0].email], [100, 20, undefined]);
  const b = await get({ driveId: driveB });
  assert.deepEqual(b.items.slice(0, 2).map((i: { candidateCode: string; rank: number }) => [i.candidateCode, i.rank]), [['AN-2', 2], ['AN-4', 4]]);
  const page2 = await get({ page: 2, pageSize: 3 });
  assert.deepEqual([page2.total, page2.items[0].candidateCode], [8, 'AN-4']);
  assert.deepEqual((await get({ q: 'name an-3' })).items.length, 1);
  assert.equal((await sa.get('/api/admin/analytics/report').query({ roundId, driveId: opsDrive })).status, 404);
});

test('one candidate: figures, rank and questions; downloads open', async () => {
  const id = await idOf('AN-4');
  const res = await sa.get(`/api/admin/analytics/candidates/${id}/report`);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.data;
  assert.deepEqual([d.rank, d.rankedOutOf, d.totalMarks, d.jobRoleName, d.roundId], [4, 4, 2, 'Backend Engineer', roundId]);
  assert.deepEqual(d.questions.map((q: { outcome: string; text: string }) => [q.outcome, q.text]), [['INCORRECT', 'Pick A']]);
  assert.equal((await sa.get(`/api/admin/analytics/candidates/${await idOf('AN-9')}/report`)).status, 404, 'never eligible');
  assert.equal((await sa.get(`/api/admin/analytics/candidates/${crypto.randomUUID()}/report`)).status, 404);
  for (const [url, name, sheets, rows] of [
    [`/api/admin/analytics/candidates/${id}/report.xlsx`, /candidate-report-an-4-/, 2, 2],
    [`/api/admin/analytics/report.xlsx?roundId=${roundId}`, /candidate-report-backend-engineer-round-1-/, 2, 9],
  ] as const) {
    const x = await sa.get(url).buffer(true).parse(binary as never);
    assert.equal(x.status, 200);
    assert.match(x.headers['content-disposition']!, name);
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(x.body);
    assert.equal(wb.worksheets.length, sheets);
    assert.equal(wb.worksheets[0]!.rowCount, rows);
  }
  const csv = await sa.get('/api/admin/analytics/report.csv').query({ roundId });
  assert.equal(csv.text.trimEnd().split('\r\n').length, 9);
});

test('a project round is refused', async () => {
  const roleId = (await prisma.examRound.findUniqueOrThrow({ where: { id: opsRound } })).jobRoleId;
  const p = await createDrive(roleId, { roundNumber: 2, college: 'ANO' });
  await prisma.examRound.update({ where: { id: p.roundId }, data: { type: 'PROJECT' } });
  assert.equal((await sa.get('/api/admin/analytics').query({ roundId: p.roundId })).status, 400);
});

test('an HOD reads only their own department and has no CSV by default; evaluators are refused', async () => {
  assert.equal((await hod.get('/api/admin/analytics').query({ roundId })).status, 200);
  assert.equal((await hod.get('/api/admin/analytics/top').query({ roundId, driveId: driveB })).status, 200);
  assert.equal((await hod.get('/api/admin/analytics').query({ roundId: opsRound })).status, 403);
  assert.equal((await hod.get('/api/admin/analytics/top').query({ roundId: opsRound })).status, 403);
  assert.equal((await hod.get('/api/admin/analytics/top.csv').query({ roundId })).status, 403);
  assert.equal((await hod.get('/api/admin/analytics/report').query({ roundId })).status, 200);
  assert.equal((await hod.get('/api/admin/analytics/report').query({ roundId: opsRound })).status, 403);
  assert.equal((await hod.get('/api/admin/analytics/report.xlsx').query({ roundId })).status, 403);
  const other = await createCandidate({ candidateCode: 'OP-1', fullName: 'Ops One', email: 'op1@analytics.int.test', driveId: opsDrive });
  assert.equal((await sa.get(`/api/admin/analytics/candidates/${other.id}/report`)).status, 200);
  assert.equal((await hod.get(`/api/admin/analytics/candidates/${other.id}/report`)).status, 403);
  assert.equal((await hod.get(`/api/admin/analytics/candidates/${other.id}/report.xlsx`)).status, 403);
  assert.equal((await evaluator.get('/api/admin/analytics').query({ roundId })).status, 403);
  assert.equal((await request(app).get('/api/admin/analytics').query({ roundId })).status, 401);
});
