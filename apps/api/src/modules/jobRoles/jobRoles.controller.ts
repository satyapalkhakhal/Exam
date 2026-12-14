// modules/jobRoles/jobRoles.controller.ts
// Thin HTTP layer; the acting Super Admin comes from req.admin.

import type { NextFunction, Request, Response } from 'express';
import { ok } from '../../shared/http.js';
import { unauthorized } from '../../shared/errors.js';
import type { JobRolesService, Viewer } from './jobRoles.service.js';

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};

const viewer = (req: Request): Viewer => {
  if (!req.admin) throw unauthorized();
  return { id: req.admin.id, role: req.admin.role, departmentId: req.admin.departmentId, ip: req.ip ?? null };
};
const idOf = (req: Request): string => (req.params as { id: string }).id;

export function createJobRolesController(service: JobRolesService) {
  return {
    list: wrap(async (req, res) => {
      const v = viewer(req);
      return ok(res, await service.list(v.role, v.departmentId));
    }),
    create: wrap(async (req, res) => ok(res, await service.create(req.body, viewer(req)), 201)),
    update: wrap(async (req, res) => ok(res, await service.update(idOf(req), req.body, viewer(req)))),
  };
}
