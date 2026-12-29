// modules/security/security.repository.ts
// Prisma reads for the security report. Reset attempts never count.

import { collegeCodeOf } from '@exam/shared';
import { prisma } from '../../infrastructure/db/prisma.js';
import type { SecurityAttempt } from './security.compute.js';

const CAMERA_PROBLEMS = ['FACE_MISSING', 'CAMERA_LOST', 'LOOKING_AWAY', 'PHONE_DETECTED', 'MULTIPLE_PEOPLE'];

export const securityRepository = {
  /** The current attempt of everyone in the drives who started. */
  async attempts(driveIds: string[]): Promise<SecurityAttempt[]> {
    const rows = await prisma.examAttempt.findMany({
      where: { status: { not: 'RESET' }, candidate: { driveId: { in: driveIds } } },
      select: {
        id: true, startedAt: true, submittedAt: true, startIp: true, userAgent: true, pauseCount: true,
        candidate: { select: { id: true, candidateCode: true, fullName: true, drive: { select: { batch: true, college: { select: { shortCode: true } } } } } },
      },
    });
    const ids = rows.map((r) => r.id);
    const select = { candidateId: true, eventType: true, ip: true, userAgent: true, createdAt: true } as const;
    const orderBy = { createdAt: 'asc' } as const;
    const [camera, moves, signIns] = await Promise.all([
      prisma.activityLog.groupBy({ by: ['attemptId'], where: { attemptId: { in: ids }, eventType: { in: CAMERA_PROBLEMS } }, _count: { _all: true } }),
      prisma.activityLog.findMany({ where: { attemptId: { in: ids }, eventType: { in: ['SESSION_TAKEOVER', 'IP_CHANGED'] } }, orderBy, select }),
      // Sign-ins belong to the candidate, not the attempt; the report keeps those during the exam.
      prisma.activityLog.findMany({ where: { candidateId: { in: rows.map((r) => r.candidate.id) }, eventType: 'OTP_VERIFIED' }, orderBy, select }),
    ]);
    const cameraOf = new Map(camera.map((c) => [c.attemptId, c._count._all]));
    const eventsOf = new Map<string, SecurityAttempt['events']>();
    for (const e of [...moves, ...signIns].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
      const list = eventsOf.get(e.candidateId);
      if (list) list.push(e);
      else eventsOf.set(e.candidateId, [e]);
    }
    return rows.map(({ id, candidate: c, ...a }) => ({
      ...a,
      candidateId: c.id,
      candidateCode: c.candidateCode,
      fullName: c.fullName,
      collegeShortCode: collegeCodeOf(c.drive.college),
      batch: c.drive.batch,
      cameraProblems: cameraOf.get(id) ?? 0,
      events: eventsOf.get(c.id) ?? [],
    }));
  },
};

export type SecurityRepository = typeof securityRepository;
