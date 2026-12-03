// modules/projects/projects.service.ts
// PROJECT-round submissions (design §7.3–7.4): a zip in object storage
// (projects/<candidateId>/<uuid>.zip) and/or a GitHub link, at least one,
// replaceable until the drive deadline (windowEnd), locked once the result is
// out. The window is judged on the server clock when the request COMPLETES: an
// upload that started in time but finished late is rejected and removed.
//
// planChange holds the rules; the repository runs it with the application row
// locked, so two tabs cannot race a removal into an empty submission.

import type { Readable } from 'node:stream';
import type { Request } from 'express';
import type { CandidateResult, CandidateStatus, ProjectSubmissionDto, RoundType } from '@exam/shared';
import type { ObjectStore } from '../../infrastructure/storage/objectStore.js';
import { newObjectKey } from '../../infrastructure/storage/objectStore.js';
import { receiveSingleFile } from '../../shared/middleware/streamUpload.js';
import { AppError, badRequest, conflict, notFound } from '../../shared/errors.js';
import type { AuditRecord } from '../audit/index.js';
import { parseGithubUrl } from './githubUrl.js';

export const PROJECT_MAX_BYTES = 100 * 1024 * 1024;

export interface SubmissionRow {
  githubUrl: string | null;
  fileKey: string | null;
  fileName: string | null;
  fileSize: number | null;
  fileUploadedAt: Date | null;
  submittedAt: Date;
  updatedAt: Date;
}

export interface ProjectContext {
  candidateId: string;
  roundType: RoundType;
  status: CandidateStatus;
  result: CandidateResult | null;
  isOpen: boolean;
  windowStart: Date | null;
  windowEnd: Date | null;
  submission: SubmissionRow | null;
}

export type SubmissionChange =
  | { kind: 'file'; key: string; fileName: string; size: number }
  | { kind: 'github'; url: string }
  | { kind: 'remove'; part: 'file' | 'github' };

export interface ChangePlan {
  row: SubmissionRow;
  created: boolean;
  statusToSubmitted: boolean;
  /** An object the change replaced or removed: delete it after the commit. */
  previousKey: string | null;
}

/** The submission rules, given the state read under the lock. Throws to refuse. */
export function planChange(
  state: { status: CandidateStatus; result: CandidateResult | null; submission: SubmissionRow | null },
  change: SubmissionChange,
  at: Date,
): ChangePlan {
  if (state.result !== null) throw conflict('Your result is already out, so the submission is locked.');
  const cur = state.submission;
  const base: SubmissionRow = cur ?? { githubUrl: null, fileKey: null, fileName: null, fileSize: null, fileUploadedAt: null, submittedAt: at, updatedAt: at };
  let next: SubmissionRow;
  let previousKey: string | null = null;
  switch (change.kind) {
    case 'file':
      next = { ...base, fileKey: change.key, fileName: change.fileName, fileSize: change.size, fileUploadedAt: at };
      previousKey = cur?.fileKey ?? null;
      break;
    case 'github':
      next = { ...base, githubUrl: change.url };
      break;
    case 'remove': {
      const has = change.part === 'file' ? cur?.fileKey : cur?.githubUrl;
      if (!cur || !has) throw badRequest(change.part === 'file' ? 'There is no folder to remove.' : 'There is no GitHub link to remove.');
      const otherLeft = change.part === 'file' ? cur.githubUrl : cur.fileKey;
      if (!otherLeft) throw badRequest('Keep at least the folder or the GitHub link.');
      next = change.part === 'file' ? { ...base, fileKey: null, fileName: null, fileSize: null, fileUploadedAt: null } : { ...base, githubUrl: null };
      previousKey = change.part === 'file' ? cur.fileKey : null;
      break;
    }
  }
  return {
    row: { ...next, updatedAt: at },
    created: cur === null,
    statusToSubmitted: cur === null && state.status !== 'SUBMITTED',
    previousKey,
  };
}

export interface ProjectsRepository {
  /** The application's round, drive window, result and submission; null when it does not exist. */
  context(applicationId: string): Promise<ProjectContext | null>;
  /** One transaction with the application row locked: planChange, the row, status + history on creation, audit. */
  commit(applicationId: string, change: SubmissionChange, audit: AuditRecord, at: Date): Promise<{ row: SubmissionRow; previousKey: string | null }>;
  /** The stored zip of a candidate's PROJECT submission, or null. */
  fileForAdmin(candidateId: string): Promise<{ key: string; fileName: string } | null>;
}

export interface ProjectsDeps {
  store: () => ObjectStore;
  repo: ProjectsRepository;
  audit: (entry: AuditRecord) => Promise<void>;
  warn: (message: string, meta: Record<string, unknown>) => void;
  now: () => Date;
  /** Project uploads in flight at once in this process (each buffers ~10 MiB); default 20. */
  maxConcurrentUploads?: number;
}

export const DEFAULT_MAX_CONCURRENT_UPLOADS = 20;

export const toProjectDto = (r: SubmissionRow): ProjectSubmissionDto => ({
  githubUrl: r.githubUrl,
  file: r.fileKey && r.fileName && r.fileSize !== null && r.fileUploadedAt ? { fileName: r.fileName, size: r.fileSize, uploadedAt: r.fileUploadedAt.toISOString() } : null,
  submittedAt: r.submittedAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});

