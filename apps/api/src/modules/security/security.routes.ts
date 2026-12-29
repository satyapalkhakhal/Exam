// modules/security/security.routes.ts
// Mounted at /admin behind authenticateAdmin. An HOD is limited to rounds of their own
// department; the Excel file also needs the "Result exports" feature, like the other downloads.

import { Router, type NextFunction, type Request, type Response } from 'express';
import { AnalyticsQuerySchema, type AnalyticsQuery } from '@exam/shared';
import { ok } from '../../shared/http.js';
import { ownDepartment, queryField } from '../../shared/middleware/departmentScope.js';
import { validate } from '../../shared/middleware/validate.js';
import { download } from '../analytics/index.js';
import { requireFeature } from '../featureControl/featureControl.js';
import type { SecurityService } from './security.service.js';

const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};

export function createSecurityRouter(service: SecurityService): Router {
  const r = Router();
  const feature = requireFeature('SECURITY_REPORTS');
  const query = validate({ query: AnalyticsQuerySchema });
  const ownRound = ownDepartment('round', queryField('roundId'));
  r.get('/security', feature, query, ownRound, wrap(async (req, res) => ok(res, await service.report(req.query as unknown as AnalyticsQuery))));
  r.get('/security.xlsx', feature, requireFeature('EXPORTS'), query, ownRound, wrap(async (req, res) => download(res, 'security', 'xlsx', await service.sheets(req.query as unknown as AnalyticsQuery))));
  return r;
}
