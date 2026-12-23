// Camera proctoring pause / resume / end (docs/camera-proctoring.md) end to end
// against exam_test and Redis db 15: the candidate's pause freezes the clock and
// removes the auto-submit job, saves and submit are refused while paused, the
// sweep and auto-submit leave a paused attempt alone, only the department's HOD
// (or a Super Admin) sees and resumes / ends it, resume gives back exactly the
// time that was left, and end submits as PROCTOR. Only uniquely named rows are
// created; nothing is truncated.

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
import { autoSubmitAttempt } from '../../src/modules/exam/index.js';
import { proctoringRepository } from '../../src/modules/proctoring/index.js';
import { sweepExpiredAttempts } from '../../src/infrastructure/queue/sweep.js';
import { autoSubmitJobId, closeAutoSubmitQueue, getAutoSubmitQueue } from '../../src/infrastructure/queue/autoSubmit.queue.js';
import { createCandidate, createDrive } from './helpers.js';

const RUN = crypto.randomBytes(4).toString('hex');
const HERE = { stage: 'EXAM_START', permission: 'GRANTED', latitude: 26.144, longitude: 91.736, accuracyM: 25 } as const;
const PASS = 'proctor-pass-123';

let app: Express;
let deptA = '';
let deptB = '';
const ids: Record<string, string> = {};
const emails: Record<string, string> = {};
const admins: Record<string, request.Agent> = {};
const cand: Record<string, request.Agent> = {};
const mobile = () => `9${crypto.randomInt(100_000_000, 999_999_999)}`;

async function adminSignIn(email: string) {
  const stale = [...(await getRedis().keys('exam:otp:cd:admin_login:*')), ...(await getRedis().keys('exam:rl:*'))];
  if (stale.length > 0) await getRedis().del(...stale);
  const agent = request.agent(app);
  const login = await agent.post('/api/admin/auth/login').send({ email, password: PASS });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const verify = await agent.post('/api/admin/auth/verify-otp').send({ challengeId: login.body.data.challengeId, code: '123456' });
  assert.equal(verify.status, 200, JSON.stringify(verify.body));
  return agent;
}

async function candidateSignIn(key: string) {
  const agent = request.agent(app);
  const identifier = emails[key]!;
  assert.equal((await agent.post('/api/candidate/auth/request-otp').send({ identifier })).status, 200);
  assert.equal((await agent.post('/api/candidate/auth/verify-otp').send({ identifier, code: '123456' })).status, 200);
  assert.equal((await agent.post('/api/candidate/location').send({ stage: 'LOGIN', permission: 'GRANTED', latitude: 26.14, longitude: 91.73 })).status, 200);
  cand[key] = agent;
  return agent;
}

interface State {
  attemptId: string;
  sessionId?: string;
  status: string;
  endsAt: string;
  pause: { reason: string; pausedAt: string; remainingMs: number } | null;
  questions: { attemptQuestionId: string }[];
}

const sessions: Record<string, string> = {};
const states: Record<string, State> = {};

async function start(key: string): Promise<State> {
  const agent = cand[key] ?? (await candidateSignIn(key));
  const res = await agent.post(`/api/candidate/exams/${ids[key]}/start`).send({ location: HERE });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const s = res.body.data as State;
  sessions[key] = s.sessionId!;
  states[key] = s;
  return s;
}

const pause = (key: string, reason = 'FACE_MISSING', sessionId = sessions[key]) =>
  cand[key]!.post(`/api/candidate/exams/${ids[key]}/pause`).send({ sessionId, reason });

const save = (key: string, seq: number) =>
  cand[key]!.put(`/api/candidate/exams/${ids[key]}/answers/${states[key]!.questions[0]!.attemptQuestionId}`).send({
    sessionId: sessions[key],
    text: `answer ${seq}`,
    clientSeq: seq,
    typedChars: 8,
    intervalMs: 1000,
  });

