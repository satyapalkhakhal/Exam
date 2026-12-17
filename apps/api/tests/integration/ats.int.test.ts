// ATS end to end against exam_test with the in-memory object store: the JD is
// compulsory (typed or read from a PDF/DOCX), and a candidate's resume is parsed
// and scored verbatim against it.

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
import { zipSync, strToU8 } from 'fflate';
import { createCandidate, createRoleWithDrive } from './helpers.js';

const SA = { email: 'super@ats.test', password: 'super-pass-123' };
const EV = { email: 'eval@ats.test', password: 'eval-pass-123' };
const store = createMemoryObjectStore();

let app: Express;
let sa: request.Agent;
let ev: request.Agent;
let cand = '';
let roleId = '';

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


const JD = `Requirements:
- Node.js, TypeScript
- PostgreSQL
Good to have:
- Kubernetes`;

const docx = (paras: string[]) =>
  Buffer.from(zipSync({ 'word/document.xml': strToU8(`<w:document><w:body>${paras.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join('')}</w:body></w:document>`) }));
const DOCX = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

before(async () => {
  assert.match(env.DATABASE_URL, /\/exam_test(\?|$)/);
  assert.match(env.REDIS_URL, /\/15$/);
  await prisma.$executeRawUnsafe(
    'TRUNCATE TABLE admin_audit_logs, candidate_login_logs, activity_logs, candidate_status_history, exam_attempts, project_submissions, candidate_accounts, candidates, drives, colleges, exam_rounds, job_roles, admin_users RESTART IDENTITY CASCADE',
  );
  await getRedis().flushdb();
  for (const [c, name, role] of [
    [SA, 'A Super', 'SUPER_ADMIN'],
    [EV, 'A Eval', 'EVALUATOR'],
  ] as const) {
    await prisma.adminUser.create({ data: { email: c.email, name, role, passwordHash: await bcrypt.hash(c.password, 4) } });
  }
  const r = await createRoleWithDrive('Backend Engineer', { college: 'IITG', batch: 'Dec 2026' });
  roleId = (await prisma.drive.findUniqueOrThrow({ where: { id: r.driveId }, select: { round: { select: { jobRoleId: true } } } })).round.jobRoleId;
  cand = (await createCandidate({ candidateCode: 'ATS-001', fullName: 'Asha', email: 'asha@ats.test', driveId: r.driveId })).id;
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

async function giveResume(bytes: Buffer, mimeType: string, fileName: string) {
  const key = `resumes/test/${fileName}`;
  const { Readable } = await import('node:stream');
  await store.put(key, Readable.from(bytes), mimeType);
  const c = await prisma.candidate.findUniqueOrThrow({ where: { id: cand }, select: { accountId: true } });
  await prisma.candidateAccount.update({ where: { id: c.accountId }, data: { resumeKey: key, resumeFileName: fileName, resumeMimeType: mimeType, resumeSize: bytes.length, resumeUploadedAt: new Date(), resumeText: null } });
}

test('a job profile needs a job description; it can be read from a DOCX upload', async () => {
  const noJd = await sa.post('/api/admin/roles').send({ name: 'Data Analyst', type: 'PLACEMENT' });
  assert.equal(noJd.status, 400);
  const short = await sa.post('/api/admin/roles').send({ name: 'Data Analyst', description: 'Too short', type: 'PLACEMENT' });
  assert.equal(short.status, 400);

  const file = await sa.post('/api/admin/roles/jd-file').attach('file', docx(['Requirements:', '- SQL, Excel, Power BI', 'Good to have: Python']), 'jd.docx');
  assert.equal(file.status, 200, JSON.stringify(file.body));
  assert.equal(file.body.data.text, 'Requirements:\n- SQL, Excel, Power BI\nGood to have: Python');
  const bad = await sa.post('/api/admin/roles/jd-file').attach('file', Buffer.from('hello'), 'jd.txt');
  assert.equal(bad.status, 400);

  const made = await sa.post('/api/admin/roles').send({ name: 'Data Analyst', description: `We hire analysts.\n${file.body.data.text}`, type: 'PLACEMENT' });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.match(made.body.data.description, /Power BI/);
  assert.equal(made.body.data.atsPassScore, 50, 'default cut-off');
  assert.equal((await sa.patch(`/api/admin/roles/${made.body.data.id}`).send({ description: '' })).status, 400);
});

test('ATS report: statuses, then a verbatim score with quoted evidence (cached, audited)', async () => {
  const url = `/api/admin/candidates/${cand}/ats`;
  assert.equal((await ev.get(url)).status, 403);
  assert.equal((await sa.get(url)).body.data.status, 'NO_RESUME');

  await giveResume(docx(['Asha Rao', 'Skills', 'Node.js, Typescript, Postgres', 'Experience', 'Backend Engineer at Acme']), DOCX, 'cv.docx');
  assert.equal((await sa.get(url)).body.data.status, 'NO_JD');

  await prisma.jobRole.update({ where: { id: roleId }, data: { description: JD } });
  const res = await sa.get(url);
  assert.equal(res.status, 200);
  const r = res.body.data;
  assert.equal(r.status, 'OK');
  const kw = (t: string) => r.keywords.find((k: { term: string }) => k.term === t);
  assert.equal(kw('Node.js').matched, true);
  assert.equal(kw('Node.js').evidence, 'Node.js, Typescript, Postgres');
  assert.equal(kw('PostgreSQL').matched, false, 'Postgres is not PostgreSQL verbatim');
  assert.equal(r.breakdown.titleMatched, true);
  assert.ok(r.score > 0 && r.score < 100);
  assert.deepEqual(r.parsed.sections.map((s: { kind: string }) => s.kind), ['CONTACT', 'SKILLS', 'EXPERIENCE']);

  const acc = await prisma.candidate.findUniqueOrThrow({ where: { id: cand }, select: { account: { select: { resumeText: true } } } });
  assert.match(acc.account.resumeText ?? '', /Backend Engineer at Acme/);
  assert.ok((await prisma.adminAuditLog.count({ where: { action: 'RESUME_ATS_VIEWED', entityId: cand } })) >= 1);

  assert.equal(r.passScore, 50);
  assert.equal(r.verdict, r.score >= 50 ? 'SHORTLIST' : 'REJECT');

  // The verdict follows the job profile's cut-off.
  assert.equal((await sa.patch(`/api/admin/roles/${roleId}`).send({ atsPassScore: 101 })).status, 400);
  assert.equal((await sa.patch(`/api/admin/roles/${roleId}`).send({ atsPassScore: r.score + 1 })).status, 200);
  const rejected = (await sa.get(url)).body.data;
  assert.deepEqual([rejected.verdict, rejected.passScore], ['REJECT', r.score + 1]);
  assert.equal((await sa.patch(`/api/admin/roles/${roleId}`).send({ atsPassScore: r.score })).status, 200);
  assert.equal((await sa.get(url)).body.data.verdict, 'SHORTLIST');

  await giveResume(Buffer.from('\xd0\xcf\x11\xe0'), 'application/msword', 'cv.doc');
  assert.equal((await sa.get(url)).body.data.status, 'UNSUPPORTED_FORMAT');
});
