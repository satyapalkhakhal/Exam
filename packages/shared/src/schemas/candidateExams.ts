// schemas/candidateExams.ts
// Contracts for the candidate's "My exams" dashboard (docs/multi-exam.md). A
// person signs in once (a candidate account, keyed by email) and may hold
// several applications, one per job role; each application sits its role's
// exam once. Every exam-engine route is scoped by :applicationId, which the
// API checks belongs to the signed-in account.

import { z } from 'zod';
import type { JobProfileType } from './drives.js';
import type { RoundType } from '../enums.js';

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
  status: 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED';
  submitType: 'MANUAL' | 'AUTO' | null;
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
  /** PROJECT rounds only: the current submission, or null. Always null for TEST rounds. */
  project: ProjectSubmissionDto | null;
}

/** A project submission: zip and/or GitHub URL, at least one. */
export interface ProjectSubmissionDto {
  githubUrl: string | null;
  file: { fileName: string; size: number; uploadedAt: string } | null;
  /** First time the submission had a part. */
  submittedAt: string;
  updatedAt: string;
}

export interface CandidateExamListDto {
  serverNow: string;
  exams: CandidateExamDto[];
}

export interface CandidateExamDetailDto {
  serverNow: string;
  exam: CandidateExamDto;
}
