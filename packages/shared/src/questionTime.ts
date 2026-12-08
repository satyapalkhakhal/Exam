// questionTime.ts
// Time a candidate spent on each question (BRD 2.0: question-wise response time),
// derived from the exam events instead of a separate client timer. Every client
// event carries the question open at the time (the exam screen attaches it), so
// the open question is known at each event; the time between two events goes to
// the question open at the first. Time while the tab is hidden or after the page
// was closed is not counted until the candidate comes back. Pure, so the API
// export and the marking screen compute the same numbers.

export interface QuestionTimeEvent {
  type: string;
  /** The attempt question open when the event happened, if the event names one. */
  questionId: string | null;
  /** Milliseconds since the epoch (the server-synced client time where available). */
  at: number;
}

// Events after which the candidate is not looking at the exam.
const AWAY = new Set(['TAB_HIDDEN', 'PAGE_UNLOAD']);
// Events that mean the candidate is looking at the exam again.
const BACK = new Set(['TAB_VISIBLE', 'QUESTION_VIEWED', 'WINDOW_FOCUS']);

/**
 * Milliseconds per attempt question id. `window.start`/`window.end` clamp every
 * event (start of the attempt; submit time, or the end time when there is none).
 * Questions never opened are absent from the map.
 */
export function questionTimesMs(events: QuestionTimeEvent[], window: { start: number; end: number }): Map<string, number> {
  const out = new Map<string, number>();
  if (!(window.end > window.start)) return out;
  const clamp = (t: number) => Math.min(window.end, Math.max(window.start, t));
  const sorted = events.filter((e) => Number.isFinite(e.at)).sort((a, b) => a.at - b.at);

  let current: string | null = null;
  let present = true;
  let since = window.start;
  const close = (t: number) => {
    if (current !== null && present && t > since) out.set(current, (out.get(current) ?? 0) + (t - since));
  };

  for (const e of sorted) {
    const t = clamp(e.at);
    close(t);
    since = t;
    if (AWAY.has(e.type)) present = false;
    else if (BACK.has(e.type)) present = true;
    if (e.questionId) current = e.questionId;
  }
  close(window.end);
  return out;
}

/** Whole seconds, or null for a question never opened. */
export const toSeconds = (ms: number | undefined): number | null => (ms === undefined ? null : Math.round(ms / 1000));

/** The client time an exam event was recorded with (metadata.clientAt), else the server time. */
export function eventTimeMs(createdAt: Date, metadata: unknown): number {
  const raw = metadata && typeof metadata === 'object' ? (metadata as { clientAt?: unknown }).clientAt : undefined;
  const client = typeof raw === 'string' ? Date.parse(raw) : NaN;
  return Number.isFinite(client) ? client : createdAt.getTime();
}
