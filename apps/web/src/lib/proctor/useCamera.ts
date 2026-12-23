// src/lib/proctor/useCamera.ts
// Why: one hook owns the webcam for the camera check (exam detail page) and the exam
// screen. It opens the front camera, shows it in the given <video>, and every 500 ms
// reports a sample: the number of faces seen, or "no camera" when there is no picture
// (permission revoked, webcam unplugged, privacy shutter). A lost camera is reopened every
// few seconds so a replugged webcam comes back on its own. Tracks are stopped on unmount.
// The detector can load and still fail on every frame (it needs WebGL): that is reported as
// "no camera" too, so an exam is never left unwatched.

import { useCallback, useEffect, useRef, useState } from 'react';
import type { FaceDetector } from '@mediapipe/tasks-vision';
import { countFaces, loadFaceDetector, resetFaceDetector } from './faceDetector';
import type { CameraSample } from './faceWatch';

/** Why the camera could not be opened (or, DETECTOR, its picture not checked), for the help text. */
export type CameraProblem = 'DENIED' | 'NOT_FOUND' | 'IN_USE' | 'UNSUPPORTED' | 'DETECTOR' | 'ERROR';

export interface CameraState {
  /** starting: asking for the camera / loading; live: picture coming in; failed: see `problem`. */
  status: 'starting' | 'live' | 'failed';
  problem: CameraProblem | null;
  /** Faces in the last sample; null before the first one or when face detection is unavailable. */
  faces: number | null;
  /** The face detector could not be loaded (network): only the camera itself is checked. */
  detectorFailed: boolean;
}

const SAMPLE_MS = 500;
const REOPEN_MS = 3000;
/** Failed detections in a row before the detector counts as broken; fewer is a hiccup. */
const DETECT_FAILURES = 3;

export function cameraProblemOf(err: unknown): CameraProblem {
  const name = err instanceof DOMException || err instanceof Error ? err.name : '';
  if (name === 'NotAllowedError' || name === 'SecurityError') return 'DENIED';
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'NOT_FOUND';
  if (name === 'NotReadableError' || name === 'AbortError') return 'IN_USE';
  return 'ERROR';
}

export function useCamera(
  videoRef: React.RefObject<HTMLVideoElement | null>,
  onSample?: (sample: CameraSample, at: number) => void,
): CameraState & { retry: () => void } {
  const [state, setState] = useState<CameraState>({ status: 'starting', problem: null, faces: null, detectorFailed: false });
  const [attempt, setAttempt] = useState(0);
  const onSampleRef = useRef(onSample);
  onSampleRef.current = onSample;
  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  useEffect(() => {
    let disposed = false;
    let stream: MediaStream | null = null;
    let detector: FaceDetector | null = null;
    let detectorFailed = false;
    let detectErrors = 0;
    let opening = false;
    let openFailed = false;
    let lastOpen = 0;

    const live = () => {
      const track = stream?.getVideoTracks()[0];
      return Boolean(track && track.readyState === 'live' && !track.muted);
    };

    const open = async () => {
      if (opening || disposed) return;
      if (!navigator.mediaDevices?.getUserMedia) {
        openFailed = true;
        setState((s) => ({ ...s, status: 'failed', problem: 'UNSUPPORTED' }));
        return;
      }
      opening = true;
      lastOpen = Date.now();
      try {
        const s = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
          audio: false,
        });
        if (disposed) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream?.getTracks().forEach((t) => t.stop());
        stream = s;
        openFailed = false;
        const video = videoRef.current;
        if (video) {
          video.srcObject = s;
          void video.play().catch(() => {});
        }
        setState((st) => ({ ...st, status: 'live', problem: null }));
      } catch (err) {
        openFailed = true;
        if (!disposed) setState((st) => ({ ...st, status: 'failed', problem: cameraProblemOf(err), faces: null }));
      } finally {
        opening = false;
      }
    };

    void open();
    loadFaceDetector().then(
      (d) => {
        detector = d;
      },
      () => {
        detectorFailed = true;
        if (!disposed) setState((s) => ({ ...s, detectorFailed: true }));
      },
    );

    const tick = setInterval(() => {
      const at = Date.now();
      const video = videoRef.current;
      if (!live() || !video) {
        if (opening && !stream) return; // still asking for the camera the first time
        // Lost after it worked (unplugged, revoked): keep reopening, so a replugged webcam
        // comes back. A first open that failed waits for Try again or a permission change,
        // so a dismissed prompt is not shown again every few seconds.
        if (stream && !opening && at - lastOpen >= REOPEN_MS) void open();
        if (stream || openFailed) onSampleRef.current?.({ kind: 'noCamera' }, at);
        if (stream) setState((s) => (s.status === 'live' ? { ...s, status: 'failed', problem: 'ERROR', faces: null } : s));
        return;
      }
      if (video.srcObject !== stream) {
        video.srcObject = stream;
        void video.play().catch(() => {});
      }
      if (detectorFailed) {
        // No detector: only the camera is checked, so a working camera counts as a face.
        onSampleRef.current?.({ kind: 'faces', count: 1 }, at);
        return;
      }
      if (!detector) return;
      let faces: number | null = null;
      try {
        faces = countFaces(detector, video);
      } catch {
        detectErrors += 1;
        if (detectErrors < DETECT_FAILURES) return;
        if (detectErrors === DETECT_FAILURES) resetFaceDetector(); // Try again loads a new one
        onSampleRef.current?.({ kind: 'noCamera' }, at);
        setState((s) => (s.problem === 'DETECTOR' ? s : { ...s, status: 'failed', problem: 'DETECTOR', faces: null }));
        return;
      }
      detectErrors = 0;
      if (faces === null) return;
      onSampleRef.current?.({ kind: 'faces', count: faces }, at);
      setState((s) => (s.faces === faces && s.status === 'live' ? s : { ...s, status: 'live', problem: null, faces }));
    }, SAMPLE_MS);

    return () => {
      disposed = true;
      clearInterval(tick);
      stream?.getTracks().forEach((t) => t.stop());
      const video = videoRef.current;
      if (video) video.srcObject = null;
    };
    // `attempt` re-runs the whole open after a retry.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  // A permission granted in the browser's site settings starts the camera without a click.
  useEffect(() => {
    if (state.problem !== 'DENIED' || !navigator.permissions?.query) return;
    let status: PermissionStatus | null = null;
    const onChange = () => {
      if (status?.state === 'granted') retry();
    };
    navigator.permissions
      .query({ name: 'camera' as PermissionName })
      .then((s) => {
        status = s;
        s.addEventListener('change', onChange);
      })
      .catch(() => {});
    return () => status?.removeEventListener('change', onChange);
  }, [state.problem, retry]);

  return { ...state, retry };
}
