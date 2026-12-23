// modules/proctoring/pauseAlert.ts
// The email the HOD and the Super Admins (who act as HR) get the moment camera proctoring pauses
// a candidate's exam: who, which exam, why, when, the time left, and a link to the
// candidate. Sent straight to each recipient (no queue): a pause is rare and the
// alert is time-critical. A missing email setup or a failed send is logged, never
// thrown: the pause itself has already happened.

import { PROCTOR_PAUSE_GRACE_SECONDS, PROCTOR_PAUSE_LABELS, type PausedExamDto } from '@exam/shared';
import { logger } from '../../infrastructure/logger/logger.js';
import type { AlertRecipient } from './proctoring.repository.js';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const ist = (iso: string) =>
  new Intl.DateTimeFormat('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' }).format(
    new Date(iso),
  ) + ' IST';
const minutesLeft = (ms: number) => {
  const m = Math.floor(ms / 60_000);
  const s = Math.floor((ms % 60_000) / 1000);
  return `${m} min ${s} s`;
};

export interface EmailParts {
  subject: string;
  html: string;
  text: string;
}

export function buildPauseAlertEmail(p: PausedExamDto & { recipientName: string; link: string }): EmailParts {
  const why = `${PROCTOR_PAUSE_LABELS[p.reason]} for ${PROCTOR_PAUSE_GRACE_SECONDS[p.reason]} seconds`;
  const rows: [string, string][] = [
    ['Candidate', `${p.fullName} (${p.candidateCode})`],
    ['Exam', p.driveName],
    ['Reason', why],
    ['Paused at', ist(p.pausedAt)],
    ['Time left', minutesLeft(p.remainingMs)],
    ...(p.pauseCount > 1 ? ([['Pauses so far', String(p.pauseCount)]] as [string, string][]) : []),
  ];
  const subject = `Exam paused: ${p.fullName} (${p.candidateCode})`;
  const text =
    `Hi ${p.recipientName},\n\nCamera proctoring has paused a candidate's exam. The timer is stopped and their answers are kept.\n\n` +
    rows.map(([k, v]) => `${k}: ${v}`).join('\n') +
    `\n\nOpen the candidate to resume or end the exam:\n${p.link}\n`;
  const html =
    '<div style="font-family:Arial,sans-serif;font-size:14px;color:#111">' +
    `<p>Hi ${esc(p.recipientName)},</p>` +
    "<p>Camera proctoring has paused a candidate's exam. The timer is stopped and their answers are kept.</p>" +
    '<table style="border-collapse:collapse">' +
    rows.map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#555">${esc(k)}</td><td style="padding:4px 0;font-weight:bold">${esc(v)}</td></tr>`).join('') +
    '</table>' +
    `<p><a href="${esc(p.link)}" style="display:inline-block;padding:10px 18px;background:#1d4ed8;color:#fff;text-decoration:none;border-radius:6px;font-weight:bold">Resume or end the exam</a></p>` +
    '</div>';
  return { subject, html, text };
}

export interface PauseAlertDeps {
  pausedAttempt: (attemptId: string) => Promise<(PausedExamDto & { departmentId: string | null }) | null>;
  recipients: (departmentId: string | null) => Promise<AlertRecipient[]>;
  /** Sends one email; throws when email is not set up or the send fails. */
  send: (msg: { to: string } & EmailParts) => Promise<void>;
  webUrl: string;
}

export function createPauseAlert(deps: PauseAlertDeps) {
  return async function sendPauseAlert(attemptId: string): Promise<number> {
    const paused = await deps.pausedAttempt(attemptId);
    if (!paused) return 0;
    const to = await deps.recipients(paused.departmentId);
    const link = `${deps.webUrl.replace(/\/$/, '')}/admin/candidates/${paused.candidateId}`;
    let sent = 0;
    for (const r of to) {
      try {
        await deps.send({ to: r.email, ...buildPauseAlertEmail({ ...paused, recipientName: r.name, link }) });
        sent += 1;
      } catch (err) {
        logger.warn('exam-paused alert not sent', { attemptId, message: err instanceof Error ? err.message : 'unknown' });
      }
    }
    logger.info('exam-paused alert', { attemptId, recipients: to.length, sent });
    return sent;
  };
}
