// modules/candidateDocuments/candidateDocuments.repository.ts
// Prisma side of student uploads. The account id always comes from the verified token.

import { prisma } from '../../infrastructure/db/prisma.js';
import type { CandidateDocumentsRepository } from './candidateDocuments.service.js';

const select = { kind: true, objectKey: true, fileName: true, mimeType: true, size: true, updatedAt: true } as const;

export const candidateDocumentsRepository: CandidateDocumentsRepository = {
  list(accountId) {
    return prisma.candidateDocument.findMany({ where: { accountId }, select });
  },

  find(accountId, kind) {
    return prisma.candidateDocument.findUnique({ where: { accountId_kind: { accountId, kind } }, select });
  },

  upsert({ accountId, kind, objectKey, fileName, mimeType, size }) {
    return prisma.candidateDocument.upsert({
      where: { accountId_kind: { accountId, kind } },
      create: { accountId, kind, objectKey, fileName, mimeType, size },
      update: { objectKey, fileName, mimeType, size },
      select,
    });
  },

  async accountIdOfCandidate(candidateId) {
    const c = await prisma.candidate.findUnique({ where: { id: candidateId }, select: { accountId: true } });
    return c?.accountId ?? null;
  },

  async isShortlistedForRound2(accountId) {
    const n = await prisma.candidate.count({
      where: {
        accountId,
        eligible: true,
        OR: [{ result: 'SHORTLISTED' }, { drive: { round: { roundNumber: { gte: 2 } } } }],
      },
    });
    return n > 0;
  },
};
