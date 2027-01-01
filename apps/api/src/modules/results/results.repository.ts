// modules/results/results.repository.ts
// Prisma reads for the leaderboard, dashboard and exports, and the decision
// write (result + history + audit in one transaction, guarded so a decision can
// only follow an evaluation). The decision lives in candidates.result; the
// status keeps exam progress.

import { closeLaterRounds, reopenLaterRounds } from '../candidates/candidateRounds.js';
import { prisma } from '../../infrastructure/db/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { EXAM_EVENT_TYPES, driveDisplayName, type AdminRole, type CandidateDecisionBulkResultDto, type CandidateResult, type CompositeWeights, type JobProfileType, type RoundType, collegeCodeOf, collegeNameOf } from '@exam/shared';
import { writeAudit, type AuditRecord } from '../audit/index.js';
import { submissionSelect } from '../projects/projects.repository.js';

const SUBMITTED_STATUSES = ['SUBMITTED', 'AUTO_SUBMITTED'] as const;
export type CandidateStatusValue = 'NOT_STARTED' | 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED' | 'EVALUATED' | 'SHORTLISTED' | 'REJECTED';

const candidateSelect = {
  id: true,
  candidateCode: true,
  fullName: true,
  email: true,
  mobile: true,
  rollNumber: true,
  xPercentage: true,
  xiiPercentage: true,
  majorCpi: true,
  programme: true,
  discipline: true,
  status: true,
  result: true,
  jobRoleId: true,
  driveId: true,
  jobRole: { select: { name: true } },
} as const;

const scoredAttemptSelect = {
  id: true,
  status: true,
  startedAt: true,
  submittedAt: true,
  submitType: true,
  totalMarks: true,
  maxMarks: true,
  percentage: true,
  mcqMarks: true,
  mcqMaxMarks: true,
  candidate: { select: candidateSelect },
  evaluation: { select: { status: true } },
  questions: {
    orderBy: { order: 'asc' },
    select: {
      id: true,
      order: true,
      typeSnapshot: true,
      maxMarksSnapshot: true,
      // MCQ: the correct index (shown order) and the candidate's pick, for the export's counts.
      correctSnapshot: true,
      answer: { select: { selectedOption: true, wordCount: true } },
      evaluation: { select: { marks: true, comment: true } },
      // Latest DONE AI score only.
      aiScores: { where: { status: 'DONE' }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 1, select: { marks: true } },
    },
  },
} as const satisfies Prisma.ExamAttemptSelect;

const rankOrder: Prisma.ExamAttemptOrderByWithRelationInput[] = [
  { totalMarks: { sort: 'desc', nulls: 'last' } },
  { submittedAt: 'asc' },
  { id: 'asc' },
];

/** A drive as results need it: names for sheets and the dashboard, its round's weights. */
export interface ResultDrive {
  id: string;
  jobRoleId: string;
  jobRoleName: string;
  jobProfileType: JobProfileType;
  roundId: string;
  roundNumber: number;
  /** null = off-campus drive. */
  collegeId: string | null;
  collegeName: string;
  collegeShortCode: string;
  batch: string;
  refApplicantCount: number;
  weights: CompositeWeights;
  roundType: RoundType;
}

export const displayNameOf = (d: ResultDrive): string =>
  driveDisplayName({ jobRoleName: d.jobRoleName, roundNumber: d.roundNumber, collegeShortCode: d.collegeShortCode, batch: d.batch });

export interface DriveFilter {
  driveId?: string;
  roundId?: string;
  collegeId?: string;
  jobRoleId?: string;
}

