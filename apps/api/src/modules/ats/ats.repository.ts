// modules/ats/ats.repository.ts
import { prisma } from '../../infrastructure/db/prisma.js';
import type { AtsRepository } from './ats.service.js';

export const atsRepository: AtsRepository = {
  async sourceFor(candidateId) {
    const c = await prisma.candidate.findUnique({
      where: { id: candidateId },
      select: {
        jobRole: { select: { id: true, name: true, description: true, atsPassScore: true } },
        account: { select: { id: true, resumeKey: true, resumeFileName: true, resumeMimeType: true, resumeText: true } },
      },
    });
    if (!c) return null;
    const a = c.account;
    return {
      jobRole: c.jobRole,
      accountId: a.id,
      resume: a.resumeKey
        ? { key: a.resumeKey, fileName: a.resumeFileName ?? 'resume', mimeType: a.resumeMimeType ?? 'application/octet-stream', text: a.resumeText }
        : null,
    };
  },

  async cacheResumeText(accountId, key, text) {
    await prisma.candidateAccount.updateMany({ where: { id: accountId, resumeKey: key }, data: { resumeText: text } });
  },
};
