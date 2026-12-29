// modules/analytics/candidateReport.service.ts
// Consolidated candidate report (BRD 2.0): every candidate of a TEST round, or one of them
// with their questions. The rank is always over the whole round, so a candidate has the same
// one on every report; a drive filter only narrows the rows.

import type { AnalyticsQuery, CandidateReportDto, CandidateReportListDto, CandidateReportQuery } from '@exam/shared';
import { notFound } from '../../shared/errors.js';
import type { SheetSpec } from '../results/index.js';
import type { ResultDrive } from '../results/results.repository.js';
import { testDrivesOf, type AnalyticsDeps } from './analytics.service.js';
import { buildReport, questionSheet, rankRound, summarySheet, type Ranked, type SheetRow } from './candidateReport.compute.js';

export function createCandidateReportService({ repo, results, now }: AnalyticsDeps) {
  async function ranked(q: AnalyticsQuery): Promise<{ drive: ResultDrive; rows: Ranked[]; evaluated: number }> {
    const drives = await testDrivesOf(results, { roundId: q.roundId });
    if (q.driveId && !drives.some((d) => d.id === q.driveId)) throw notFound('No drive matches this filter');
    const { rows, evaluated } = rankRound(await repo.reportIndex(drives.map((d) => d.id)), now());
    return { drive: drives[0]!, evaluated, rows: q.driveId ? rows.filter((r) => r.driveId === q.driveId) : rows };
  }

  /** Full figures of the given candidates, in the given order. */
  async function build(places: Ranked[]): Promise<SheetRow[]> {
    const found = new Map((await repo.reportCandidates(places.map((p) => p.id))).map((c) => [c.id, c]));
    const attemptIds = [...found.values()].flatMap((c) => (c.attempts[0]?.submittedAt ? [c.attempts[0].id] : []));
    const events = await results.questionTimeEvents(attemptIds);
    return places.flatMap((p) => {
      const c = found.get(p.id);
      return c ? [{ ...buildReport(c, p, events.get(c.attempts[0]?.id ?? '') ?? []), email: c.email, mobile: c.mobile }] : [];
    });
  }

  async function list(q: CandidateReportQuery): Promise<CandidateReportListDto> {
    const { rows } = await ranked(q);
    const needle = q.q?.toLowerCase();
    const hits = needle ? rows.filter((r) => r.fullName.toLowerCase().includes(needle) || r.candidateCode.toLowerCase().includes(needle)) : rows;
    const from = (q.page - 1) * q.pageSize;
    const items = (await build(hits.slice(from, from + q.pageSize))).map((b) => b.row);
    return { items, total: hits.length, page: q.page, pageSize: q.pageSize };
  }

  async function load(candidateId: string) {
    const at = await repo.roundOf(candidateId);
    if (!at) throw notFound('Candidate not found');
    const { drive, rows, evaluated } = await ranked({ roundId: at.roundId });
    const place = rows.find((r) => r.id === candidateId);
    const built = place && (await build([place]))[0];
    if (!built) throw notFound('This candidate cannot take the exam, so there is no report.');
    return { drive, evaluated, built };
  }

  async function one(candidateId: string): Promise<CandidateReportDto> {
    const { drive, evaluated, built } = await load(candidateId);
    return { ...built.row, roundId: drive.roundId, jobRoleName: drive.jobRoleName, roundNumber: drive.roundNumber, rankedOutOf: evaluated, questions: built.questions };
  }

  async function oneSheets(candidateId: string): Promise<{ label: string; sheets: SheetSpec[] }> {
    const { drive, built } = await load(candidateId);
    return { label: built.row.candidateCode, sheets: [summarySheet(drive, [built]), questionSheet([built])] };
  }

  /** `questions`: add the per-question sheet (XLSX; a CSV holds one table). */
  async function roundSheets(q: AnalyticsQuery, questions: boolean): Promise<{ label: string; sheets: SheetSpec[] }> {
    const { drive, rows } = await ranked(q);
    const built = await build(rows);
    return { label: `${drive.jobRoleName} round ${drive.roundNumber}`, sheets: [summarySheet(drive, built), ...(questions ? [questionSheet(built)] : [])] };
  }

  return { list, one, oneSheets, roundSheets };
}

export type CandidateReportService = ReturnType<typeof createCandidateReportService>;
