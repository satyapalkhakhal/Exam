// modules/analytics/analytics.repository.ts
// Prisma reads for the analytics page. Reset attempts never count.

import { collegeCodeOf } from '@exam/shared';
import { prisma } from '../../infrastructure/db/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { atsVisible } from '../ats/index.js';
import { num } from '../evaluation/index.js';
import type { AnalyticsAttempt, DriveAttendance } from './analytics.compute.js';

const SUBMITTED = { in: ['SUBMITTED', 'AUTO_SUBMITTED'] } satisfies Prisma.EnumAttemptStatusFilter;
const LIVE_ATTEMPT = { attempts: { some: { status: { not: 'RESET' } } } } satisfies Prisma.CandidateWhereInput;

const countByDrive = async (where: Prisma.CandidateWhereInput): Promise<Map<string, number>> => {
  const rows = await prisma.candidate.groupBy({ by: ['driveId'], where, _count: { _all: true } });
  return new Map(rows.map((r) => [r.driveId, r._count._all]));
};

/** The attempt that counts: the latest one that was not reset. */
const CURRENT_ATTEMPT = { where: { status: { not: 'RESET' } }, orderBy: { startedAt: 'desc' }, take: 1 } satisfies Prisma.Candidate$attemptsArgs;

export interface ReportIndexRow {
  id: string;
  candidateCode: string;
  fullName: string;
  driveId: string;
  isOpen: boolean;
  windowEnd: Date | null;
  attemptStatus: 'IN_PROGRESS' | 'PAUSED' | 'SUBMITTED' | 'AUTO_SUBMITTED' | null;
  /** Only once the evaluation is submitted. */
  totalMarks: number | null;
}

const reportChunk = (ids: string[]) =>
  prisma.candidate.findMany({
    where: { id: { in: ids } },
    select: {
      id: true, candidateCode: true, fullName: true, email: true, mobile: true, rollNumber: true, programme: true, discipline: true,
      xPercentage: true, xiiPercentage: true, majorCpi: true, result: true,
      drive: { select: { batch: true, college: { select: { id: true, name: true, shortCode: true } } } },
      attempts: {
        ...CURRENT_ATTEMPT,
        select: {
          id: true, startedAt: true, submittedAt: true, totalMarks: true, maxMarks: true, percentage: true, mcqMarks: true, mcqMaxMarks: true,
          evaluation: { select: { status: true } },
          questions: {
            orderBy: { order: 'asc' },
            select: {
              id: true, order: true, typeSnapshot: true, textSnapshot: true, maxMarksSnapshot: true, correctSnapshot: true, autoMarks: true,
              answer: { select: { selectedOption: true, wordCount: true } },
              evaluation: { select: { marks: true, comment: true } },
              aiScores: { where: { status: 'DONE' }, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 1, select: { marks: true } },
            },
          },
        },
      },
    },
  });
export type ReportCandidate = Awaited<ReturnType<typeof reportChunk>>[number];

