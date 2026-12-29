// scripts/purge-candidates.ts
// Retention step from deployment §10: anonymises the personal fields of every
// finished candidate created before a cut-off date, and keeps what the
// shortlisting record needs (candidateCode, status, answers and marks). A candidate
// account (the sign-in identity shared by a person's applications) is anonymised
// once every one of its applications has been. Login logs lose their
// coordinates, IP and user agent, activity logs their IP and user agent, and
// email dispatches (docs/email-templates.md) their address and rendered
// content (rows stay; the purge is the only writer besides the app's inserts),
// and AI scores (docs/ai-evaluation.md) their rationale, strengths and
// improvements text (marks, confidence and concerns stay for the record).
// Camera snapshots go completely (rows and pictures).
// Stored files (spec 2026-12-02) go too: a purged candidate's project zip is
// deleted from object storage and its file and GitHub link nulled; an
// anonymised account's resume likewise. A failed object delete is counted and
// printed, never fatal (the columns are nulled either way, so it is orphaned).
// It is a dry run unless
// --yes is passed, and it writes one audit row when it applies.
// Usage: pnpm --filter @exam/api purge-candidates --before 2027-04-30 [--yes]

import { prisma } from '../infrastructure/db/prisma.js';
import { getObjectStore } from '../infrastructure/storage/index.js';
import type { ObjectStore } from '../infrastructure/storage/objectStore.js';

export interface PurgeableCandidate {
  id: string;
  candidateCode: string;
  fullName: string;
  email: string;
  mobile: string | null;
  rollNumber: string | null;
  xPercentage: unknown;
  xiiPercentage: unknown;
  majorCpi: unknown;
  discipline: string | null;
  programme: string | null;
  extra: unknown;
  status: string;
}

/** Returns the anonymised copy of a candidate row: PII and academics cleared, code and status kept. */
export function anonymizeCandidate<T extends PurgeableCandidate>(row: T): T {
  return {
    ...row,
    fullName: 'Anonymised',
    email: `anon+${row.id}@invalid`,
    mobile: null,
    rollNumber: null,
    xPercentage: null,
    xiiPercentage: null,
    majorCpi: null,
    discipline: null,
    programme: null,
    extra: {},
  };
}

/** The anonymised sign-in identity of a candidate account: no email, no mobile. */
export function anonymizeAccount(id: string): { email: string; mobile: null } {
  return { email: `anon+${id}@invalid`, mobile: null };
}

const IP_PLACEHOLDER = '0.0.0.0';

/** Update payloads that strip location, IP and device data from a purged candidate's log rows. */
export const LOG_SCRUB = {
  loginLog: { latitude: null, longitude: null, accuracyM: null, ip: IP_PLACEHOLDER, userAgent: '' },
  activityLog: { ip: IP_PLACEHOLDER, userAgent: null },
} as const;

/** Update payload for a purged candidate's email dispatches: address and rendered content go, the record stays. */
export const EMAIL_DISPATCH_SCRUB = (candidateId: string) =>
  ({ toEmail: `anon+${candidateId}@invalid`, subject: 'Anonymised', html: '', text: '' }) as const;

/** Update payload for a purged candidate's AI scores: the free text derived from their answers goes. */
export const AI_SCORE_SCRUB = { rationale: null, strengths: [], improvements: [] } as const;

/** Update payload for a purged candidate's project submission: the zip and the link go, the dates stay. */
export const PROJECT_SCRUB = { githubUrl: null, fileKey: null, fileName: null, fileSize: null, fileUploadedAt: null } as const;

/** Update payload for an anonymised account's resume. */
export const RESUME_SCRUB = { resumeKey: null, resumeFileName: null, resumeMimeType: null, resumeSize: null, resumeUploadedAt: null } as const;

