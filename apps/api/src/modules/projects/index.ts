// modules/projects/index.ts
// Barrel: project submissions wired to Prisma, the object store and the audit log.

import { requireStore } from '../../infrastructure/storage/index.js';
import { logger } from '../../infrastructure/logger/logger.js';
import { audit } from '../audit/index.js';
import { projectsRepository } from './projects.repository.js';
import { createProjectsService } from './projects.service.js';

export { createAdminProjectRouter, createCandidateProjectRouter } from './projects.routes.js';
export { parseGithubUrl } from './githubUrl.js';
export { toProjectDto } from './projects.service.js';
export type { ProjectsService } from './projects.service.js';

export const projects = createProjectsService({
  store: requireStore,
  repo: projectsRepository,
  audit: (entry) => audit.record(entry),
  warn: (message, meta) => logger.warn(message, meta),
  now: () => new Date(),
});
