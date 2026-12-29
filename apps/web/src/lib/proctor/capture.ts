// src/lib/proctor/capture.ts
// Why: turns the camera preview into the small JPEG that is kept as a snapshot, and sends
// it without ever getting in the way of the exam: a failed upload is retried a few times
// and then dropped.

const MAX_WIDTH = 640;
const QUALITY = 0.7;

export const pictureReady = (video: HTMLVideoElement | null): video is HTMLVideoElement => Boolean(video && video.videoWidth > 0 && video.readyState >= 2);

/** The current frame, not mirrored, at most 640 px wide; null when the browser cannot make it. */
export function captureFrame(video: HTMLVideoElement): Promise<Blob | null> {
  const scale = Math.min(1, MAX_WIDTH / video.videoWidth);
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const ctx = canvas.getContext('2d');
  if (!ctx) return Promise.resolve(null);
  // Drawn at once, so the picture is of this moment even if encoding takes a while.
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY));
}

const RETRY_MS = [5_000, 20_000];

/** Worth another try: offline, a server hiccup or a rate limit. Anything else will fail again. */
export function canRetry(err: unknown): boolean {
  const { status, code } = (err ?? {}) as { status?: number; code?: string };
  if (code === 'STORAGE_NOT_CONFIGURED') return false;
  return status === undefined || status >= 500 || status === 429;
}

export async function sendWithRetry(
  send: () => Promise<unknown>,
  wait: (ms: number) => Promise<void> = (ms) => new Promise((r) => setTimeout(r, ms)),
): Promise<boolean> {
  for (let i = 0; ; i += 1) {
    try {
      await send();
      return true;
    } catch (err) {
      const ms = RETRY_MS[i];
      if (ms === undefined || !canRetry(err)) return false;
      await wait(ms);
    }
  }
}
