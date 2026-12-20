// modules/proctoring/proctoring.routes.ts
// /api/admin/proctoring (docs/camera-proctoring.md), behind authenticateAdmin and
// the "Camera proctoring" feature: the paused exams (an HOD sees their own
// department's), and resume / end of one paused exam (an HOD: own department only,
// refused and audited otherwise by ownDepartment).

import { Router, type NextFunction, type Request, type Response } from 'express';
import { z } from 'zod';
import { ProctorDecisionSchema } from '@exam/shared';
import { ok } from '../../shared/http.js';
import { notFound, unauthorized } from '../../shared/errors.js';
import { hodDepartment, ownDepartment, param } from '../../shared/middleware/departmentScope.js';
import { validate } from '../../shared/middleware/validate.js';
import type { ProctorActor } from '../exam/exam.service.js';
import type { ProctoringService } from './index.js';

const AttemptParams = z.object({ attemptId: z.string().uuid() });

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};
const actor = (req: Request): ProctorActor => {
  if (!req.admin) throw unauthorized();
  return { id: req.admin.id, ip: req.ip ?? null };
};
const attemptId = (req: Request) => String(req.params.attemptId);
const note = (req: Request): string | undefined => (req.body as { note?: string }).note || undefined;

export function createProctoringRouter(service: ProctoringService): Router {
  const r = Router();
  const own = ownDepartment('attempt', param('attemptId'));
  r.get('/paused', wrap(async (req, res) => ok(res, await service.listPaused(hodDepartment(req)))));
  r.get(
    '/paused/:attemptId',
    validate({ params: AttemptParams }),
    own,
    wrap(async (req, res) => {
      const p = await service.pausedAttempt(attemptId(req));
      if (!p) throw notFound('This exam is not paused.');
      const { departmentId: _d, ...dto } = p;
      void _d;
      return ok(res, dto);
    }),
  );
  r.post(
    '/attempts/:attemptId/resume',
    validate({ params: AttemptParams, body: ProctorDecisionSchema }),
    own,
    wrap(async (req, res) => ok(res, await service.resume(attemptId(req), actor(req), note(req)))),
  );
  r.post(
    '/attempts/:attemptId/end',
    validate({ params: AttemptParams, body: ProctorDecisionSchema }),
    own,
    wrap(async (req, res) => ok(res, await service.end(attemptId(req), actor(req), note(req)))),
  );
  return r;
}
