// Camera snapshots (docs/camera-proctoring.md) against exam_test, Redis db 15 and the
// in-memory object store: what an upload accepts and refuses, where it is stored, and who
// may review it. Only uniquely named rows are created; nothing is truncated.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import bcrypt from 'bcrypt';
import request from 'supertest';
import type { Express } from 'express';
import { env } from '../../src/infrastructure/config/env.js';
import { prisma } from '../../src/infrastructure/db/prisma.js';
import { getRedis } from '../../src/infrastructure/redis/redis.js';
import { setObjectStoreForTests } from '../../src/infrastructure/storage/index.js';
import { createMemoryObjectStore } from '../../src/infrastructure/storage/memoryObjectStore.js';
import { closeAutoSubmitQueue } from '../../src/infrastructure/queue/autoSubmit.queue.js';
import { createApp } from '../../src/app.js';
import { createCandidate, createDrive } from './helpers.js';

const RUN = crypto.randomBytes(4).toString('hex');
const PASS = 'snapshot-pass-123';
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), crypto.randomBytes(2_000)]);
const mobile = () => `9${crypto.randomInt(100_000_000, 999_999_999)}`;
const store = createMemoryObjectStore();

let app: Express;
let roundId = '';
let appId = '';
let otherAppId = '';
let attemptId = '';
let sessionId = '';
let cand: request.Agent;
const admins: Record<string, request.Agent> = {};

async function adminSignIn(email: string) {
  const agent = request.agent(app);
  const login = await agent.post('/api/admin/auth/login').send({ email, password: PASS });
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.equal((await agent.post('/api/admin/auth/verify-otp').send({ challengeId: login.body.data.challengeId, code: '123456' })).status, 200);
  return agent;
}

const upload = (fields: Record<string, string>, file: Buffer | null = JPEG, id = appId) => {
  let r = cand.post(`/api/candidate/exams/${id}/proctor/snapshot`);
  for (const [k, v] of Object.entries({ sessionId, ...fields })) r = r.field(k, v);
  return file ? r.attach('file', file, { filename: 'snapshot.jpg', contentType: 'image/jpeg' }) : r;
};

before(async () => {
  assert.match(env.DATABASE_URL, /\/exam_test(\?|$)/);
  assert.match(env.REDIS_URL, /\/15$/);
  const stale = [...(await getRedis().keys('exam:otp:cd:*')), ...(await getRedis().keys('exam:rl:*'))];
  if (stale.length > 0) await getRedis().del(...stale);
  setObjectStoreForTests(store);
  const dept = async (n: string) => (await prisma.department.create({ data: { name: `Snap ${n} ${RUN}` } })).id;
  const [a, b] = [await dept('A'), await dept('B')];
  const passwordHash = await bcrypt.hash(PASS, 4);
  const people = [['hoda', 'HOD', a], ['hodb', 'HOD', b], ['sa', 'SUPER_ADMIN', null], ['ev', 'EVALUATOR', null]] as const;
  for (const [key, role, departmentId] of people) {
    await prisma.adminUser.create({ data: { email: `${key}-${RUN}@snap.test`, name: key, role, departmentId, passwordHash, mobile: mobile() } });
  }
  const role = await prisma.jobRole.create({ data: { name: `Snapped ${RUN}`, departmentId: a } });
  const drive = await createDrive(role.id, { durationMinutes: 30, isOpen: true, college: `S${RUN.slice(0, 4)}` });
  roundId = drive.roundId;
  await prisma.question.create({ data: { roundId, text: 'Explain a stop-loss.', normalizedTextHash: `s1-${RUN}`, maxMarks: 10, displayOrder: 1 } });
  const mk = async (k: string) =>
    (await createCandidate({ candidateCode: `SN-${RUN}-${k}`, fullName: `Snap ${k}`, email: `${k}-${RUN}@snap.int.test`, mobile: mobile(), jobRoleId: role.id, driveId: drive.driveId })).id;
  appId = await mk('c1');
  otherAppId = await mk('c2');
  app = createApp();
  for (const [key] of people) admins[key] = await adminSignIn(`${key}-${RUN}@snap.test`);
  cand = request.agent(app);
  const identifier = `c1-${RUN}@snap.int.test`;
  assert.equal((await cand.post('/api/candidate/auth/request-otp').send({ identifier })).status, 200);
  assert.equal((await cand.post('/api/candidate/auth/verify-otp').send({ identifier, code: '123456' })).status, 200);
  assert.equal((await cand.post('/api/candidate/location').send({ stage: 'LOGIN', permission: 'GRANTED', latitude: 26.14, longitude: 91.73 })).status, 200);
  const started = await cand.post(`/api/candidate/exams/${appId}/start`).send({ location: { stage: 'EXAM_START', permission: 'GRANTED', latitude: 26.144, longitude: 91.736, accuracyM: 25 } });
  assert.equal(started.status, 200, JSON.stringify(started.body));
  attemptId = started.body.data.attemptId;
  sessionId = started.body.data.sessionId;
});

after(async () => {
  setObjectStoreForTests(null);
  await closeAutoSubmitQueue();
  await prisma.$disconnect();
  await getRedis().quit();
});