before(async () => {
  assert.match(env.DATABASE_URL, /\/exam_test(\?|$)/);
  assert.match(env.REDIS_URL, /\/15$/);
  deptA = (await prisma.department.create({ data: { name: `Proctor A ${RUN}` } })).id;
  deptB = (await prisma.department.create({ data: { name: `Proctor B ${RUN}` } })).id;
  const hash = await bcrypt.hash(PASS, 4);
  const mk = (key: string, role: 'HOD' | 'SUPER_ADMIN', departmentId: string | null) =>
    prisma.adminUser.create({ data: { email: `${key.toLowerCase()}-${RUN}@proctor.test`, name: `Proctor ${key}`, role, departmentId, passwordHash: hash, mobile: mobile() } });
  await mk('hodA', 'HOD', deptA);
  await mk('hodB', 'HOD', deptB);
  await mk('sa', 'SUPER_ADMIN', null);
  const role = await prisma.jobRole.create({ data: { name: `Proctored ${RUN}`, departmentId: deptA } });
  const { roundId, driveId } = await createDrive(role.id, { durationMinutes: 30, isOpen: true, college: `P${RUN.slice(0, 4)}` });
  await prisma.question.createMany({
    data: [
      { roundId, text: 'Explain a stop-loss.', normalizedTextHash: `p1-${RUN}`, maxMarks: 10, displayOrder: 1 },
      { roundId, text: 'Explain margin.', normalizedTextHash: `p2-${RUN}`, maxMarks: 10, displayOrder: 2 },
    ],
  });
  for (const key of ['p1', 'p2']) {
    emails[key] = `${key}-${RUN}@proctor.int.test`;
    ids[key] = (await createCandidate({ candidateCode: `PR-${RUN}-${key}`, fullName: `Proctor ${key}`, email: emails[key]!, mobile: mobile(), jobRoleId: role.id, driveId })).id;
  }
  app = createApp();
  for (const key of ['hodA', 'hodB', 'sa']) admins[key] = await adminSignIn(`${key.toLowerCase()}-${RUN}@proctor.test`);
});

after(async () => {
  await closeAutoSubmitQueue();
  await prisma.$disconnect();
  await getRedis().quit();
});

test('pause: a foreign session is refused and an unknown reason is a 400', async () => {
  await start('p1');
  assert.equal((await pause('p1', 'FACE_MISSING', crypto.randomUUID())).body.error.code, 'SESSION_SUPERSEDED');
  assert.equal((await pause('p1', 'SLEEPING')).status, 400);
});

test('pause freezes the clock: state shows the pause, the auto-submit job is gone, EXAM_PAUSED is logged', async () => {
  const before = Date.now();
  const res = await pause('p1');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const s = res.body.data as State;
  assert.equal(s.status, 'PAUSED');
  assert.equal(s.pause?.reason, 'FACE_MISSING');
  const expected = new Date(states.p1!.endsAt).getTime() - before;
  assert.ok(Math.abs(s.pause!.remainingMs - expected) < 5_000, `${s.pause!.remainingMs} vs ${expected}`);
  assert.equal(await getAutoSubmitQueue().getJob(autoSubmitJobId(s.attemptId)), undefined);
  const row = await prisma.examAttempt.findUniqueOrThrow({ where: { id: s.attemptId } });
  assert.equal(row.status, 'PAUSED');
  assert.equal(row.pauseCount, 1);
  const log = await prisma.activityLog.findFirst({ where: { attemptId: s.attemptId, eventType: 'EXAM_PAUSED' } });
  assert.equal((log?.metadata as { reason: string }).reason, 'FACE_MISSING');
  // Repeating the pause is harmless: still one pause.
  assert.equal((await pause('p1')).body.data.status, 'PAUSED');
  assert.equal((await prisma.examAttempt.findUniqueOrThrow({ where: { id: s.attemptId } })).pauseCount, 1);
});

test('while paused: saves and submit are EXAM_PAUSED, events are still logged, state and resume show the pause', async () => {
  assert.equal((await save('p1', 1)).body.error.code, 'EXAM_PAUSED');
  const sub = await cand.p1!.post(`/api/candidate/exams/${ids.p1}/submit`).send({ sessionId: sessions.p1 });
  assert.equal(sub.body.error.code, 'EXAM_PAUSED');
  const ev = await cand.p1!.post(`/api/candidate/exams/${ids.p1}/events`).send({ sessionId: sessions.p1, events: [{ type: 'TAB_HIDDEN', at: new Date().toISOString() }] });
  assert.equal(ev.status, 200, JSON.stringify(ev.body));
  const state = await cand.p1!.get(`/api/candidate/exams/${ids.p1}/state`);
  assert.equal(state.body.data.status, 'PAUSED');
  // Reopening the page (start again) takes the session over and still shows the pause.
  const again = await start('p1');
  assert.equal(again.status, 'PAUSED');
  assert.ok(again.pause);
});

test('a paused attempt is never auto-submitted, even past its old endsAt', async () => {
  const attemptId = states.p1!.attemptId;
  await prisma.examAttempt.update({ where: { id: attemptId }, data: { endsAt: new Date(Date.now() - 60 * 60_000) } });
  assert.equal(await autoSubmitAttempt(attemptId), false);
  await sweepExpiredAttempts();
  assert.equal((await prisma.examAttempt.findUniqueOrThrow({ where: { id: attemptId } })).status, 'PAUSED');
});

