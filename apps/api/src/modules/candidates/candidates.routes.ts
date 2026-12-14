// modules/candidates/candidates.routes.ts
// /admin/candidates, mounted behind authenticateAdmin in router.ts. Every route
// is Super Admin only: evaluators never see candidate identity. The guard is per
// route, not router-wide, so requests for the decision routes that share this
// prefix (results router: HODs qualify candidates) pass through untouched.

import { Router } from 'express';
import { authorize } from '../../shared/middleware/authorize.js';
import { adminUploadLimiter } from '../../shared/middleware/rateLimit.js';
import { uploadSpreadsheet } from '../../shared/middleware/upload.js';
import { validate } from '../../shared/middleware/validate.js';
import { createCandidatesController } from './candidates.controller.js';
import type { CandidatesService } from './candidates.service.js';
import {
  CandidateDetailQuerySchema,
  CandidateEligibilitySchema,
  CandidateMoveToDriveSchema,
  CandidateListQuerySchema,
  CandidateLocationExemptSchema,
  CandidateResetSchema,
  CandidateCreateSchema,
  CandidateUpdateSchema,
  IdParamsSchema,
  ImportConfirmSchema,
  CandidateImportPreviewBodySchema,
} from './candidates.schemas.js';

export function createCandidatesRouter(service: CandidatesService): Router {
  const c = createCandidatesController(service);
  const r = Router();
  const sa = authorize('SUPER_ADMIN');
  r.get('/', sa, validate({ query: CandidateListQuerySchema }), c.list);
  r.post('/', sa, validate({ body: CandidateCreateSchema }), c.create);
  r.get('/template.csv', sa, c.template);
  r.get('/ids', sa, validate({ query: CandidateListQuerySchema }), c.matchingIds);
  r.get('/export.xlsx', sa, validate({ query: CandidateListQuerySchema }), c.exportList);
  r.post('/import/preview', sa, adminUploadLimiter, uploadSpreadsheet('file'), validate({ body: CandidateImportPreviewBodySchema }), c.preview);
  r.post('/import/confirm', sa, validate({ body: ImportConfirmSchema }), c.confirm);
  r.get('/:id', sa, validate({ params: IdParamsSchema, query: CandidateDetailQuerySchema }), c.detail);
  r.get('/:id/contact', sa, validate({ params: IdParamsSchema }), c.contact);
  r.patch('/:id', sa, validate({ params: IdParamsSchema, body: CandidateUpdateSchema }), c.update);
  r.post('/bulk/move', sa, validate({ body: CandidateMoveToDriveSchema }), c.moveToDrive);
  r.patch('/:id/eligibility', sa, validate({ params: IdParamsSchema, body: CandidateEligibilitySchema }), c.eligibility);
  r.patch('/:id/location-exempt', sa, validate({ params: IdParamsSchema, body: CandidateLocationExemptSchema }), c.locationExempt);
  r.post('/:id/reset-attempt', sa, validate({ params: IdParamsSchema, body: CandidateResetSchema }), c.reset);
  return r;
}
