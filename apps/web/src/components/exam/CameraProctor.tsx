// src/components/exam/CameraProctor.tsx
// Why: camera proctoring on the exam screen (docs/camera-proctoring.md). A small preview
// sits in the corner; when the face (or the camera) goes missing a warning counts down
// the grace period, and at the end the page is asked to pause the exam. Each change is
// reported for the activity log. While `active` is false (paused, time up, another
// window) the camera stays on but nothing is counted.

import { useEffect, useRef, useState } from 'react';
import { CameraOff, UserX } from 'lucide-react';
import { PROCTOR_GRACE_SECONDS, type ProctorPauseReason } from '@exam/shared';
import { Button } from '@/components/ui/button';
import { createFaceWatch, type CameraSample, type FaceWatchView } from '@/lib/proctor/faceWatch';
import { useCamera } from '@/lib/proctor/useCamera';
import type { ExamEventType } from '@/lib/eventQueue';
import { cn } from '@/lib/utils';

const OPENS: Record<ProctorPauseReason, ExamEventType> = { FACE_MISSING: 'FACE_MISSING', CAMERA_LOST: 'CAMERA_LOST' };
const CLOSES: Record<ProctorPauseReason, ExamEventType> = { FACE_MISSING: 'FACE_VISIBLE', CAMERA_LOST: 'CAMERA_RESTORED' };

interface Props {
  active: boolean;
  onPause: (reason: ProctorPauseReason) => void;
  onEvent: (type: ExamEventType) => void;
}

export function CameraProctor({ active, onPause, onEvent }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [watch] = useState(() => createFaceWatch(PROCTOR_GRACE_SECONDS * 1000));
  const [view, setView] = useState<Pick<FaceWatchView, 'problem' | 'msLeft'>>({ problem: null, msLeft: null });
  const activeRef = useRef(active);
  const cbRef = useRef({ onPause, onEvent });
  cbRef.current = { onPause, onEvent };

  // Coming back from a pause (or a takeover) starts a fresh grace period.
  useEffect(() => {
    activeRef.current = active;
    watch.reset();
    setView({ problem: null, msLeft: null });
  }, [active, watch]);

  const onSample = (sample: CameraSample, at: number) => {
    if (!activeRef.current) return;
    const v = watch.observe(sample, at);
    if (v.changed) {
      if (v.changed.from) cbRef.current.onEvent(CLOSES[v.changed.from]);
      if (v.changed.to) cbRef.current.onEvent(OPENS[v.changed.to]);
    }
    setView((prev) => (prev.problem === v.problem && prev.msLeft === v.msLeft ? prev : { problem: v.problem, msLeft: v.msLeft }));
    if (v.pause) cbRef.current.onPause(v.pause);
  };
  const cam = useCamera(videoRef, onSample);

  const seconds = view.msLeft === null ? null : Math.ceil(view.msLeft / 1000);
  const warning = active && view.problem !== null;

  return (
    <>
      <div
        className={cn(
          'fixed bottom-4 left-4 z-30 w-36 overflow-hidden rounded-lg border-2 bg-muted shadow-lg sm:w-44',
          warning ? 'border-red-500' : 'border-emerald-500',
        )}
      >
        <video ref={videoRef} className="aspect-[4/3] w-full -scale-x-100 object-cover" muted playsInline autoPlay aria-label="Your camera" />
        {cam.status !== 'live' && (
          <div className="absolute inset-0 flex items-center justify-center bg-muted text-muted-foreground">
            <CameraOff className="h-6 w-6" aria-hidden="true" />
          </div>
        )}
      </div>

      {warning && (
        <div role="alert" className="fixed inset-x-4 top-20 z-[150] mx-auto max-w-lg rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 shadow-lg">
          <p className="flex items-center gap-2 font-semibold">
            {view.problem === 'CAMERA_LOST' ? <CameraOff className="h-4 w-4" aria-hidden="true" /> : <UserX className="h-4 w-4" aria-hidden="true" />}
            {view.problem === 'CAMERA_LOST' ? (cam.problem === 'DETECTOR' ? 'We can’t check your camera picture.' : 'Your camera is not working.') : 'We can’t see your face. Look at the screen.'}
          </p>
          <p className="mt-1">
            {view.problem === 'CAMERA_LOST' ? (cam.problem === 'DETECTOR' ? 'This browser’s graphics support has stopped working. ' : 'Check it is connected, switched on and not covered. ') : ''}
            {seconds !== null && seconds > 0 ? `The exam pauses in ${seconds} s.` : 'Pausing the exam…'}
          </p>
          {cam.status === 'failed' && (
            <Button type="button" variant="outline" size="sm" className="mt-2" onClick={cam.retry}>
              Turn camera on again
            </Button>
          )}
        </div>
      )}
    </>
  );
}
