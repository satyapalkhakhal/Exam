// modules/analytics/analytics.routes.ts
// Mounted at /admin behind authenticateAdmin. An HOD is limited to rounds of their own
// department; the CSV also needs the "Result exports" feature, like the other downloads.

import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { AnalyticsQuerySchema, CandidateReportQuerySchema, TopCandidatesQuerySchema, type AnalyticsQuery, type CandidateReportQuery, type TopCandidatesQuery } from '@exam/shared';
import { ok } from '../../shared/http.js';
import { ownDepartment, param, queryField } from '../../shared/middleware/departmentScope.js';
import { validate } from '../../shared/middleware/validate.js';
import { requireFeature } from '../featureControl/featureControl.js';
import { exportFileName, writeCsv, writeWorkbook, type SheetSpec } from '../results/index.js';
import type { AnalyticsService } from './analytics.service.js';
import type { CandidateReportService } from './candidateReport.service.js';

const IdParamsSchema = z.object({ id: z.string().uuid() });
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/** Everything is loaded before the first byte, so a failure still gets the JSON error envelope. */
export async function download(res: Response, kind: 'top' | 'candidate-report' | 'security', format: 'xlsx' | 'csv', data: { label: string; sheets: SheetSpec[] }) {
  res.setHeader('Content-Type', format === 'csv' ? 'text/csv; charset=utf-8' : XLSX);
  res.setHeader('Content-Disposition', `attachment; filename="${exportFileName(kind, data.label, new Date(), format)}"`);
  res.setHeader('Cache-Control', 'no-store');
  await (format === 'csv' ? writeCsv : writeWorkbook)(res, data.sheets);
}

const wrap = (fn: (req: Request, res: Response) => Promise<unknown>) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};

export function createAnalyticsRouter(service: AnalyticsService, reports: CandidateReportService): Router {
  const r = Router();
  const feature = requireFeature('ANALYTICS');
  const ownRound = ownDepartment('round', queryField('roundId'));
  r.get('/analytics', feature, validate({ query: AnalyticsQuerySchema }), ownRound, wrap(async (req, res) => ok(res, await service.overview(req.query as unknown as AnalyticsQuery))));
  const topQuery = validate({ query: TopCandidatesQuerySchema });
  r.get('/analytics/top', feature, topQuery, ownRound, wrap(async (req, res) => ok(res, await service.top(req.query as unknown as TopCandidatesQuery))));
  const exports = requireFeature('EXPORTS');
  r.get('/analytics/top.csv', feature, exports, topQuery, ownRound, wrap(async (req, res) => download(res, 'top', 'csv', await service.topSheet(req.query as unknown as TopCandidatesQuery))));

  r.get('/analytics/report', feature, validate({ query: CandidateReportQuerySchema }), ownRound, wrap(async (req, res) => ok(res, await reports.list(req.query as unknown as CandidateReportQuery))));
  const reportQuery = validate({ query: AnalyticsQuerySchema });
  r.get('/analytics/report.xlsx', feature, exports, reportQuery, ownRound, wrap(async (req, res) => download(res, 'candidate-report', 'xlsx', await reports.roundSheets(req.query as unknown as AnalyticsQuery, true))));
  r.get('/analytics/report.csv', feature, exports, reportQuery, ownRound, wrap(async (req, res) => download(res, 'candidate-report', 'csv', await reports.roundSheets(req.query as unknown as AnalyticsQuery, false))));
  const idParam = validate({ params: IdParamsSchema });
  const ownCandidate = ownDepartment('candidate', param('id'));
  r.get('/analytics/candidates/:id/report', feature, idParam, ownCandidate, wrap(async (req, res) => ok(res, await reports.one((req.params as { id: string }).id))));
  r.get('/analytics/candidates/:id/report.xlsx', feature, exports, idParam, ownCandidate, wrap(async (req, res) => download(res, 'candidate-report', 'xlsx', await reports.oneSheets((req.params as { id: string }).id))));
  return r;
}
