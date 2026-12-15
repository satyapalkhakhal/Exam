// src/lib/feedback.ts
// Why: pure logic behind the post-exam feedback form and the admin feedback report, so the
// payload cleanup and the percentage / bar maths are unit tested and the components stay thin.

import type { ExamFeedbackInput, FeedbackSummaryDto } from '@exam/shared';

/** Form state while the candidate is still choosing: rating 0 = nothing picked, booleans unset. */
export interface FeedbackFormValues {
  overallRating: number;
  difficulty?: ExamFeedbackInput['difficulty'];
  timeEnough?: boolean;
  technicalIssues?: boolean;
  technicalIssueDetails?: string | null;
  comments?: string | null;
}

export const feedbackDefaults = (): FeedbackFormValues => ({
  overallRating: 0,
  difficulty: undefined,
  timeEnough: undefined,
  technicalIssues: undefined,
  technicalIssueDetails: '',
  comments: '',
});

/** What goes to the API: issue details only when issues were reported, blanks dropped. */
export function toFeedbackPayload(v: FeedbackFormValues): ExamFeedbackInput {
  const details = v.technicalIssues ? (v.technicalIssueDetails ?? '').trim() : '';
  const comments = (v.comments ?? '').trim();
  return {
    overallRating: v.overallRating,
    difficulty: v.difficulty as ExamFeedbackInput['difficulty'],
    timeEnough: v.timeEnough as boolean,
    technicalIssues: v.technicalIssues as boolean,
    technicalIssueDetails: details || null,
    comments: comments || null,
  };
}

/** "62%" of a part in a total; "-" when there is nothing to divide by. */
export function formatPercent(part: number, total: number): string {
  if (total <= 0) return '-';
  return `${Math.round((part / total) * 100)}%`;
}

/** "4.25 / 5", or "-" with no responses. */
export const formatAverage = (avg: number | null): string => (avg === null ? '-' : `${avg.toFixed(2)} / 5`);

export interface DistributionBar {
  label: string;
  count: number;
  /** Bar width 0-100, relative to the whole count so bars read as shares. */
  widthPct: number;
  percentLabel: string;
}

/** Bars for a list of counts; shares of `total` (the response count). */
export function distributionBars(entries: { label: string; count: number }[], total: number): DistributionBar[] {
  return entries.map((e) => ({
    label: e.label,
    count: e.count,
    widthPct: total > 0 ? Math.round((e.count / total) * 100) : 0,
    percentLabel: formatPercent(e.count, total),
  }));
}

/** Rating histogram, 5 stars first. */
export function ratingBars(s: FeedbackSummaryDto): DistributionBar[] {
  return distributionBars(
    [5, 4, 3, 2, 1].map((n) => ({ label: `${n} star${n === 1 ? '' : 's'}`, count: s.ratingCounts[n - 1] ?? 0 })),
    s.count,
  );
}

/** Query string for the report and the CSV export (never page params for the export). */
export function feedbackQueryString(f: { jobRoleId?: string; driveId?: string; page?: number; pageSize?: number }): string {
  const p = new URLSearchParams();
  if (f.jobRoleId) p.set('jobRoleId', f.jobRoleId);
  if (f.driveId) p.set('driveId', f.driveId);
  if (f.page) p.set('page', String(f.page));
  if (f.pageSize) p.set('pageSize', String(f.pageSize));
  const s = p.toString();
  return s ? `?${s}` : '';
}

/** Cut long comments for the table; the full text is one click away. */
export function truncateText(text: string, max: number): { text: string; truncated: boolean } {
  return text.length <= max ? { text, truncated: false } : { text: `${text.slice(0, max).trimEnd()}…`, truncated: true };
}
