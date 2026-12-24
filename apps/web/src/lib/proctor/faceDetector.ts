// src/lib/proctor/faceDetector.ts
// Why: face detection runs in the candidate's browser with MediaPipe Tasks Vision
// (Apache-2.0, BlazeFace short range). The runtime and model are served from our own site
// under /proctor/ (vite.config.ts copies the WASM; the model is in public/proctor/models),
// never a CDN, so it works on locked-down college networks. Loaded on first use and shared
// by the camera check and the exam screen; a failed load is retried on the next call.

import type { FaceDetector } from '@mediapipe/tasks-vision';

const WASM_BASE = '/proctor/wasm';
const MODEL_URL = '/proctor/models/blaze_face_short_range.tflite';

let loading: Promise<FaceDetector> | null = null;

/** The WASM runtime, for every detector. */
export async function visionFileset() {
  const { FilesetResolver } = await import('@mediapipe/tasks-vision');
  return FilesetResolver.forVisionTasks(WASM_BASE);
}

export function loadFaceDetector(): Promise<FaceDetector> {
  if (!loading) {
    loading = (async () => {
      const { FaceDetector } = await import('@mediapipe/tasks-vision');
      const fileset = await visionFileset();
      return FaceDetector.createFromOptions(fileset, {
        // CPU: BlazeFace takes a few ms a frame there, and it avoids WebGL quirks on old laptops.
        baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
        runningMode: 'VIDEO',
        minDetectionConfidence: 0.5,
      });
    })();
    loading.catch(() => {
      loading = null;
    });
  }
  return loading;
}

/** Drop a detector that stopped working (no WebGL, lost graphics context): the next load builds a new one. */
export function resetFaceDetector(): void {
  loading = null;
}

let lastTs = 0;
/** detectForVideo needs strictly increasing timestamps, across pages and detectors. */
export function nextTimestamp(): number {
  lastTs = Math.max(performance.now(), lastTs + 1);
  return lastTs;
}

/** Faces in the video's current frame and the tallest one's share of its height; null when the video has no picture yet. */
export function readFaces(detector: FaceDetector, video: HTMLVideoElement): { count: number; height: number } | null {
  if (video.readyState < 2 || video.videoWidth === 0) return null;
  const { detections } = detector.detectForVideo(video, nextTimestamp());
  return { count: detections.length, height: Math.max(0, ...detections.map((d) => d.boundingBox?.height ?? 0)) / video.videoHeight };
}
