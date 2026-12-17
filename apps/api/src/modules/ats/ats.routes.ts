// modules/ats/ats.routes.ts
// GET  /api/admin/candidates/:id/ats  ATS report (Super Admin, or the HOD of the candidate's department)
// POST /api/admin/roles/jd-file       JD file (PDF/DOCX, multipart "file") -> text for the job profile form

import { Router, type NextFunction, type Request, type Response } from 'express';
import { ok } from '../../shared/http.js';
import { unauthorized } from '../../shared/errors.js';
import { authorize } from '../../shared/middleware/authorize.js';
import { ownDepartment, param } from '../../shared/middleware/departmentScope.js';
import { adminUploadLimiter } from '../../shared/middleware/rateLimit.js';
import { validate } from '../../shared/middleware/validate.js';
import { IdParamsSchema } from '../candidates/candidates.schemas.js';
import { z } from 'zod';
import type { AtsService } from './ats.service.js';
import type { AtsScreening } from './ats.screening.js';

const OverrideSchema = z.object({ reason: z.string().trim().min(3).max(500) });

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};

/** Mounted under /admin/candidates behind authenticateAdmin. */
export function createAtsCandidateRouter(service: AtsService, screening: AtsScreening): Router {
  const r = Router();
  const access = [authorize('SUPER_ADMIN', 'HOD'), validate({ params: IdParamsSchema }), ownDepartment('candidate', param('id'))];
  const idOf = (req: Request) => (req.params as { id: string }).id;
  // The stored screening result (no resume is read, nothing audited).
  r.get('/:id/ats-gate', ...access, wrap(async (req, res) => ok(res, await screening.gateFor(idOf(req)))));
  // HR lets a rejected (or unscreenable) new candidate see and take the exam.
  r.post(
    '/:id/ats-override',
    ...access,
    validate({ body: OverrideSchema }),
    wrap(async (req, res) => {
      if (!req.admin) throw unauthorized();
      return ok(res, await screening.override(idOf(req), (req.body as { reason: string }).reason, { id: req.admin.id, ip: req.ip ?? null }));
    }),
  );
  r.get(
    '/:id/ats',
    authorize('SUPER_ADMIN', 'HOD'),
    validate({ params: IdParamsSchema }),
    ownDepartment('candidate', param('id')),
    wrap(async (req, res) => {
      if (!req.admin) throw unauthorized();
      return ok(res, await service.report((req.params as { id: string }).id, { id: req.admin.id, ip: req.ip ?? null }));
    }),
  );
  return r;
}

/** Mounted under /admin/roles behind authenticateAdmin. */
export function createJdFileRouter(service: AtsService): Router {
  const r = Router();
  r.post('/jd-file', authorize('SUPER_ADMIN', 'HOD'), adminUploadLimiter, wrap(async (req, res) => ok(res, await service.jdFromFile(req))));
  return r;
}
