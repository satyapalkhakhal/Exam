// modules/departments/departments.routes.ts
// /api/admin/departments, mounted behind authenticateAdmin in router.ts. Any
// admin can list (an HOD gets their own department only); writes are Super Admin.

import { requireFeature } from '../featureControl/featureControl.js';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { DepartmentCreateSchema, DepartmentUpdateSchema } from '@exam/shared';
import { ok } from '../../shared/http.js';
import { unauthorized } from '../../shared/errors.js';
import { hodDepartment } from '../../shared/middleware/departmentScope.js';
import { validate } from '../../shared/middleware/validate.js';
import type { Actor, DepartmentsService } from './departments.service.js';

const IdParams = z.object({ id: z.string().uuid() });

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};
const actor = (req: Request): Actor => {
  if (!req.admin) throw unauthorized();
  return { id: req.admin.id, ip: req.ip ?? null };
};

export function createDepartmentsRouter(service: DepartmentsService): Router {
  const r = Router();
  const sa = requireFeature('DEPARTMENTS');
  r.get('/', wrap(async (req, res) => ok(res, await service.list(hodDepartment(req)))));
  r.post('/', sa, validate({ body: DepartmentCreateSchema }), wrap(async (req, res) => ok(res, await service.create(req.body, actor(req)), 201)));
  r.patch(
    '/:id',
    sa,
    validate({ params: IdParams, body: DepartmentUpdateSchema }),
    wrap(async (req, res) => ok(res, await service.update((req.params as { id: string }).id, req.body, actor(req)))),
  );
  return r;
}
