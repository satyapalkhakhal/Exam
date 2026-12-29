// The security report (BRD 2.0) against exam_test: a shared network across departments,
// nearby starts, device changes, the Excel file, and the HOD scope.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import ExcelJS from 'exceljs';
import request from 'supertest';
import type { Express } from 'express';
import { env } from '../../src/infrastructure/config/env.js';
import { prisma } from '../../src/infrastructure/db/prisma.js';
import { getRedis } from '../../src/infrastructure/redis/redis.js';
import { createApp } from '../../src/app.js';
import { createCandidate, createDrive } from './helpers.js';

const PASS = 'security-pass-123';
const LAB = '203.0.113.7';
let app: Express;
let sa: request.Agent;
let hod: request.Agent;
let evaluator: request.Agent;
let roundId = '';
let driveA = '';
let opsRound = '';
let opsDrive = '';

async function signIn(email: string) {
  const stale = [...(await getRedis().keys('exam:otp:cd:*')), ...(await getRedis().keys('exam:rl:*'))];
  if (stale.length > 0) await getRedis().del(...stale);
  const agent = request.agent(app);
  const login = await agent.post('/api/admin/auth/login').send({ email, password: PASS });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.equal((await agent.post('/api/admin/auth/verify-otp').send({ challengeId: login.body.data.challengeId, code: '123456' })).status, 200);
  return agent;
}

async function add(code: string, driveId: string, p: { ip: string; lat?: number; status?: 'SUBMITTED' | 'RESET'; pauseCount?: number; events?: [type: string, min: number, ip: string, ua: string, onAttempt?: boolean][] }) {
  const c = await createCandidate({ candidateCode: code, fullName: `Name ${code}`, email: `${code.toLowerCase()}@security.int.test`, driveId });
  const startedAt = new Date(Date.now() - 3_600_000);
  const min = (m: number) => new Date(startedAt.getTime() + m * 60_000);
  const status = p.status ?? 'SUBMITTED';
  const a = await prisma.examAttempt.create({
    data: { candidateId: c.id, status, startedAt, endsAt: min(60), submittedAt: min(30), activeSessionId: 's', startIp: p.ip, userAgent: 'ua-1', maxMarks: 10, pauseCount: p.pauseCount ?? 0 },
  });
  await prisma.candidateLoginLog.create({
    data: { candidateId: c.id, stage: 'EXAM_START', permission: 'GRANTED', latitude: p.lat ?? 10, longitude: 77, ip: p.ip, userAgent: 'ua-1', browser: 'Chrome', os: 'Windows', deviceType: 'desktop', createdAt: startedAt },
  });
  for (const [eventType, m, ip, userAgent, onAttempt = true] of p.events ?? []) {
    await prisma.activityLog.create({ data: { candidateId: c.id, attemptId: onAttempt ? a.id : null, eventType, ip, userAgent, createdAt: min(m) } });
  }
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
  await prisma.adminUser.create({ data: { email: 'sa@security.int.test', name: 'S', role: 'SUPER_ADMIN', passwordHash } });
  await prisma.adminUser.create({ data: { email: 'hod@security.int.test', name: 'H', role: 'HOD', departmentId: tech.id, passwordHash } });
  await prisma.adminUser.create({ data: { email: 'ev@security.int.test', name: 'E', role: 'EVALUATOR', passwordHash } });
  const role = await prisma.jobRole.create({ data: { name: 'Backend Engineer', departmentId: tech.id } });
  const opsRole = await prisma.jobRole.create({ data: { name: 'Ops Analyst', departmentId: ops.id } });
  const a = await createDrive(role.id, { college: 'SEA' });
  const b = await createDrive(role.id, { college: 'SEB' });
  const o = await createDrive(opsRole.id, { college: 'SEO' });
  [roundId, driveA, opsRound, opsDrive] = [a.roundId, a.driveId, o.roundId, o.driveId];
  // Three people on one network: two of this round, one of another department.
  await add('SE-1', driveA, { ip: LAB, events: [['PASTE_ATTEMPT', 5, LAB, 'ua-1'], ['LOOKING_AWAY', 6, LAB, 'ua-1']], pauseCount: 1 });
  await add('SE-2', b.driveId, { ip: LAB });
  await add('SO-1', opsDrive, { ip: LAB });
  // Far away, then moved to another device mid-exam.
  await add('SE-3', driveA, { ip: '198.51.100.1', lat: 20, events: [['OTP_VERIFIED', -3, '198.51.100.1', 'ua-1', false], ['OTP_VERIFIED', 9, '198.51.100.2', 'ua-2', false], ['SESSION_TAKEOVER', 10, '198.51.100.2', 'ua-2']] });
  await add('SE-4', driveA, { ip: '198.51.100.3', lat: 30 });
  await add('SE-5', driveA, { ip: '198.51.100.4', lat: 40, status: 'RESET', events: [['SESSION_TAKEOVER', 10, '198.51.100.5', 'ua-2']] });
  app = createApp();
  sa = await signIn('sa@security.int.test');
  hod = await signIn('hod@security.int.test');
  evaluator = await signIn('ev@security.int.test');
});