export const resultsRepository = {
  /** Drives matching the filter (all when empty), ordered job profile, round, college, batch. */
  async drives(f: DriveFilter): Promise<ResultDrive[]> {
    const rows = await prisma.drive.findMany({
      where: {
        ...(f.driveId ? { id: f.driveId } : {}),
        ...(f.roundId ? { roundId: f.roundId } : {}),
        ...(f.collegeId ? { collegeId: f.collegeId } : {}),
        ...(f.jobRoleId ? { round: { jobRoleId: f.jobRoleId } } : {}),
      },
      orderBy: [{ round: { jobRole: { name: 'asc' } } }, { round: { roundNumber: 'asc' } }, { college: { shortCode: 'asc' } }, { batch: 'asc' }, { id: 'asc' }],
      select: {
        id: true,
        batch: true,
        college: { select: { id: true, name: true, shortCode: true } },
        round: {
          select: {
            id: true, roundNumber: true, jobRoleId: true, type: true, weightExam: true, weightX: true, weightXii: true, weightCpi: true,
            jobRole: { select: { name: true, type: true, refApplicantCount: true } },
          },
        },
      },
    });
    return rows.map((d) => ({
      id: d.id,
      jobRoleId: d.round.jobRoleId,
      jobRoleName: d.round.jobRole.name,
      jobProfileType: d.round.jobRole.type,
      roundId: d.round.id,
      roundNumber: d.round.roundNumber,
      collegeId: d.college?.id ?? null,
      collegeName: collegeNameOf(d.college),
      collegeShortCode: collegeCodeOf(d.college),
      batch: d.batch,
      refApplicantCount: d.round.jobRole.refApplicantCount,
      weights: { exam: d.round.weightExam, x: d.round.weightX, xii: d.round.weightXii, cpi: d.round.weightCpi },
      roundType: d.round.type,
    }));
  },

  /**
   * Per drive: sum and count of evaluated exam % (evaluation submitted, live attempt only —
   * never a reset one), for the dashboard's averages weighted across drives.
   */
  async examPercentStats(): Promise<{ driveId: string; sum: number; count: number }[]> {
    const rows = await prisma.$queryRaw<{ drive_id: string; sum: Prisma.Decimal | null; count: bigint }[]>`
      SELECT c.drive_id::text AS drive_id, sum(a.percentage) AS sum, count(*) AS count
      FROM exam_attempts a
      JOIN candidates c ON c.id = a.candidate_id
      JOIN attempt_evaluations e ON e.attempt_id = a.id AND e.status = 'SUBMITTED'
      WHERE a.status IN ('SUBMITTED', 'AUTO_SUBMITTED') AND a.percentage IS NOT NULL
      GROUP BY c.drive_id`;
    return rows.map((r) => ({ driveId: r.drive_id, sum: Math.round(Number(r.sum ?? 0) * 100) / 100, count: Number(r.count) }));
  },

  /** Candidates per drive, status, result and evaluated (submitted evaluation on the live attempt). */
  async statusCounts() {
    const rows = await prisma.$queryRaw<{ drive_id: string; status: CandidateStatusValue; result: CandidateResult | null; evaluated: boolean; count: bigint }[]>`
      SELECT c.drive_id::text AS drive_id, c.status::text AS status, c.result::text AS result,
             (e.status IS NOT NULL AND e.status = 'SUBMITTED') AS evaluated, count(*) AS count
      FROM candidates c
      LEFT JOIN exam_attempts a ON a.candidate_id = c.id AND a.status IN ('SUBMITTED', 'AUTO_SUBMITTED')
      LEFT JOIN attempt_evaluations e ON e.attempt_id = a.id
      GROUP BY 1, 2, 3, 4`;
    return rows.map((r) => ({ driveId: r.drive_id, status: r.status, result: r.result, evaluated: r.evaluated, count: Number(r.count) }));
  },

  /**
   * Evaluated candidates of a drive, best first, ties by earlier submit. With
   * `withAiOnly`, also submitted attempts that are not human-evaluated yet but
   * have an AI score (they appear with a provisional composite).
   */
  leaderboard(driveId: string, withAiOnly = false) {
    const evaluated: Prisma.ExamAttemptWhereInput = {
      evaluation: { is: { status: 'SUBMITTED' } },
      totalMarks: { not: null },
      candidate: { driveId },
    };
    const aiOnly: Prisma.ExamAttemptWhereInput = {
      NOT: { evaluation: { is: { status: 'SUBMITTED' } } },
      candidate: { driveId },
      questions: { some: { aiScores: { some: { status: 'DONE' } } } },
    };
    return prisma.examAttempt.findMany({
      where: { status: { in: [...SUBMITTED_STATUSES] }, ...(withAiOnly ? { OR: [evaluated, aiOnly] } : evaluated) },
      orderBy: rankOrder,
      select: scoredAttemptSelect,
    });
  },

  /** A PROJECT drive's submissions with their candidates, earliest submitted first. */
  projectLeaderboard(driveId: string) {
    return prisma.projectSubmission.findMany({
      where: { candidate: { driveId } },
      orderBy: [{ submittedAt: 'asc' }, { candidateId: 'asc' }],
      select: { ...submissionSelect, candidate: { select: candidateSelect } },
    });
  },

  /** An interview round has no attempts: rows are the drive's candidates, by candidate code. */
  interviewLeaderboard(driveId: string) {
    return prisma.candidate.findMany({ where: { driveId }, orderBy: [{ candidateCode: 'asc' }], select: candidateSelect });
  },

  /** Every submitted attempt of the drives, ranked like the leaderboard (unevaluated last). */
  submittedAttempts(driveIds: string[]) {
    return prisma.examAttempt.findMany({
      where: { status: { in: [...SUBMITTED_STATUSES] }, candidate: { driveId: { in: driveIds } } },
      orderBy: rankOrder,
      select: scoredAttemptSelect,
    });
  },

  /**
   * The candidate-sent exam events and camera pauses of the attempts (time per question), in id
   * chunks so a large export never builds one huge IN list.
   */
  async questionTimeEvents(attemptIds: string[]): Promise<Map<string, { eventType: string; questionId: string | null; createdAt: Date; metadata: unknown }[]>> {
    const out = new Map<string, { eventType: string; questionId: string | null; createdAt: Date; metadata: unknown }[]>();
    for (let i = 0; i < attemptIds.length; i += 500) {
      const rows = await prisma.activityLog.findMany({
        where: { attemptId: { in: attemptIds.slice(i, i + 500) }, eventType: { in: [...EXAM_EVENT_TYPES, 'EXAM_PAUSED', 'EXAM_RESUMED'] } },
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        select: { attemptId: true, eventType: true, questionId: true, createdAt: true, metadata: true },
      });
      for (const { attemptId, ...e } of rows) {
        if (!attemptId) continue;
        const list = out.get(attemptId) ?? [];
        list.push(e);
        out.set(attemptId, list);
      }
    }
    return out;
  },

  /** Every live (not reset) attempt of the drives, for the integrity export. */
  liveAttempts(driveIds: string[]) {
    return prisma.examAttempt.findMany({
      where: { status: { not: 'RESET' }, candidate: { driveId: { in: driveIds } } },
      orderBy: [{ startedAt: 'asc' }, { id: 'asc' }],
      select: { id: true, status: true, startedAt: true, submittedAt: true, candidate: { select: candidateSelect } },
    });
  },

  async codesFor(candidateIds: string[]): Promise<Map<string, string>> {
    if (candidateIds.length === 0) return new Map();
    const rows = await prisma.candidate.findMany({ where: { id: { in: candidateIds } }, select: { id: true, candidateCode: true } });
    return new Map(rows.map((r) => [r.id, r.candidateCode]));
  },

  /**
   * Sets the result on every evaluated candidate (submitted evaluation on the live
   * attempt) whose result differs, in one
   * transaction with the rows locked in id order (as other bulk writes do). One
   * history row (status unchanged, result from/to) and one audit row each.
   */
  decideMany(
    ids: string[],
    decision: CandidateResult,
    byAdminId: string,
    comment: string | null,
    audit: (candidateId: string, from: CandidateResult | null) => AuditRecord,
    /**
     * Who may decide (BRD 2.0 HOD module): a job profile with a department is decided only by
     * that department's head, its HOD or a Super Admin who leads it (else HOD_DECIDES); an HOD
     * may decide nothing outside it (OTHER_DEPARTMENT).
     */
    scope: { role: AdminRole; departmentId: string | null } = { role: 'SUPER_ADMIN', departmentId: null },
  ): Promise<{ decided: string[]; laterRoundsClosed: number; skipped: CandidateDecisionBulkResultDto['skipped'] }> {
    return prisma.$transaction(
      async (tx) => {
        // A TEST round is decidable once its evaluation is submitted; a PROJECT round once
        // the project is submitted (no marks this phase, design §7.3); an INTERVIEW round at any time.
        const rows = await tx.$queryRaw<{ id: string; status: CandidateStatusValue; result: CandidateResult | null; candidate_code: string; full_name: string; evaluated: boolean; is_project: boolean; is_interview: boolean; department_id: string | null; project_submitted: boolean }[]>`
          SELECT c.id::text, c.status::text AS status, c.result::text AS result, c.candidate_code, c.full_name,
                 (r.type::text = 'INTERVIEW') AS is_interview,
                 (SELECT j.department_id::text FROM job_roles j WHERE j.id = c.job_role_id) AS department_id,
                 EXISTS (
                   SELECT 1 FROM exam_attempts a JOIN attempt_evaluations e ON e.attempt_id = a.id AND e.status = 'SUBMITTED'
                   WHERE a.candidate_id = c.id AND a.status IN ('SUBMITTED', 'AUTO_SUBMITTED')
                 ) AS evaluated,
                 (r.type = 'PROJECT') AS is_project,
                 EXISTS (SELECT 1 FROM project_submissions p WHERE p.candidate_id = c.id) AS project_submitted
          FROM candidates c JOIN drives d ON d.id = c.drive_id JOIN exam_rounds r ON r.id = d.round_id
          WHERE c.id = ANY(${ids}::uuid[]) ORDER BY c.id FOR UPDATE OF c`;
        const byId = new Map(rows.map((r) => [r.id, r]));
        const decided: string[] = [];
        let laterRoundsClosed = 0;
        const skipped: CandidateDecisionBulkResultDto['skipped'] = [];
        const now = new Date();
        for (const id of ids) {
          const c = byId.get(id);
          if (!c) {
            skipped.push({ candidateId: id, candidateCode: null, fullName: null, reason: 'NOT_FOUND' });
            continue;
          }
          const access =
            c.department_id === null
              ? scope.role === 'HOD'
                ? 'OTHER_DEPARTMENT'
                : null
              : c.department_id === scope.departmentId
                ? null
                : scope.role === 'HOD'
                  ? 'OTHER_DEPARTMENT'
                  : 'HOD_DECIDES';
          const reason = access
            ? access
            : c.is_interview
            ? c.result === decision
              ? 'ALREADY_DECIDED'
              : null
            : c.is_project
            ? !c.project_submitted
              ? 'NOT_SUBMITTED'
              : c.result === decision
                ? 'ALREADY_DECIDED'
                : null
            : !c.evaluated
              ? 'NOT_EVALUATED'
              : c.result === decision
                ? 'ALREADY_DECIDED'
                : null;
          if (reason) {
            skipped.push({ candidateId: id, candidateCode: c.candidate_code, fullName: c.full_name, reason });
            continue;
          }
          await tx.candidate.update({ where: { id }, data: { result: decision, resultAt: now, resultById: byAdminId } });
          // A rejection also closes the rounds the person was already moved to but has not begun.
          if (decision === 'REJECTED') laterRoundsClosed += (await closeLaterRounds(tx, id)).length;
          else if (c.result === 'REJECTED') await reopenLaterRounds(tx, id);
          await tx.candidateStatusHistory.create({
            data: { candidateId: id, fromStatus: c.status, toStatus: c.status, fromResult: c.result, toResult: decision, byAdminId, comment },
          });
          await writeAudit(tx, audit(id, c.result));
          decided.push(id);
        }
        return { decided, laterRoundsClosed, skipped };
      },
      { timeout: 60_000 },
    );
  },
};

export type ResultsRepository = typeof resultsRepository;
export type ScoredAttempt = Awaited<ReturnType<ResultsRepository['leaderboard']>>[number];
export type LiveAttemptRow = Awaited<ReturnType<ResultsRepository['liveAttempts']>>[number];
