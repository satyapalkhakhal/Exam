// modules/ats/ats.service.ts
// ATS report for one application: the account's resume (text extracted once,
// cached on the account until the next upload) scored against the JD of the
// application's job profile. Also turns an uploaded JD file (PDF/DOCX) into
// text, verbatim, for the job profile form. Reading a report is audited like a
// resume download: it shows the resume's contents.

import type { Readable } from 'node:stream';
import type { Request } from 'express';
import type { AtsReportDto } from '@exam/shared';
import { JOB_DESCRIPTION_MAX } from '@exam/shared';
import type { ObjectStore } from '../../infrastructure/storage/objectStore.js';
import { receiveSingleFile } from '../../shared/middleware/streamUpload.js';
import { AppError, badRequest, notFound } from '../../shared/errors.js';
import type { AuditRecord } from '../audit/index.js';
import { extractResumeText } from './ats.extract.js';
import { parseResume } from './ats.parser.js';
import { scoreResume } from './ats.scorer.js';

export const JD_MAX_BYTES = 5 * 1024 * 1024;

export interface AtsSource {
  jobRole: { id: string; name: string; description: string; atsPassScore: number };
  accountId: string;
  resume: { key: string; fileName: string; mimeType: string; text: string | null } | null;
}

export interface AtsRepository {
  /** null = no such candidate. */
  sourceFor(candidateId: string): Promise<AtsSource | null>;
  /** Caches extracted text only if the account still holds `key` (a newer upload wins). */
  cacheResumeText(accountId: string, key: string, text: string): Promise<void>;
}

export interface AtsDeps {
  store: () => ObjectStore;
  repo: AtsRepository;
  audit: (entry: AuditRecord) => Promise<void>;
  now: () => Date;
}

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
};

async function readAll(stream: Readable | NodeJS.ReadableStream, max: number): Promise<Uint8Array> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of stream as AsyncIterable<Buffer | string>) {
    const b = typeof chunk === 'string' ? Buffer.from(chunk) : chunk;
    size += b.length;
    if (size > max) throw new AppError(413, 'PAYLOAD_TOO_LARGE', 'The file is too large.');
    chunks.push(b);
  }
  return new Uint8Array(Buffer.concat(chunks));
}

export function createAtsService(deps: AtsDeps) {
  async function report(candidateId: string, actor: { id: string; ip: string | null }): Promise<AtsReportDto> {
    const src = await deps.repo.sourceFor(candidateId);
    if (!src) throw notFound('Candidate not found');
    const base = {
      jobRole: { id: src.jobRole.id, name: src.jobRole.name },
      passScore: src.jobRole.atsPassScore,
      verdict: null,
      resumeFileName: src.resume?.fileName ?? null,
      score: null,
      breakdown: null,
      keywords: [],
      parsed: null,
      generatedAt: deps.now().toISOString(),
    } satisfies Omit<AtsReportDto, 'status'>;
    if (!src.resume) return { status: 'NO_RESUME', ...base };

    let text = src.resume.text;
    if (text === null) {
      const r = src.resume;
      if (r.mimeType !== MIME.pdf && r.mimeType !== MIME.docx) return { status: 'UNSUPPORTED_FORMAT', ...base };
      const bytes = await readAll(await deps.store().get(r.key), 10 * 1024 * 1024);
      const out = await extractResumeText(bytes, r.mimeType);
      if (out.kind === 'unsupported') return { status: 'UNSUPPORTED_FORMAT', ...base };
      text = out.kind === 'ok' ? out.text : '';
      await deps.repo.cacheResumeText(src.accountId, r.key, text);
    }
    await deps.audit({ adminId: actor.id, action: 'RESUME_ATS_VIEWED', entity: 'candidate', entityId: candidateId, metadata: { fileName: src.resume.fileName }, ip: actor.ip });
    if (!text) return { status: 'NO_TEXT', ...base };

    const parsed = parseResume(text);
    const jd = src.jobRole.description.trim();
    if (!jd) return { status: 'NO_JD', ...base, parsed };

    const s = scoreResume(text, jd, src.jobRole.name);
    const req = s.keywords.filter((k) => k.importance === 'REQUIRED');
    return {
      status: 'OK',
      ...base,
      score: s.score,
      verdict: s.score >= src.jobRole.atsPassScore ? 'SHORTLIST' : 'REJECT',
      breakdown: {
        keywordScore: s.keywordScore,
        titleMatched: s.titleMatched,
        matched: s.keywords.filter((k) => k.matched).length,
        total: s.keywords.length,
        requiredMatched: req.filter((k) => k.matched).length,
        requiredTotal: req.length,
      },
      keywords: s.keywords,
      parsed,
    };
  }

  /** An uploaded JD file -> its text, verbatim (whitespace tidied), for the job profile form. */
  async function jdFromFile(req: Request): Promise<{ text: string; fileName: string }> {
    const { bytes, ext, fileName } = await receiveSingleFile(
      req,
      { field: 'file', maxBytes: JD_MAX_BYTES, allowedExts: ['.pdf', '.docx'], allowedKinds: ['pdf', 'zip'], kindsByExt: { '.pdf': ['pdf'], '.docx': ['zip'] } },
      async (f) => ({ bytes: await readAll(f.stream, JD_MAX_BYTES), ext: f.ext, fileName: f.originalName }),
    );
    const out = await extractResumeText(bytes, MIME[ext]!);
    if (out.kind !== 'ok') throw badRequest('No text could be read from this file (is it a scanned image?). Paste the job description instead.');
    if (out.text.length > JOB_DESCRIPTION_MAX) throw badRequest(`This job description is longer than ${JOB_DESCRIPTION_MAX} characters.`);
    return { text: out.text, fileName };
  }

  return { report, jdFromFile };
}

export type AtsService = ReturnType<typeof createAtsService>;
