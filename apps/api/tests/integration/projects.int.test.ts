// Project submissions end to end against exam_test with the in-memory store:
// a candidate in a PROJECT round submits a zip and/or GitHub link; ownership,
// round type and the decision rule are enforced (design §7.3–7.4, Review Focus 5).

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
import { strToU8, zipSync } from 'fflate';
import { createApplication, createCandidate, createDrive } from './helpers.js';

const SA = { email: 'super@projects.test', password: 'super-pass-123' };
const EV = { email: 'eval@projects.test', password: 'eval-pass-123' };
const ZIP = Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.alloc(500, 7)]);
const store = createMemoryObjectStore();
const FAR = new Date('2030-01-01T00:00:00Z');

let app: Express;
let sa: request.Agent;
let ev: request.Agent;
let projApp = ''; // Asha's PROJECT-round application
let testApp = ''; // Asha's TEST-round application
let otherApp = ''; // Bala's PROJECT-round application
let idleApp = ''; // Chitra: PROJECT round, never submitted
let ashaAgent: request.Agent;
let balaAgent: request.Agent;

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
const base = (app: string) => `/api/candidate/exams/${app}/project`;

before(async () => {
  assert.match(env.DATABASE_URL, /\/exam_test(\?|$)/);
  assert.match(env.REDIS_URL, /\/15$/);
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE admin_audit_logs, candidate_login_logs, activity_logs, candidate_status_history, email_dispatches, exam_attempts, project_submissions, candidate_accounts, candidates, drives, colleges, exam_rounds, job_roles, admin_users RESTART IDENTITY CASCADE',
  );
  await getRedis().flushdb();
  for (const [c, name, role] of [
    [SA, 'P Super', 'SUPER_ADMIN'],
    [EV, 'P Eval', 'EVALUATOR'],
  ] as const) {
    await prisma.adminUser.create({ data: { email: c.email, name, role, passwordHash: await bcrypt.hash(c.password, 4) } });
  }
  const projectRole = await prisma.jobRole.create({ data: { name: 'Project Role' } });
  const { driveId: projDrive, roundId } = await createDrive(projectRole.id, { college: 'IITG', isOpen: true, windowEnd: FAR });
  await prisma.examRound.update({ where: { id: roundId }, data: { type: 'PROJECT' } });
  const testRole = await prisma.jobRole.create({ data: { name: 'Test Role' } });
  const { driveId: testDrive } = await createDrive(testRole.id, { college: 'IITG', isOpen: true, windowEnd: FAR });

  const asha = await createCandidate({ candidateCode: 'P-001', fullName: 'Asha', email: 'asha@projects.test', driveId: projDrive, jobRoleId: projectRole.id });
  projApp = asha.id;
  testApp = (await createApplication(asha.accountId, { candidateCode: 'P-001T', fullName: 'Asha', driveId: testDrive, jobRoleId: testRole.id })).id;
  otherApp = (await createCandidate({ candidateCode: 'P-002', fullName: 'Bala', email: 'bala@projects.test', driveId: projDrive, jobRoleId: projectRole.id })).id;
  idleApp = (await createCandidate({ candidateCode: 'P-003', fullName: 'Chitra', email: 'chitra@projects.test', driveId: projDrive, jobRoleId: projectRole.id })).id;
  setObjectStoreForTests(store);
  app = createApp();
  sa = await adminSignIn(SA);
  ev = await adminSignIn(EV);
  ashaAgent = await candidateSignIn('asha@projects.test');
  balaAgent = await candidateSignIn('bala@projects.test');
});

after(async () => {
  setObjectStoreForTests(null);
  await prisma.$disconnect();
  await getRedis().quit();
});

test('submit a link then a zip: SUBMITTED + one history row; /exams shows roundType and project', async () => {
  const asha = ashaAgent;
  assert.equal((await asha.get(base(projApp))).body.data, null);
  const gh = await asha.put(`${base(projApp)}/github`).send({ url: 'https://github.com/asha/proj' });
  assert.equal(gh.status, 200, JSON.stringify(gh.body));
  assert.equal(gh.body.data.githubUrl, 'https://github.com/asha/proj');
  const zip = await asha.put(`${base(projApp)}/file`).attach('file', ZIP, 'my-project.zip');
  assert.equal(zip.status, 200, JSON.stringify(zip.body));
  assert.equal(zip.body.data.file.fileName, 'my-project.zip');
  assert.equal(zip.body.data.submittedAt, gh.body.data.submittedAt);

  const c = await prisma.candidate.findUniqueOrThrow({ where: { id: projApp } });
  assert.equal(c.status, 'SUBMITTED');
  assert.equal(await prisma.candidateStatusHistory.count({ where: { candidateId: projApp, toStatus: 'SUBMITTED' } }), 1);

  const list = await asha.get('/api/candidate/exams');
  const p = list.body.data.exams.find((e: { applicationId: string }) => e.applicationId === projApp);
  const t = list.body.data.exams.find((e: { applicationId: string }) => e.applicationId === testApp);
  assert.equal(p.roundType, 'PROJECT');
  assert.equal(p.project.githubUrl, 'https://github.com/asha/proj');
  assert.equal(p.progress, 'SUBMITTED');
  assert.equal(t.roundType, 'TEST');
  assert.equal(t.project, null);
});

