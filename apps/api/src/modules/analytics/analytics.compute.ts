// modules/analytics/analytics.compute.ts
// The numbers of the HR analytics page, as pure functions over plain rows.

import { pausedMs, questionTimesMs, eventTimeMs, type AnalyticsDto, type QuestionAnalyticsDto, type QuestionType, type SpreadDto } from '@exam/shared';

export interface AnalyticsEvent {
  eventType: string;
  questionId: string | null;
  createdAt: Date;
  metadata: unknown;
}

export interface AnalyticsQuestion {
  /** The attempt question (events name this id). */
  id: string;
  questionId: string;
  type: QuestionType;
  text: string;
  maxMarks: number;
  /** MCQ: index in the order shown. */
  correctOption: number | null;
  selectedOption: number | null;
  wordCount: number;
  /** Written: marks of the evaluation, submitted or not. */
  marks: number | null;
}

export interface AnalyticsAttempt {
  startedAt: Date;
  submittedAt: Date | null;
  evaluated: boolean;
  percentage: number | null;
  questions: AnalyticsQuestion[];
  events: AnalyticsEvent[];
}

export interface DriveAttendance {
  candidates: number;
  appeared: number;
  isOpen: boolean;
  windowEnd: Date | null;
}

const round = (n: number, digits: number): number => Math.round(n * 10 ** digits) / 10 ** digits;
const mean = (xs: number[]): number | null => (xs.length === 0 ? null : xs.reduce((a, b) => a + b, 0) / xs.length);

export function spread(xs: number[], digits = 1): SpreadDto {
  if (xs.length === 0) return { lowest: null, average: null, highest: null };
  return { lowest: round(Math.min(...xs), digits), average: round(mean(xs)!, digits), highest: round(Math.max(...xs), digits) };
}

/**
 * Whether nobody can start the drive's exam any more: its window has ended, or it was closed
 * by hand after someone sat it (a drive nobody has started yet has simply not opened).
 */
export const driveIsOver = (d: Pick<DriveAttendance, 'isOpen' | 'windowEnd' | 'appeared'>, now: Date): boolean =>
  (d.windowEnd !== null && now > d.windowEnd) || (!d.isOpen && d.appeared > 0);

export function attendance(drives: DriveAttendance[], now: Date): Pick<AnalyticsDto, 'candidates' | 'appeared' | 'absent' | 'notYetAppeared'> {
  const out = { candidates: 0, appeared: 0, absent: 0, notYetAppeared: 0 };
  for (const d of drives) {
    out.candidates += d.candidates;
    out.appeared += d.appeared;
    out[driveIsOver(d, now) ? 'absent' : 'notYetAppeared'] += d.candidates - d.appeared;
  }
  return out;
}

interface Tally {
  q: AnalyticsQuestion;
  shown: number;
  answered: number;
  correct: number;
  marksPct: number[];
  ms: number[];
}

export function analyse(attempts: AnalyticsAttempt[]): Pick<AnalyticsDto, 'submitted' | 'evaluated' | 'completionMinutes' | 'scorePct' | 'mcq' | 'questions'> {
  const tallies = new Map<string, Tally>();
  const minutes: number[] = [];
  const scores: number[] = [];
  const mcq = { correct: 0, incorrect: 0, unattempted: 0 };
  for (const a of attempts) {
    let times = new Map<string, number>();
    if (a.submittedAt) {
      const window = { start: a.startedAt.getTime(), end: a.submittedAt.getTime() };
      const events = a.events.map((e) => ({ type: e.eventType, questionId: e.questionId, at: eventTimeMs(e.createdAt, e.metadata) }));
      times = questionTimesMs(events, window);
      minutes.push((window.end - window.start - pausedMs(events, window)) / 60_000);
    }
    if (a.evaluated && a.percentage !== null) scores.push(a.percentage);
    for (const q of a.questions) {
      const t = tallies.get(q.questionId) ?? { q, shown: 0, answered: 0, correct: 0, marksPct: [], ms: [] };
      tallies.set(q.questionId, t);
      t.shown += 1;
      const ms = times.get(q.id);
      if (ms !== undefined) t.ms.push(ms);
      if (q.type === 'MCQ') {
        if (q.selectedOption === null) mcq.unattempted += 1;
        else {
          t.answered += 1;
          if (q.selectedOption === q.correctOption) {
            t.correct += 1;
            mcq.correct += 1;
          } else mcq.incorrect += 1;
        }
      } else {
        if (q.wordCount > 0) t.answered += 1;
        if (a.evaluated && q.marks !== null && q.maxMarks > 0) t.marksPct.push((q.marks / q.maxMarks) * 100);
      }
    }
  }
  const questions = [...tallies.values()].map(({ q, shown, answered, correct, marksPct, ms }): QuestionAnalyticsDto => {
    const isMcq = q.type === 'MCQ';
    const avgMarks = mean(marksPct);
    const avgMs = mean(ms);
    return {
      questionId: q.questionId,
      type: q.type,
      text: q.text,
      shown,
      answered,
      correct: isMcq ? correct : null,
      incorrect: isMcq ? answered - correct : null,
      accuracyPct: isMcq && answered > 0 ? round((correct / answered) * 100, 1) : null,
      averageMarksPct: isMcq || avgMarks === null ? null : round(avgMarks, 1),
      averageSeconds: avgMs === null ? null : Math.round(avgMs / 1000),
    };
  });
  return {
    submitted: attempts.length,
    evaluated: attempts.filter((a) => a.evaluated).length,
    completionMinutes: spread(minutes),
    scorePct: spread(scores),
    mcq,
    questions,
  };
}

/** Ranks rows sorted by marks (best first): equal marks share a rank, the next one skips (1, 2, 2, 4). */
export function rankByMarks<T extends { totalMarks: number }>(rows: T[]): (T & { rank: number })[] {
  let rank = 0;
  return rows.map((r, i) => {
    if (i === 0 || r.totalMarks !== rows[i - 1]!.totalMarks) rank = i + 1;
    return { ...r, rank };
  });
}

/** The top `limit`, plus everyone tied with the last of them: there is no tie-break to choose by. */
export const cutTop = <T extends { rank: number }>(ranked: T[], limit: number): T[] => ranked.filter((r) => r.rank <= limit);