test('the paused list: own department for an HOD, everything for a Super Admin; alert goes to the department HOD and the Super Admins', async () => {
  const mine = (await admins.hodA!.get('/api/admin/proctoring/paused')).body.data as { attemptId: string; reason: string; candidateCode: string }[];
  assert.ok(mine.some((p) => p.attemptId === states.p1!.attemptId && p.reason === 'FACE_MISSING'));
  const other = (await admins.hodB!.get('/api/admin/proctoring/paused')).body.data as { attemptId: string }[];
  assert.ok(!other.some((p) => p.attemptId === states.p1!.attemptId));
  const all = (await admins.sa!.get('/api/admin/proctoring/paused')).body.data as { attemptId: string }[];
  assert.ok(all.some((p) => p.attemptId === states.p1!.attemptId));
  const to = await proctoringRepository.alertRecipients(deptA);
  assert.ok(to.some((r) => r.email === `hoda-${RUN}@proctor.test`));
  assert.ok(to.some((r) => r.email === `sa-${RUN}@proctor.test`));
  assert.ok(!to.some((r) => r.email === `hodb-${RUN}@proctor.test`));
  const fallback = await proctoringRepository.alertRecipients(null);
  assert.ok(fallback.some((r) => r.email === `sa-${RUN}@proctor.test`));
  assert.ok(!fallback.some((r) => r.email === `hoda-${RUN}@proctor.test`));
});

test("another department's HOD cannot resume or end it", async () => {
  const id = states.p1!.attemptId;
  assert.equal((await admins.hodB!.post(`/api/admin/proctoring/attempts/${id}/resume`).send({})).status, 403);
  assert.equal((await admins.hodB!.post(`/api/admin/proctoring/attempts/${id}/end`).send({})).status, 403);
});

test('resume gives back exactly the time left, re-enqueues the auto-submit, is audited; saves work again', async () => {
  const id = states.p1!.attemptId;
  const { pausedRemainingMs } = await prisma.examAttempt.findUniqueOrThrow({ where: { id } });
  const at = Date.now();
  const res = await admins.hodA!.post(`/api/admin/proctoring/attempts/${id}/resume`).send({ note: 'Lighting issue, checked on call' });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.status, 'IN_PROGRESS');
  const endsAt = new Date(res.body.data.endsAt).getTime();
  assert.ok(Math.abs(endsAt - (at + pausedRemainingMs!)) < 5_000);
  const row = await prisma.examAttempt.findUniqueOrThrow({ where: { id } });
  assert.equal(row.status, 'IN_PROGRESS');
  assert.equal(row.pausedAt, null);
  assert.ok(await getAutoSubmitQueue().getJob(autoSubmitJobId(id)));
  const audit = await prisma.adminAuditLog.findFirst({ where: { action: 'EXAM_RESUMED', entityId: id } });
  assert.equal((audit?.metadata as { note: string }).note, 'Lighting issue, checked on call');
  assert.equal((await save('p1', 2)).status, 200);
  assert.equal((await admins.hodA!.post(`/api/admin/proctoring/attempts/${id}/resume`).send({})).body.error.code, 'NOT_PAUSED');
});

test('a second pause counts; end submits it as PROCTOR, marks the candidate SUBMITTED, and a new start is ALREADY_ATTEMPTED', async () => {
  const id = states.p1!.attemptId;
  assert.equal((await pause('p1', 'PHONE_DETECTED')).body.data.pause.reason, 'PHONE_DETECTED');
  assert.equal((await prisma.examAttempt.findUniqueOrThrow({ where: { id } })).pauseCount, 2);
  const res = await admins.sa!.post(`/api/admin/proctoring/attempts/${id}/end`).send({});
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const row = await prisma.examAttempt.findUniqueOrThrow({ where: { id }, include: { candidate: true } });
  assert.deepEqual([row.status, row.submitType, row.candidate.status], ['SUBMITTED', 'PROCTOR', 'SUBMITTED']);
  assert.equal(await getAutoSubmitQueue().getJob(autoSubmitJobId(id)), undefined);
  assert.ok(await prisma.activityLog.findFirst({ where: { attemptId: id, eventType: 'EXAM_ENDED_BY_PROCTOR' } }));
  const summary = await cand.p1!.get(`/api/candidate/exams/${ids.p1}/summary`);
  assert.equal(summary.body.data.submitType, 'PROCTOR');
  const again = await cand.p1!.post(`/api/candidate/exams/${ids.p1}/start`).send({ location: HERE });
  assert.equal(again.body.error.code, 'ALREADY_ATTEMPTED');
  assert.equal((await admins.sa!.post(`/api/admin/proctoring/attempts/${id}/end`).send({})).body.error.code, 'NOT_PAUSED');
});

test('a running exam cannot be resumed or ended by an admin; pausing with no time left is refused', async () => {
  const s = await start('p2');
  assert.equal((await admins.sa!.post(`/api/admin/proctoring/attempts/${s.attemptId}/end`).send({})).body.error.code, 'NOT_PAUSED');
  await prisma.examAttempt.update({ where: { id: s.attemptId }, data: { endsAt: new Date(Date.now() - 2_000) } });
  assert.equal((await pause('p2')).body.error.code, 'ATTEMPT_LOCKED');
});
