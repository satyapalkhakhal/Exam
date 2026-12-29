// src/lib/leaveWatch.ts
// Why: decides when to warn a candidate who leaves the exam (BRD 2.0 live warnings), kept
// free of the browser so it is unit tested. Switching tab also takes the window's focus, so
// both signals belong to one "leave", counted once. A blink of lost focus (a browser prompt,
// a notification) is not a leave; a hidden tab always is. The activity log keeps every raw
// event regardless, so its totals can be higher than the count shown here.

export type LeaveKind = 'TAB' | 'WINDOW';

export interface LeaveWarning {
  kind: LeaveKind;
  /** How many times the candidate has left so far, this one included. */
  count: number;
  /** Whole seconds away, at least 1; null until they are back. */
  awaySeconds: number | null;
}

/** Focus lost for less than this, with the exam still visible, is ignored. */
export const FOCUS_GRACE_MS = 1_000;

export interface LeaveWatchOptions {
  initialCount?: number;
  onWarning(w: LeaveWarning): void;
  now?: () => number;
  timers?: { setTimeout(fn: () => void, ms: number): unknown; clearTimeout(h: unknown): void };
}

export function createLeaveWatch({ initialCount = 0, onWarning, now = Date.now, timers }: LeaveWatchOptions) {
  const t = timers ?? {
    setTimeout: (fn: () => void, ms: number) => globalThis.setTimeout(fn, ms),
    clearTimeout: (h: unknown) => globalThis.clearTimeout(h as ReturnType<typeof setTimeout>),
  };
  let count = initialCount;
  let awaySince: number | null = null;
  let kind: LeaveKind | null = null; // set once this leave has been counted
  let grace: unknown = null;

  const stopGrace = () => {
    if (grace !== null) t.clearTimeout(grace);
    grace = null;
  };
  const warn = (k: LeaveKind) => {
    stopGrace();
    if (kind === null) count += 1;
    kind = k;
    onWarning({ kind: k, count, awaySeconds: null });
  };
  const reset = () => {
    stopGrace();
    awaySince = null;
    kind = null;
  };

  return {
    /** Call on every visibility or focus change with how things are now. */
    update({ hidden, focused }: { hidden: boolean; focused: boolean }) {
      if (hidden || !focused) {
        awaySince ??= now();
        if (hidden) {
          if (kind !== 'TAB') warn('TAB');
        } else if (kind === null && grace === null) {
          grace = t.setTimeout(() => warn('WINDOW'), FOCUS_GRACE_MS);
        }
        return;
      }
      if (awaySince !== null && kind !== null) {
        onWarning({ kind, count, awaySeconds: Math.max(1, Math.round((now() - awaySince) / 1000)) });
      }
      reset();
    },
    /** Forget the current leave without a warning (exam paused or over), and on unmount. */
    reset,
  };
}

export function leaveWarningText(w: LeaveWarning): { title: string; body: string } {
  const title = w.kind === 'TAB' ? 'You switched away from the exam tab' : 'You left the exam window';
  const away = w.awaySeconds === null ? '' : `You were away for ${w.awaySeconds} second${w.awaySeconds === 1 ? '' : 's'}. `;
  const times = w.count === 1 ? 'This is the first time.' : `You have now left the exam ${w.count} times.`;
  return { title, body: `${away}${times}` };
}
