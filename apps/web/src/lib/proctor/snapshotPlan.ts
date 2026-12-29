// src/lib/proctor/snapshotPlan.ts
// Why: decides when the exam screen takes a picture (docs/camera-proctoring.md), kept pure
// so it is unit tested: one at the start, one every 90 s, and one per violation. Violations
// in quick succession share a picture, but one that ends in a pause always has its own.
// A lost camera gives no picture.

import { PROCTOR_SNAPSHOT_EVERY_SECONDS, type ProctorPauseReason, type ProctorSnapshotKind } from '@exam/shared';

export interface DueSnapshot {
  kind: ProctorSnapshotKind;
  reason?: ProctorPauseReason;
}

/** The least time between two violation pictures, unless the second one pauses the exam. */
export const VIOLATION_GAP_MS = 10_000;

export interface SnapshotPlan {
  /** Call once per camera sample that has a picture ready; says which picture to take now, if any. */
  due(now: { problem: ProctorPauseReason | null; pausing: boolean }, at: number): DueSnapshot | null;
  /** After a pause: the next problem counts as a new one. */
  newEpisode(): void;
}

export function createSnapshotPlan(everyMs = PROCTOR_SNAPSHOT_EVERY_SECONDS * 1000): SnapshotPlan {
  let started = false;
  let last = -Infinity;
  let lastViolation = -Infinity;
  let episode: ProctorPauseReason | null = null;
  let episodeShot = false;

  return {
    due({ problem, pausing }, at) {
      if (problem !== episode) {
        episode = problem;
        episodeShot = false;
      }
      if (problem === 'CAMERA_LOST') return null;
      if (problem && !episodeShot && (pausing || (started && at - lastViolation >= VIOLATION_GAP_MS))) {
        episodeShot = true;
        started = true;
        last = lastViolation = at;
        return { kind: 'VIOLATION', reason: problem };
      }
      if (!started) {
        started = true;
        last = at;
        return { kind: 'START' };
      }
      if (at - last >= everyMs) {
        last = at;
        return { kind: 'PERIODIC' };
      }
      return null;
    },
    newEpisode() {
      episode = null;
      episodeShot = false;
    },
  };
}
