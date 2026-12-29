// modules/ats/ats.routes.ts
// GET  /api/admin/candidates/:id/ats  ATS report (Super Admin, or the HOD of the candidate's department)
// GET/PUT /api/admin/ats-setting      ATS screening on / off (read: whoever edits job profiles; change: Super Admin)
// POST /api/admin/roles/jd-file       JD file (PDF/DOCX, multipart "file") -> text for the job profile form

import { requireFeature } from '../featureControl/featureControl.js';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { ok } from '../../shared/http.js';
import { unauthorized } from '../../shared/errors.js';
import { ownDepartment, param } from '../../shared/middleware/departmentScope.js';
import { adminUploadLimiter } from '../../shared/middleware/rateLimit.js';
import { authorize } from '../../shared/middleware/authorize.js';
import { validate } from '../../shared/middleware/validate.js';
import { IdParamsSchema } from '../candidates/candidates.schemas.js';
import { z } from 'zod';
import { AtsSettingSchema, type AtsSettingInput } from '@exam/shared';
import { atsSetting, setAtsEnabled } from './ats.screening.js';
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
  const scoped = [validate({ params: IdParamsSchema }), ownDepartment('candidate', param('id'))];
  const idOf = (req: Request) => (req.params as { id: string }).id;
  // The stored screening result (no resume is read, nothing audited).
  r.get('/:id/ats-gate', requireFeature('CANDIDATES', 'DECISIONS'), ...scoped, wrap(async (req, res) => ok(res, await screening.gateFor(idOf(req)))));
  // HR lets a rejected (or unscreenable) new candidate see and take the exam.
  r.post(
    '/:id/ats-override',
    requireFeature('DECISIONS'),
    ...scoped,
    validate({ body: OverrideSchema }),
    wrap(async (req, res) => {
      if (!req.admin) throw unauthorized();
      return ok(res, await screening.override(idOf(req), (req.body as { reason: string }).reason, { id: req.admin.id, ip: req.ip ?? null }));
    }),
  );
  r.get(
    '/:id/ats',
    requireFeature('CANDIDATES'),
    validate({ params: IdParamsSchema }),
    ownDepartment('candidate', param('id')),
    wrap(async (req, res) => {
      if (!req.admin) throw unauthorized();
      return ok(res, await service.report((req.params as { id: string }).id, { id: req.admin.id, ip: req.ip ?? null }));
    }),
  );
  return r;
}

/** Mounted at /admin/ats-setting behind authenticateAdmin. The job profile form reads it: a JD is compulsory only while ATS is on. */
export function createAtsSettingRouter(): Router {
  const r = Router();
  r.get('/', requireFeature('JOB_PROFILES'), wrap(async (_req, res) => ok(res, await atsSetting())));
  r.put(
    '/',
    authorize('SUPER_ADMIN'),
    validate({ body: AtsSettingSchema }),
    wrap(async (req, res) => {
      if (!req.admin) throw unauthorized();
      return ok(res, await setAtsEnabled((req.body as AtsSettingInput).enabled, { id: req.admin.id, ip: req.ip ?? null }));
    }),
  );
  return r;
}

/** Mounted under /admin/roles behind authenticateAdmin. */
export function createJdFileRouter(service: AtsService): Router {
  const r = Router();
  r.post('/jd-file', requireFeature('JOB_PROFILES'), adminUploadLimiter, wrap(async (req, res) => ok(res, await service.jdFromFile(req))));
  return r;
}
