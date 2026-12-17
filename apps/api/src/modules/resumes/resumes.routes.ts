// modules/resumes/resumes.routes.ts
// PUT /api/candidate/resume (signed-in candidate, multipart field "file") and
// GET /api/admin/candidates/:id/resume (Super Admin only, like all candidate PII).

import { requireFeature } from '../featureControl/featureControl.js';
import { Router } from 'express';
import { authenticateCandidate, type CandidateReadinessCheck } from '../../shared/middleware/authenticateCandidate.js';
import { ownDepartment, param } from '../../shared/middleware/departmentScope.js';
import { candidateResumeLimiter } from '../../shared/middleware/rateLimit.js';
import { validate } from '../../shared/middleware/validate.js';
import { IdParamsSchema } from '../candidates/candidates.schemas.js';
import { createResumesController } from './resumes.controller.js';
import type { ResumesService } from './resumes.service.js';

// Behind the onboarding gate: no verified mobile or no location → 403.
export function createCandidateResumeRouter(
  service: ResumesService,
  isActive: (accountId: string) => Promise<boolean>,
  ready: CandidateReadinessCheck,
): Router {
  const c = createResumesController(service);
  const r = Router();
  r.put('/', authenticateCandidate(isActive, ready), candidateResumeLimiter, c.upload);
  return r;
}

/** Mounted under /admin/candidates behind authenticateAdmin. */
export function createAdminResumeRouter(service: ResumesService): Router {
  const c = createResumesController(service);
  const r = Router();
  r.get('/:id/resume', requireFeature('CANDIDATES'), validate({ params: IdParamsSchema }), ownDepartment('candidate', param('id')), c.download);
  return r;
}
