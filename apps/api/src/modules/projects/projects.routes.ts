// modules/projects/projects.routes.ts
// /api/candidate/exams/:applicationId/project — GET, PUT /file (multipart zip,
// streamed), PUT /github {url}, DELETE /file, DELETE /github. Same guards as the
// exam routes: signed-in candidate, the application must be their own (404).
// GET /api/admin/candidates/:id/project.zip — Super Admin only, audited.

import { Router } from 'express';
import { z } from 'zod';
import { authenticateCandidate, type CandidateReadinessCheck } from '../../shared/middleware/authenticateCandidate.js';
import { authorize } from '../../shared/middleware/authorize.js';
import { projectUploadLimiter } from '../../shared/middleware/rateLimit.js';
import { resolveApplication } from '../../shared/middleware/resolveApplication.js';
import { validate } from '../../shared/middleware/validate.js';
import { ApplicationParamsSchema } from '@exam/shared';
import { IdParamsSchema } from '../candidates/candidates.schemas.js';
import { createProjectsController } from './projects.controller.js';
import type { ProjectsService } from './projects.service.js';
import { GITHUB_URL_MAX } from './githubUrl.js';

const GithubBodySchema = z.object({ url: z.string().max(GITHUB_URL_MAX * 2) });

export function createCandidateProjectRouter(
  service: ProjectsService,
  isActive: (accountId: string) => Promise<boolean>,
  owns: (accountId: string, applicationId: string) => Promise<boolean>,
  ready: CandidateReadinessCheck,
): Router {
  const c = createProjectsController(service);
  const r = Router({ mergeParams: true });
  // Behind the onboarding gate, like the exam routes.
  r.use(authenticateCandidate(isActive, ready), validate({ params: ApplicationParamsSchema }), resolveApplication(owns));
  r.get('/', c.get);
  r.put('/file', projectUploadLimiter, c.uploadFile);
  r.put('/github', projectUploadLimiter, validate({ body: GithubBodySchema }), c.setGithub);
  r.delete('/file', projectUploadLimiter, c.removeFile);
  r.delete('/github', projectUploadLimiter, c.removeGithub);
  return r;
}

/** Mounted under /admin/candidates behind authenticateAdmin. */
export function createAdminProjectRouter(service: ProjectsService): Router {
  const c = createProjectsController(service);
  const r = Router();
  r.get('/:id/project.zip', authorize('SUPER_ADMIN'), validate({ params: IdParamsSchema }), c.download);
  return r;
}
