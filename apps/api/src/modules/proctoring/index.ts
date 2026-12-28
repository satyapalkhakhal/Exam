// modules/proctoring/index.ts
// Camera proctoring, admin side (docs/camera-proctoring.md). The pause itself
// lives in the exam engine (it shares the attempt locking); this module lists
// paused exams, resumes or ends them through the engine, and sends the HOD alert.
// sendPauseAlert does not import the exam module, so the exam module can use it.

import { env } from '../../infrastructure/config/env.js';
import { getEmailConfig, isChannelReady, sendEmail } from '../messaging/index.js';
import { createPauseAlert } from './pauseAlert.js';
import { proctoringRepository } from './proctoring.repository.js';

export { createCandidateSnapshotRouter } from './snapshots.routes.js';
export { createSnapshotsService, type SnapshotsService } from './snapshots.service.js';
export { createProctoringRouter } from './proctoring.routes.js';
export { buildPauseAlertEmail, createPauseAlert } from './pauseAlert.js';
export { proctoringRepository } from './proctoring.repository.js';

export const sendPauseAlert = createPauseAlert({
  pausedAttempt: proctoringRepository.pausedAttempt,
  recipients: proctoringRepository.alertRecipients,
  send: async (msg) => {
    const cfg = await getEmailConfig();
    if (!isChannelReady(cfg)) throw new Error('email is not set up');
    await sendEmail(msg, cfg);
  },
  webUrl: env.PUBLIC_WEB_URL,
});

export interface ProctoringService {
  listPaused: typeof proctoringRepository.listPaused;
  pausedAttempt: typeof proctoringRepository.pausedAttempt;
  resume: (attemptId: string, actor: { id: string; ip: string | null }, note?: string) => Promise<unknown>;
  end: (attemptId: string, actor: { id: string; ip: string | null }, note?: string) => Promise<unknown>;
}