test('cannot remove the only part; removing the link while the zip stays is fine', async () => {
  const asha = ashaAgent;
  const rm = await asha.delete(`${base(projApp)}/github`);
  assert.equal(rm.status, 200, JSON.stringify(rm.body));
  assert.equal(rm.body.data.githubUrl, null);
  const last = await asha.delete(`${base(projApp)}/file`);
  assert.equal(last.status, 400);
  assert.equal(last.body.error.message, 'Keep at least the folder or the GitHub link.');
});

test('other account → 404; test round → 404; starting a PROJECT round as an exam → 404', async () => {
  const asha = ashaAgent;
  assert.equal((await asha.get(base(otherApp))).status, 404);
  assert.equal((await asha.put(`${base(otherApp)}/github`).send({ url: 'https://github.com/a/b' })).status, 404);
  assert.equal((await asha.get(base(testApp))).status, 404);
  assert.equal((await asha.put(`${base(testApp)}/github`).send({ url: 'https://github.com/a/b' })).status, 404);
  const start = await asha.post(`/api/candidate/exams/${projApp}/start`).send({ location: { permission: 'GRANTED', latitude: 26.1, longitude: 91.7, accuracyM: 10 } });
  assert.equal(start.status, 404, JSON.stringify(start.body));
});

test('a closed drive refuses writes with 409 SUBMISSION_CLOSED', async () => {
  const bala = balaAgent;
  const drive = await prisma.candidate.findUniqueOrThrow({ where: { id: otherApp }, select: { driveId: true } });
  await prisma.drive.update({ where: { id: drive.driveId }, data: { windowEnd: new Date(Date.now() - 1000) } });
  try {
    const res = await bala.put(`${base(otherApp)}/github`).send({ url: 'https://github.com/bala/p' });
    assert.equal(res.status, 409);
    assert.equal(res.body.error.code, 'SUBMISSION_CLOSED');
    assert.equal(res.body.error.message, 'The deadline has passed.');
  } finally {
    await prisma.drive.update({ where: { id: drive.driveId }, data: { windowEnd: FAR } });
  }
});

test('Super Admin downloads project.zip (audited); Evaluator 403', async () => {
  const res = await sa.get(`/api/admin/candidates/${projApp}/project.zip`).buffer(true).parse((r, cb) => {
    const chunks: Buffer[] = [];
    r.on('data', (c: Buffer) => chunks.push(c));
    r.on('end', () => cb(null, Buffer.concat(chunks)));
  });
  assert.equal(res.status, 200);
  assert.equal(res.headers['content-type'], 'application/zip');
  assert.match(String(res.headers['content-disposition']), /^attachment; filename="my-project\.zip"/);
  assert.deepEqual(res.body, ZIP);
  assert.equal(await prisma.adminAuditLog.count({ where: { action: 'PROJECT_DOWNLOADED', entityId: projApp } }), 1);
  assert.equal((await ev.get(`/api/admin/candidates/${projApp}/project.zip`)).status, 403);
  assert.equal((await sa.get(`/api/admin/candidates/${idleApp}/project.zip`)).status, 404);
});

