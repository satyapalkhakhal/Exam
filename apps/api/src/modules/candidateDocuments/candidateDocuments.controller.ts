// modules/candidateDocuments/candidateDocuments.controller.ts
// Thin HTTP layer; the account id is always req.candidate.id.

import type { NextFunction, Request, Response } from 'express';
import type { CandidateDocumentKind } from '@exam/shared';
import { unauthorized } from '../../shared/errors.js';
import { ok } from '../../shared/http.js';
import { clientInfo } from '../../shared/utils/clientInfo.js';
import { canPreview, type CandidateDocumentsService } from './candidateDocuments.service.js';

type Handler = (req: Request, res: Response) => Promise<unknown>;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  fn(req, res).catch(next);
};

const accountId = (req: Request): string => {
  if (!req.candidate) throw unauthorized();
  return req.candidate.id;
};

/** RFC 6266 header with an ASCII fallback and the UTF-8 name; inline only for previewable types. */
const disposition = (type: 'inline' | 'attachment', name: string): string =>
  `${type}; filename="${name.replace(/[^\x20-\x7e]|["\\]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(name)}`;

type FileOut = Awaited<ReturnType<CandidateDocumentsService['download']>>;

/** Streams a stored file. `?inline=1` previews a PDF in the browser tab instead of downloading it. */
export async function sendDocument(req: Request, res: Response, f: FileOut): Promise<void> {
  const inline = req.query.inline === '1' && canPreview(f.mimeType);
  res.setHeader('Content-Type', f.mimeType);
  res.setHeader('Content-Length', String(f.size));
  res.setHeader('Content-Disposition', disposition(inline ? 'inline' : 'attachment', f.fileName));
  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  await new Promise<void>((resolve, reject) => {
    f.stream.on('error', (err) => {
      // Mid-stream failure: the status is already sent, so cut the response.
      if (res.headersSent) {
        res.destroy(err);
        resolve();
      } else reject(err);
    });
    res.on('finish', resolve);
    res.on('close', resolve);
    f.stream.pipe(res);
  });
}

export function createCandidateDocumentsController(service: CandidateDocumentsService) {
  const upload = (kind: CandidateDocumentKind) =>
    wrap(async (req, res) => ok(res, await service.upload(accountId(req), kind, req.file, clientInfo(req).ip), 201));
  const download = (kind: CandidateDocumentKind) =>
    wrap(async (req, res) => sendDocument(req, res, await service.download(accountId(req), kind)));
  return {
    list: wrap(async (req, res) => ok(res, await service.list(accountId(req)))),
    uploadResume: upload('RESUME'),
    uploadProject: upload('PROJECT'),
    downloadResume: download('RESUME'),
    downloadProject: download('PROJECT'),
  };
}

/** Super Admin: a candidate's resume / project by application id (/admin/candidates/:id/documents/:kind). */
export function createAdminCandidateDocumentsController(service: CandidateDocumentsService) {
  return {
    download: wrap(async (req, res) => {
      if (!req.admin) throw unauthorized();
      const kind: CandidateDocumentKind = req.params.kind === 'project' ? 'PROJECT' : 'RESUME';
      const f = await service.downloadForCandidate(String(req.params.id), kind, req.admin.id, clientInfo(req).ip);
      await sendDocument(req, res, f);
    }),
  };
}
