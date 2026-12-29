// modules/analytics/analytics.service.ts
// HR analytics (BRD 2.0) of one TEST round of a job profile, across every college or for one
// of its drives: attendance, completion times, scores, question accuracy, and the top N by
// exam marks. The route scopes an HOD by the round, so a drive must belong to that round.

import { JOB_PROFILE_TYPE_LABELS, type AnalyticsDto, type AnalyticsQuery, type TopCandidatesDto, type TopCandidatesQuery } from '@exam/shared';
import { badRequest, notFound } from '../../shared/errors.js';
import type { SheetSpec } from '../results/index.js';
import type { ResultDrive, ResultsRepository } from '../results/results.repository.js';
import { analyse, attendance, cutTop, rankByMarks } from './analytics.compute.js';
import type { AnalyticsRepository } from './analytics.repository.js';

export interface AnalyticsDeps {
  repo: AnalyticsRepository;
  results: Pick<ResultsRepository, 'drives' | 'questionTimeEvents'>;
  now: () => Date;
}

/** The drives of a TEST round, or the one asked for (404 when it belongs to another round). */
export async function testDrivesOf(results: Pick<ResultsRepository, 'drives'>, q: AnalyticsQuery): Promise<ResultDrive[]> {
  const drives = await results.drives({ roundId: q.roundId, driveId: q.driveId });
  if (drives.length === 0) throw notFound('No drive matches this filter');
  if (drives[0]!.roundType !== 'TEST') throw badRequest('Analytics cover test rounds only: project and interview rounds have no exam.');
  return drives;
}

export function createAnalyticsService({ repo, results, now }: AnalyticsDeps) {
  const testDrives = (q: AnalyticsQuery) => testDrivesOf(results, q);

  async function overview(q: AnalyticsQuery): Promise<AnalyticsDto> {
    const ids = (await testDrives(q)).map((d) => d.id);
    const [people, attempts, order] = await Promise.all([repo.attendance(ids), repo.submittedAttempts(ids), repo.questionOrder(q.roundId)]);
    const events = await results.questionTimeEvents(attempts.map((a) => a.id));
    const stats = analyse(attempts.map((a) => ({ ...a, events: events.get(a.id) ?? [] })));
    const position = new Map(order.map((id, i) => [id, i]));
    const at = (id: string) => position.get(id) ?? order.length;
    return { ...attendance(people, now()), ...stats, questions: stats.questions.sort((a, b) => at(a.questionId) - at(b.questionId)) };
  }

  async function ranked(q: TopCandidatesQuery) {
    const drives = await testDrives(q);
    const all = rankByMarks(await repo.evaluatedByMarks(drives.map((d) => d.id)));
    return { drive: drives[0]!, evaluated: all.length, rows: cutTop(all, q.limit) };
  }

  async function top(q: TopCandidatesQuery): Promise<TopCandidatesDto> {
    const { evaluated, rows } = await ranked(q);
    return { evaluated, items: rows.map(({ email: _email, mobile: _mobile, ...r }) => r) };
  }

  async function topSheet(q: TopCandidatesQuery): Promise<{ label: string; sheets: SheetSpec[] }> {
    const { drive, rows } = await ranked(q);
    const headers = ['Rank', 'Candidate code', 'Name', 'Email', 'Mobile', 'Job profile', 'Type', 'Round', 'College', 'Batch', 'Total', 'Max', 'Percentage', 'X %', 'XII %', 'Major CPI', 'Result'];
    return {
      label: `${drive.jobRoleName} round ${drive.roundNumber}`,
      sheets: [
        {
          name: 'Top candidates',
          columns: headers.map((header) => ({ header })),
          rows: rows.map((r) => [
            r.rank, r.candidateCode, r.fullName, r.email, r.mobile, drive.jobRoleName, JOB_PROFILE_TYPE_LABELS[drive.jobProfileType], drive.roundNumber,
            r.collegeShortCode, r.batch, r.totalMarks, r.maxMarks, r.percentage, r.xPercentage, r.xiiPercentage, r.majorCpi, r.result,
          ]),
        },
      ],
    };
  }

  return { overview, top, topSheet };
}

export type AnalyticsService = ReturnType<typeof createAnalyticsService>;
