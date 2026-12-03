import { test } from 'node:test';
import assert from 'node:assert/strict';
import { anonymizeCandidate, parsePurgeArgs, LOG_SCRUB, EMAIL_DISPATCH_SCRUB, AI_SCORE_SCRUB } from '../src/scripts/purge-candidates.js';

const row = {
  id: '6b1f0c52-1111-4222-8333-944455556666',
  candidateCode: 'ARH-2026-0042',
  fullName: 'Asha Verma',
  email: 'asha@example.com',
  mobile: '9876543210',
  rollNumber: 'R-77',
  xPercentage: '88.50',
  xiiPercentage: '91.00',
  majorCpi: '8.40',
  discipline: 'Commerce',
  programme: 'B.Com',
  extra: { city: 'Pune', college: 'XYZ' },
  status: 'EVALUATED',
};

test('anonymizeCandidate strips personal fields and keeps the code and status', () => {
  const out = anonymizeCandidate(row);
  assert.equal(out.fullName, 'Anonymised');
  assert.equal(out.email, `anon+${row.id}@invalid`);
  assert.equal(out.mobile, null);
  assert.equal(out.rollNumber, null);
  assert.equal(out.xPercentage, null);
  assert.equal(out.xiiPercentage, null);
  assert.equal(out.majorCpi, null);
  assert.equal(out.discipline, null);
  assert.equal(out.programme, null);
  assert.deepEqual(out.extra, {});
  assert.equal(out.candidateCode, row.candidateCode);
  assert.equal(out.status, 'EVALUATED');
});

test('anonymizeCandidate does not mutate its input', () => {
  const copy = structuredClone(row);
  anonymizeCandidate(copy);
  assert.deepEqual(copy, row);
});

test('parsePurgeArgs requires --before and treats a missing --yes as a dry run', () => {
  assert.throws(() => parsePurgeArgs([]), /--before/);
  assert.throws(() => parsePurgeArgs(['--before', 'not-a-date']), /--before/);
  const dry = parsePurgeArgs(['--before', '2027-04-30']);
  assert.equal(dry.before.toISOString(), '2027-04-30T00:00:00.000Z');
  assert.equal(dry.apply, false);
  assert.equal(parsePurgeArgs(['--before', '2027-04-30', '--yes']).apply, true);
});

test('log scrub payloads clear IP and device data, using one IP placeholder for both tables', () => {
  assert.equal(LOG_SCRUB.activityLog.ip, LOG_SCRUB.loginLog.ip);
  assert.equal(LOG_SCRUB.activityLog.userAgent, null);
  assert.equal(LOG_SCRUB.loginLog.userAgent, '');
  assert.equal(LOG_SCRUB.loginLog.latitude, null);
  assert.equal(LOG_SCRUB.loginLog.longitude, null);
});

test('anonymizeAccount clears the sign-in identity of a purged account', async () => {
  const { anonymizeAccount } = await import('../src/scripts/purge-candidates.js');
  assert.deepEqual(anonymizeAccount('acc-1'), { email: 'anon+acc-1@invalid', mobile: null });
});

test('EMAIL_DISPATCH_SCRUB removes the address and rendered content', () => {
  const s = EMAIL_DISPATCH_SCRUB(row.id);
  assert.equal(s.toEmail, `anon+${row.id}@invalid`);
  assert.equal(s.html, '');
  assert.equal(s.text, '');
  assert.equal(s.subject, 'Anonymised');
});

test('AI_SCORE_SCRUB blanks the free text derived from the answers and nothing else', () => {
  assert.deepEqual(AI_SCORE_SCRUB, { rationale: null, strengths: [], improvements: [] });
  assert.deepEqual(Object.keys(AI_SCORE_SCRUB).sort(), ['improvements', 'rationale', 'strengths']);
});

test('file scrub payloads null every resume column and the project file + link', async () => {
  const { RESUME_SCRUB, PROJECT_SCRUB } = await import('../src/scripts/purge-candidates.js');
  assert.deepEqual(RESUME_SCRUB, { resumeKey: null, resumeFileName: null, resumeMimeType: null, resumeSize: null, resumeUploadedAt: null });
  assert.deepEqual(PROJECT_SCRUB, { githubUrl: null, fileKey: null, fileName: null, fileSize: null, fileUploadedAt: null });
});

test('deleteStoredObjects deletes every key, counts failures and keeps going', async () => {
  const { deleteStoredObjects } = await import('../src/scripts/purge-candidates.js');
  const deleted: string[] = [];
  const store = {
    delete: async (key: string) => {
      if (key === 'resumes/b/2.pdf') throw new Error('boom');
      deleted.push(key);
    },
  };
  const warnings: string[] = [];
  const out = await deleteStoredObjects(store, ['projects/a/1.zip', 'resumes/b/2.pdf', 'resumes/c/3.pdf'], (m) => warnings.push(m));
  assert.deepEqual(deleted, ['projects/a/1.zip', 'resumes/c/3.pdf']);
  assert.deepEqual(out, { deleted: 2, failed: 1 });
  assert.equal(warnings.length, 1);
  assert.match(warnings[0]!, /resumes\/b\/2\.pdf/);
  assert.deepEqual(await deleteStoredObjects(null, ['x'], () => undefined), { deleted: 0, failed: 1 }, 'no store configured: every key counts as failed');
});
