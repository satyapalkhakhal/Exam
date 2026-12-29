// ATS gate for new applications, end to end against exam_test: a candidate added
// from now on sees no exam until the resume is uploaded and passes the job
// profile's cut-off; a rejection is final and shown as a message; HR can let
// them through. Candidates added before (ats_required = false) are not gated.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import bcrypt from 'bcrypt';
import request from 'supertest';
import type { Express } from 'express';
import { zipSync, strToU8 } from 'fflate';
import { env } from '../../src/infrastructure/config/env.js';
import { prisma } from '../../src/infrastructure/db/prisma.js';
import { getRedis } from '../../src/infrastructure/redis/redis.js';
import { createApp } from '../../src/app.js';
import { setObjectStoreForTests } from '../../src/infrastructure/storage/index.js';
import { createMemoryObjectStore } from '../../src/infrastructure/storage/memoryObjectStore.js';
import { createCandidate, createRoleWithDrive } from './helpers.js';

const SA = { email: 'super@atsgate.test', password: 'super-pass-123' };
const store = createMemoryObjectStore();
const JD = `Performance marketing intern for our trading app.
Requirements:
- Google Ads, Meta Ads
- CAC, CTR
Good to have:
- SQL`;

let app: Express;
let sa: request.Agent;
let driveId = '';
let roleId = '';

const docx = (paras: string[]) =>
  Buffer.from(zipSync({ 'word/document.xml': strToU8(`<w:document><w:body>${paras.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`) }));
const STRONG = docx(['Riya', 'Skills', 'Google Ads, Meta Ads, SQL', 'Cut CAC by 18% and raised CTR.']);
const WEAK = docx(['Karan', 'Skills', 'MS Word, PowerPoint']);

async function adminSignIn(creds: { email: string; password: string }) {
  const stale = [...(await getRedis().keys('exam:otp:cd:admin_login:*')), ...(await getRedis().keys('exam:rl:*'))];
  if (stale.length > 0) await getRedis().del(...stale);
  const agent = request.agent(app);
  const login = await agent.post('/api/admin/auth/login').send(creds);
  assert.equal(login.status, 200, JSON.stringify(login.body));
  assert.equal((await agent.post('/api/admin/auth/verify-otp').send({ challengeId: login.body.data.challengeId, code: '123456' })).status, 200);
  return agent;
}

async function candidateSignIn(email: string) {
  const stale = await getRedis().keys('exam:rl:*');
  if (stale.length > 0) await getRedis().del(...stale);
  const agent = request.agent(app);
  assert.equal((await agent.post('/api/candidate/auth/request-otp').send({ identifier: email })).status, 200);
  const v = await agent.post('/api/candidate/auth/verify-otp').send({ identifier: email, code: '123456' });
  assert.equal(v.status, 200, JSON.stringify(v.body));
  const loc = await agent.post('/api/candidate/location').send({ stage: 'LOGIN', permission: 'GRANTED', latitude: 26.14, longitude: 91.73 });
  assert.equal(loc.status, 200, JSON.stringify(loc.body));
  return agent;
}

/** A new application, added the way HR adds one (the API marks it ATS-screened). */
async function addNew(fullName: string, email: string, mobile: string): Promise<string> {
  const res = await sa.post('/api/admin/candidates').send({ fullName, email, mobile, driveId });
  assert.equal(res.status, 201, JSON.stringify(res.body));
  return res.body.data.id as string;
}

const exams = async (agent: request.Agent) => {
  const res = await agent.get('/api/candidate/exams');
  assert.equal(res.status, 200, JSON.stringify(res.body));
  return res.body.data as { exams: { applicationId: string }[]; screening: { resumeRequired: boolean; resumeUnreadable: boolean; rejected: { applicationId: string; jobRole: { name: string } }[] } };
};

before(async () => {
  assert.match(env.DATABASE_URL, /\/exam_test(\?|$)/);
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE admin_audit_logs, candidate_login_logs, activity_logs, candidate_status_history, exam_attempts, project_submissions, candidate_accounts, candidates, drives, colleges, exam_rounds, job_roles, admin_users RESTART IDENTITY CASCADE',
  );
  await prisma.systemConfig.deleteMany({ where: { key: 'ats.screening' } });
  await getRedis().flushdb();
  await prisma.adminUser.create({ data: { email: SA.email, name: 'G Super', role: 'SUPER_ADMIN', passwordHash: await bcrypt.hash(SA.password, 4) } });
  const r = await createRoleWithDrive('Performance Marketing Intern', { college: 'IITG', batch: 'Dec 2026', isOpen: true, windowStart: new Date(Date.now() - 3600e3), windowEnd: new Date(Date.now() + 86400e3) });
  driveId = r.driveId;
  roleId = r.jobRoleId;
  await prisma.jobRole.update({ where: { id: roleId }, data: { description: JD, atsPassScore: 60 } });
  setObjectStoreForTests(store);
  app = createApp();
  sa = await adminSignIn(SA);
});

