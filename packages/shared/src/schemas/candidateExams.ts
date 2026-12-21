// schemas/candidateExams.ts
// Contracts for the candidate's "My exams" dashboard (docs/multi-exam.md). A
// person signs in once (a candidate account, keyed by email) and may hold
// several applications, one per job role; each application sits its role's
// exam once. Every exam-engine route is scoped by :applicationId, which the
// API checks belongs to the signed-in account.

import type { CandidateScreeningDto } from './ats.js';
import { z } from 'zod';
import type { JobProfileType } from './drives.js';
import type { ProjectKind, RoundType } from '../enums.js';

export const ApplicationParamsSchema = z.object({ applicationId: z.string().uuid() });
export const ApplicationQuestionParamsSchema = ApplicationParamsSchema.extend({ attemptQuestionId: z.string().uuid() });

/**
 * What the candidate is told about one application's exam: EVALUATED reads as
 * SUBMITTED here (marks are never exposed).
 */
export type CandidateExamProgress = 'NOT_STARTED' | 'IN_PROGRESS' | 'SUBMITTED';

/** HR's outcome as the candidate sees it (user decision 2026-11-05): shortlisted YES, rejected NO, no decision yet AWAITED. */
export type CandidateSelection = 'YES' | 'NO' | 'AWAITED';

export interface CandidateExamAttemptDto {
  attemptId: string;
  status: 'IN_PROGRESS' | 'PAUSED' | 'SUBMITTED' | 'AUTO_SUBMITTED';
  submitType: 'MANUAL' | 'AUTO' | 'PROCTOR' | null;
  startedAt: string;
  endsAt: string;
  submittedAt: string | null;
  questionCount: number;
  answeredCount: number;
}

export interface CandidateExamDto {
  /** The application (candidates.id). Only eligible applications are listed. */
  applicationId: string;
  candidateCode: string;
  jobRole: { id: string; name: string };
  jobProfileType: JobProfileType;
  /** Shown only when the job profile has more than one round; null otherwise. The college is never shown to candidates. */
  roundNumber: number | null;
  progress: CandidateExamProgress;
  selectedForNextRound: CandidateSelection;
  /** Other candidates who started within 100 m and ±2 h of this one; null when no start location was shared. */
  nearbyCount: number | null;
  locationExempt: boolean;
  durationMinutes: number;
  /** Marks lost per wrong MCQ answer in this round (0 = none). */
  mcqNegativeMarks: number;
  windowStart: string | null;
  windowEnd: string | null;
  isOpen: boolean;
  instructions: string;
  /** The current (non-RESET) attempt, if any. An expired IN_PROGRESS attempt is settled before it is returned. */
  attempt: CandidateExamAttemptDto | null;
  /** TEST rounds are taken as an exam; PROJECT rounds are submitted on the project page. */
  roundType: RoundType;
  /** PROJECT rounds: a code folder / GitHub link, or one document. */
  projectKind: ProjectKind;
  /** PROJECT rounds only: the current submission, or null. Always null for TEST rounds. */
  project: ProjectSubmissionDto | null;
  /** TEST rounds with camera proctoring: Start needs the camera on and a face seen. */
  cameraRequired: boolean;
}

/** A project submission: a file and/or a GitHub URL, at least one (DOCUMENT rounds: the file only). */
export interface ProjectSubmissionDto {
  githubUrl: string | null;
  file: { fileName: string; size: number; uploadedAt: string } | null;
  /** First time the submission had a part. */
  submittedAt: string;
  updatedAt: string;
}

/** One file inside a submitted project zip (admin project viewer). */
export interface ProjectFileEntryDto {
  /** Path inside the zip, '/'-separated, no leading slash. */
  path: string;
  /** Uncompressed size in bytes, as the zip declares it. */
  size: number;
}

/** GET /admin/candidates/:id/project/files */
export interface ProjectFileListDto {
  fileName: string;
  /** Size of the zip itself. */
  size: number;
  files: ProjectFileEntryDto[];
  /** True when the zip has more files than the viewer lists (PROJECT_VIEWER_MAX_FILES). */
  truncated: boolean;
}

/**
 * GET /admin/candidates/:id/project/file?path=…
 * content is null when the file is not shown: BINARY (images, executables, …) or
 * TOO_LARGE (over PROJECT_VIEWER_MAX_FILE_BYTES); download the zip for those.
 */
export interface ProjectFileContentDto {
  path: string;
  size: number;
  content: string | null;
  skipped: 'BINARY' | 'TOO_LARGE' | null;
}

export const PROJECT_VIEWER_MAX_FILES = 5000;
export const PROJECT_VIEWER_MAX_FILE_BYTES = 1024 * 1024;

export interface CandidateExamListDto {
  serverNow: string;
  /** New applications are listed only once the resume has passed ATS screening. */
  exams: CandidateExamDto[];
  screening: CandidateScreeningDto;
}

export interface CandidateExamDetailDto {
  serverNow: string;
  exam: CandidateExamDto;
}

/** DOCUMENT project rounds: the file types a candidate may upload (lower case, with the dot). */
export const PROJECT_DOCUMENT_EXTS = ['.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx'] as const;
/** DOCUMENT project rounds: the largest file accepted. */
export const PROJECT_DOCUMENT_MAX_BYTES = 25 * 1024 * 1024;
