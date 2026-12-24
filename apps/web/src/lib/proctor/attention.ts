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
  /** Head turned sideways / up / down, in degrees from the candidate's normal position. Down is the
   *  tightest: a head bent over a paper or phone measures only about 15 (the model reads it low). */
  headYaw: 22,
  headUp: 20,
  headDown: 10,
  /** Head and eyes together: where the candidate is really looking. */
  lookSide: 28,
  lookUp: 22,
  lookDown: 20,
};
/** Degrees the eyes turn at full deflection (gaze 1). */
const EYE_DEGREES = 35;
const CALIBRATION_SAMPLES = 4;
/** How far the normal position may be from straight ahead. */
const MAX_OFFSET = 12;
/** Downwards less, so starting with the head down does not make that normal. */
const MAX_DOWN_OFFSET = 4;
/** Once away, the candidate must come back this far inside the limits: hovering at one does not reset the countdown. */
const RETURN_MARGIN = 3;
/** Samples in a row with a face that cannot be measured (bent too far down or turned) before it counts as away. */
const LOST_SAMPLES = 3;

const clamp = (v: number, down = MAX_OFFSET) => Math.max(-down, Math.min(MAX_OFFSET, v));
const median = (v: number[]) => [...v].sort((a, b) => a - b)[Math.floor(v.length / 2)] ?? 0;
const sideOf = (p: FacePose) => p.yaw + p.gazeX * EYE_DEGREES;
const heightOf = (p: FacePose) => p.pitch + p.gazeY * EYE_DEGREES;

export interface AttentionTracker {
  /** True while the candidate is looking away. Null (not checked in this frame) keeps the last answer;
   *  'LOST' (a face is there, but its angle cannot be measured) counts as away after a few in a row. */
  isAway(pose: FacePose | 'LOST' | null): boolean;
  /** Measure the normal position again (after a resume). */
  reset(): void;
}

export function createAttentionTracker(): AttentionTracker {
  let samples: FacePose[] = [];
  let base = { yaw: 0, pitch: 0, side: 0, height: 0 };
  let away = false;
  let lost = 0;
  return {
    isAway(pose) {
      if (!pose) return away;
      if (pose === 'LOST') {
        if (++lost >= LOST_SAMPLES) away = true;
        return away;
      }
      lost = 0;
      const calibrating = samples.length < CALIBRATION_SAMPLES;
      if (calibrating) {
        samples.push(pose);
        if (samples.length === CALIBRATION_SAMPLES) {
          base = {
            yaw: clamp(median(samples.map((s) => s.yaw))),
            pitch: clamp(median(samples.map((s) => s.pitch)), MAX_DOWN_OFFSET),
            side: clamp(median(samples.map(sideOf))),
            height: clamp(median(samples.map(heightOf)), MAX_DOWN_OFFSET),
          };
        }
      }
      // Until the normal position is known, only what is out of bounds for everyone counts.
      const margin = away ? RETURN_MARGIN : 0;
      const slack = (calibrating ? MAX_OFFSET : 0) - margin;
      const downSlack = (calibrating ? MAX_DOWN_OFFSET : 0) - margin;
      const ref = calibrating ? { yaw: 0, pitch: 0, side: 0, height: 0 } : base;
      const L = ATTENTION_LIMITS;
      const pitch = pose.pitch - ref.pitch;
      const height = heightOf(pose) - ref.height;
      away =
        Math.abs(pose.yaw - ref.yaw) > L.headYaw + slack ||
        pitch > L.headUp + slack ||
        pitch < -(L.headDown + downSlack) ||
        Math.abs(sideOf(pose) - ref.side) > L.lookSide + slack ||
        height > L.lookUp + slack ||
        height < -(L.lookDown + downSlack);
      return away;
    },
    reset() {
      samples = [];
      base = { yaw: 0, pitch: 0, side: 0, height: 0 };
      away = false;
      lost = 0;
    },
  };
}

/**
 * The model's up/down angle moves by about half of any tilt of the webcam (measured by tilting a
 * real frame), so a laptop screen leaned back hides a lowered head. Where the face sits above or
 * below the picture's centre shows that tilt; this share of it is taken off.
 */
const TILT_SHARE = 0.5;

/** Head angles from the landmarker's 4x4 column-major matrix (third column = where the face points, fourth = where it is). */
export function headAngles(m: ArrayLike<number>): { yaw: number; pitch: number } {
  const x = m[8] ?? 0;
  const y = m[9] ?? 0;
  const z = m[10] ?? 1;
  const deg = 180 / Math.PI;
  const [tx, ty, tz] = [m[12] ?? 0, m[13] ?? 0, m[14] ?? 0];
  const toCamera = Math.atan2(-ty, Math.hypot(tx, tz)) * deg;
  return { yaw: Math.atan2(x, z) * deg, pitch: Math.atan2(y, Math.hypot(x, z)) * deg - toCamera * TILT_SHARE };
}

/** Eye direction from the landmarker's blendshape scores. */
export function gazeOf(score: (name: string) => number): { gazeX: number; gazeY: number } {
  return {
    gazeX: (score('eyeLookOutLeft') + score('eyeLookInRight') - score('eyeLookInLeft') - score('eyeLookOutRight')) / 2,
    gazeY: (score('eyeLookUpLeft') + score('eyeLookUpRight') - score('eyeLookDownLeft') - score('eyeLookDownRight')) / 2,
  };
}
