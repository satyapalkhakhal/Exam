// modules/projects/projects.service.ts
// PROJECT-round submissions (design §7.3–7.4). The round's projectKind says what:
//   CODE     a zip (projects/<candidateId>/<uuid>.zip) and/or a GitHub link, at least one;
//   DOCUMENT one PDF, Word, PowerPoint or Excel file (projects/<candidateId>/<uuid>.<ext>), no link.
// Replaceable until the drive deadline (windowEnd), locked once the result is
// out. The window is judged on the server clock when the request COMPLETES: an
// upload that started in time but finished late is rejected and removed.
//
// planChange holds the rules; the repository runs it with the application row
// locked, so two tabs cannot race a removal into an empty submission.

import type { Readable } from 'node:stream';
import type { Request } from 'express';
import {
  PROJECT_DOCUMENT_EXTS,
  PROJECT_DOCUMENT_MAX_BYTES,
  PROJECT_VIEWER_MAX_FILE_BYTES,
  PROJECT_VIEWER_MAX_FILES,
  type CandidateResult,
  type CandidateStatus,
  type ProjectFileContentDto,
  type ProjectFileListDto,
  type ProjectKind,
  type ProjectSubmissionDto,
  type RoundType,
} from '@exam/shared';
import type { ObjectStore } from '../../infrastructure/storage/objectStore.js';
import { newObjectKey } from '../../infrastructure/storage/objectStore.js';
import { receiveSingleFile, type ReceiveOptions } from '../../shared/middleware/streamUpload.js';
import { AppError, badRequest, conflict, notFound } from '../../shared/errors.js';
import type { AuditRecord } from '../audit/index.js';
import { parseGithubUrl } from './githubUrl.js';
import { listZipFiles, readZipFile, ZipUnreadableError } from './zipViewer.js';

export const PROJECT_MAX_BYTES = 100 * 1024 * 1024;

/** Content type of a stored project file, from its extension (checked against its bytes on upload). */
export const PROJECT_MIME_TYPES: Readonly<Record<string, string>> = {
  zip: 'application/zip',
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
};

export const projectMimeType = (fileName: string): string => PROJECT_MIME_TYPES[fileName.split('.').pop()?.toLowerCase() ?? ''] ?? 'application/octet-stream';

/** What an upload may be, per round kind. Each document extension must carry its own format's bytes. */
export function projectUploadRules(kind: ProjectKind): ReceiveOptions {
  if (kind === 'CODE') return { field: 'file', maxBytes: PROJECT_MAX_BYTES, allowedExts: ['.zip'], allowedKinds: ['zip', 'zip-empty'] };
  return {
    field: 'file',
    maxBytes: PROJECT_DOCUMENT_MAX_BYTES,
    allowedExts: PROJECT_DOCUMENT_EXTS,
    allowedKinds: ['pdf', 'ole', 'zip'],
    kindsByExt: { '.pdf': ['pdf'], '.doc': ['ole'], '.ppt': ['ole'], '.xls': ['ole'], '.docx': ['zip'], '.pptx': ['zip'], '.xlsx': ['zip'] },
  };
}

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
  projectKind: ProjectKind;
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
  state: { status: CandidateStatus; result: CandidateResult | null; submission: SubmissionRow | null; projectKind?: ProjectKind },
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
      if (state.projectKind === 'DOCUMENT') throw badRequest('This round takes a document, not a GitHub link.');
      next = { ...base, githubUrl: change.url };
      break;
    case 'remove': {
      const has = change.part === 'file' ? cur?.fileKey : cur?.githubUrl;
      if (!cur || !has) throw badRequest(change.part === 'file' ? 'There is no folder to remove.' : 'There is no GitHub link to remove.');
      const otherLeft = change.part === 'file' ? cur.githubUrl : cur.fileKey;
      if (!otherLeft) {
        throw badRequest(state.projectKind === 'DOCUMENT' ? 'Upload a new file to replace this one.' : 'Keep at least the folder or the GitHub link.');
      }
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
  /** The stored file of a candidate's PROJECT submission and its round's kind, or null. */
  fileForAdmin(candidateId: string): Promise<{ key: string; fileName: string; projectKind: ProjectKind } | null>;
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

/** Zips kept in memory for the project viewer, so clicking through files does not refetch. */
export const VIEWER_CACHE_MAX_BYTES = 128 * 1024 * 1024;

async function readAll(stream: Readable, maxBytes: number): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of stream) {
    const b = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as Uint8Array);
    total += b.length;
    if (total > maxBytes) {
      stream.destroy();
      throw new AppError(422, 'PROJECT_UNREADABLE', 'The project zip is too large to open here. Download it instead.');
    }
    chunks.push(b);
  }
  return new Uint8Array(Buffer.concat(chunks, total));
}

/**
 * Least-recently-used zips by object key. Keys are never reused (a new upload gets a
 * new uuid key), so a cached zip can never be stale.
 */
