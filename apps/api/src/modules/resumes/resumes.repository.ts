// modules/resumes/resumes.repository.ts
// The resume columns on candidate_accounts. setResume reads the old key under a
// row lock so two quick uploads cannot both think they replaced the same file.

import { prisma } from '../../infrastructure/db/prisma.js';
import { writeAudit } from '../audit/index.js';
import type { ResumesRepository } from './resumes.service.js';

export const resumesRepository: ResumesRepository = {
  setResume(accountId, data, audit) {
    return prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ resume_key: string | null }[]>`
        SELECT resume_key FROM candidate_accounts WHERE id = ${accountId}::uuid FOR UPDATE`;
      await tx.candidateAccount.update({
        where: { id: accountId },
        data: {
          resumeKey: data.key,
          resumeFileName: data.fileName,
          resumeMimeType: data.mimeType,
          resumeSize: data.size,
          resumeUploadedAt: data.uploadedAt,
          // A new file: the ATS text is re-extracted on the next report.
          resumeText: null,
        },
      });
      await writeAudit(tx, audit);
      return { previousKey: rows[0]?.resume_key ?? null };
    });
  },

  async resumeForCandidate(candidateId) {
    const c = await prisma.candidate.findUnique({
      where: { id: candidateId },
      select: { account: { select: { resumeKey: true, resumeFileName: true, resumeMimeType: true } } },
    });
    const a = c?.account;
    if (!a?.resumeKey) return null;
    return { key: a.resumeKey, fileName: a.resumeFileName ?? 'resume', mimeType: a.resumeMimeType ?? 'application/octet-stream' };
  },
};
