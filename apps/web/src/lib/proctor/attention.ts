// src/lib/proctor/attention.ts
// Why: is the candidate looking at the screen? (docs/camera-proctoring.md). Pure, so it is
// unit tested. Head angles and eye direction come from the face landmarker. Webcams sit in
// different places, so the first samples set this candidate's normal position; that is
// clamped, so nobody can start the exam turned away and have it count as normal. Small
// natural movements stay inside the limits. The limits are the numbers to tune.

export interface FacePose {
  /** Degrees; positive = towards the picture's right. */
  yaw: number;
  /** Degrees; positive = up. */
  pitch: number;
  /** Eye direction, -1..1; positive = towards the picture's right / up. */
  gazeX: number;
  gazeY: number;
}

export const ATTENTION_LIMITS = {
  /** Head turned sideways / up or down, in degrees from the candidate's normal position. */
  headYaw: 22,
  headPitch: 20,
  /** Head and eyes together: where the candidate is really looking. */
  lookSide: 28,
  lookUp: 22,
  lookDown: 28,
};
/** Degrees the eyes turn at full deflection (gaze 1). */
const EYE_DEGREES = 35;
const CALIBRATION_SAMPLES = 4;
/** How far the normal position may be from straight ahead. */
const MAX_OFFSET = 12;

const clamp = (v: number) => Math.max(-MAX_OFFSET, Math.min(MAX_OFFSET, v));
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;
const sideOf = (p: FacePose) => p.yaw + p.gazeX * EYE_DEGREES;
const heightOf = (p: FacePose) => p.pitch + p.gazeY * EYE_DEGREES;

export interface AttentionTracker {
  /** True while the candidate is looking away. A null pose (face not measurable) keeps the last answer. */
  isAway(pose: FacePose | null): boolean;
  /** Measure the normal position again (after a resume). */
  reset(): void;
}

export function createAttentionTracker(): AttentionTracker {
  let samples: FacePose[] = [];
  let base = { yaw: 0, pitch: 0, side: 0, height: 0 };
  let away = false;
  return {
    isAway(pose) {
      if (!pose) return away;
      const calibrating = samples.length < CALIBRATION_SAMPLES;
      if (calibrating) {
        samples.push(pose);
        if (samples.length === CALIBRATION_SAMPLES) {
          base = {
            yaw: clamp(median(samples.map((s) => s.yaw))),
            pitch: clamp(median(samples.map((s) => s.pitch))),
            side: clamp(median(samples.map(sideOf))),
            height: clamp(median(samples.map(heightOf))),
          };
        }
      }
      // Until the normal position is known, only what is out of bounds for everyone counts.
      const slack = calibrating ? MAX_OFFSET : 0;
      const ref = calibrating ? { yaw: 0, pitch: 0, side: 0, height: 0 } : base;
      const L = ATTENTION_LIMITS;
      const height = heightOf(pose) - ref.height;
      away =
        Math.abs(pose.yaw - ref.yaw) > L.headYaw + slack ||
        Math.abs(pose.pitch - ref.pitch) > L.headPitch + slack ||
        Math.abs(sideOf(pose) - ref.side) > L.lookSide + slack ||
        height > L.lookUp + slack ||
        height < -(L.lookDown + slack);
      return away;
    },
    reset() {
      samples = [];
      base = { yaw: 0, pitch: 0, side: 0, height: 0 };
      away = false;
    },
  };
}

/** Head angles from the landmarker's 4x4 column-major matrix (third column = where the face points). */
export function headAngles(m: ArrayLike<number>): { yaw: number; pitch: number } {
  const x = m[8] ?? 0;
  const y = m[9] ?? 0;
  const z = m[10] ?? 1;
  const deg = 180 / Math.PI;
  return { yaw: Math.atan2(x, z) * deg, pitch: Math.atan2(y, Math.hypot(x, z)) * deg };
}

/** Eye direction from the landmarker's blendshape scores. */
export function gazeOf(score: (name: string) => number): { gazeX: number; gazeY: number } {
  return {
    gazeX: (score('eyeLookOutLeft') + score('eyeLookInRight') - score('eyeLookInLeft') - score('eyeLookOutRight')) / 2,
    gazeY: (score('eyeLookUpLeft') + score('eyeLookUpRight') - score('eyeLookDownLeft') - score('eyeLookDownRight')) / 2,
  };
}