export function createZipCache(maxBytes: number) {
  const entries = new Map<string, Uint8Array>();
  let total = 0;
  return {
    get(key: string): Uint8Array | undefined {
      const hit = entries.get(key);
      if (hit) {
        entries.delete(key);
        entries.set(key, hit);
      }
      return hit;
    },
    set(key: string, buf: Uint8Array): void {
      if (buf.length > maxBytes || entries.has(key)) return;
      entries.set(key, buf);
      total += buf.length;
      for (const [k, v] of entries) {
        if (total <= maxBytes) break;
        entries.delete(k);
        total -= v.length;
      }
    },
  };
}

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
    const ctx = await assertOpen(applicationId);
    const store = deps.store();
    // The key's extension is known only once the file's name arrives.
    const stored: { key: string | null } = { key: null };
    try {
      const file = await receiveSingleFile(req, projectUploadRules(ctx.projectKind), async (f) => {
        const key = newObjectKey('projects', applicationId, f.ext);
        stored.key = key;
        const { size } = await store.put(key, f.stream, PROJECT_MIME_TYPES[f.ext] ?? 'application/octet-stream');
        return { key, fileName: f.originalName, size };
      });
      // Judged when the upload completes: re-read the window (an admin may have moved it too).
      await assertOpen(applicationId);
      return await commitAndCleanup(
        applicationId,
        { kind: 'file', key: file.key, fileName: file.fileName, size: file.size },
        auditOf(applicationId, 'PROJECT_FILE_UPLOADED', { fileName: file.fileName, size: file.size }),
      );
    } catch (err) {
      if (stored.key) await store.delete(stored.key).catch(() => undefined);
      throw err;
    }
  }

  async function setGithub(applicationId: string, raw: string): Promise<ProjectSubmissionDto> {
    const ctx = await loadProject(applicationId);
    if (ctx.projectKind === 'DOCUMENT') throw badRequest('This round takes a document, not a GitHub link.');
    const url = parseGithubUrl(raw);
    if (!url) throw badRequest('Enter a GitHub repository link like https://github.com/your-name/your-project.');
    await assertOpen(applicationId);
    return commitAndCleanup(applicationId, { kind: 'github', url }, auditOf(applicationId, 'PROJECT_GITHUB_SET', {}));
  }

  async function removePart(applicationId: string, part: 'file' | 'github'): Promise<ProjectSubmissionDto> {
    await assertOpen(applicationId);
    return commitAndCleanup(applicationId, { kind: 'remove', part }, auditOf(applicationId, 'PROJECT_PART_REMOVED', { part }));
  }

  /** 'view' feeds the in-app document viewer (audited as viewed); 'download' is a saved copy. */
  async function openForAdmin(
    candidateId: string,
    actor: { id: string; ip: string | null },
    purpose: 'download' | 'view' = 'download',
  ): Promise<{ stream: Readable; fileName: string; mimeType: string }> {
    const file = await deps.repo.fileForAdmin(candidateId);
    if (!file) throw notFound('No project file uploaded.');
    // The document viewer is for DOCUMENT rounds; a code zip has its own viewer.
    if (purpose === 'view' && file.projectKind !== 'DOCUMENT') throw notFound('No document uploaded.');
    const stream = await deps.store().get(file.key);
    await deps.audit({ adminId: actor.id, action: purpose === 'view' ? 'PROJECT_VIEWED' : 'PROJECT_DOWNLOADED', entity: 'candidate', entityId: candidateId, metadata: { fileName: file.fileName }, ip: actor.ip });
    return { stream, fileName: file.fileName, mimeType: projectMimeType(file.key) };
  }

  const zipCache = createZipCache(VIEWER_CACHE_MAX_BYTES);

  async function loadZip(candidateId: string): Promise<{ buf: Uint8Array; fileName: string }> {
    const file = await deps.repo.fileForAdmin(candidateId);
    if (!file) throw notFound('No project folder uploaded.');
    // Only code rounds hold a zip of source files; a document is previewed or downloaded instead.
    if (file.projectKind !== 'CODE' || !file.key.endsWith('.zip')) throw notFound('No project folder uploaded.');
    let buf = zipCache.get(file.key);
    if (!buf) {
      buf = await readAll(await deps.store().get(file.key), PROJECT_MAX_BYTES);
      zipCache.set(file.key, buf);
    }
    return { buf, fileName: file.fileName };
  }

  const unreadable = (err: unknown): never => {
    if (err instanceof ZipUnreadableError) throw new AppError(422, 'PROJECT_UNREADABLE', `${err.message} Download it instead.`);
    throw err;
  };

  /** The project viewer's file list; audited once per opening, like a download. */
  async function listFilesForAdmin(candidateId: string, actor: { id: string; ip: string | null }): Promise<ProjectFileListDto> {
    const { buf, fileName } = await loadZip(candidateId);
    let listed: ReturnType<typeof listZipFiles>;
    try {
      listed = listZipFiles(buf, PROJECT_VIEWER_MAX_FILES);
    } catch (err) {
      return unreadable(err);
    }
    await deps.audit({ adminId: actor.id, action: 'PROJECT_VIEWED', entity: 'candidate', entityId: candidateId, metadata: { fileName }, ip: actor.ip });
    return { fileName, size: buf.length, ...listed };
  }

  async function readFileForAdmin(candidateId: string, path: string): Promise<ProjectFileContentDto> {
    const { buf } = await loadZip(candidateId);
    let file: ProjectFileContentDto | null;
    try {
      file = readZipFile(buf, path, PROJECT_VIEWER_MAX_FILE_BYTES);
    } catch (err) {
      return unreadable(err);
    }
    if (!file) throw notFound('No such file in this project.');
    return file;
  }

  return { get, uploadFile, setGithub, removePart, openForAdmin, listFilesForAdmin, readFileForAdmin };
}

export type ProjectsService = ReturnType<typeof createProjectsService>;