/** Deletes each key; a failure (or no store configured) is counted and warned, never thrown. */
export async function deleteStoredObjects(
  store: Pick<ObjectStore, 'delete'> | null,
  keys: string[],
  warn: (message: string) => void,
): Promise<{ deleted: number; failed: number }> {
  let deleted = 0;
  let failed = 0;
  for (const key of keys) {
    if (!store) {
      failed += 1;
      warn(`Object storage is not configured; ${key} was not deleted.`);
      continue;
    }
    try {
      await store.delete(key);
      deleted += 1;
    } catch (err) {
      failed += 1;
      warn(`Could not delete ${key}: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
  return { deleted, failed };
}

export function parsePurgeArgs(argv: string[]): { before: Date; apply: boolean } {
  const i = argv.indexOf('--before');
  const raw = i >= 0 ? argv[i + 1] : undefined;
  const before = raw && /^\d{4}-\d{2}-\d{2}$/.test(raw) ? new Date(`${raw}T00:00:00.000Z`) : null;
  if (!before || Number.isNaN(before.getTime())) throw new Error('Usage: purge-candidates --before YYYY-MM-DD [--yes]');
  return { before, apply: argv.includes('--yes') };
}

async function main(): Promise<void> {
  const { before, apply } = parsePurgeArgs(process.argv.slice(2));
  const where = { createdAt: { lt: before }, status: { not: 'IN_PROGRESS' as const }, fullName: { not: 'Anonymised' } };
  const total = await prisma.candidate.count({ where });
  if (!apply) {
    console.log(`Dry run: ${total} candidate(s) created before ${before.toISOString().slice(0, 10)} would be anonymised. Re-run with --yes to apply.`);
    return;
  }
  const rows = await prisma.candidate.findMany({ where });
  const objectKeys: string[] = [];
  for (const row of rows) {
    const project = await prisma.projectSubmission.findUnique({ where: { candidateId: row.id }, select: { fileKey: true } });
    if (project?.fileKey) objectKeys.push(project.fileKey);
    const shots = await prisma.proctorSnapshot.findMany({ where: { attempt: { candidateId: row.id } }, select: { objectKey: true } });
    objectKeys.push(...shots.map((s) => s.objectKey));
    const c = anonymizeCandidate(row);
    await prisma.$transaction([
      prisma.candidate.update({
        where: { id: row.id },
        data: {
          fullName: c.fullName, email: c.email, mobile: null, rollNumber: null, xPercentage: null,
          xiiPercentage: null, majorCpi: null, discipline: null, programme: null, extra: {},
        },
      }),
      prisma.candidateLoginLog.updateMany({
        where: { candidateId: row.id },
        data: LOG_SCRUB.loginLog,
      }),
      prisma.activityLog.updateMany({
        where: { candidateId: row.id },
        data: LOG_SCRUB.activityLog,
      }),
      prisma.emailDispatch.updateMany({
        where: { candidateId: row.id },
        data: EMAIL_DISPATCH_SCRUB(row.id),
      }),
      prisma.aiQuestionScore.updateMany({
        where: { attemptQuestion: { attempt: { candidateId: row.id } } },
        data: AI_SCORE_SCRUB,
      }),
      prisma.proctorSnapshot.deleteMany({ where: { attempt: { candidateId: row.id } } }),
      prisma.projectSubmission.updateMany({ where: { candidateId: row.id }, data: PROJECT_SCRUB }),
    ]);
  }
  // An account goes only when none of its applications still holds personal data.
  const accounts = await prisma.candidateAccount.findMany({
    where: { NOT: { email: { endsWith: '@invalid' } }, applications: { every: { fullName: 'Anonymised' } } },
    select: { id: true, resumeKey: true },
  });
  for (const a of accounts) {
    if (a.resumeKey) objectKeys.push(a.resumeKey);
    await prisma.candidateAccount.update({ where: { id: a.id }, data: { ...anonymizeAccount(a.id), ...RESUME_SCRUB } });
  }
  const files = await deleteStoredObjects(getObjectStore(), objectKeys, (m) => console.warn(m));
  await prisma.adminAuditLog.create({
    data: { action: 'CANDIDATES_PURGED', entity: 'candidate', metadata: { before: before.toISOString(), count: rows.length, accounts: accounts.length, filesDeleted: files.deleted, filesFailed: files.failed, via: 'cli' } },
  });
  console.log(`Anonymised ${rows.length} candidate(s) created before ${before.toISOString().slice(0, 10)}.`);
  console.log(`Stored files: ${files.deleted} deleted, ${files.failed} failed${files.failed > 0 ? ' (see warnings above; delete them by hand from the bucket)' : ''}.`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main()
    .catch((err: unknown) => {
      console.error('purge-candidates failed:', err instanceof Error ? err.message : err);
      process.exitCode = 1;
    })
    .finally(() => prisma.$disconnect());
}
