// src/lib/proctor/faceWatch.ts
// Why: the rule behind the camera pause (docs/camera-proctoring.md), kept pure so it is
// unit tested. Each sample says what the camera shows. Anything wrong starts a grace period
// (each reason has its own, PROCTOR_PAUSE_GRACE_SECONDS); if something stays wrong until it
// ends, the watch asks for a pause, once, until all is well again. Going from one problem to
// another never gains time: the earliest deadline stands. Short glances away are also added up:
// too much of the last half minute spent looking away pauses the exam, however short each one was.

import { PROCTOR_PAUSE_GRACE_SECONDS, type ProctorPauseReason } from '@exam/shared';

export type CameraSample =
  | { kind: 'faces'; count: number; lookingAway?: boolean; phone?: boolean }
  | { kind: 'noCamera' };

/** Looking away (or face out of view) for `limitMs` in total within the last `windowMs` pauses the exam. */
export const GLANCE_LIMIT = { limitMs: 6_000, windowMs: 30_000 };
/** The most one sample can add, so a stalled page does not count as a long glance. */
const MAX_SAMPLE_MS = 1_000;
const isGlance = (p: ProctorPauseReason | null) => p === 'LOOKING_AWAY' || p === 'FACE_MISSING';

export interface FaceWatchView {
  /** What is wrong now, or null when all is well. */
  problem: ProctorPauseReason | null;
  /** Milliseconds of grace left while there is a problem; null otherwise. */
  msLeft: number | null;
  /** Set on the one sample that ends the grace: the page should pause the exam now. */
  pause: ProctorPauseReason | null;
  /** Set when `problem` changed on this sample, for the activity log. */
  changed: { from: ProctorPauseReason | null; to: ProctorPauseReason | null } | null;
}

export interface FaceWatch {
  observe(sample: CameraSample, at: number): FaceWatchView;
  /** Forget the current problem (after a resume): the grace starts again from the next sample. */
  reset(): void;
}

/** The most serious thing wrong in a sample. */
function problemOf(s: CameraSample): ProctorPauseReason | null {
  if (s.kind === 'noCamera') return 'CAMERA_LOST';
  if (s.count > 1) return 'MULTIPLE_PEOPLE';
  if (s.phone) return 'PHONE_DETECTED';
  if (s.count === 0) return 'FACE_MISSING';
  return s.lookingAway ? 'LOOKING_AWAY' : null;
}

export function createFaceWatch(
  graceSeconds: Record<ProctorPauseReason, number> = PROCTOR_PAUSE_GRACE_SECONDS,
  glances: { limitMs: number; windowMs: number } = GLANCE_LIMIT,
): FaceWatch {
  let problem: ProctorPauseReason | null = null;
  let deadline: number | null = null;
  let pauseSent = false;
  let away: { at: number; ms: number }[] = [];
  let lastAt: number | null = null;

  return {
    observe(sample, at) {
      if (lastAt !== null && isGlance(problem)) away.push({ at, ms: Math.min(MAX_SAMPLE_MS, Math.max(0, at - lastAt)) });
      lastAt = at;
      away = away.filter((g) => g.at > at - glances.windowMs);
      const next = problemOf(sample);
      const changed = next !== problem ? { from: problem, to: next } : null;
      problem = next;
      if (next === null) {
        deadline = null;
        pauseSent = false;
        return { problem: null, msLeft: null, pause: null, changed };
      }
      if (changed) deadline = Math.min(deadline ?? Infinity, at + graceSeconds[next] * 1000);
      const glanceLeft = isGlance(next) ? glances.limitMs - away.reduce((sum, g) => sum + g.ms, 0) : Infinity;
      const msLeft = Math.max(0, Math.min((deadline ?? at) - at, glanceLeft));
      let pause: ProctorPauseReason | null = null;
      if (msLeft === 0 && !pauseSent) {
        pauseSent = true;
        pause = next;
      }
      return { problem: next, msLeft, pause, changed };
    },
    reset() {
      problem = null;
      deadline = null;
      pauseSent = false;
      away = [];
      lastAt = null;
    },
  };
}