test('admin detail returns roundType, project and resume; the PROJECT leaderboard lists submissions with project', async () => {
  const d = await sa.get(`/api/admin/candidates/${projApp}`);
  assert.equal(d.status, 200, JSON.stringify(d.body));
  assert.equal(d.body.data.roundType, 'PROJECT');
  assert.equal(d.body.data.resume, null);
  assert.equal(d.body.data.project.file.fileName, 'my-project.zip');
  assert.equal(typeof d.body.data.project.submittedAt, 'string');
  assert.equal(JSON.stringify(d.body.data).includes('projects/'), false, 'no storage key leaves the API');
  const idle = await sa.get(`/api/admin/candidates/${idleApp}`);
  assert.equal(idle.body.data.project, null);

  const account = await prisma.candidate.findUniqueOrThrow({ where: { id: projApp }, select: { accountId: true } });
  await prisma.candidateAccount.update({
    where: { id: account.accountId },
    data: { resumeKey: 'resumes/x/y.pdf', resumeFileName: 'cv.pdf', resumeMimeType: 'application/pdf', resumeSize: 1234, resumeUploadedAt: new Date('2026-11-05T10:00:00Z') },
  });
  const withCv = await sa.get(`/api/admin/candidates/${projApp}`);
  assert.deepEqual(withCv.body.data.resume, { fileName: 'cv.pdf', size: 1234, uploadedAt: '2026-11-05T10:00:00.000Z' });

  const t = await sa.get(`/api/admin/candidates/${testApp}`);
  assert.equal(t.body.data.roundType, 'TEST');
  assert.equal(t.body.data.project, null);

  const projDrive = (await prisma.candidate.findUniqueOrThrow({ where: { id: projApp }, select: { driveId: true } })).driveId;
  const lb = await sa.get(`/api/admin/leaderboard?driveId=${projDrive}`);
  assert.equal(lb.status, 200, JSON.stringify(lb.body));
  assert.deepEqual(lb.body.data.items.map((r: { candidateCode: string }) => r.candidateCode), ['P-001']);
  assert.equal(lb.body.data.items[0].project.file.fileName, 'my-project.zip');
  assert.equal(lb.body.data.items[0].compositeScore, null);
});

test('decisions on a PROJECT round: no submission → skipped NOT_SUBMITTED; submitted → decided; then locked', async () => {
  const res = await sa.post('/api/admin/candidates/bulk/result').send({ candidateIds: [projApp, idleApp], decision: 'SHORTLISTED', sendEmail: false });
  assert.equal(res.status, 200, JSON.stringify(res.body));
  assert.equal(res.body.data.updated, 1);
  assert.deepEqual(res.body.data.skipped.map((s: { candidateId: string; reason: string }) => [s.candidateId, s.reason]), [[idleApp, 'NOT_SUBMITTED']]);
  const single = await sa.post(`/api/admin/candidates/${idleApp}/decision`).send({ decision: 'REJECTED' });
  assert.equal(single.status, 409);
  assert.equal(single.body.error.message, 'A decision can only be made after the project is submitted');
  const asha = ashaAgent;
  const locked = await asha.put(`${base(projApp)}/github`).send({ url: 'https://github.com/asha/again' });
  assert.equal(locked.status, 409);
  assert.equal(locked.body.error.message, 'Your result is already out, so the submission is locked.');
});

test('project viewer: lists the zip and reads a text file (audited once); bad zip 422; Evaluator 403', async () => {
  // Asha's stored ZIP is a fake (magic bytes + junk): the viewer says so instead of failing.
  const bad = await sa.get(`/api/admin/candidates/${projApp}/project/files`);
  assert.equal(bad.status, 422, JSON.stringify(bad.body));
  assert.equal(bad.body.error.code, 'PROJECT_UNREADABLE');

  const real = Buffer.from(zipSync({ 'proj/README.md': strToU8('# Bala\n'), 'proj/src/main.py': strToU8('print("hi")\n'), 'proj/img.png': new Uint8Array([0x89, 0, 1]) }));
  const up = await balaAgent.put(`${base(otherApp)}/file`).attach('file', real, 'bala.zip');
  assert.equal(up.status, 200, JSON.stringify(up.body));

  const list = await sa.get(`/api/admin/candidates/${otherApp}/project/files`);
  assert.equal(list.status, 200, JSON.stringify(list.body));
  assert.equal(list.body.data.fileName, 'bala.zip');
  assert.equal(list.body.data.size, real.length);
  assert.equal(list.body.data.truncated, false);
  assert.deepEqual(list.body.data.files.map((f: { path: string }) => f.path), ['proj/img.png', 'proj/README.md', 'proj/src/main.py']);

  const file = await sa.get(`/api/admin/candidates/${otherApp}/project/file`).query({ path: 'proj/src/main.py' });
  assert.equal(file.status, 200, JSON.stringify(file.body));
  assert.deepEqual(file.body.data, { path: 'proj/src/main.py', size: 12, content: 'print("hi")\n', skipped: null });
  const img = await sa.get(`/api/admin/candidates/${otherApp}/project/file`).query({ path: 'proj/img.png' });
  assert.equal(img.body.data.skipped, 'BINARY');
  assert.equal((await sa.get(`/api/admin/candidates/${otherApp}/project/file`).query({ path: 'nope.txt' })).status, 404);
  assert.equal((await sa.get(`/api/admin/candidates/${otherApp}/project/file`)).status, 400);

  assert.equal(await prisma.adminAuditLog.count({ where: { action: 'PROJECT_VIEWED', entityId: otherApp } }), 1);
  assert.equal((await ev.get(`/api/admin/candidates/${otherApp}/project/files`)).status, 403);
  assert.equal((await ev.get(`/api/admin/candidates/${otherApp}/project/file`).query({ path: 'proj/README.md' })).status, 403);
  assert.equal((await sa.get(`/api/admin/candidates/${idleApp}/project/files`)).status, 404);
});

