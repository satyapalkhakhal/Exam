// src/lib/analytics.ts
// Why: pure helpers behind the Analytics page (labels, query strings, the top-N box).

import { TOP_LIMIT_DEFAULT, TOP_LIMIT_MAX } from '@exam/shared';

export interface AnalyticsFilter {
  roundId: string;
  driveId?: string;
}

export function analyticsQuery(f: AnalyticsFilter, extra: { limit?: number; page?: number; pageSize?: number; q?: string; tab?: string } = {}): string {
  const p = new URLSearchParams({ roundId: f.roundId });
  if (f.driveId) p.set('driveId', f.driveId);
  for (const [k, v] of Object.entries(extra)) if (v !== undefined && v !== '') p.set(k, String(v));
  return `?${p}`;
}

/** "42.5%", "31 min"; "-" when nothing was measured. */
export const withUnit = (n: number | null, unit: string): string => (n === null ? '-' : `${n}${unit}`);

/** Seconds as "45 s" or "2 min 5 s". */
export function duration(seconds: number | null): string {
  if (seconds === null) return '-';
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m === 0) return `${s} s`;
  return s === 0 ? `${m} min` : `${m} min ${s} s`;
}

/** The typed top-N as a number the API accepts; blank or junk falls back to the default. */
export function topLimit(raw: string): number {
  const n = Number.parseInt(raw, 10);
  return Number.isFinite(n) && n >= 1 ? Math.min(n, TOP_LIMIT_MAX) : TOP_LIMIT_DEFAULT;
}

/** "7 / 10", or "-" when the marks are not in yet. */
export const marksOf = (marks: number | null, max: number | null): string => (marks === null ? '-' : `${marks} / ${max ?? '-'}`);
