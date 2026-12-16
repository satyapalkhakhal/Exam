// shared/middleware/streamUpload.ts
// One multipart file, streamed into a sink (the object store) without being
// buffered: the 100 MB project zip must not cost 100 MB of heap per upload.
//
// The sink receives a stream that ERRORS (with the AppError to report) when:
//   - the leading bytes are not an allowed kind      → 400 INVALID_FILE_TYPE
//   - the file passes maxBytes (whatever Content-Length claimed) → 413
//   - the client goes away mid-upload                 → 400
// so the store's put rejects and keeps nothing (S3 aborts the multipart upload).
// The extension is checked before the sink is called at all.

import path from 'node:path';
import { Transform, type Readable } from 'node:stream';
import type { Request } from 'express';
import busboy from 'busboy';
import { AppError, badRequest } from '../errors.js';
import { sniff, type SniffedKind } from '../utils/fileSniff.js';

export interface ReceiveOptions {
  field: 'file';
  maxBytes: number;
  /** Lower-case, with the dot: ['.pdf', '.docx']. */
  allowedExts: readonly string[];
  allowedKinds: readonly SniffedKind[];
  /** Narrower kinds for one extension (a .pdf must really be a PDF); falls back to allowedKinds. */
  kindsByExt?: Readonly<Record<string, readonly SniffedKind[]>>;
}

export interface ReceivedFile {
  originalName: string;
  /** Lower-case, without the dot. */
  ext: string;
  stream: Readable;
}

const SNIFF_BYTES = 8;
const invalidType = (exts: readonly string[]) => new AppError(400, 'INVALID_FILE_TYPE', `Only ${exts.join(', ')} files are accepted.`);
const tooLarge = (max: number) => new AppError(413, 'PAYLOAD_TOO_LARGE', `The file is larger than ${Math.round(max / (1024 * 1024))} MB.`);

/** Holds back the first bytes until they can be sniffed, then passes everything through. */
function sniffingStream(kinds: readonly SniffedKind[], onBad: () => AppError): Transform {
  let head: Buffer | null = Buffer.alloc(0);
  const check = (t: Transform): boolean => {
    const kind = sniff(head!);
    if (!kind || !kinds.includes(kind)) {
      t.destroy(onBad());
      return false;
    }
    t.push(head);
    head = null;
    return true;
  };
  return new Transform({
    transform(chunk: Buffer, _enc, cb) {
      if (head === null) return cb(null, chunk);
      head = Buffer.concat([head, chunk]);
      if (head.length < SNIFF_BYTES) return cb();
      if (check(this)) cb();
    },
    flush(cb) {
      if (head !== null && !check(this)) return;
      cb();
    },
  });
}

export function receiveSingleFile<T>(req: Request, opts: ReceiveOptions, sink: (file: ReceivedFile) => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let settled = false;
    let fileSeen = false;
    let extraFile = false;
    let parsed = false;
    let result: { value: T } | null = null;
    let out: Transform | null = null;

    const fail = (err: unknown) => {
      if (settled) return;
      settled = true;
      if (out && !out.destroyed) out.destroy(err as Error);
      req.unpipe();
      req.resume();
      reject(err);
    };
    const maybeDone = () => {
      if (settled || !parsed || (fileSeen && !result)) return;
      if (!fileSeen) return fail(badRequest('Choose a file to upload.'));
      if (extraFile) return fail(badRequest('Upload one file at a time.'));
      settled = true;
      resolve(result!.value);
    };

    let bb: busboy.Busboy;
    try {
      bb = busboy({ headers: req.headers, limits: { files: 1, fileSize: opts.maxBytes, fields: 5, parts: 10 } });
    } catch {
      return fail(badRequest('Send the file as multipart/form-data.'));
    }

    bb.on('file', (name, file, info) => {
      if (fileSeen || name !== opts.field) {
        file.resume();
        if (!fileSeen) return fail(badRequest(`Send the file in the "${opts.field}" field.`));
        extraFile = true;
        return;
      }
      fileSeen = true;
      const ext = path.extname(info.filename ?? '').toLowerCase();
      if (!opts.allowedExts.includes(ext)) {
        file.resume();
        return fail(invalidType(opts.allowedExts));
      }
      const stream = sniffingStream(opts.kindsByExt?.[ext] ?? opts.allowedKinds, () => invalidType(opts.allowedExts));
      out = stream;
      file.on('limit', () => {
        const err = tooLarge(opts.maxBytes);
        stream.destroy(err);
        fail(err);
      });
      file.on('error', (err: Error) => {
        stream.destroy(err);
        fail(badRequest('The upload did not complete. Try again.'));
      });
      file.pipe(stream);
      sink({ originalName: info.filename ?? '', ext: ext.slice(1), stream }).then(
        (value) => {
          result = { value };
          maybeDone();
        },
        (err: unknown) => fail(err),
      );
    });
    bb.on('filesLimit', () => {
      extraFile = true;
    });
    bb.on('error', () => fail(badRequest('The upload did not complete. Try again.')));
    bb.on('close', () => {
      parsed = true;
      maybeDone();
    });
    // A client that goes away never lets busboy finish: fail the sink's stream so the store gives up.
    // ('close' also fires after a complete body; only an unfinished one is an abort.)
    req.on('close', () => {
      if (!parsed && !req.readableEnded) fail(badRequest('The upload did not complete. Try again.'));
    });
    req.on('error', () => fail(badRequest('The upload did not complete. Try again.')));
    req.pipe(bb);
  });
}
