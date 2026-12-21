// src/lib/proctor/faceWatch.ts
// Why: the rule behind the camera pause (docs/camera-proctoring.md), kept pure so it is
// unit tested. Each detector sample says how many faces were seen, or that there was no
// camera picture. A face missing (or the camera lost) starts a grace period; if it lasts
// the whole grace the watch asks for a pause, once, until a face is seen again. Missing
// face and lost camera are one continuous absence: switching between them keeps the clock.

import type { ProctorPauseReason } from '@exam/shared';

export type CameraSample = { kind: 'faces'; count: number } | { kind: 'noCamera' };

export interface FaceWatchView {
  /** What is wrong now, or null when one or more faces are seen. */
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
  /** Forget the current absence (after a resume): the grace starts again from the next sample. */
  reset(): void;
}

export function createFaceWatch(graceMs: number): FaceWatch {
  let problem: ProctorPauseReason | null = null;
  let since: number | null = null;
  let pauseSent = false;

  return {
    observe(sample, at) {
      const next: ProctorPauseReason | null =
        sample.kind === 'noCamera' ? 'CAMERA_LOST' : sample.count > 0 ? null : 'FACE_MISSING';
      const changed = next !== problem ? { from: problem, to: next } : null;
      problem = next;
      if (next === null) {
        since = null;
        pauseSent = false;
        return { problem: null, msLeft: null, pause: null, changed };
      }
      if (since === null) since = at;
      const msLeft = Math.max(0, graceMs - (at - since));
      let pause: ProctorPauseReason | null = null;
      if (msLeft === 0 && !pauseSent) {
        pauseSent = true;
        pause = next;
      }
      return { problem: next, msLeft, pause, changed };
    },
    reset() {
      problem = null;
      since = null;
      pauseSent = false;
    },
  };
}
