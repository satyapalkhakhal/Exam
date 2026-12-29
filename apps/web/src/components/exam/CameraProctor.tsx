// src/components/exam/CameraProctor.tsx
// Why: camera proctoring on the exam screen (docs/camera-proctoring.md). A small preview
// sits in the corner; when the face or camera goes missing, the candidate looks away, or a
// phone or second person is in view, a warning counts down
// the grace period, and at the end the page is asked to pause the exam. Each change is
// reported for the activity log, and pictures are taken at the start, every 90 s and on a
// violation (lib/proctor/snapshotPlan.ts). While `active` is false (paused, time up, another
// window) the camera stays on but nothing is counted.

import { useEffect, useRef, useState } from 'react';
import { CameraOff, EyeOff, MoveDiagonal, Smartphone, Users, UserX, type LucideIcon } from 'lucide-react';
import { type ProctorPauseReason } from '@exam/shared';
import { Button } from '@/components/ui/button';
import { createAttentionTracker } from '@/lib/proctor/attention';
import { createFaceWatch, type FaceWatchView } from '@/lib/proctor/faceWatch';
import { captureFrame, pictureReady } from '@/lib/proctor/capture';
import { createSnapshotPlan, type DueSnapshot } from '@/lib/proctor/snapshotPlan';
import { useCamera, type CameraReading } from '@/lib/proctor/useCamera';
import type { ExamEventType } from '@/lib/eventQueue';
import { cn } from '@/lib/utils';

const OPENS: Record<ProctorPauseReason, ExamEventType> = {
  FACE_MISSING: 'FACE_MISSING',
  CAMERA_LOST: 'CAMERA_LOST',
  LOOKING_AWAY: 'LOOKING_AWAY',
  PHONE_DETECTED: 'PHONE_DETECTED',
  MULTIPLE_PEOPLE: 'MULTIPLE_PEOPLE',
};
const CLOSES: Record<ProctorPauseReason, ExamEventType> = {
  FACE_MISSING: 'FACE_VISIBLE',
  CAMERA_LOST: 'CAMERA_RESTORED',
  LOOKING_AWAY: 'LOOKING_BACK',
  PHONE_DETECTED: 'PHONE_GONE',
  MULTIPLE_PEOPLE: 'ONE_PERSON_AGAIN',
};
const WARNINGS: Record<ProctorPauseReason, { icon: LucideIcon; text: string }> = {
  FACE_MISSING: { icon: UserX, text: 'We can’t see your face. Look at the screen.' },
  CAMERA_LOST: { icon: CameraOff, text: 'Your camera is not working.' },
  LOOKING_AWAY: { icon: EyeOff, text: 'Keep your face and eyes on the screen.' },
  PHONE_DETECTED: { icon: Smartphone, text: 'A phone is in view. Put it away.' },
  MULTIPLE_PEOPLE: { icon: Users, text: 'More than one person is in view. You must be alone.' },
};

interface Props {
  active: boolean;
  onPause: (reason: ProctorPauseReason) => void;
  onEvent: (type: ExamEventType) => void;
  onSnapshot: (shot: DueSnapshot, image: Blob) => void;
}

export function CameraProctor({ active, onPause, onEvent, onSnapshot }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [watch] = useState(() => createFaceWatch());
  const [attention] = useState(createAttentionTracker);
  const [snapshots] = useState(() => createSnapshotPlan());
  const unavailableSent = useRef(false);
  const [view, setView] = useState<Pick<FaceWatchView, 'problem' | 'msLeft'>>({ problem: null, msLeft: null });
  const activeRef = useRef(active);
  const cbRef = useRef({ onPause, onEvent, onSnapshot });
  cbRef.current = { onPause, onEvent, onSnapshot };

  // Coming back from a pause (or a takeover) starts a fresh grace period.
  useEffect(() => {
    activeRef.current = active;
    watch.reset();
    attention.reset();
    snapshots.newEpisode();
    setView({ problem: null, msLeft: null });
  }, [active, watch, attention, snapshots]);

  const onSample = (reading: CameraReading, at: number) => {
    if (!activeRef.current) return;
    const v = watch.observe(
      reading.kind === 'faces' ? { kind: 'faces', count: reading.count, phone: reading.phone, lookingAway: attention.isAway(reading.pose) } : reading,
      at,
    );
    if (v.changed) {
      if (v.changed.from) cbRef.current.onEvent(CLOSES[v.changed.from]);
      if (v.changed.to) cbRef.current.onEvent(OPENS[v.changed.to]);
    }
    setView((prev) => (prev.problem === v.problem && prev.msLeft === v.msLeft ? prev : { problem: v.problem, msLeft: v.msLeft }));
    const video = videoRef.current;
    if (pictureReady(video)) {
      const shot = snapshots.due({ problem: v.problem, pausing: v.pause !== null }, at);
      if (shot) {
        captureFrame(video).then(
          (image) => image && cbRef.current.onSnapshot(shot, image),
          () => {},
        );
      }
    }
    if (v.pause) cbRef.current.onPause(v.pause);
  };
  const cam = useCamera(videoRef, onSample, {
    onUnavailable: () => {
      if (unavailableSent.current) return;
      unavailableSent.current = true;
      cbRef.current.onEvent('PROCTOR_CHECK_UNAVAILABLE');
    },
  });

  const seconds = view.msLeft === null ? null : Math.ceil(view.msLeft / 1000);
  const warning = active && view.problem !== null;
  const shown = view.problem ? WARNINGS[view.problem] : null;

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

      {/* Advice only: sitting too far or too close never pauses the exam. */}
      {active && !warning && cam.status === 'live' && cam.distance !== null && cam.distance !== 'OK' && (
        <div role="status" className="fixed inset-x-4 top-20 z-[150] mx-auto flex max-w-lg items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-sm font-medium text-amber-900 shadow-lg">
          <MoveDiagonal className="h-4 w-4 shrink-0" aria-hidden="true" />
          {cam.distance === 'TOO_FAR' ? 'You are too far away. Move closer to the camera.' : 'You are too close. Move back a little.'}
        </div>
      )}

      {warning && (
        <div role="alert" className="fixed inset-x-4 top-20 z-[150] mx-auto max-w-lg rounded-lg border border-red-300 bg-red-50 px-4 py-3 text-sm text-red-900 shadow-lg">
          <p className="flex items-center gap-2 font-semibold">
            {shown && <shown.icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
            {view.problem === 'CAMERA_LOST' && cam.problem === 'DETECTOR' ? 'We can’t check your camera picture.' : shown?.text}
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
