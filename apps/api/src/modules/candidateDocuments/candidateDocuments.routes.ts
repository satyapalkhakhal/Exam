// modules/candidateDocuments/candidateDocuments.routes.ts
// /api/candidate/documents: the signed-in student's resume and project files.
//   GET  /                  both files' details + whether project upload is open
//   POST /resume            upload or replace the resume (multipart "file")
//   POST /project           upload or replace the project (Round 2 shortlisted only)
//   GET  /resume/file       download own resume
//   GET  /project/file      download own project
// (?inline=1 on a file route previews a PDF in the browser instead of downloading.)
// The admin router serves /api/admin/candidates/:id/documents/:kind (Super Admin, audited).

import { Router } from 'express';
import { z } from 'zod';
import { authenticateCandidate, type CandidateReadinessCheck } from '../../shared/middleware/authenticateCandidate.js';
import { candidateDocumentUploadLimiter } from '../../shared/middleware/rateLimit.js';
import { uploadCandidateDocument } from '../../shared/middleware/upload.js';
import { validate } from '../../shared/middleware/validate.js';
import { createAdminCandidateDocumentsController, createCandidateDocumentsController } from './candidateDocuments.controller.js';
import type { CandidateDocumentsService } from './candidateDocuments.service.js';

// Behind the onboarding gate: a candidate with no verified mobile or no location gets 403.
export function createCandidateDocumentsRouter(
  service: CandidateDocumentsService,
  isActive: (accountId: string) => Promise<boolean>,
  ready: CandidateReadinessCheck,
): Router {
  const c = createCandidateDocumentsController(service);
  const auth = authenticateCandidate(isActive, ready);
  const r = Router();
  r.get('/', auth, c.list);
  r.post('/resume', auth, candidateDocumentUploadLimiter, uploadCandidateDocument('RESUME'), c.uploadResume);
  r.post('/project', auth, candidateDocumentUploadLimiter, uploadCandidateDocument('PROJECT'), c.uploadProject);
  r.get('/resume/file', auth, c.downloadResume);
  r.get('/project/file', auth, c.downloadProject);
  return r;
}

const AdminDocumentParamsSchema = z.object({ id: z.string().uuid(), kind: z.enum(['resume', 'project']) });

/** Mount at /admin/candidates behind authenticateAdmin + SUPER_ADMIN. */
export function createAdminCandidateDocumentsRouter(service: CandidateDocumentsService): Router {
  const c = createAdminCandidateDocumentsController(service);
  const r = Router();
  r.get('/:id/documents/:kind', validate({ params: AdminDocumentParamsSchema }), c.download);
  return r;
}
