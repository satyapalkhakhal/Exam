// modules/candidateDocuments/index.ts
// Barrel: student resume / project uploads wired to Prisma, MinIO and the audit log.

import { objectStore } from '../../infrastructure/storage/objectStore.js';
import { audit } from '../audit/index.js';
import { candidateDocumentsRepository } from './candidateDocuments.repository.js';
import { createCandidateDocumentsService } from './candidateDocuments.service.js';

export { createAdminCandidateDocumentsRouter, createCandidateDocumentsRouter } from './candidateDocuments.routes.js';
export { createCandidateDocumentsService, objectKeyFor } from './candidateDocuments.service.js';
export type { CandidateDocumentsService, CandidateDocumentsRepository } from './candidateDocuments.service.js';

export const candidateDocuments = createCandidateDocumentsService({
  repo: candidateDocumentsRepository,
  store: objectStore,
  audit: (entry) => audit.record(entry),
});
