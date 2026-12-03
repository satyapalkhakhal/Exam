// Resume upload end to end against exam_test with the in-memory object store:
// the candidate uploads (and replaces) their own resume, /me shows it, a Super
// Admin downloads it as an attachment (audited), an Evaluator cannot, and the
// candidates list filters on it (design §7.1–7.2).

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import request from 'supertest';
import type { Express } from 'express';
import { env } from '../../src/infrastructure/config/env.js';
import { prisma } from '../../src/infrastructure/db/prisma.js';
import { getRedis } from '../../src/infrastructure/redis/redis.js';
import { createApp } from '../../src/app.js';
import { setObjectStoreForTests } from '../../src/infrastructure/storage/index.js';
import { createMemoryObjectStore } from '../../src/infrastructure/storage/memoryObjectStore.js';
import { createCandidate, createRoleWithDrive } from './helpers.js';

const SA = { email: 'super@resumes.test', password: 'super-pass-123' };
const EV = { email: 'eval@resumes.test', password: 'eval-pass-123' };
const A_EMAIL = 'asha@resumes.test';
const B_EMAIL = 'bala@resumes.test';
const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(200, 0x41)]);
const store = createMemoryObjectStore();

let app: Express;
let sa: request.Agent;
let ev: request.Agent;
let candA = '';
let candB = '';
let driveId = '';

async function adminSignIn(creds: { email: string; password: string }) {
  const stale = [...(await getRedis().keys('exam:otp:cd:admin_login:*')), ...(await getRedis().keys('exam:rl:*'))];
  if (stale.length > 0) await getRedis().del(...stale);
  const agent = request.agent(app);
  const login = await agent.post('/api/admin/auth/login').send(creds);
  assert.equal(login.status, 200, JSON.stringify(login.body));
  const verify = await agent.post('/api/admin/auth/verify-otp').send({ challengeId: login.body.data.challengeId, code: '123456' });
  assert.equal(verify.status, 200, JSON.stringify(verify.body));
  return agent;
}

async function candidateSignIn(identifier: string) {
  const agent = request.agent(app);
  assert.equal((await agent.post('/api/candidate/auth/request-otp').send({ identifier })).status, 200);
  const v = await agent.post('/api/candidate/auth/verify-otp').send({ identifier, code: '123456' });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  await passOnboardingGate(agent, v.body.data.candidate.id as string);
  return agent;
}

// The onboarding gate (verified mobile, then LOGIN location) guards the upload
// routes; give the account a mobile if it has none and share this login's location.
let nextMobile = 9_100_000_000;
async function passOnboardingGate(agent: ReturnType<typeof request.agent>, accountId: string) {
  const account = await prisma.candidateAccount.findUniqueOrThrow({ where: { id: accountId }, select: { mobile: true } });
  if (account.mobile === null) await prisma.candidateAccount.update({ where: { id: accountId }, data: { mobile: String(nextMobile++) } });
  const loc = await agent.post('/api/candidate/location').send({ stage: 'LOGIN', permission: 'GRANTED', latitude: 26.14, longitude: 91.73 });
  assert.equal(loc.status, 200, JSON.stringify(loc.body));
}

before(async () => {
  assert.match(env.DATABASE_URL, /\/exam_test(\?|$)/);
  assert.match(env.REDIS_URL, /\/15$/);
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE admin_audit_logs, candidate_login_logs, activity_logs, candidate_status_history, exam_attempts, project_submissions, candidate_accounts, candidates, drives, colleges, exam_rounds, job_roles, admin_users RESTART IDENTITY CASCADE',
  );
  await getRedis().flushdb();
  for (const [c, name, role] of [
    [SA, 'R Super', 'SUPER_ADMIN'],
    [EV, 'R Eval', 'EVALUATOR'],
  ] as const) {
    await prisma.adminUser.create({ data: { email: c.email, name, role, passwordHash: await bcrypt.hash(c.password, 4) } });
  }
  driveId = (await createRoleWithDrive('Resume Role', { college: 'IITG', batch: 'Dec 2026' })).driveId;
  candA = (await createCandidate({ candidateCode: 'R-001', fullName: 'Asha', email: A_EMAIL, driveId })).id;
  candB = (await createCandidate({ candidateCode: 'R-002', fullName: 'Bala', email: B_EMAIL, driveId })).id;
  setObjectStoreForTests(store);
  app = createApp();
  sa = await adminSignIn(SA);
  ev = await adminSignIn(EV);
});

