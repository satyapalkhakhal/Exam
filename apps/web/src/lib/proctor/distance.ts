// src/lib/proctor/distance.ts
// Why: head and eye checks need a clear picture of the face, so the candidate has to sit at
// a sensible distance. Distance is judged by the face's share of the picture height, which
// needs no knowledge of the webcam. At a normal laptop position a face fills about 0.28.
// Pure, so it is unit tested. The limits are the numbers to tune.

export type FaceDistance = 'OK' | 'TOO_FAR' | 'TOO_CLOSE';

export const FACE_HEIGHT_LIMITS = { min: 0.22, max: 0.6 };
/** Once in range, the face may leave it by this share of the limit, so the message does not flicker. */
const SLACK = 0.1;

export function faceDistance(share: number, previous: FaceDistance | null): FaceDistance {
  const slack = previous === 'OK' ? SLACK : 0;
  if (share < FACE_HEIGHT_LIMITS.min * (1 - slack)) return 'TOO_FAR';
  if (share > FACE_HEIGHT_LIMITS.max * (1 + slack)) return 'TOO_CLOSE';
  return 'OK';
}
