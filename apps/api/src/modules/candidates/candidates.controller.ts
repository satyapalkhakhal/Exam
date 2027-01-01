// modules/candidates/candidates.controller.ts
// Thin HTTP layer; the acting admin comes from req.admin. The template is a
// header-only CSV so nothing in it can be imported by accident.

import type { NextFunction, Request, Response } from 'express';
import { CANDIDATE_SOURCE_LABELS } from '@exam/shared';
import { ok } from '../../shared/http.js';
import { badRequest, forbidden, unauthorized } from '../../shared/errors.js';
import type { CandidateListScope, CandidatesService } from './candidates.service.js';
import { TEMPLATE_COLUMNS } from './candidateImport.parser.js';
import { exportFileName, writeWorkbook } from '../results/exports.js';

type Handler = (req: Request, res: Response) => Promise<unknown> | unknown;
const wrap = (fn: Handler) => (req: Request, res: Response, next: NextFunction) => {
  Promise.resolve()
    .then(() => fn(req, res))
    .catch(next);
};

const actorId = (req: Request): string => {
  if (!req.admin) throw unauthorized();
  return req.admin.id;
};
/** The list filters, narrowed to the HOD's own department (an HOD sees no other candidates). */
const scopedQuery = (req: Request): CandidateListScope => {
  const query = req.query as unknown as CandidateListScope;
  if (req.admin?.role !== 'HOD') return query;
  if (!req.admin.departmentId) throw forbidden('This account has no department.');
  return { ...query, departmentId: req.admin.departmentId };
};
const idOf = (req: Request): string => (req.params as { id: string }).id;
const ipOf = (req: Request): string | null => req.ip ?? null;

export function createCandidatesController(service: CandidatesService) {
  return {
    list: wrap(async (req, res) => ok(res, await service.list(scopedQuery(req)))),
    matchingIds: wrap(async (req, res) => ok(res, await service.matchingIds(scopedQuery(req)))),
    // Rows load before the stream starts, so a refusal still gets the JSON error envelope.
    exportList: wrap(async (req, res) => {
      const rows = await service.exportList(scopedQuery(req), actorId(req), ipOf(req));
      // Columns nobody has a value in are left out.
      const hasRollNo = rows.some((r) => r.rollNumber);
      const hasSourceDetail = rows.some((r) => r.sourceDetail);
      res.status(200);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename="${exportFileName('candidates', null, new Date())}"`);
      res.setHeader('Cache-Control', 'no-store');
      await writeWorkbook(res, [
        {
          name: 'Candidates',
          columns: [
            { header: 'Name', width: 30 },
            { header: 'Email', width: 36 },
            ...(hasRollNo ? [{ header: 'Roll no', width: 18 }] : []),
            { header: 'Job role', width: 24 },
            { header: 'Round', width: 8 },
            { header: 'Current status', width: 32 },
            { header: 'College', width: 36 },
            { header: 'College code', width: 14 },
            { header: 'Batch', width: 16 },
            { header: 'Source', width: 18 },
            ...(hasSourceDetail ? [{ header: 'Source detail', width: 30 }] : []),
            { header: 'Resume uploaded', width: 16 },
          ],
          rows: rows.map((r) => [
            r.fullName, r.email, ...(hasRollNo ? [r.rollNumber] : []), r.jobRole, r.roundNumber, r.currentStatus, r.collegeName, r.collegeShortCode, r.batch,
            CANDIDATE_SOURCE_LABELS[r.source], ...(hasSourceDetail ? [r.sourceDetail] : []), r.hasResume ? 'Yes' : 'No',
          ]),
        },
      ]);
    }),
    contact: wrap(async (req, res) => ok(res, await service.revealContact((req.params as { id: string }).id, actorId(req), ipOf(req)))),
    detail: wrap(async (req, res) => ok(res, await service.detail(idOf(req), req.query as never))),
    create: wrap(async (req, res) => ok(res, await service.create(req.body, actorId(req), ipOf(req)), 201)),
    update: wrap(async (req, res) => ok(res, await service.update(idOf(req), req.body, actorId(req), ipOf(req)))),
    addToDrive: wrap(async (req, res) =>
      ok(res, await service.addToDrive(idOf(req), (req.body as { driveId: string }).driveId, actorId(req), ipOf(req)), 201),
    ),
    moveToDrive: wrap(async (req, res) => ok(res, await service.moveToDrive(req.body, actorId(req), ipOf(req)))),
    eligibility: wrap(async (req, res) =>
      ok(res, await service.setEligibility(idOf(req), (req.body as { eligible: boolean }).eligible, actorId(req), ipOf(req))),
    ),
    locationExempt: wrap(async (req, res) => {
      const { exempt, reason } = req.body as { exempt: boolean; reason: string };
      return ok(res, await service.setLocationExempt(idOf(req), exempt, reason, actorId(req), ipOf(req)));
    }),
    reset: wrap(async (req, res) =>
      ok(res, await service.resetAttempt(idOf(req), (req.body as { reason: string }).reason, actorId(req), ipOf(req))),
    ),
    preview: wrap(async (req, res) => {
      if (!req.file) throw badRequest('A file is required');
      const { driveId, updateExisting } = req.body as { driveId: string; updateExisting: boolean };
      return ok(res, await service.previewImport(req.file, driveId, actorId(req), updateExisting));
    }),
    confirm: wrap(async (req, res) => ok(res, await service.confirmImport(req.body, actorId(req), ipOf(req)))),
    template: wrap((_req, res) => {
      res
        .status(200)
        .type('text/csv')
        .set('Content-Disposition', 'attachment; filename="candidates-template.csv"')
        .send(`${TEMPLATE_COLUMNS.join(',')}\n`);
    }),
  };
}
