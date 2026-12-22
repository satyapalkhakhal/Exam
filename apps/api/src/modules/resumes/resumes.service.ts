// modules/resumes/resumes.service.ts
// A candidate's resume, one per person (candidate_accounts), stored in object
// storage under resumes/<accountId>/<uuid>.<ext> (design §5, §7.1–7.2).
//
// Replace order: put the new object → commit the DB row → delete the old object
// (best effort, logged). Never delete first: a failure between the steps leaves
// an orphan object, never an account pointing at nothing.
// Downloads are Super Admin only (route), streamed and audited.

import type { Readable } from 'node:stream';
import type { Request } from 'express';
import type { ResumeInfoDto } from '@exam/shared';
import type { ObjectStore } from '../../infrastructure/storage/objectStore.js';
import { newObjectKey } from '../../infrastructure/storage/objectStore.js';
import { receiveSingleFile } from '../../shared/middleware/streamUpload.js';
import { notFound } from '../../shared/errors.js';
import type { AuditRecord } from '../audit/index.js';

export const RESUME_MAX_BYTES = 5 * 1024 * 1024;

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

export interface ResumeWrite {
  key: string;
  fileName: string;
  mimeType: string;
  size: number;
  uploadedAt: Date;
}

export interface ResumesRepository {
  /** One transaction: the five columns and the audit row. Returns the key it replaced. */
  setResume(accountId: string, data: ResumeWrite, audit: AuditRecord): Promise<{ previousKey: string | null }>;
  /** The resume of the account behind this application, or null (no such candidate, or no resume). */
  resumeForCandidate(candidateId: string): Promise<{ key: string; fileName: string; mimeType: string } | null>;
}

export interface ResumesDeps {
  /** requireStore: throws 503 STORAGE_NOT_CONFIGURED when storage is not set up. */
  store: () => ObjectStore;
  repo: ResumesRepository;
  audit: (entry: AuditRecord) => Promise<void>;
  warn: (message: string, meta: Record<string, unknown>) => void;
  now: () => Date;
  /** Runs ATS screening once the resume is stored: gates new applications, scores old ones (no gate). */
  afterUpload?: (accountId: string) => Promise<void>;
}

export function createResumesService(deps: ResumesDeps) {
  async function upload(accountId: string, req: Request): Promise<ResumeInfoDto> {
    const store = deps.store();
    let key: string | null = null;
    let file: { size: number; fileName: string; ext: string };
    try {
      file = await receiveSingleFile(
        req,
        { field: 'file', maxBytes: RESUME_MAX_BYTES, allowedExts: ['.pdf', '.doc', '.docx'], allowedKinds: ['pdf', 'ole', 'zip'] },
        async (f) => {
          key = newObjectKey('resumes', accountId, f.ext);
          const { size } = await store.put(key, f.stream, MIME[f.ext]!);
          return { size, fileName: f.originalName, ext: f.ext };
        },
      );
    } catch (err) {
      if (key) await store.delete(key).catch(() => undefined);
      throw err;
    }
    const stored = key as unknown as string;
    const uploadedAt = deps.now();
    let previousKey: string | null;
    try {
      ({ previousKey } = await deps.repo.setResume(
        accountId,
        { key: stored, fileName: file.fileName, mimeType: MIME[file.ext]!, size: file.size, uploadedAt },
        { adminId: null, action: 'RESUME_UPLOADED', entity: 'candidate_account', entityId: accountId, metadata: { fileName: file.fileName, size: file.size } },
      ));
    } catch (err) {
      await store.delete(stored).catch(() => undefined);
      throw err;
    }
    if (previousKey && previousKey !== stored) {
      await store.delete(previousKey).catch((err: unknown) =>
        deps.warn('old resume object not deleted', { key: previousKey, message: err instanceof Error ? err.message : 'unknown' }),
      );
    }
    await deps.afterUpload?.(accountId);
    return { fileName: file.fileName, size: file.size, uploadedAt: uploadedAt.toISOString() };
  }

  async function openForAdmin(candidateId: string, actor: { id: string; ip: string | null }): Promise<{ stream: Readable; fileName: string; mimeType: string }> {
    const resume = await deps.repo.resumeForCandidate(candidateId);
    if (!resume) throw notFound('No resume uploaded.');
    const stream = await deps.store().get(resume.key);
    await deps.audit({ adminId: actor.id, action: 'RESUME_DOWNLOADED', entity: 'candidate', entityId: candidateId, metadata: { fileName: resume.fileName }, ip: actor.ip });
    return { stream, fileName: resume.fileName, mimeType: resume.mimeType };
  }

  return { upload, openForAdmin };
}

export type ResumesService = ReturnType<typeof createResumesService>;
