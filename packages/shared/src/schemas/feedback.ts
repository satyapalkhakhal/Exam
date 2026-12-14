// schemas/feedback.ts
// Post-exam candidate feedback (BRD 2.0): a fixed short form the candidate may fill
// on the submission screen, one per attempt. Every answer is its own column so it
// can be summarised and exported across candidates (not free text on the candidate).

import { z } from 'zod';

export const FEEDBACK_DIFFICULTIES = ['TOO_EASY', 'JUST_RIGHT', 'TOO_HARD'] as const;
export type FeedbackDifficulty = (typeof FEEDBACK_DIFFICULTIES)[number];
export const FEEDBACK_DIFFICULTY_LABELS: Record<FeedbackDifficulty, string> = {
  TOO_EASY: 'Too easy',
  JUST_RIGHT: 'About right',
  TOO_HARD: 'Too hard',
};
export const FEEDBACK_RATING_LABELS: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: 'Very poor',
  2: 'Poor',
  3: 'Okay',
  4: 'Good',
  5: 'Excellent',
};
export const FEEDBACK_DETAILS_MAX = 1000;
export const FEEDBACK_COMMENTS_MAX = 2000;

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max, `At most ${max} characters`)
    .nullish()
    .transform((v) => (v ? v : null));

/**
 * The candidate's feedback. technicalIssueDetails is kept only when technicalIssues
 * is true (the server drops it otherwise). Plain object (no refine) so .shape stays usable.
 */
export const ExamFeedbackSchema = z.object({
  overallRating: z.number().int().min(1, 'Choose a rating').max(5),
  difficulty: z.enum(FEEDBACK_DIFFICULTIES),
  timeEnough: z.boolean(),
  technicalIssues: z.boolean(),
  technicalIssueDetails: optionalText(FEEDBACK_DETAILS_MAX),
  comments: optionalText(FEEDBACK_COMMENTS_MAX),
});
export type ExamFeedbackInput = z.input<typeof ExamFeedbackSchema>;
export type ExamFeedbackValues = z.output<typeof ExamFeedbackSchema>;

/** Admin report filters. A HOD only ever sees their own department's job profiles. */
export const FeedbackQuerySchema = z.object({
  jobRoleId: z.string().uuid().optional(),
  driveId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type FeedbackQuery = z.infer<typeof FeedbackQuerySchema>;
/** The CSV export takes the same filters, without paging. */
export const FeedbackExportQuerySchema = FeedbackQuerySchema.omit({ page: true, pageSize: true });
export type FeedbackExportQuery = z.infer<typeof FeedbackExportQuerySchema>;

/** Totals over every row matching the filters (not just the page). */
export interface FeedbackSummaryDto {
  count: number;
  /** Mean of overallRating, 2 decimals; null when count is 0. */
  averageRating: number | null;
  /** Index 0 = 1 star … index 4 = 5 stars. */
  ratingCounts: [number, number, number, number, number];
  difficulty: Record<FeedbackDifficulty, number>;
  timeEnough: { yes: number; no: number };
  technicalIssues: { yes: number; no: number };
}

export interface FeedbackRowDto {
  id: string;
  submittedAt: string;
  candidateId: string;
  candidateCode: string;
  fullName: string;
  jobRoleId: string;
  jobRoleName: string;
  roundNumber: number;
  /** Drive display name, e.g. "DIT 2026". */
  driveName: string;
  overallRating: number;
  difficulty: FeedbackDifficulty;
  timeEnough: boolean;
  technicalIssues: boolean;
  technicalIssueDetails: string | null;
  comments: string | null;
}

export interface FeedbackListDto {
  summary: FeedbackSummaryDto;
  items: FeedbackRowDto[];
  total: number;
  page: number;
  pageSize: number;
}
