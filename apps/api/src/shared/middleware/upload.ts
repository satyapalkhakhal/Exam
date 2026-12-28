// shared/middleware/upload.ts
// Spreadsheet upload (questions, candidates) and email attachments: multer in
// memory, 5 MB cap, extension AND MIME allow-list. The buffer never touches
// disk; readSheet parses it with row/column caps. Multer failures become the
// standard error envelope.

import path from 'node:path';
import type { NextFunction, Request, RequestHandler, Response } from 'express';
import multer from 'multer';
import { EMAIL_ATTACHMENT_MAX_BYTES, EMAIL_ATTACHMENT_TYPES, PROCTOR_SNAPSHOT_MAX_BYTES } from '@exam/shared';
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

// Question import also takes a question paper written in Word or PDF. Browsers
// label these inconsistently, so the service checks the leading bytes too.
const DOCUMENTS: Record<string, readonly string[]> = {
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'application/octet-stream', 'application/zip'],
  '.pdf': ['application/pdf', 'application/octet-stream', 'application/x-pdf'],
};
const questionUploader = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 10 },
  fileFilter(_req, file, cb) {
    const ext = path.extname(file.originalname).toLowerCase();
    const mimes = ALLOWED[ext] ?? DOCUMENTS[ext];
    if (!mimes || !mimes.includes(file.mimetype.toLowerCase())) {
      cb(badRequest('Only .csv, .xlsx, .docx and .pdf files are supported'));
      return;
    }
    cb(null, true);
  },
});

export function uploadSpreadsheet(field = 'file', opts: { documents?: boolean } = {}): RequestHandler {
  const single = (opts.documents ? questionUploader : uploader).single(field);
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

// ---- camera snapshots (docs/camera-proctoring.md) ---------------------------------
// About 40 KB each, so memory is fine. The leading bytes decide, not the MIME type.

const snapshotUploader = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: PROCTOR_SNAPSHOT_MAX_BYTES, files: 1, fields: 5, fieldSize: 1024 },
}).single('file');

const isJpeg = (b: Buffer) => b.length > 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;

export const uploadSnapshot: RequestHandler = (req, res, next) => {
  snapshotUploader(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError) {
      return next(err.code === 'LIMIT_FILE_SIZE' ? new AppError(413, 'PAYLOAD_TOO_LARGE', 'The picture is too large') : badRequest('Invalid upload'));
    }
    if (err) return next(err);
    if (!req.file || !isJpeg(req.file.buffer)) return next(new AppError(400, 'INVALID_FILE_TYPE', 'Send one JPEG picture.'));
    next();
  });
};
