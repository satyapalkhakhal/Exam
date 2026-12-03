// modules/resumes/resumes.controller.ts
// Candidate upload (the account comes from the token, never the URL) and the
// Super Admin download, streamed as an attachment with a sanitised name.
// ?inline=1 previews a PDF in the browser tab instead; any other type still
// downloads, so a Word file is never rendered by the browser.

import { pipeline } from 'node:stream/promises';
import type { NextFunction, Request, Response } from 'express';
import { ok } from '../../shared/http.js';
import { unauthorized } from '../../shared/errors.js';
import { safeDispositionName } from '../../shared/utils/fileSniff.js';
import type { ResumesService } from './resumes.service.js';

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};

/** Inline only for a stored PDF that the admin asked to preview. */
export const previewInline = (req: Request, mimeType: string): boolean => req.query.inline === '1' && mimeType === 'application/pdf';

/** Streams a stored file as a download (or inline preview). Headers are set only once the object was found. */
export async function sendAttachment(
  res: Response,
  file: { stream: NodeJS.ReadableStream; fileName: string; mimeType: string },
  opts: { inline?: boolean } = {},
): Promise<void> {
  res.status(200);
  res.attachment(safeDispositionName(file.fileName));
  if (opts.inline) res.setHeader('Content-Disposition', String(res.getHeader('Content-Disposition')).replace(/^attachment/, 'inline'));
  res.setHeader('Content-Type', file.mimeType);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  await pipeline(file.stream, res);
}

export function createResumesController(service: ResumesService) {
  return {
    upload: wrap(async (req, res) => {
      if (!req.candidate) throw unauthorized();
      ok(res, await service.upload(req.candidate.id, req));
    }),
    download: wrap(async (req, res) => {
      if (!req.admin) throw unauthorized();
      const file = await service.openForAdmin((req.params as { id: string }).id, { id: req.admin.id, ip: req.ip ?? null });
      await sendAttachment(res, file, { inline: previewInline(req, file.mimeType) });
    }),
  };
}