test('refused, storing nothing: not signed in, not their exam, wrong session, bad fields, not a JPEG, too large', async () => {
  assert.equal((await request(app).post(`/api/candidate/exams/${appId}/proctor/snapshot`).field('sessionId', sessionId)).status, 401);
  assert.equal((await upload({ kind: 'START' }, JPEG, otherAppId)).status, 404);
  assert.equal((await upload({ kind: 'START', sessionId: crypto.randomUUID() })).body.error.code, 'SESSION_SUPERSEDED');
  assert.equal((await upload({ kind: 'VIOLATION' })).status, 400);
  assert.equal((await upload({ kind: 'PERIODIC', reason: 'FACE_MISSING' })).status, 400);
  assert.equal((await upload({ kind: 'START' }, null)).status, 400);
  assert.equal((await upload({ kind: 'START' }, Buffer.from('<svg onload="x"/>'))).body.error.code, 'INVALID_FILE_TYPE');
  assert.equal((await upload({ kind: 'START' }, Buffer.concat([JPEG, Buffer.alloc(400 * 1024)]))).status, 413);
  assert.deepEqual(store.keys(), []);
  assert.equal(await prisma.proctorSnapshot.count({ where: { attemptId } }), 0);
});

test('stored under proctoring/<attempt>/; a second start picture counts as a routine one', async () => {
  for (const f of [{ kind: 'START' }, { kind: 'START' }, { kind: 'VIOLATION', reason: 'PHONE_DETECTED' }]) {
    const res = await upload(f as Record<string, string>);
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.stored, true);
  }
  const rows = await prisma.proctorSnapshot.findMany({ where: { attemptId }, orderBy: { takenAt: 'asc' } });
  assert.deepEqual(rows.map((r) => [r.kind, r.reason, r.sizeBytes]), [['START', null, JPEG.length], ['PERIODIC', null, JPEG.length], ['VIOLATION', 'PHONE_DETECTED', JPEG.length]]);
  assert.ok(rows.every((r) => r.objectKey.startsWith(`proctoring/${attemptId}/`) && store.contentType(r.objectKey) === 'image/jpeg'));
});

test('still accepted while paused, and the paused list carries the latest violation picture', async () => {
  assert.equal((await cand.post(`/api/candidate/exams/${appId}/pause`).send({ sessionId, reason: 'LOOKING_AWAY' })).status, 200);
  assert.equal((await upload({ kind: 'VIOLATION', reason: 'LOOKING_AWAY' })).status, 200);
  const latest = await prisma.proctorSnapshot.findFirstOrThrow({ where: { attemptId, reason: 'LOOKING_AWAY' } });
  const list = (await admins.hoda!.get('/api/admin/proctoring/paused')).body.data as { attemptId: string; snapshotId: string }[];
  assert.equal(list.find((p) => p.attemptId === attemptId)?.snapshotId, latest.id);
});

test('review: own HOD and Super Admin see the list (audited) and the pictures; others do not', async () => {
  const listUrl = `/api/admin/proctoring/candidates/${appId}/snapshots`;
  const res = await admins.hoda!.get(listUrl);
  assert.equal(res.status, 200, JSON.stringify(res.body));
  const [attempt] = res.body.data as { attemptId: string; snapshots: { id: string; kind: string; objectKey?: string }[] }[];
  assert.equal(attempt!.attemptId, attemptId);
  assert.deepEqual(attempt!.snapshots.map((s) => s.kind), ['START', 'PERIODIC', 'VIOLATION', 'VIOLATION']);
  assert.equal(attempt!.snapshots[0]!.objectKey, undefined);
  assert.ok(await prisma.adminAuditLog.findFirst({ where: { action: 'PROCTOR_SNAPSHOTS_VIEWED', entityId: appId } }));

  const image = `/api/admin/proctoring/attempts/${attemptId}/snapshots/${attempt!.snapshots[0]!.id}/image`;
  const pic = await admins.sa!.get(image);
  assert.equal(pic.status, 200);
  assert.equal(pic.headers['content-type'], 'image/jpeg');
  assert.equal(pic.headers['cache-control'], 'no-store');
  assert.deepEqual(pic.body, JPEG);
  for (const who of ['hodb', 'ev']) {
    assert.equal((await admins[who]!.get(listUrl)).status, 403);
    assert.equal((await admins[who]!.get(image)).status, 403);
  }
  assert.equal((await cand.get(image)).status, 401);
  assert.equal((await admins.sa!.get(`/api/admin/proctoring/attempts/${attemptId}/snapshots/${crypto.randomUUID()}/image`)).status, 404);
});

test('refused when the round has the camera off, and once the exam is over', async () => {
  await prisma.examRound.update({ where: { id: roundId }, data: { cameraRequired: false } });
  assert.equal((await upload({ kind: 'PERIODIC' })).status, 409);
  await prisma.examRound.update({ where: { id: roundId }, data: { cameraRequired: true } });
  assert.equal((await admins.sa!.post(`/api/admin/proctoring/attempts/${attemptId}/end`).send({})).status, 200);
  assert.equal((await upload({ kind: 'PERIODIC' })).body.error.code, 'ATTEMPT_LOCKED');
});
