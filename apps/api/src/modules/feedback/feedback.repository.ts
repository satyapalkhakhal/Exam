// modules/feedback/feedback.repository.ts
// Prisma reads for the post-exam feedback report. Filters are applied on the
// candidate (job profile, drive) and its job profile's department, so an HOD's
// scope is just one more where-clause. The tally is one grouped count over the
// four answer columns (at most 5x3x2x2 rows), summarised in the service.

import { prisma } from '../../infrastructure/db/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { driveDisplayName, type FeedbackDifficulty, collegeCodeOf } from '@exam/shared';

export interface FeedbackFilter {
  jobRoleId?: string;
  driveId?: string;
  /** Only the job profiles of this department (an HOD's own). */
  departmentId?: string;
}

export interface TallyRow {
  overallRating: number;
  difficulty: FeedbackDifficulty;
  timeEnough: boolean;
  technicalIssues: boolean;
  count: number;
}

export interface FeedbackRecord {
  id: string;
  createdAt: Date;
  candidateId: string;
  candidateCode: string;
  fullName: string;
  jobRoleId: string;
  jobRoleName: string;
  roundNumber: number;
  driveName: string;
  overallRating: number;
  difficulty: FeedbackDifficulty;
  timeEnough: boolean;
  technicalIssues: boolean;
  technicalIssueDetails: string | null;
  comments: string | null;
}

const recordSelect = {
  id: true,
  createdAt: true,
  overallRating: true,
  difficulty: true,
  timeEnough: true,
  technicalIssues: true,
  technicalIssueDetails: true,
  comments: true,
  candidate: {
    select: {
      id: true,
      candidateCode: true,
      fullName: true,
      jobRoleId: true,
      jobRole: { select: { name: true } },
      drive: { select: { batch: true, college: { select: { shortCode: true } }, round: { select: { roundNumber: true } } } },
    },
  },
} as const satisfies Prisma.ExamFeedbackSelect;

type Row = Prisma.ExamFeedbackGetPayload<{ select: typeof recordSelect }>;

const whereOf = (f: FeedbackFilter): Prisma.ExamFeedbackWhereInput => ({
  candidate: {
    ...(f.jobRoleId ? { jobRoleId: f.jobRoleId } : {}),
    ...(f.driveId ? { driveId: f.driveId } : {}),
    ...(f.departmentId ? { jobRole: { departmentId: f.departmentId } } : {}),
  },
});

const toRecord = (r: Row): FeedbackRecord => ({
  id: r.id,
  createdAt: r.createdAt,
  candidateId: r.candidate.id,
  candidateCode: r.candidate.candidateCode,
  fullName: r.candidate.fullName,
  jobRoleId: r.candidate.jobRoleId,
  jobRoleName: r.candidate.jobRole.name,
  roundNumber: r.candidate.drive.round.roundNumber,
  driveName: driveDisplayName({
    jobRoleName: r.candidate.jobRole.name,
    roundNumber: r.candidate.drive.round.roundNumber,
    collegeShortCode: collegeCodeOf(r.candidate.drive.college),
    batch: r.candidate.drive.batch,
  }),
  overallRating: r.overallRating,
  difficulty: r.difficulty,
  timeEnough: r.timeEnough,
  technicalIssues: r.technicalIssues,
  technicalIssueDetails: r.technicalIssueDetails,
  comments: r.comments,
});

const newestFirst: Prisma.ExamFeedbackOrderByWithRelationInput[] = [{ createdAt: 'desc' }, { id: 'desc' }];

export const feedbackRepository = {
  async tally(filter: FeedbackFilter): Promise<TallyRow[]> {
    const rows = await prisma.examFeedback.groupBy({
      by: ['overallRating', 'difficulty', 'timeEnough', 'technicalIssues'],
      where: whereOf(filter),
      _count: { _all: true },
    });
    return rows.map((r) => ({ overallRating: r.overallRating, difficulty: r.difficulty, timeEnough: r.timeEnough, technicalIssues: r.technicalIssues, count: r._count._all }));
  },

  async page(filter: FeedbackFilter, skip: number, take: number): Promise<FeedbackRecord[]> {
    const rows = await prisma.examFeedback.findMany({ where: whereOf(filter), orderBy: newestFirst, skip, take, select: recordSelect });
    return rows.map(toRecord);
  },

  async all(filter: FeedbackFilter): Promise<FeedbackRecord[]> {
    const rows = await prisma.examFeedback.findMany({ where: whereOf(filter), orderBy: newestFirst, select: recordSelect });
    return rows.map(toRecord);
  },
};

export type FeedbackRepository = typeof feedbackRepository;