/** OPEN only while the drive is open, after windowStart and up to windowEnd; a project needs a windowEnd. */
export function projectWindow(ctx: Pick<ProjectContext, 'isOpen' | 'windowStart' | 'windowEnd'>, now: Date): 'OPEN' | 'NOT_YET' | 'PAST' {
  if (ctx.windowEnd !== null && now.getTime() > ctx.windowEnd.getTime()) return 'PAST';
  if (!ctx.isOpen || ctx.windowEnd === null) return 'NOT_YET';
  if (ctx.windowStart !== null && now.getTime() < ctx.windowStart.getTime()) return 'NOT_YET';
  return 'OPEN';
}

const closed = (w: 'NOT_YET' | 'PAST') =>
  new AppError(409, 'SUBMISSION_CLOSED', w === 'PAST' ? 'The deadline has passed.' : 'Submissions are not open yet.');

export function createProjectsService(deps: ProjectsDeps) {
  const projectNotFound = () => notFound('Project not found.');

  async function loadProject(applicationId: string): Promise<ProjectContext> {
    const ctx = await deps.repo.context(applicationId);
    if (!ctx || ctx.roundType !== 'PROJECT') throw projectNotFound();
    return ctx;
  }

  async function assertOpen(applicationId: string): Promise<ProjectContext> {
    const ctx = await loadProject(applicationId);
    const w = projectWindow(ctx, deps.now());
    if (w !== 'OPEN') throw closed(w);
    if (ctx.result !== null) throw conflict('Your result is already out, so the submission is locked.');
    return ctx;
  }

  const auditOf = (applicationId: string, action: string, metadata: Record<string, unknown>): AuditRecord => ({
    adminId: null,
    action,
    entity: 'candidate',
    entityId: applicationId,
    metadata,
  });

  async function commitAndCleanup(applicationId: string, change: SubmissionChange, audit: AuditRecord): Promise<ProjectSubmissionDto> {
    const { row, previousKey } = await deps.repo.commit(applicationId, change, audit, deps.now());
    if (previousKey) {
      await deps.store().delete(previousKey).catch((err: unknown) =>
        deps.warn('old project object not deleted', { key: previousKey, message: err instanceof Error ? err.message : 'unknown' }),
      );
    }
    return toProjectDto(row);
  }

  async function get(applicationId: string): Promise<ProjectSubmissionDto | null> {
    const ctx = await loadProject(applicationId);
    return ctx.submission ? toProjectDto(ctx.submission) : null;
  }

  // A deadline burst must not take the exam server's memory with it.
  const maxUploads = deps.maxConcurrentUploads ?? DEFAULT_MAX_CONCURRENT_UPLOADS;
  let uploadsInFlight = 0;

  async function uploadFile(applicationId: string, req: Request): Promise<ProjectSubmissionDto> {
    if (uploadsInFlight >= maxUploads) {
      throw new AppError(503, 'UPLOADS_BUSY', 'Many projects are being uploaded right now. Please try again in a minute.');
    }
    uploadsInFlight += 1;
    try {
      return await uploadFileNow(applicationId, req);
    } finally {
      uploadsInFlight -= 1;
    }
  }

  async function uploadFileNow(applicationId: string, req: Request): Promise<ProjectSubmissionDto> {
    await assertOpen(applicationId);
    const store = deps.store();
    const key = newObjectKey('projects', applicationId, 'zip');
    let file: { fileName: string; size: number };
    try {
      file = await receiveSingleFile(
        req,
        { field: 'file', maxBytes: PROJECT_MAX_BYTES, allowedExts: ['.zip'], allowedKinds: ['zip', 'zip-empty'] },
        async (f) => {
          const { size } = await store.put(key, f.stream, 'application/zip');
          return { fileName: f.originalName, size };
        },
      );
      // Judged when the upload completes: re-read the window (an admin may have moved it too).
      await assertOpen(applicationId);
      return await commitAndCleanup(
        applicationId,
        { kind: 'file', key, fileName: file.fileName, size: file.size },
        auditOf(applicationId, 'PROJECT_FILE_UPLOADED', { fileName: file.fileName, size: file.size }),
      );
    } catch (err) {
      await store.delete(key).catch(() => undefined);
      throw err;
    }
  }

  async function setGithub(applicationId: string, raw: string): Promise<ProjectSubmissionDto> {
    await loadProject(applicationId);
    const url = parseGithubUrl(raw);
    if (!url) throw badRequest('Enter a GitHub repository link like https://github.com/your-name/your-project.');
    await assertOpen(applicationId);
    return commitAndCleanup(applicationId, { kind: 'github', url }, auditOf(applicationId, 'PROJECT_GITHUB_SET', {}));
  }

  async function removePart(applicationId: string, part: 'file' | 'github'): Promise<ProjectSubmissionDto> {
    await assertOpen(applicationId);
    return commitAndCleanup(applicationId, { kind: 'remove', part }, auditOf(applicationId, 'PROJECT_PART_REMOVED', { part }));
  }

  async function openForAdmin(candidateId: string, actor: { id: string; ip: string | null }): Promise<{ stream: Readable; fileName: string; mimeType: string }> {
    const file = await deps.repo.fileForAdmin(candidateId);
    if (!file) throw notFound('No project folder uploaded.');
    const stream = await deps.store().get(file.key);
    await deps.audit({ adminId: actor.id, action: 'PROJECT_DOWNLOADED', entity: 'candidate', entityId: candidateId, metadata: { fileName: file.fileName }, ip: actor.ip });
    return { stream, fileName: file.fileName, mimeType: 'application/zip' };
  }

  return { get, uploadFile, setGithub, removePart, openForAdmin };
}

export type ProjectsService = ReturnType<typeof createProjectsService>;
