// 20261202120000_resume_and_project_submissions against exam_test: rounds default
// to TEST, one project submission per application, and an application with a
// submission cannot be deleted out from under it.

import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import { env } from '../../src/infrastructure/config/env.js';
import { prisma } from '../../src/infrastructure/db/prisma.js';
import { createCandidate, createDrive } from './helpers.js';

const RUN = crypto.randomBytes(3).toString('hex');
let roleId = '';
let driveId = '';
let roundId = '';

before(async () => {
  assert.match(env.DATABASE_URL, /\/exam_test(\?|$)/);
  roleId = (await prisma.jobRole.create({ data: { name: `ProjMig ${RUN}` } })).id;
  ({ driveId, roundId } = await createDrive(roleId));
});

after(async () => {
  await prisma.$disconnect();
});

test('a new round defaults to type TEST', async () => {
  const rows = await prisma.$queryRaw<{ type: string }[]>`SELECT type::text AS type FROM exam_rounds WHERE id = ${roundId}::uuid`;
  assert.equal(rows[0]?.type, 'TEST');
});

test('candidate accounts carry nullable resume columns', async () => {
  const c = await createCandidate({ candidateCode: `PM-${RUN}-r`, fullName: 'PM R', email: `pm-r-${RUN}@x.test`, jobRoleId: roleId, driveId });
  const rows = await prisma.$queryRaw<{ resume_key: string | null }[]>`SELECT resume_key FROM candidate_accounts WHERE id = ${c.accountId}::uuid`;
  assert.equal(rows[0]?.resume_key, null);
});

test('project_submissions.candidate_id is unique and restricts deleting the candidate', async () => {
  const c = await createCandidate({ candidateCode: `PM-${RUN}-p`, fullName: 'PM P', email: `pm-p-${RUN}@x.test`, jobRoleId: roleId, driveId });
  await prisma.$executeRaw`INSERT INTO project_submissions (candidate_id, github_url, submitted_at, updated_at) VALUES (${c.id}::uuid, 'https://github.com/a/b', now(), now())`;
  await assert.rejects(
    () => prisma.$executeRaw`INSERT INTO project_submissions (candidate_id, github_url, submitted_at, updated_at) VALUES (${c.id}::uuid, 'https://github.com/a/c', now(), now())`,
  );
  await assert.rejects(() => prisma.$executeRaw`DELETE FROM candidates WHERE id = ${c.id}::uuid`);
});
