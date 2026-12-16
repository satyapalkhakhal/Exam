// modules/feedback/feedback.routes.ts
// Mounted at /admin/feedback behind authenticateAdmin in router.ts. Super Admins
// see everything; an HOD only their own department's job profiles (the service
// forces that scope, and ownDepartment refuses an out-of-department filter with
// 403). Evaluators get 403 from authorize.

import { Router } from 'express';
import { FeedbackExportQuerySchema, FeedbackQuerySchema } from '@exam/shared';
import { authorize } from '../../shared/middleware/authorize.js';
import { ownDepartment, queryField } from '../../shared/middleware/departmentScope.js';
import { validate } from '../../shared/middleware/validate.js';
import { createFeedbackController } from './feedback.controller.js';
import type { FeedbackService } from './feedback.service.js';

export function createFeedbackRouter(service: FeedbackService): Router {
  const c = createFeedbackController(service);
  const r = Router();
  const scope = [ownDepartment('jobRole', queryField('jobRoleId')), ownDepartment('drive', queryField('driveId'))];
  r.use(authorize('SUPER_ADMIN', 'HOD'));
  r.get('/', validate({ query: FeedbackQuerySchema }), ...scope, c.list);
  r.get('/export.csv', validate({ query: FeedbackExportQuerySchema }), ...scope, c.exportCsv);
  return r;
}
