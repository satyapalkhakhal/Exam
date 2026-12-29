// modules/proctoring/snapshots.routes.ts
// POST /api/candidate/exams/:applicationId/proctor/snapshot: one JPEG (multipart "file")
// with sessionId, kind and, for a violation, the reason. Same guards as the exam routes.

import { Router } from 'express';
import { ApplicationParamsSchema, ProctorSnapshotSchema } from '@exam/shared';
import { ok } from '../../shared/http.js';
import { authenticateCandidate, type CandidateReadinessCheck } from '../../shared/middleware/authenticateCandidate.js';
import { proctorSnapshotLimiter } from '../../shared/middleware/rateLimit.js';
import { resolveApplication } from '../../shared/middleware/resolveApplication.js';
import { uploadSnapshot } from '../../shared/middleware/upload.js';
import { validate } from '../../shared/middleware/validate.js';
import type { SnapshotsService } from './snapshots.service.js';

export function createCandidateSnapshotRouter(
  service: Pick<SnapshotsService, 'add'>,
  isActive: (accountId: string) => Promise<boolean>,
  owns: (accountId: string, applicationId: string) => Promise<boolean>,
  ready: CandidateReadinessCheck,
): Router {
  const r = Router({ mergeParams: true });
  r.post(
    '/',
    authenticateCandidate(isActive, ready),
    validate({ params: ApplicationParamsSchema }),
    resolveApplication(owns),
    proctorSnapshotLimiter,
    uploadSnapshot,
    validate({ body: ProctorSnapshotSchema }),
    (req, res, next) => {
      service
        .add(req.applicationId!, req.body, req.file!.buffer)
        .then((r2) => ok(res, r2))
        .catch(next);
    },
  );
  return r;
}
