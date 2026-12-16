// modules/projects/projects.controller.ts
// The application id was resolved against the signed-in account by
// resolveApplication (404 otherwise); the admin download is Super Admin only.

import type { NextFunction, Request, Response } from 'express';
import { ok } from '../../shared/http.js';
import { unauthorized } from '../../shared/errors.js';
import { previewInline, sendAttachment } from '../resumes/index.js';
import type { ProjectsService } from './projects.service.js';

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};
const appOf = (req: Request): string => {
  if (!req.applicationId) throw unauthorized();
  return req.applicationId;
};

export function createProjectsController(service: ProjectsService) {
  return {
    get: wrap(async (req, res) => ok(res, await service.get(appOf(req)))),
    uploadFile: wrap(async (req, res) => ok(res, await service.uploadFile(appOf(req), req))),
    setGithub: wrap(async (req, res) => ok(res, await service.setGithub(appOf(req), (req.body as { url: string }).url))),
    removeFile: wrap(async (req, res) => ok(res, await service.removePart(appOf(req), 'file'))),
    removeGithub: wrap(async (req, res) => ok(res, await service.removePart(appOf(req), 'github'))),
    download: wrap(async (req, res) => {
      if (!req.admin) throw unauthorized();
      const file = await service.openForAdmin((req.params as { id: string }).id, { id: req.admin.id, ip: req.ip ?? null });
      await sendAttachment(res, file, { inline: previewInline(req, file.mimeType) });
    }),
    /** The document's bytes for the in-app viewer: fetched by the page, never shown inline by the browser. */
    viewDocument: wrap(async (req, res) => {
      if (!req.admin) throw unauthorized();
      await sendAttachment(res, await service.openForAdmin((req.params as { id: string }).id, { id: req.admin.id, ip: req.ip ?? null }, 'view'));
    }),
    listFiles: wrap(async (req, res) => {
      if (!req.admin) throw unauthorized();
      ok(res, await service.listFilesForAdmin((req.params as { id: string }).id, { id: req.admin.id, ip: req.ip ?? null }));
    }),
    readFile: wrap(async (req, res) => {
      if (!req.admin) throw unauthorized();
      ok(res, await service.readFileForAdmin((req.params as { id: string }).id, (req.query as { path: string }).path));
    }),
  };
}
