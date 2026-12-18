// modules/jobRoles/jobRoles.routes.ts
// /api/admin/roles (rounds and drives: modules/drives). Mounted in router.ts behind authenticateAdmin only: reads
// are open to any admin (an HOD gets their department's), writes are Super Admin or HOD (own department).

import { requireFeature } from '../featureControl/featureControl.js';
import { Router } from 'express';
import { validate } from '../../shared/middleware/validate.js';
import { ownDepartment, param } from '../../shared/middleware/departmentScope.js';
import { createJobRolesController } from './jobRoles.controller.js';
import type { JobRolesService } from './jobRoles.service.js';
import {
  JobRoleCreateSchema,
  JobRoleIdParamsSchema,
  JobRoleUpdateSchema,
} from './jobRoles.schemas.js';

export function createJobRolesRouter(service: JobRolesService): Router {
  const c = createJobRolesController(service);
  const setup = requireFeature('JOB_PROFILES');
  const r = Router();
  r.get('/', c.list);
  r.post('/', setup, validate({ body: JobRoleCreateSchema }), c.create);
  r.patch('/:id', setup, validate({ params: JobRoleIdParamsSchema, body: JobRoleUpdateSchema }), ownDepartment('jobRole', param('id')), c.update);
  return r;
}
