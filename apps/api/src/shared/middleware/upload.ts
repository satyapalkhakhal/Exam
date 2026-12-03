// shared/middleware/upload.ts
// Spreadsheet upload (questions, candidates) and email attachments: multer in
// memory, 5 MB cap, extension AND MIME allow-list. The buffer never touches
// disk; readSheet parses it with row/column caps. Multer failures become the
// standard error envelope.

import path from 'node:path';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { CANDIDATE_DOCUMENT_MAX_BYTES, CANDIDATE_DOCUMENT_TYPES, EMAIL_ATTACHMENT_MAX_BYTES, EMAIL_ATTACHMENT_TYPES, type CandidateDocumentKind } from '@exam/shared';
import { AppError, badRequest } from '../errors.js';

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

const ALLOWED: Record<string, readonly string[]> = {
  '.csv': ['text/csv', 'application/csv', 'text/plain', 'application/vnd.ms-excel'],
  '.xlsx': ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
};

const uploader = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 10 },
  fileFilter(_req, file, cb) {
    const mimes = ALLOWED[path.extname(file.originalname).toLowerCase()];
    if (!mimes || !mimes.includes(file.mimetype.toLowerCase())) {
      cb(badRequest('Only .csv and .xlsx files are supported'));
      return;
    }
    cb(null, true);
  },
});

export function uploadSpreadsheet(field = 'file'): RequestHandler {
  const single = uploader.single(field);
  return (req: Request, res: Response, next: NextFunction) => {
    single(req, res, (err: unknown) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') return next(new AppError(413, 'PAYLOAD_TOO_LARGE', 'The file is larger than 5 MB'));
        return next(badRequest('Invalid upload'));
      }
      return next(err);
    });
  };
}

// ---- email attachments (Round 2 assignment) -------------------------------------
// Same in-memory multer, keyed on the extension only: browsers report Office/zip
// MIME types inconsistently, so the service checks the file's leading bytes instead.

const ATTACHMENT_EXTS = Object.keys(EMAIL_ATTACHMENT_TYPES);
const attachmentUploader = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: EMAIL_ATTACHMENT_MAX_BYTES, files: 1, fields: 5 },
  fileFilter(_req, file, cb) {
    if (!ATTACHMENT_EXTS.includes(path.extname(file.originalname).toLowerCase())) {
      cb(badRequest(`Only ${ATTACHMENT_EXTS.join(', ')} files can be attached`));
      return;
    }
    cb(null, true);
  },
});

export function uploadEmailAttachment(field = 'file'): RequestHandler {
  const single = attachmentUploader.single(field);
  return (req: Request, res: Response, next: NextFunction) => {
    single(req, res, (err: unknown) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') return next(new AppError(413, 'PAYLOAD_TOO_LARGE', 'The file is larger than 5 MB'));
        return next(badRequest('Invalid upload'));
      }
      return next(err);
    });
  };
}

// ---- student documents (resume / project) ---------------------------------------
// Same in-memory multer with a per-kind size cap and extension list; the service
// checks the leading bytes against the extension.

const documentUploaders = new Map<CandidateDocumentKind, multer.Multer>();
function documentUploader(kind: CandidateDocumentKind): multer.Multer {
  let u = documentUploaders.get(kind);
  if (!u) {
    const exts = Object.keys(CANDIDATE_DOCUMENT_TYPES[kind]);
    u = multer({
      storage: multer.memoryStorage(),
      limits: { fileSize: CANDIDATE_DOCUMENT_MAX_BYTES[kind], files: 1, fields: 5 },
      fileFilter(_req, file, cb) {
        if (!exts.includes(path.extname(file.originalname).toLowerCase())) {
          cb(badRequest(`Only ${exts.join(', ')} files can be uploaded`));
          return;
        }
        cb(null, true);
      },
    });
    documentUploaders.set(kind, u);
  }
  return u;
}

export function uploadCandidateDocument(kind: CandidateDocumentKind, field = 'file'): RequestHandler {
  const single = documentUploader(kind).single(field);
  const mb = Math.round(CANDIDATE_DOCUMENT_MAX_BYTES[kind] / (1024 * 1024));
  return (req: Request, res: Response, next: NextFunction) => {
    single(req, res, (err: unknown) => {
      if (!err) return next();
      if (err instanceof multer.MulterError) {
        if (err.code === 'LIMIT_FILE_SIZE') return next(new AppError(413, 'PAYLOAD_TOO_LARGE', `The file is larger than ${mb} MB`));
        return next(badRequest('Invalid upload'));
      }
      return next(err);
    });
  };
}
