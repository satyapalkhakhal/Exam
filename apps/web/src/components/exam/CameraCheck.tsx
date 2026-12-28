// src/components/exam/CameraCheck.tsx
// Why: camera proctoring step 2 (docs/camera-proctoring.md). Before Start the candidate
// sees their own camera, and Start stays disabled until exactly one face is seen, near enough for a clear picture. A blocked camera
// gets plain instructions; allowing it in the browser starts the camera without a reload.

import { useEffect, useRef } from 'react';
import { Camera, CameraOff, CheckCircle2, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { useCamera, type CameraProblem } from '@/lib/proctor/useCamera';

const HELP: Record<CameraProblem, string> = {
  DENIED:
    'Camera access is blocked for this site. Click the camera (or lock) icon in the address bar, allow the camera, then click Try again.',
  NOT_FOUND: 'No camera was found. Connect a webcam, then click Try again.',
  IN_USE: 'Your camera is being used by another app (for example Zoom, Teams or Meet). Close it, then click Try again.',
  UNSUPPORTED: 'This browser cannot use the camera. Open the exam in the latest Chrome, Edge or Firefox.',
  DETECTOR:
    'Your camera works, but this browser cannot check for your face. Turn on hardware (graphics) acceleration in the browser settings and restart it, or use another browser or computer.',
  ERROR: 'We could not start your camera. Check it is connected and not covered, then click Try again.',
};

export function CameraCheck({ onReadyChange }: { onReadyChange: (ready: boolean) => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const cam = useCamera(videoRef);
  const faceSeen = cam.status === 'live' && (cam.detectorFailed || (cam.faces === 1 && cam.distance === 'OK'));

  const onReadyRef = useRef(onReadyChange);
  onReadyRef.current = onReadyChange;
  useEffect(() => onReadyRef.current(faceSeen), [faceSeen]);
  useEffect(() => () => onReadyRef.current(false), []);

  let line: React.ReactNode;
  if (cam.status === 'failed' && cam.problem) {
    line = (
      <span className="flex items-start gap-2 text-destructive">
        <CameraOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" /> {HELP[cam.problem]}
      </span>
    );
  } else if (cam.status === 'starting') {
    line = (
      <span className="flex items-center gap-2 text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Starting your camera… Allow camera access if your browser asks.
      </span>
    );
  } else if (faceSeen) {
    line = (
      <span className="flex items-center gap-2 font-medium text-emerald-700">
        <CheckCircle2 className="h-4 w-4" aria-hidden="true" /> Your face is clear and at a good distance. You can start.
      </span>
    );
  } else {
    line = (
      <span className="flex items-center gap-2 text-amber-800">
        <Camera className="h-4 w-4" aria-hidden="true" /> {cam.faces === null ? 'Checking the camera…' : (cam.faces ?? 0) > 1 ? 'More than one person is in view. You must be alone.' : cam.distance === 'TOO_FAR' ? 'You are too far away. Move closer to the camera.' : cam.distance === 'TOO_CLOSE' ? 'You are too close. Move back a little.' : 'We can’t see your face. Sit in front of the camera in good light.'}
      </span>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Camera check</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 text-sm">
        <p className="text-muted-foreground">
          Your camera stays on during the exam. It takes pictures at the start, every 90 seconds and whenever it sees a problem; these are stored and seen only by the hiring team. No video or sound is recorded. Sit alone, about a bent arm’s length (elbow to fingertips, 40–50 cm) from the screen, put your phone away, and keep your face and eyes on the screen. Looking away or down for 2 seconds, or again and again, pauses the exam until your HOD resumes it.
        </p>
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <div className="relative aspect-[4/3] w-full max-w-[16rem] overflow-hidden rounded-lg border bg-muted">
            {/* Mirrored, like a mirror: what candidates expect from a front camera. */}
            <video ref={videoRef} className="h-full w-full -scale-x-100 object-cover" muted playsInline autoPlay aria-label="Your camera" />
          </div>
          <div className="space-y-2" aria-live="polite">
            {line}
            {cam.status === 'failed' && (
              <Button type="button" variant="outline" size="sm" onClick={cam.retry}>
                Try again
              </Button>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
