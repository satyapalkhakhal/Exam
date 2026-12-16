// modules/feedback/feedback.controller.ts
// Thin HTTP layer. The CSV loads all its rows first and only then starts the
// stream, so a failure still gets the normal JSON error envelope.

import type { FeedbackExportQuery, FeedbackQuery } from '@exam/shared';
import type { NextFunction, Request, Response } from 'express';
import { unauthorized } from '../../shared/errors.js';
import { ok } from '../../shared/http.js';
import { writeCsv } from '../results/index.js';
import type { FeedbackService, Viewer } from './feedback.service.js';

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};

const viewerOf = (req: Request): Viewer => {
  if (!req.admin) throw unauthorized();
  return { role: req.admin.role, departmentId: req.admin.departmentId };
};

/** `exam-feedback-<YYYY-MM-DD>.csv`, the date in India time. */
const fileName = (at: Date) => `exam-feedback-${new Date(at.getTime() + 330 * 60_000).toISOString().slice(0, 10)}.csv`;

export function createFeedbackController(service: FeedbackService) {
  return {
    list: wrap(async (req, res) => ok(res, await service.list(viewerOf(req), req.query as unknown as FeedbackQuery))),
    exportCsv: wrap(async (req, res) => {
      const sheet = await service.exportSheet(viewerOf(req), req.query as FeedbackExportQuery);
      res.status(200);
      res.setHeader('Content-Type', 'text/csv; charset=utf-8');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName(new Date())}"`);
      res.setHeader('Cache-Control', 'no-store');
      await writeCsv(res, [sheet]);
    }),
  };
}
