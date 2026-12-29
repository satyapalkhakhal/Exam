// modules/ats/index.ts
// Barrel: ATS resume parsing and JD scoring wired to Prisma, the object store and the audit log.

import { requireStore } from '../../infrastructure/storage/index.js';
import { logger } from '../../infrastructure/logger/logger.js';
import { createAtsScreening } from './ats.screening.js';
import { audit } from '../audit/index.js';
import { atsRepository } from './ats.repository.js';
import { createAtsService } from './ats.service.js';

export { createAtsCandidateRouter, createAtsSettingRouter, createJdFileRouter } from './ats.routes.js';
export type { AtsService } from './ats.service.js';
export { atsVisible } from './ats.screening.js';
export type { AtsScreening } from './ats.screening.js';

export const ats = createAtsService({ store: requireStore, repo: atsRepository, audit: (entry) => audit.record(entry), now: () => new Date() });

export const atsScreening = createAtsScreening({ store: requireStore, now: () => new Date(), warn: (m, meta) => logger.warn(m, meta) });
