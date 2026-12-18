// modules/drives/drives.routes.ts
// Mounted at /admin in router.ts behind authenticateAdmin; every route is
// Super Admin only, applied per route (a router-level guard would also catch
// the other /admin routers' requests passing through) (colleges and drives are hidden from Evaluators: blind marking).
//   /admin/colleges            GET (also HOD, read-only), POST; /admin/colleges/:id PATCH
//   /admin/roles/:id/rounds    POST (next round number)      also HOD, own department
//   /admin/rounds/:id          PUT (duration, name, weights) also HOD, own department
//   /admin/rounds/:id/drives   POST                          also an HOD a Super Admin allowed (canAddDrives): own department, off-campus only
//   /admin/drives              GET (filters); /admin/drives/:id PATCH
//   /admin/drives/:id/promote  POST (move shortlisted to round n+1, same college + batch)

import { requireFeature } from '../featureControl/featureControl.js';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import {
  CollegeCreateSchema,
  CollegeUpdateSchema,
  DriveCreateSchema,
  DriveListQuerySchema,
  DriveUpdateSchema,
  RoundCreateSchema,
  RoundSettingsSchema,
} from '@exam/shared';
import { validate } from '../../shared/middleware/validate.js';
import { ownDepartment, param } from '../../shared/middleware/departmentScope.js';
import { forbidden } from '../../shared/errors.js';
import { createDrivesController } from './drives.controller.js';
import type { DrivesService } from './drives.service.js';

const IdParams = z.object({ id: z.string().uuid() });

/**
 * An HOD adds a drive only when a Super Admin allowed it (admin_users.can_add_drives),
 * and then only an off-campus one (LinkedIn, internal references); college drives stay with HR.
 */
function hodDriveAccess(req: Request, _res: Response, next: NextFunction): void {
  if (req.admin?.role === 'HOD') {
    if (!req.admin.canAddDrives) {
      next(forbidden('You do not have access to add drives. Ask a Super Admin to allow it.'));
      return;
    }
    if ((req.body as { collegeId?: unknown }).collegeId !== null) {
      next(forbidden('Department heads can add off-campus drives only. HR adds college drives.'));
      return;
    }
  }
  next();
}

export function createDrivesRouter(service: DrivesService): Router {
  const c = createDrivesController(service);
  const r = Router();
  const sa = requireFeature('DRIVES');
  const colleges = requireFeature('COLLEGES');
  // Read-only for HODs too: the Candidates page filters by college.
  // The college list feeds pickers on these screens; evaluators (blind marking) have none of them by default.
  r.get('/colleges', requireFeature('COLLEGES', 'DRIVES', 'JOB_PROFILES', 'CANDIDATES', 'CANDIDATE_IMPORT', 'LEADERBOARD'), c.listColleges);
  r.post('/colleges', colleges, validate({ body: CollegeCreateSchema }), c.createCollege);
  r.patch('/colleges/:id', colleges, validate({ params: IdParams, body: CollegeUpdateSchema }), c.updateCollege);
  const setup = requireFeature('JOB_PROFILES');
  r.post('/roles/:id/rounds', setup, validate({ params: IdParams, body: RoundCreateSchema }), ownDepartment('jobRole', param('id')), c.addRound);
  r.put('/rounds/:id', setup, validate({ params: IdParams, body: RoundSettingsSchema }), ownDepartment('round', param('id')), c.updateRound);
  r.post('/rounds/:id/drives', requireFeature('JOB_PROFILES', 'DRIVES'), validate({ params: IdParams, body: DriveCreateSchema }), hodDriveAccess, ownDepartment('round', param('id')), c.createDrive);
  r.get('/drives', sa, validate({ query: DriveListQuerySchema }), c.listDrives);
  r.patch('/drives/:id', sa, validate({ params: IdParams, body: DriveUpdateSchema }), c.updateDrive);
  r.post('/drives/:id/promote', sa, validate({ params: IdParams }), c.promote);
  return r;
}
