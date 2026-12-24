// src/lib/proctor/sceneDetectors.ts
// Why: the two heavier detectors of the exam screen, beside the face detector: the face
// landmarker (head angle and eye direction) and the object detector (phone). Same runtime,
// also served from our own site under /proctor/. Loaded on first use (the camera check
// starts the download, so the exam screen does not wait) and shared.

import type { FaceLandmarker, ObjectDetector } from '@mediapipe/tasks-vision';
import { gazeOf, headAngles, type FacePose } from './attention';
import { nextTimestamp, visionFileset } from './faceDetector';
import { PHONE_CATEGORIES, phoneInView } from './phone';

function once<T>(create: () => Promise<T>): () => Promise<T> {
  let loading: Promise<T> | null = null;
  return () => {
    if (!loading) {
      loading = create();
      loading.catch(() => {
        loading = null;
      });
    }
    return loading;
  };
}

export const loadFaceLandmarker = once<FaceLandmarker>(async () => {
  const { FaceLandmarker } = await import('@mediapipe/tasks-vision');
  return FaceLandmarker.createFromOptions(await visionFileset(), {
    baseOptions: { modelAssetPath: '/proctor/models/face_landmarker.task', delegate: 'CPU' },
    runningMode: 'VIDEO',
    numFaces: 1,
    outputFaceBlendshapes: true,
    outputFacialTransformationMatrixes: true,
  });
});

export const loadPhoneDetector = once<ObjectDetector>(async () => {
  const { ObjectDetector } = await import('@mediapipe/tasks-vision');
  return ObjectDetector.createFromOptions(await visionFileset(), {
    baseOptions: { modelAssetPath: '/proctor/models/efficientdet_lite0.tflite', delegate: 'CPU' },
    runningMode: 'VIDEO',
    scoreThreshold: 0.3,
    maxResults: 10,
    categoryAllowlist: PHONE_CATEGORIES,
  });
});

/** Head and eye direction, or 'LOST' when the face cannot be measured in this frame. */
export function readPose(landmarker: FaceLandmarker, video: HTMLVideoElement): FacePose | 'LOST' {
  const r = landmarker.detectForVideo(video, nextTimestamp());
  const matrix = r.facialTransformationMatrixes[0]?.data;
  const shapes = r.faceBlendshapes[0]?.categories;
  if (!matrix || !shapes) return 'LOST';
  const scores = new Map(shapes.map((c) => [c.categoryName, c.score]));
  return { ...headAngles(matrix), ...gazeOf((name) => scores.get(name) ?? 0) };
}

export function seesPhone(detector: ObjectDetector, video: HTMLVideoElement): boolean {
  const { detections } = detector.detectForVideo(video, nextTimestamp());
  return phoneInView(
    detections.flatMap((d) => {
      const c = d.categories[0];
      const b = d.boundingBox;
      return c && b ? [{ name: c.categoryName, score: c.score, box: { x: b.originX, y: b.originY, w: b.width, h: b.height } }] : [];
    }),
    { width: video.videoWidth, height: video.videoHeight },
  );
}
