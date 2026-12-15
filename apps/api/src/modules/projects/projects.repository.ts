// modules/projects/projects.repository.ts
// project_submissions, one row per PROJECT-round application. commit locks the
// application row, applies planChange to what it reads under that lock, and on
// the first part moves the application to SUBMITTED with a history row.

import { prisma } from '../../infrastructure/db/prisma.js';
import { writeAudit } from '../audit/index.js';
import { planChange, type ProjectsRepository, type SubmissionRow } from './projects.service.js';

export const submissionSelect = {
  githubUrl: true,
  fileKey: true,
  fileName: true,
  fileSize: true,
  fileUploadedAt: true,
  submittedAt: true,
  updatedAt: true,
} as const;

export const projectsRepository: ProjectsRepository = {
  async context(applicationId) {
    const c = await prisma.candidate.findUnique({
      where: { id: applicationId },
      select: {
        id: true,
        status: true,
        result: true,
        drive: { select: { isOpen: true, windowStart: true, windowEnd: true, round: { select: { type: true, projectKind: true } } } },
        project: { select: submissionSelect },
      },
    });
    if (!c) return null;
    return {
      candidateId: c.id,
      roundType: c.drive.round.type,
      projectKind: c.drive.round.projectKind,
      status: c.status,
      result: c.result,
      isOpen: c.drive.isOpen,
      windowStart: c.drive.windowStart,
      windowEnd: c.drive.windowEnd,
      submission: c.project,
    };
  },

  commit(applicationId, change, audit, at) {
    return prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM candidates WHERE id = ${applicationId}::uuid FOR UPDATE`;
      const c = await tx.candidate.findUniqueOrThrow({
        where: { id: applicationId },
        select: { status: true, result: true, project: { select: submissionSelect }, drive: { select: { round: { select: { projectKind: true } } } } },
      });
      const plan = planChange({ status: c.status, result: c.result, submission: c.project, projectKind: c.drive.round.projectKind }, change, at);
      const data: Omit<SubmissionRow, 'updatedAt'> = {
        githubUrl: plan.row.githubUrl,
        fileKey: plan.row.fileKey,
        fileName: plan.row.fileName,
        fileSize: plan.row.fileSize,
        fileUploadedAt: plan.row.fileUploadedAt,
        submittedAt: plan.row.submittedAt,
      };
      const row = await tx.projectSubmission.upsert({
        where: { candidateId: applicationId },
        create: { candidateId: applicationId, ...data },
        update: data,
        select: submissionSelect,
      });
      if (plan.statusToSubmitted) {
        await tx.candidate.update({ where: { id: applicationId }, data: { status: 'SUBMITTED' } });
        await tx.candidateStatusHistory.create({ data: { candidateId: applicationId, fromStatus: c.status, toStatus: 'SUBMITTED', comment: 'Project submitted' } });
      }
      await writeAudit(tx, audit);
      return { row, previousKey: plan.previousKey };
    });
  },

  async fileForAdmin(candidateId) {
    const p = await prisma.projectSubmission.findUnique({
      where: { candidateId },
      select: { fileKey: true, fileName: true, candidate: { select: { drive: { select: { round: { select: { projectKind: true } } } } } } },
    });
    if (!p?.fileKey) return null;
    return { key: p.fileKey, fileName: p.fileName ?? `project.${p.fileKey.split('.').pop()}`, projectKind: p.candidate.drive.round.projectKind };
  },
};
