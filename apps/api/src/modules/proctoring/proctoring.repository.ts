// modules/proctoring/proctoring.repository.ts
// Reads for camera proctoring on the admin side: the paused exams an admin may
// act on (an HOD: their own department), and who to alert when an exam pauses.

import type { AttemptSnapshotsDto, PausedExamDto, ProctorPauseReason, ProctorSnapshotKind } from '@exam/shared';
import { driveDisplayName } from '@exam/shared';
import { prisma } from '../../infrastructure/db/prisma.js';

const OFF_CAMPUS = 'Off-campus';

const pausedSelect = {
  id: true,
  pausedAt: true,
  pauseReason: true,
  pausedRemainingMs: true,
  pauseCount: true,
  snapshots: { where: { kind: 'VIOLATION' }, orderBy: { takenAt: 'desc' }, take: 1, select: { id: true } },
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
  snapshots: { id: string }[];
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
    snapshotId: r.snapshots[0]?.id ?? null,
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

  // ---- camera snapshots ----

  /** What an upload needs to know: does the round use the camera, how many pictures there are, is there a START one. */
  async snapshotContext(attemptId: string): Promise<{ cameraRequired: boolean; count: number; hasStart: boolean }> {
    const [attempt, count, start] = await Promise.all([
      prisma.examAttempt.findUnique({ where: { id: attemptId }, select: { candidate: { select: { drive: { select: { round: { select: { cameraRequired: true, type: true } } } } } } } }),
      prisma.proctorSnapshot.count({ where: { attemptId } }),
      prisma.proctorSnapshot.findFirst({ where: { attemptId, kind: 'START' }, select: { id: true } }),
    ]);
    const round = attempt?.candidate.drive.round;
    return { cameraRequired: round?.type === 'TEST' && round.cameraRequired, count, hasStart: start !== null };
  },

  async addSnapshot(data: { attemptId: string; kind: ProctorSnapshotKind; reason: string | null; objectKey: string; sizeBytes: number; takenAt: Date }): Promise<void> {
    await prisma.proctorSnapshot.create({ data });
  },

  /** Every attempt of the candidate that has pictures, newest attempt first. */
  async candidateSnapshots(candidateId: string): Promise<AttemptSnapshotsDto[]> {
    const rows = await prisma.examAttempt.findMany({
      where: { candidateId, snapshots: { some: {} } },
      orderBy: { startedAt: 'desc' },
      select: {
        id: true,
        status: true,
        startedAt: true,
        snapshots: { orderBy: { takenAt: 'asc' }, select: { id: true, attemptId: true, kind: true, reason: true, takenAt: true } },
      },
    });
    return rows.map((a) => ({
      attemptId: a.id,
      status: a.status,
      startedAt: a.startedAt.toISOString(),
      snapshots: a.snapshots.map((s) => ({ ...s, reason: s.reason as ProctorPauseReason | null, takenAt: s.takenAt.toISOString() })),
    }));
  },

  async snapshotKey(attemptId: string, id: string): Promise<string | null> {
    return (await prisma.proctorSnapshot.findFirst({ where: { id, attemptId }, select: { objectKey: true } }))?.objectKey ?? null;
  },

  /**
   * Who hears about a pause: the department's active HODs, and every active Super
   * Admin (they act as HR; there is no HR role).
   */
  async alertRecipients(departmentId: string | null): Promise<AlertRecipient[]> {
    return prisma.adminUser.findMany({
      where: { active: true, OR: [{ role: 'SUPER_ADMIN' }, ...(departmentId ? [{ role: 'HOD' as const, departmentId }] : [])] },
      select: { email: true, name: true },
    });
  },
};

export type ProctoringRepository = typeof proctoringRepository;
