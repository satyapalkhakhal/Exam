// Student portal uploads: a resume (every student) and a project (students
// shortlisted for Round 2). One file of each kind per student; uploading again
// replaces it.

export const CANDIDATE_DOCUMENT_KINDS = ['RESUME', 'PROJECT'] as const;
export type CandidateDocumentKind = (typeof CANDIDATE_DOCUMENT_KINDS)[number];

/** Allowed extension -> MIME type stored, per kind. */
export const CANDIDATE_DOCUMENT_TYPES: Record<CandidateDocumentKind, Record<string, string>> = {
  RESUME: {
    '.pdf': 'application/pdf',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  PROJECT: {
    '.pdf': 'application/pdf',
    '.doc': 'application/msword',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    '.zip': 'application/zip',
  },
};

export const CANDIDATE_DOCUMENT_MAX_BYTES: Record<CandidateDocumentKind, number> = {
  RESUME: 5 * 1024 * 1024,
  PROJECT: 25 * 1024 * 1024,
};

export interface CandidateDocumentDto {
  kind: CandidateDocumentKind;
  fileName: string;
  mimeType: string;
  size: number;
  /** When the current file was uploaded (the last replacement). */
  uploadedAt: string;
}

export interface CandidateDocumentsDto {
  resume: CandidateDocumentDto | null;
  project: CandidateDocumentDto | null;
  /** Only students shortlisted for Round 2 may upload a project. */
  projectAllowed: boolean;
  /** False when the server has no file storage configured. */
  uploadsEnabled: boolean;
}