after(async () => {
  setObjectStoreForTests(null);
  await prisma.$disconnect();
  await getRedis().quit();
});

test('a new candidate uploads the resume first; passing ATS shows the exam', async () => {
  const id = await addNew('Riya Sharma', 'riya@atsgate.test', '9100000001');
  const cand = await candidateSignIn('riya@atsgate.test');
  let list = await exams(cand);
  assert.deepEqual(list.exams, []);
  assert.deepEqual(list.screening, { resumeRequired: true, resumeUnreadable: false, rejected: [] });
  assert.equal((await cand.get(`/api/candidate/exams/${id}`)).status, 404, 'hidden exam cannot be opened directly');

  assert.equal((await cand.put('/api/candidate/resume').attach('file', STRONG, 'riya.docx')).status, 200);
  list = await exams(cand);
  assert.deepEqual(list.exams.map((e) => e.applicationId), [id]);
  assert.equal(list.screening.resumeRequired, false);
  const gate = (await sa.get(`/api/admin/candidates/${id}/ats-gate`)).body.data;
  assert.equal(gate.verdict, 'SHORTLIST');
  assert.ok(gate.score >= 60);
});

test('a rejected candidate sees the message, not the exam; rejection is final; HR can let them through', async () => {
  const id = await addNew('Karan Mehta', 'karan@atsgate.test', '9100000002');
  const cand = await candidateSignIn('karan@atsgate.test');
  assert.equal((await cand.put('/api/candidate/resume').attach('file', WEAK, 'karan.docx')).status, 200);

  let list = await exams(cand);
  assert.deepEqual(list.exams, []);
  assert.deepEqual(list.screening.rejected, [{ applicationId: id, jobRole: { id: roleId, name: 'Performance Marketing Intern' } }]);
  const start = await cand.post(`/api/candidate/exams/${id}/start`).send({ sessionId: 'x', location: { permission: 'GRANTED', latitude: 26.14, longitude: 91.73 } });
  assert.ok([400, 403, 404].includes(start.status), `start refused (${start.status})`);
  assert.equal((await sa.get(`/api/admin/candidates/${id}/ats-gate`)).body.data.verdict, 'REJECT');

  // A better resume later does not re-open the decision.
  assert.equal((await cand.put('/api/candidate/resume').attach('file', STRONG, 'karan-v2.docx')).status, 200);
  list = await exams(cand);
  assert.deepEqual(list.exams, []);
  assert.equal(list.screening.rejected.length, 1);

  assert.equal((await sa.post(`/api/admin/candidates/${id}/ats-override`).send({ reason: 'x' })).status, 400, 'reason required');
  const ov = await sa.post(`/api/admin/candidates/${id}/ats-override`).send({ reason: 'Referred by the hiring manager' });
  assert.equal(ov.status, 200, JSON.stringify(ov.body));
  assert.equal(ov.body.data.verdict, 'OVERRIDE');
  list = await exams(cand);
  assert.deepEqual(list.exams.map((e) => e.applicationId), [id]);
  assert.deepEqual(list.screening.rejected, []);
  assert.equal(await prisma.adminAuditLog.count({ where: { action: 'ATS_OVERRIDDEN', entityId: id } }), 1);
  assert.equal(await prisma.adminAuditLog.count({ where: { action: 'ATS_SCREENED', entityId: id } }), 1);
});

test('an unreadable resume asks for a PDF/DOCX and is not a rejection', async () => {
  await addNew('Old Doc', 'olddoc@atsgate.test', '9100000003');
  const cand = await candidateSignIn('olddoc@atsgate.test');
  const ole = Buffer.concat([Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]), Buffer.alloc(600, 0)]);
  assert.equal((await cand.put('/api/candidate/resume').attach('file', ole, 'cv.doc')).status, 200);
  const list = await exams(cand);
  assert.deepEqual(list.exams, []);
  assert.deepEqual(list.screening, { resumeRequired: false, resumeUnreadable: true, rejected: [] });
});

test('candidates added before screening existed are not gated', async () => {
  const old = await createCandidate({ candidateCode: 'OLD-1', fullName: 'Old Timer', email: 'old@atsgate.test', mobile: '9100000004', driveId });
  const cand = await candidateSignIn('old@atsgate.test');
  const list = await exams(cand);
  assert.deepEqual(list.exams.map((e) => e.applicationId), [old.id]);
  assert.deepEqual(list.screening, { resumeRequired: false, resumeUnreadable: false, rejected: [] });
});

