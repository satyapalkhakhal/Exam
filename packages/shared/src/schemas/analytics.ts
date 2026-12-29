// HR analytics (BRD 2.0): one TEST round of a job profile across every college, or one of
// its drives, and the round's top candidates ranked by exam marks.

import { z } from 'zod';
import type { QuestionType } from './questions.js';

export const TOP_LIMIT_DEFAULT = 50;
export const TOP_LIMIT_MAX = 500;

export const AnalyticsQuerySchema = z.object({ roundId: z.string().uuid(), driveId: z.string().uuid().optional() });
export type AnalyticsQuery = z.infer<typeof AnalyticsQuerySchema>;

export const TopCandidatesQuerySchema = AnalyticsQuerySchema.extend({
  limit: z.coerce.number().int().min(1).max(TOP_LIMIT_MAX).default(TOP_LIMIT_DEFAULT),
});
export type TopCandidatesQuery = z.infer<typeof TopCandidatesQuerySchema>;

/** Low / average / high; all null when nothing was measured. */
export interface SpreadDto {
  lowest: number | null;
  average: number | null;
  highest: number | null;
}

export interface QuestionAnalyticsDto {
  questionId: string;
  type: QuestionType;
  text: string;
  /** Submitted attempts that had this question, and how many answered it. */
  shown: number;
  answered: number;
  /** MCQ only (null for written questions): accuracy is correct answers out of those who answered. */
  correct: number | null;
  incorrect: number | null;
  accuracyPct: number | null;
  /** Written only: average marks as a % of the maximum, over submitted evaluations. */
  averageMarksPct: number | null;
  /** Average over the candidates who opened it. */
  averageSeconds: number | null;
}

export interface AnalyticsDto {
  /** Candidates who may sit the exam (eligible, resume screening passed) or already did. */
  candidates: number;
  appeared: number;
  /** Did not start, and their drive is over. */
  absent: number;
  /** Did not start, but still can. */
  notYetAppeared: number;
  submitted: number;
  evaluated: number;
  /** Minutes from start to submission, camera pauses left out. */
  completionMinutes: SpreadDto;
  /** Exam % of the evaluated candidates. */
  scorePct: SpreadDto;
  /** MCQ answers over every submitted attempt. */
  mcq: { correct: number; incorrect: number; unattempted: number };
  questions: QuestionAnalyticsDto[];
}

export interface TopCandidateDto {
  /** Equal marks share a rank. */
  rank: number;
  candidateId: string;
  candidateCode: string;
  fullName: string;
  collegeShortCode: string;
  batch: string;
  totalMarks: number;
  maxMarks: number;
  percentage: number | null;
  /** Shown next to the marks; never part of the rank. */
  xPercentage: number | null;
  xiiPercentage: number | null;
  majorCpi: number | null;
  result: 'SHORTLISTED' | 'REJECTED' | null;
}

export interface TopCandidatesDto {
  /** Evaluated candidates the list was cut from. */
  evaluated: number;
  items: TopCandidateDto[];
}

// ---- consolidated candidate report ----

export const CandidateReportQuerySchema = AnalyticsQuerySchema.extend({
  q: z.string().trim().max(100).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(50),
});
export type CandidateReportQuery = z.infer<typeof CandidateReportQuerySchema>;

export const REPORT_EXAM_STATUS_LABELS = {
  SUBMITTED: 'Submitted',
  AUTO_SUBMITTED: 'Auto-submitted',
  PAUSED: 'Paused',
  IN_PROGRESS: 'In progress',
  NOT_YET_APPEARED: 'Not yet appeared',
  ABSENT: 'Absent',
} as const;
export type ReportExamStatus = keyof typeof REPORT_EXAM_STATUS_LABELS;

export interface CandidateReportRowDto {
  candidateId: string;
  candidateCode: string;
  fullName: string;
  rollNumber: string | null;
  programme: string | null;
  discipline: string | null;
  xPercentage: number | null;
  xiiPercentage: number | null;
  majorCpi: number | null;
  collegeShortCode: string;
  batch: string;
  examStatus: ReportExamStatus;
  evaluated: boolean;
  result: 'SHORTLISTED' | 'REJECTED' | null;
  /** By exam marks in the round across every college, whatever the drive filter; null until evaluated. */
  rank: number | null;
  submittedAt: string | null;
  /** Start to submission, camera pauses left out. */
  minutesTaken: number | null;
  questionCount: number;
  answeredCount: number;
  /** null before submission or with no MCQs; accuracy is correct out of answered. */
  mcqCorrect: number | null;
  mcqIncorrect: number | null;
  mcqUnattempted: number | null;
  mcqAccuracyPct: number | null;
  mcqMarks: number | null;
  mcqMaxMarks: number;
  writtenMaxMarks: number;
  /** Written questions: AI marks once every one is scored, examiner marks once the evaluation is submitted. */
  aiMarks: number | null;
  examinerMarks: number | null;
  /** Exam total, once evaluated. */
  totalMarks: number | null;
  maxMarks: number | null;
  percentage: number | null;
}

export interface CandidateReportListDto {
  items: CandidateReportRowDto[];
  total: number;
  page: number;
  pageSize: number;
}

export interface CandidateReportQuestionDto {
  order: number;
  type: QuestionType;
  text: string;
  outcome: 'CORRECT' | 'INCORRECT' | 'ANSWERED' | 'UNATTEMPTED';
  /** MCQ: automatic. Written: the examiner's, once the evaluation is submitted. */
  marks: number | null;
  aiMarks: number | null;
  maxMarks: number;
  /** null = never opened. */
  seconds: number | null;
  comment: string | null;
}

export interface CandidateReportDto extends CandidateReportRowDto {
  roundId: string;
  jobRoleName: string;
  roundNumber: number;
  /** Evaluated candidates the rank is out of. */
  rankedOutOf: number;
  /** Empty until the exam is submitted. */
  questions: CandidateReportQuestionDto[];
}
