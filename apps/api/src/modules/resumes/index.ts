// modules/resumes/index.ts
// Barrel: the resume service wired to Prisma, the object store and the audit log.

import { requireStore } from '../../infrastructure/storage/index.js';
import { logger } from '../../infrastructure/logger/logger.js';
import { audit } from '../audit/index.js';
import { atsScreening } from '../ats/index.js';
import { resumesRepository } from './resumes.repository.js';
import { createResumesService } from './resumes.service.js';

export { createAdminResumeRouter, createCandidateResumeRouter } from './resumes.routes.js';
export { previewInline, sendAttachment } from './resumes.controller.js';
export type { ResumesService } from './resumes.service.js';

export const resumes = createResumesService({
  store: requireStore,
  repo: resumesRepository,
  audit: (entry) => audit.record(entry),
  warn: (message, meta) => logger.warn(message, meta),
  now: () => new Date(),
  afterUpload: (accountId) => atsScreening.screenAccount(accountId, { afterUpload: true }),
});
