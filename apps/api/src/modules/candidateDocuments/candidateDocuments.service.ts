// modules/candidateDocuments/candidateDocuments.service.ts
// Student resume and project uploads. Every student may upload a resume; only
// a student shortlisted for Round 2 (an eligible application in Round 2 or
// later, or one marked SHORTLISTED) may upload a project. Each student has one
// file per kind: the MinIO key is fixed per (account, kind), so a new upload
// overwrites the object and updates the same database row instead of adding one.

import path from 'node:path';
import type { Readable } from 'node:stream';
import {
  CANDIDATE_DOCUMENT_TYPES,
  type CandidateDocumentDto,
  type CandidateDocumentKind,
  type CandidateDocumentsDto,
} from '@exam/shared';
import { AppError, badRequest, forbidden, notFound } from '../../shared/errors.js';
import { cleanFileName, contentMatchesType } from '../../shared/utils/fileName.js';
import type { ObjectStore } from '../../infrastructure/storage/objectStore.js';
import type { AuditRecord } from '../audit/index.js';

export interface DocumentRow {
  kind: CandidateDocumentKind;
  objectKey: string;
  fileName: string;
  mimeType: string;
  size: number;
  updatedAt: Date;
}

export interface CandidateDocumentsRepository {
  list(accountId: string): Promise<DocumentRow[]>;
  find(accountId: string, kind: CandidateDocumentKind): Promise<DocumentRow | null>;
  /** Insert the (account, kind) row, or replace its file details if it exists. */
  upsert(row: { accountId: string; kind: CandidateDocumentKind; objectKey: string; fileName: string; mimeType: string; size: number }): Promise<DocumentRow>;
  /** Has an eligible application in Round 2 or later, or one marked SHORTLISTED. */
  isShortlistedForRound2(accountId: string): Promise<boolean>;
  /** The account behind an application (candidates row) id, for admin access. */
  accountIdOfCandidate(candidateId: string): Promise<string | null>;
}

export interface UploadedFile {
  buffer: Buffer;
  originalname: string;
  size: number;
}

export interface CandidateDocumentsDeps {
  repo: CandidateDocumentsRepository;
  store: ObjectStore;
  audit: (entry: AuditRecord) => Promise<void>;
}

export const objectKeyFor = (accountId: string, kind: CandidateDocumentKind): string =>
  `candidates/${accountId}/${kind.toLowerCase()}`;

const toDto = (r: DocumentRow): CandidateDocumentDto => ({
  kind: r.kind,
  fileName: r.fileName,
  mimeType: r.mimeType,
  size: r.size,
  uploadedAt: r.updatedAt.toISOString(),
});

/** Only PDFs are shown inline (browsers render them natively); everything else downloads. */
export const canPreview = (mimeType: string): boolean => mimeType === 'application/pdf';

const storageOff = () => new AppError(503, 'STORAGE_NOT_CONFIGURED', 'File uploads are not available right now. Please try again later.');

export function createCandidateDocumentsService(deps: CandidateDocumentsDeps) {
  const { repo, store } = deps;

  async function list(accountId: string): Promise<CandidateDocumentsDto> {
    const [rows, projectAllowed] = await Promise.all([repo.list(accountId), repo.isShortlistedForRound2(accountId)]);
    const byKind = new Map(rows.map((r) => [r.kind, r]));
    const resume = byKind.get('RESUME');
    const project = byKind.get('PROJECT');
    return {
      resume: resume ? toDto(resume) : null,
      project: project ? toDto(project) : null,
      projectAllowed,
      uploadsEnabled: store.isEnabled(),
    };
  }

  async function upload(accountId: string, kind: CandidateDocumentKind, file: UploadedFile | undefined, ip: string | null): Promise<CandidateDocumentDto> {
    if (!store.isEnabled()) throw storageOff();
    if (kind === 'PROJECT' && !(await repo.isShortlistedForRound2(accountId))) {
      throw forbidden('Project upload opens once you are shortlisted for Round 2.', 'PROJECT_NOT_ALLOWED');
    }
    if (!file || file.size === 0) throw badRequest('Choose a file to upload');
    const fileName = cleanFileName(file.originalname, kind.toLowerCase());
    const mimeType = CANDIDATE_DOCUMENT_TYPES[kind][path.extname(fileName)];
    if (!mimeType) throw badRequest('This file type cannot be uploaded');
    if (!contentMatchesType(file.buffer, mimeType)) throw badRequest('The file content does not match its extension');

    const existing = await repo.find(accountId, kind);
    const objectKey = objectKeyFor(accountId, kind);
    await store.put(objectKey, file.buffer, mimeType);
    const saved = await repo.upsert({ accountId, kind, objectKey, fileName, mimeType, size: file.size });
    await deps.audit({
      adminId: null,
      action: existing ? 'CANDIDATE_DOCUMENT_REPLACED' : 'CANDIDATE_DOCUMENT_UPLOADED',
      entity: 'candidate_account',
      entityId: accountId,
      ip,
      metadata: { kind, size: file.size, mimeType },
    });
    return toDto(saved);
  }

  async function download(accountId: string, kind: CandidateDocumentKind): Promise<{ fileName: string; mimeType: string; size: number; stream: Readable }> {
    if (!store.isEnabled()) throw storageOff();
    const row = await repo.find(accountId, kind);
    if (!row) throw notFound('No file uploaded yet');
    const obj = await store.get(row.objectKey);
    return { fileName: row.fileName, mimeType: row.mimeType, size: obj.size, stream: obj.stream };
  }

  /** Admin view of a candidate's file (by application id); every access is audited. */
  async function downloadForCandidate(candidateId: string, kind: CandidateDocumentKind, adminId: string, ip: string | null) {
    const accountId = await repo.accountIdOfCandidate(candidateId);
    if (!accountId) throw notFound('Candidate not found');
    const file = await download(accountId, kind);
    await deps.audit({ adminId, action: 'CANDIDATE_DOCUMENT_VIEWED', entity: 'candidate', entityId: candidateId, ip, metadata: { kind } });
    return file;
  }

  return { list, upload, download, downloadForCandidate };
}

export type CandidateDocumentsService = ReturnType<typeof createCandidateDocumentsService>;
