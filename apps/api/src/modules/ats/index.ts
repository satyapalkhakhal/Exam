// modules/ats/index.ts
// Barrel: ATS resume parsing and JD scoring wired to Prisma, the object store and the audit log.

import { requireStore } from '../../infrastructure/storage/index.js';
import { audit } from '../audit/index.js';
import { atsRepository } from './ats.repository.js';
import { createAtsService } from './ats.service.js';

export { createAtsCandidateRouter, createJdFileRouter } from './ats.routes.js';
export type { AtsService } from './ats.service.js';

export const ats = createAtsService({ store: requireStore, repo: atsRepository, audit: (entry) => audit.record(entry), now: () => new Date() });