after(async () => {
  await prisma.$disconnect();
  await getRedis().quit();
});

const codes = (rows: { candidateCode: string }[]) => rows.map((r) => r.candidateCode);

test('a round: suspicious candidates, the shared network, nearby starts and device changes', async () => {
  const res = await sa.get('/api/admin/security').query({ roundId });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const d = res.body.data;
  assert.equal(d.started, 4, 'a reset attempt does not count');
  assert.deepEqual(d.networks.map((n: { ip: string; total: number; candidates: { candidateCode: string }[] }) => [n.ip, n.total, codes(n.candidates)]), [[LAB, 3, ['SE-1', 'SE-2']]]);
  assert.deepEqual(d.nearby.map((n: { candidateCode: string; total: number; with: { candidateCode: string }[] }) => [n.candidateCode, n.total, codes(n.with)]), [['SE-1', 2, ['SE-2']], ['SE-2', 2, ['SE-1']]]);
  assert.deepEqual(codes(d.suspicious).sort(), ['SE-1', 'SE-2', 'SE-3']);
  const one = d.suspicious[0];
  assert.deepEqual([one.candidateCode, one.flagScore, one.blockedActions, one.cameraProblems, one.cameraPauses], ['SE-1', 3, 1, 1, 1]);
  assert.deepEqual(codes(d.devices), ['SE-3']);
  assert.deepEqual([d.devices[0].devices, d.devices[0].ips, d.devices[0].steps.map((s: { kind: string }) => s.kind)], [2, 2, ['STARTED', 'SIGNED_IN', 'REOPENED']]);
  assert.ok(!JSON.stringify(d).includes('SO-1'), 'another department is counted, not named');
});

test('a drive filter narrows it; a drive of another round is 404', async () => {
  const d = (await sa.get('/api/admin/security').query({ roundId, driveId: driveA })).body.data;
  assert.deepEqual([d.started, d.networks[0].total, codes(d.networks[0].candidates)], [3, 3, ['SE-1']]);
  assert.equal((await sa.get('/api/admin/security').query({ roundId, driveId: opsDrive })).status, 404);
  assert.equal((await sa.get('/api/admin/security')).status, 400);
});

test('the Excel file has a sheet per section', async () => {
  const x = await sa.get('/api/admin/security.xlsx').query({ roundId }).buffer(true).parse(((res: NodeJS.ReadableStream, cb: (e: Error | null, b: Buffer) => void) => {
    const parts: Buffer[] = [];
    res.on('data', (c: Buffer) => parts.push(c));
    res.on('end', () => cb(null, Buffer.concat(parts)));
  }) as never);
  assert.equal(x.status, 200);
  assert.match(x.headers['content-disposition']!, /filename="security-backend-engineer-round-1-/);
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(x.body);
  assert.deepEqual(wb.worksheets.map((w) => [w.name, w.rowCount]), [['Suspicious activity', 4], ['Shared networks', 3], ['Nearby starts', 3], ['Device changes', 4]]);
});

test('an HOD reads only their own department and has no Excel by default; evaluators are refused', async () => {
  assert.equal((await hod.get('/api/admin/security').query({ roundId })).status, 200);
  assert.equal((await hod.get('/api/admin/security').query({ roundId: opsRound })).status, 403);
  assert.equal((await hod.get('/api/admin/security.xlsx').query({ roundId })).status, 403);
  assert.equal((await evaluator.get('/api/admin/security').query({ roundId })).status, 403);
  assert.equal((await request(app).get('/api/admin/security').query({ roundId })).status, 401);
});