export const analyticsRepository = {
  async attendance(driveIds: string[]): Promise<DriveAttendance[]> {
    const driveId = { in: driveIds };
    const visible = await atsVisible();
    const [drives, expected, appeared] = await Promise.all([
      prisma.drive.findMany({ where: { id: driveId }, select: { id: true, isOpen: true, windowEnd: true } }),
      countByDrive({ driveId, OR: [LIVE_ATTEMPT, { eligible: true, ...visible }] }),
      countByDrive({ driveId, ...LIVE_ATTEMPT }),
    ]);
    return drives.map((d) => ({ isOpen: d.isOpen, windowEnd: d.windowEnd, candidates: expected.get(d.id) ?? 0, appeared: appeared.get(d.id) ?? 0 }));
  },

  async submittedAttempts(driveIds: string[]): Promise<(Omit<AnalyticsAttempt, 'events'> & { id: string })[]> {
    const rows = await prisma.examAttempt.findMany({
      where: { status: SUBMITTED, candidate: { driveId: { in: driveIds } } },
      select: {
        id: true,
        startedAt: true,
        submittedAt: true,
        percentage: true,
        evaluation: { select: { status: true } },
        questions: {
          orderBy: { order: 'asc' },
          select: {
            id: true,
            questionId: true,
            typeSnapshot: true,
            textSnapshot: true,
            maxMarksSnapshot: true,
            correctSnapshot: true,
            answer: { select: { selectedOption: true, wordCount: true } },
            evaluation: { select: { marks: true } },
          },
        },
      },
    });
    return rows.map((a) => ({
      id: a.id,
      startedAt: a.startedAt,
      submittedAt: a.submittedAt,
      evaluated: a.evaluation?.status === 'SUBMITTED',
      percentage: num(a.percentage),
      questions: a.questions.map((q) => ({
        id: q.id,
        questionId: q.questionId,
        type: q.typeSnapshot,
        text: q.textSnapshot,
        maxMarks: num(q.maxMarksSnapshot) ?? 0,
        correctOption: q.correctSnapshot,
        selectedOption: q.answer?.selectedOption ?? null,
        wordCount: q.answer?.wordCount ?? 0,
        marks: num(q.evaluation?.marks ?? null),
      })),
    }));
  },

  /** Every candidate of the drives who could sit the exam or did, with just enough to rank and order them. */
  async reportIndex(driveIds: string[]): Promise<ReportIndexRow[]> {
    const rows = await prisma.candidate.findMany({
      where: { driveId: { in: driveIds }, OR: [LIVE_ATTEMPT, { eligible: true, ...(await atsVisible()) }] },
      orderBy: { candidateCode: 'asc' },
      select: {
        id: true, candidateCode: true, fullName: true, driveId: true,
        drive: { select: { isOpen: true, windowEnd: true } },
        attempts: { ...CURRENT_ATTEMPT, select: { status: true, totalMarks: true, evaluation: { select: { status: true } } } },
      },
    });
    return rows.map((c) => {
      const a = c.attempts[0];
      return {
        id: c.id,
        candidateCode: c.candidateCode,
        fullName: c.fullName,
        driveId: c.driveId,
        isOpen: c.drive.isOpen,
        windowEnd: c.drive.windowEnd,
        attemptStatus: a && a.status !== 'RESET' ? a.status : null,
        totalMarks: a?.evaluation?.status === 'SUBMITTED' ? num(a.totalMarks) : null,
      };
    });
  },

  /** The full report rows of these candidates (any order), read in chunks. */
  async reportCandidates(ids: string[]): Promise<ReportCandidate[]> {
    const out: ReportCandidate[] = [];
    for (let i = 0; i < ids.length; i += 500) out.push(...(await reportChunk(ids.slice(i, i + 500))));
    return out;
  },

  /** The round a candidate's application is for; null = no such candidate. */
  async roundOf(candidateId: string): Promise<{ roundId: string } | null> {
    return (await prisma.candidate.findUnique({ where: { id: candidateId }, select: { drive: { select: { roundId: true } } } }))?.drive ?? null;
  },

  /** Question ids of the round in the order admins arranged them. */
  async questionOrder(roundId: string): Promise<string[]> {
    const rows = await prisma.question.findMany({ where: { roundId }, orderBy: [{ displayOrder: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }], select: { id: true } });
    return rows.map((r) => r.id);
  },

  /** Every evaluated candidate of the drives, best marks first (candidate code only orders equal marks on screen). */
  async evaluatedByMarks(driveIds: string[]) {
    const rows = await prisma.examAttempt.findMany({
      where: { status: SUBMITTED, totalMarks: { not: null }, evaluation: { is: { status: 'SUBMITTED' } }, candidate: { driveId: { in: driveIds } } },
      orderBy: [{ totalMarks: 'desc' }, { candidate: { candidateCode: 'asc' } }],
      select: {
        totalMarks: true,
        maxMarks: true,
        percentage: true,
        candidate: {
          select: {
            id: true, candidateCode: true, fullName: true, email: true, mobile: true, xPercentage: true, xiiPercentage: true, majorCpi: true, result: true,
            drive: { select: { batch: true, college: { select: { id: true, name: true, shortCode: true } } } },
          },
        },
      },
    });
    return rows.map(({ candidate: c, ...a }) => ({
      candidateId: c.id,
      candidateCode: c.candidateCode,
      fullName: c.fullName,
      email: c.email,
      mobile: c.mobile,
      collegeShortCode: collegeCodeOf(c.drive.college),
      batch: c.drive.batch,
      totalMarks: num(a.totalMarks) ?? 0,
      maxMarks: num(a.maxMarks) ?? 0,
      percentage: num(a.percentage),
      xPercentage: num(c.xPercentage),
      xiiPercentage: num(c.xiiPercentage),
      majorCpi: num(c.majorCpi),
      result: c.result,
    }));
  },
};

export type AnalyticsRepository = typeof analyticsRepository;
