// modules/proctoring/proctoring.repository.ts
// Reads for camera proctoring on the admin side: the paused exams an admin may
// act on (an HOD: their own department), and who to alert when an exam pauses.

import type { PausedExamDto, ProctorPauseReason } from '@exam/shared';
import { driveDisplayName } from '@exam/shared';
import { prisma } from '../../infrastructure/db/prisma.js';

const OFF_CAMPUS = 'Off-campus';

const pausedSelect = {
  id: true,
  pausedAt: true,
  pauseReason: true,
  pausedRemainingMs: true,
  pauseCount: true,
  candidate: {
    select: {
      id: true,
      candidateCode: true,
      fullName: true,
      jobRole: { select: { name: true, departmentId: true } },
      drive: { select: { batch: true, college: { select: { shortCode: true } }, round: { select: { roundNumber: true } } } },
    },
  },
} as const;

type PausedRow = {
  id: string;
  pausedAt: Date | null;
  pauseReason: string | null;
  pausedRemainingMs: number | null;
  pauseCount: number;
  candidate: {
    id: string;
    candidateCode: string;
    fullName: string;
    jobRole: { name: string; departmentId: string | null };
    drive: { batch: string; college: { shortCode: string } | null; round: { roundNumber: number } };
  };
};

export function toPausedDto(r: PausedRow): PausedExamDto {
  const c = r.candidate;
  return {
    attemptId: r.id,
    candidateId: c.id,
    candidateCode: c.candidateCode,
    fullName: c.fullName,
    jobRole: c.jobRole.name,
    roundNumber: c.drive.round.roundNumber,
    driveName: driveDisplayName({
      jobRoleName: c.jobRole.name,
      roundNumber: c.drive.round.roundNumber,
      collegeShortCode: c.drive.college?.shortCode ?? OFF_CAMPUS,
      batch: c.drive.batch,
    }),
    reason: (r.pauseReason ?? 'FACE_MISSING') as ProctorPauseReason,
    pausedAt: (r.pausedAt ?? new Date(0)).toISOString(),
    remainingMs: r.pausedRemainingMs ?? 0,
    pauseCount: r.pauseCount,
  };
}

export interface AlertRecipient {
  email: string;
  name: string;
}

export const proctoringRepository = {
  /** PAUSED attempts, oldest pause first; departmentId limits them to one department (an HOD). */
  async listPaused(departmentId: string | null): Promise<PausedExamDto[]> {
    const rows = await prisma.examAttempt.findMany({
      where: { status: 'PAUSED', ...(departmentId ? { candidate: { jobRole: { departmentId } } } : {}) },
      select: pausedSelect,
      orderBy: { pausedAt: 'asc' },
      take: 500,
    });
    return rows.map(toPausedDto);
  },

  async pausedAttempt(attemptId: string): Promise<(PausedExamDto & { departmentId: string | null }) | null> {
    const r = await prisma.examAttempt.findFirst({ where: { id: attemptId, status: 'PAUSED' }, select: pausedSelect });
    return r ? { ...toPausedDto(r), departmentId: r.candidate.jobRole.departmentId } : null;
  },

  /**
   * Who hears about a pause: the active admins who lead the department (HODs, or a
   * Super Admin leading it). With no department or nobody leading it, every
   * active Super Admin.
   */
  async alertRecipients(departmentId: string | null): Promise<AlertRecipient[]> {
    if (departmentId) {
      const leads = await prisma.adminUser.findMany({
        where: { active: true, departmentId, role: { in: ['HOD', 'SUPER_ADMIN'] } },
        select: { email: true, name: true },
      });
      if (leads.length > 0) return leads;
    }
    return prisma.adminUser.findMany({ where: { active: true, role: 'SUPER_ADMIN' }, select: { email: true, name: true } });
  },
};

export type ProctoringRepository = typeof proctoringRepository;
