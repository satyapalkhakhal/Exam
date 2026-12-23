// modules/candidates/candidates.routes.ts
// /admin/candidates, mounted behind authenticateAdmin in router.ts. Super Admin
// and HOD; evaluators never see candidate identity. An HOD works only on their
// own department's candidates: the list, ids and export are filtered to it in the
// controller, and every route naming a candidate or a drive is checked by
// ownDepartment. The guard is per route, not router-wide, so requests for the
// decision routes that share this prefix (results router) pass through untouched.

import { requireFeature } from '../featureControl/featureControl.js';
import { Router } from 'express';
import { adminUploadLimiter } from '../../shared/middleware/rateLimit.js';
import { uploadSpreadsheet } from '../../shared/middleware/upload.js';
import { validate } from '../../shared/middleware/validate.js';
import { bodyField, ownDepartment, ownDepartmentCandidates, param } from '../../shared/middleware/departmentScope.js';
import { createCandidatesController } from './candidates.controller.js';
import type { CandidatesService } from './candidates.service.js';
import {
  CandidateAddToDriveSchema,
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
  const sa = requireFeature('CANDIDATES');
  const add = requireFeature('CANDIDATE_IMPORT');
  const own = ownDepartment('candidate', param('id'));
  const ownDrive = ownDepartment('drive', bodyField('driveId'));
  r.get('/', sa, validate({ query: CandidateListQuerySchema }), c.list);
  r.post('/', add, validate({ body: CandidateCreateSchema }), ownDrive, c.create);
  r.get('/template.csv', add, c.template);
  r.get('/ids', sa, validate({ query: CandidateListQuerySchema }), c.matchingIds);
  r.get('/export.xlsx', sa, validate({ query: CandidateListQuerySchema }), c.exportList);
  r.post('/import/preview', add, adminUploadLimiter, uploadSpreadsheet('file'), validate({ body: CandidateImportPreviewBodySchema }), ownDrive, c.preview);
  // The preview is bound to the admin who made it, so its drive was checked there.
  r.post('/import/confirm', add, validate({ body: ImportConfirmSchema }), c.confirm);
  r.get('/:id', sa, validate({ params: IdParamsSchema, query: CandidateDetailQuerySchema }), own, c.detail);
  r.get('/:id/contact', sa, validate({ params: IdParamsSchema }), own, c.contact);
  r.patch('/:id', sa, validate({ params: IdParamsSchema, body: CandidateUpdateSchema }), own, ownDrive, c.update);
  // A second entry for the same person; needs the add permission, and both ends in the HOD's department.
  r.post('/:id/add-to-drive', add, validate({ params: IdParamsSchema, body: CandidateAddToDriveSchema }), own, ownDrive, c.addToDrive);
  r.post('/bulk/move', sa, validate({ body: CandidateMoveToDriveSchema }), ownDrive, ownDepartmentCandidates(bodyField('candidateIds')), c.moveToDrive);
  r.patch('/:id/eligibility', sa, validate({ params: IdParamsSchema, body: CandidateEligibilitySchema }), own, c.eligibility);
  r.patch('/:id/location-exempt', sa, validate({ params: IdParamsSchema, body: CandidateLocationExemptSchema }), own, c.locationExempt);
  r.post('/:id/reset-attempt', sa, validate({ params: IdParamsSchema, body: CandidateResetSchema }), own, c.reset);
  return r;
}