test('switched off: no resume needed and rejections lift; switched on again: only those who started keep their exam', async () => {
  const setAts = async (enabled: boolean) => {
    const res = await sa.put('/api/admin/ats-setting').send({ enabled });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.data.enabled, enabled);
  };
  const waiting = await addNew('No Resume', 'none@atsgate.test', '9100000005');
  const rejected = await addNew('Weak Resume', 'weak@atsgate.test', '9100000006');
  const a = await candidateSignIn('none@atsgate.test');
  const b = await candidateSignIn('weak@atsgate.test');
  assert.equal((await b.put('/api/candidate/resume').attach('file', WEAK, 'weak.docx')).status, 200);
  assert.equal((await exams(b)).screening.rejected.length, 1);
  assert.equal((await sa.get('/api/admin/ats-setting')).body.data.enabled, true, 'on by default');

  await setAts(false);
  for (const [agent, id] of [[a, waiting], [b, rejected]] as const) {
    const list = await exams(agent);
    assert.deepEqual(list.exams.map((e) => e.applicationId), [id]);
    assert.deepEqual(list.screening, { resumeRequired: false, resumeUnreadable: false, rejected: [] });
    assert.equal((await agent.get(`/api/candidate/exams/${id}`)).status, 200);
  }
  const off = (await sa.get(`/api/admin/candidates/${rejected}/ats-gate`)).body.data;
  assert.deepEqual([off.enabled, off.open, off.verdict], [false, true, 'REJECT']);
  assert.equal(await prisma.adminAuditLog.count({ where: { action: 'ATS_SETTING_CHANGED' } }), 1);

  // The rejected one starts, then ATS comes back on mid-exam.
  await prisma.examAttempt.create({ data: { candidateId: rejected, startedAt: new Date(), endsAt: new Date(Date.now() + 3600e3), activeSessionId: crypto.randomUUID(), startIp: '127.0.0.1', userAgent: 'test', maxMarks: 10 } });
  await setAts(true);
  assert.deepEqual((await exams(b)).exams.map((e) => e.applicationId), [rejected], 'a running exam is not taken away');
  assert.deepEqual((await exams(b)).screening.rejected, []);
  assert.equal((await b.get(`/api/candidate/exams/${rejected}`)).status, 200);
  const back = await exams(a);
  assert.deepEqual(back.exams, []);
  assert.equal(back.screening.resumeRequired, true);
});

test('a job description is compulsory while ATS is on and optional while it is off', async () => {
  const make = (name: string, body: object = {}) => sa.post('/api/admin/roles').send({ name, type: 'PLACEMENT', ...body });
  const set = async (enabled: boolean) => assert.equal((await sa.put('/api/admin/ats-setting').send({ enabled })).status, 200);
  assert.equal((await make('No JD')).status, 400);
  assert.equal((await make('No JD', { description: 'Too short' })).status, 400);
  await set(false);
  const made = await make('No JD');
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.data.description, '');
  const path = `/api/admin/roles/${made.body.data.id}`;
  assert.equal((await sa.patch(path).send({ name: 'Still no JD', description: '' })).status, 200);
  await set(true);
  const refused = await sa.patch(path).send({ name: 'Renamed', description: '' });
  assert.equal(refused.status, 400);
  assert.match(JSON.stringify(refused.body), /while ATS resume screening is on/);
  assert.equal((await sa.patch(path).send({ active: false })).status, 200, 'changes that leave the JD alone still work');
  assert.equal((await sa.patch(path).send({ description: JD })).status, 200);
});

test('an HOD reads the ATS setting for the job profile form but cannot change it', async () => {
  const dept = await prisma.department.create({ data: { name: `ATS gate ${Date.now()}` } });
  await prisma.adminUser.create({ data: { email: 'hod@atsgate.test', name: 'G Hod', role: 'HOD', departmentId: dept.id, passwordHash: await bcrypt.hash('hod-pass-1234', 4) } });
  const hod = await adminSignIn({ email: 'hod@atsgate.test', password: 'hod-pass-1234' });
  assert.equal((await hod.get('/api/admin/ats-setting')).body.data.enabled, true);
  assert.equal((await hod.put('/api/admin/ats-setting').send({ enabled: false })).status, 403);
});

test('an Evaluator can neither read nor change the ATS setting', async () => {
  await prisma.adminUser.create({ data: { email: 'eval@atsgate.test', name: 'G Eval', role: 'EVALUATOR', passwordHash: await bcrypt.hash('eval-pass-123', 4) } });
  const ev = await adminSignIn({ email: 'eval@atsgate.test', password: 'eval-pass-123' });
  assert.equal((await ev.get('/api/admin/ats-setting')).status, 403);
  assert.equal((await ev.put('/api/admin/ats-setting').send({ enabled: false })).status, 403);
  assert.equal((await sa.put('/api/admin/ats-setting').send({ enabled: 'no' })).status, 400);
});
