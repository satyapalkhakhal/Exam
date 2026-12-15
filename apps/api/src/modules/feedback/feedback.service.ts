// modules/feedback/feedback.service.ts
// The cross-candidate feedback report (BRD 2.0). The summary is computed over
// every row matching the filters; the list is a newest-first page. An HOD's
// department comes from their own account, never from the request, and is
// always applied: an HOD with no department sees nothing (403), so a missing
// scope can never widen into "everything".

import {
  FEEDBACK_DIFFICULTIES,
  FEEDBACK_DIFFICULTY_LABELS,
  type AdminRole,
  type FeedbackExportQuery,
  type FeedbackListDto,
  type FeedbackQuery,
  type FeedbackRowDto,
  type FeedbackSummaryDto,
} from '@exam/shared';
import { forbidden } from '../../shared/errors.js';
import type { Cell, SheetSpec } from '../results/exports.js';
import type { FeedbackFilter, FeedbackRecord, FeedbackRepository, TallyRow } from './feedback.repository.js';

export interface Viewer {
  role: AdminRole;
  departmentId: string | null;
}

export const CSV_HEADERS = [
  'Submitted at',
  'Candidate code',
  'Name',
  'Job profile',
  'Round',
  'Drive',
  'Rating',
  'Difficulty',
  'Time enough',
  'Technical issues',
  'Issue details',
  'Comments',
] as const;

const yesNo = (v: boolean): string => (v ? 'Yes' : 'No');

export function summarise(rows: TallyRow[]): FeedbackSummaryDto {
  const ratingCounts: FeedbackSummaryDto['ratingCounts'] = [0, 0, 0, 0, 0];
  const difficulty = Object.fromEntries(FEEDBACK_DIFFICULTIES.map((d) => [d, 0])) as FeedbackSummaryDto['difficulty'];
  const timeEnough = { yes: 0, no: 0 };
  const technicalIssues = { yes: 0, no: 0 };
  let count = 0;
  let ratingSum = 0;
  for (const r of rows) {
    count += r.count;
    ratingSum += r.overallRating * r.count;
    ratingCounts[r.overallRating - 1]! += r.count;
    difficulty[r.difficulty] += r.count;
    timeEnough[r.timeEnough ? 'yes' : 'no'] += r.count;
    technicalIssues[r.technicalIssues ? 'yes' : 'no'] += r.count;
  }
  return { count, averageRating: count === 0 ? null : Math.round((ratingSum / count) * 100) / 100, ratingCounts, difficulty, timeEnough, technicalIssues };
}

const toRow = (r: FeedbackRecord): FeedbackRowDto => ({
  id: r.id,
  submittedAt: r.createdAt.toISOString(),
  candidateId: r.candidateId,
  candidateCode: r.candidateCode,
  fullName: r.fullName,
  jobRoleId: r.jobRoleId,
  jobRoleName: r.jobRoleName,
  roundNumber: r.roundNumber,
  driveName: r.driveName,
  overallRating: r.overallRating,
  difficulty: r.difficulty,
  timeEnough: r.timeEnough,
  technicalIssues: r.technicalIssues,
  technicalIssueDetails: r.technicalIssueDetails,
  comments: r.comments,
});

export function createFeedbackService(deps: { repo: FeedbackRepository }) {
  const { repo } = deps;

  function scoped(viewer: Viewer, query: FeedbackExportQuery): FeedbackFilter {
    const filter: FeedbackFilter = {
      ...(query.jobRoleId ? { jobRoleId: query.jobRoleId } : {}),
      ...(query.driveId ? { driveId: query.driveId } : {}),
    };
    if (viewer.role !== 'HOD') return filter;
    if (!viewer.departmentId) throw forbidden('This account has no department.');
    return { ...filter, departmentId: viewer.departmentId };
  }

  async function list(viewer: Viewer, query: FeedbackQuery): Promise<FeedbackListDto> {
    const filter = scoped(viewer, query);
    const [tally, items] = await Promise.all([repo.tally(filter), repo.page(filter, (query.page - 1) * query.pageSize, query.pageSize)]);
    const summary = summarise(tally);
    return { summary, items: items.map(toRow), total: summary.count, page: query.page, pageSize: query.pageSize };
  }

  /** One sheet (so one plain CSV) of every matching row, newest first. */
  async function exportSheet(viewer: Viewer, query: FeedbackExportQuery): Promise<SheetSpec> {
    const rows = await repo.all(scoped(viewer, query));
    return {
      name: 'Feedback',
      columns: CSV_HEADERS.map((header) => ({ header })),
      rows: rows.map((r): Cell[] => [
        r.createdAt,
        r.candidateCode,
        r.fullName,
        r.jobRoleName,
        r.roundNumber,
        r.driveName,
        r.overallRating,
        FEEDBACK_DIFFICULTY_LABELS[r.difficulty],
        yesNo(r.timeEnough),
        yesNo(r.technicalIssues),
        r.technicalIssueDetails,
        r.comments,
      ]),
    };
  }

  return { list, exportSheet };
}

export type FeedbackService = ReturnType<typeof createFeedbackService>;
