// modules/results/results.routes.ts
// Mounted at /admin behind authenticateAdmin in router.ts, after every other
// admin router. The dashboard is open to Super Admins and Evaluators (counts
// only); the leaderboard and decisions to Super Admins and HODs (own department:
// an HOD alone qualifies a department's candidates); exports are Super Admin only.

import { Router } from 'express';
import { z } from 'zod';
import { CandidateDecisionBulkSchema, DecisionSchema, ExportQuerySchema, LeaderboardQuerySchema } from '@exam/shared';
import { authorize } from '../../shared/middleware/authorize.js';
import { requireFeature } from '../featureControl/featureControl.js';
import { validate } from '../../shared/middleware/validate.js';
import { ownDepartment, param, queryField } from '../../shared/middleware/departmentScope.js';
import { createResultsController } from './results.controller.js';
import type { ResultsService } from './results.service.js';

const IdParamsSchema = z.object({ id: z.string().uuid() });

export function createResultsRouter(service: ResultsService): Router {
  const c = createResultsController(service);
  const r = Router();
  const superAdmin = authorize('SUPER_ADMIN');
  r.get('/dashboard', authorize('SUPER_ADMIN', 'EVALUATOR'), requireFeature('DASHBOARD'), c.dashboard);
  const qualify = authorize('SUPER_ADMIN', 'HOD');
  r.get('/leaderboard', qualify, requireFeature('LEADERBOARD'), validate({ query: LeaderboardQuerySchema }), ownDepartment('drive', queryField('driveId')), c.leaderboard);
  r.post('/candidates/bulk/result', qualify, validate({ body: CandidateDecisionBulkSchema }), c.decideMany);
  r.post('/candidates/:id/decision', qualify, validate({ params: IdParamsSchema, body: DecisionSchema }), ownDepartment('candidate', param('id')), c.decide);
  r.get('/exports/results.xlsx', superAdmin, validate({ query: ExportQuerySchema }), c.resultsExport);
  r.get('/exports/activity.xlsx', superAdmin, validate({ query: ExportQuerySchema }), c.activityExport);
  r.get('/exports/results.csv', superAdmin, validate({ query: ExportQuerySchema }), c.resultsCsv);
  r.get('/exports/activity.csv', superAdmin, validate({ query: ExportQuerySchema }), c.activityCsv);
  return r;
}