test('document round: the HOD-chosen kind reaches the candidate; only a matching document is taken; preview and download; kind then fixed', async () => {
  const role = await prisma.jobRole.create({ data: { name: 'Relationship Manager' } });
  const { driveId, roundId } = await createDrive(role.id, { college: 'IITG', isOpen: true, windowEnd: FAR });
  // Through the admin API, as the round dialog sends it.
  const set = await sa.put(`/api/admin/rounds/${roundId}`).send({ type: 'PROJECT', projectKind: 'DOCUMENT', durationMinutes: 60 });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  assert.equal(set.body.data.projectKind, 'DOCUMENT');

  const dev = await createCandidate({ candidateCode: 'P-010', fullName: 'Dev', email: 'dev@projects.test', driveId, jobRoleId: role.id });
  const devAgent = await candidateSignIn('dev@projects.test');
  const exam = (await devAgent.get('/api/candidate/exams')).body.data.exams.find((e: { applicationId: string }) => e.applicationId === dev.id);
  assert.equal(exam.roundType, 'PROJECT');
  assert.equal(exam.projectKind, 'DOCUMENT');

  const gh = await devAgent.put(`${base(dev.id)}/github`).send({ url: 'https://github.com/dev/x' });
  assert.equal(gh.status, 400, JSON.stringify(gh.body));
  const zip = await devAgent.put(`${base(dev.id)}/file`).attach('file', ZIP, 'work.zip');
  assert.equal(zip.status, 400);
  assert.equal(zip.body.error.code, 'INVALID_FILE_TYPE');
  const renamed = await devAgent.put(`${base(dev.id)}/file`).attach('file', ZIP, 'work.pdf');
  assert.equal(renamed.status, 400);

  const PDF = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(300, 5)]);
  const up = await devAgent.put(`${base(dev.id)}/file`).attach('file', PDF, 'client-pitch.pdf');
  assert.equal(up.status, 200, JSON.stringify(up.body));
  assert.equal(up.body.data.file.fileName, 'client-pitch.pdf');
  assert.equal(up.body.data.githubUrl, null);
  assert.match(store.keys().find((k) => k.startsWith(`projects/${dev.id}/`))!, /\.pdf$/);

  const detail = await sa.get(`/api/admin/candidates/${dev.id}`);
  assert.equal(detail.body.data.projectKind, 'DOCUMENT');
  const dl = await sa.get(`/api/admin/candidates/${dev.id}/project/download`);
  assert.equal(dl.status, 200);
  assert.equal(dl.headers['content-type'], 'application/pdf');
  assert.match(String(dl.headers['content-disposition']), /^attachment; filename="client-pitch\.pdf"/);
  const inline = await sa.get(`/api/admin/candidates/${dev.id}/project/download?inline=1`);
  assert.match(String(inline.headers['content-disposition']), /^inline/);
  // The code viewer is for code rounds only.
  assert.equal((await sa.get(`/api/admin/candidates/${dev.id}/project/files`)).status, 404);
  // The in-app document viewer fetches the bytes as an attachment, audited as viewed.
  const viewed = await prisma.adminAuditLog.count({ where: { action: 'PROJECT_VIEWED', entityId: dev.id } });
  const view = await sa.get(`/api/admin/candidates/${dev.id}/project/document`).buffer(true);
  assert.equal(view.status, 200);
  assert.equal(view.headers['content-type'], 'application/pdf');
  assert.match(String(view.headers['content-disposition']), /^attachment/);
  assert.equal(Buffer.from(view.body as Buffer).subarray(0, 5).toString(), '%PDF-');
  assert.equal(await prisma.adminAuditLog.count({ where: { action: 'PROJECT_VIEWED', entityId: dev.id } }), viewed + 1);
  assert.equal((await ev.get(`/api/admin/candidates/${dev.id}/project/document`)).status, 403);
  // A code round's zip is not a document.
  assert.equal((await sa.get(`/api/admin/candidates/${otherApp}/project/document`)).status, 404);

  const locked = await sa.put(`/api/admin/rounds/${roundId}`).send({ projectKind: 'CODE', durationMinutes: 60 });
  assert.equal(locked.status, 409, JSON.stringify(locked.body));
});