after(async () => {
  setObjectStoreForTests(null);
  await prisma.$disconnect();
  await getRedis().quit();
});

test('a candidate uploads a resume; /me shows it; replacing it keeps one object', async () => {
  const cand = await candidateSignIn(A_EMAIL);
  const me0 = await cand.get('/api/candidate/me');
  assert.equal(me0.status, 200, JSON.stringify(me0.body));
  assert.equal(me0.body.data.candidate.resume, null);

  const up = await cand.put('/api/candidate/resume').attach('file', PDF, 'Asha CV.pdf');
  assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.equal(up.body.data.fileName, 'Asha CV.pdf');
  assert.equal(up.body.data.size, PDF.length);

  const me1 = await cand.get('/api/candidate/me');
  assert.equal(me1.body.data.candidate.resume.fileName, 'Asha CV.pdf');

  const again = await cand.put('/api/candidate/resume').attach('file', PDF, 'Asha CV v2.pdf');
  assert.equal(again.status, 200);
  const accountKeys = store.keys().filter((k) => k.startsWith('resumes/'));
  assert.equal(accountKeys.length, 1, 'the old object was deleted after the replace');
  const audits = await prisma.adminAuditLog.count({ where: { action: 'RESUME_UPLOADED' } });
  assert.equal(audits, 2);
});

test('a wrong file type is 400 and changes nothing; no session is 401', async () => {
  const cand = await candidateSignIn(B_EMAIL);
  const bad = await cand.put('/api/candidate/resume').attach('file', Buffer.from('MZ\x90\x00binary'), 'cv.exe');
  assert.equal(bad.status, 400);
  assert.equal(bad.body.error.code, 'INVALID_FILE_TYPE');
  assert.equal((await cand.get('/api/candidate/me')).body.data.candidate.resume, null);
  assert.equal((await request(app).put('/api/candidate/resume').attach('file', PDF, 'cv.pdf')).status, 401);
});

test('Super Admin downloads the resume as an attachment (audited); Evaluator 403; none → 404', async () => {
  const res = await sa.get(`/api/admin/candidates/${candA}/resume`).buffer(true).parse((r, cb) => {
    const chunks: Buffer[] = [];
    r.on('data', (c: Buffer) => chunks.push(c));
    r.on('end', () => cb(null, Buffer.concat(chunks)));
  });
  assert.equal(res.status, 200);
  assert.match(String(res.headers['content-disposition']), /^attachment; filename="Asha CV v2\.pdf"/);
  assert.equal(res.headers['content-type'], 'application/pdf');
  assert.deepEqual(res.body, PDF);
  assert.equal(await prisma.adminAuditLog.count({ where: { action: 'RESUME_DOWNLOADED', entityId: candA } }), 1);
  assert.equal((await ev.get(`/api/admin/candidates/${candA}/resume`)).status, 403);
  const none = await sa.get(`/api/admin/candidates/${candB}/resume`);
  assert.equal(none.status, 404);
  assert.equal(none.body.error.message, 'No resume uploaded.');
});

test('candidates list: hasResume on each row and the hasResume filter', async () => {
  const all = await sa.get(`/api/admin/candidates?driveId=${driveId}`);
  assert.equal(all.status, 200, JSON.stringify(all.body));
  const byId = new Map<string, { hasResume: boolean }>(all.body.data.items.map((i: { id: string; hasResume: boolean }) => [i.id, i]));
  assert.equal(byId.get(candA)?.hasResume, true);
  assert.equal(byId.get(candB)?.hasResume, false);
  const without = await sa.get(`/api/admin/candidates?driveId=${driveId}&hasResume=false`);
  assert.deepEqual(without.body.data.items.map((i: { id: string }) => i.id), [candB]);
  const withR = await sa.get(`/api/admin/candidates?driveId=${driveId}&hasResume=true`);
  assert.deepEqual(withR.body.data.items.map((i: { id: string }) => i.id), [candA]);
});
