// modules/analytics/candidateReport.compute.ts
// The consolidated candidate report (BRD 2.0) as pure functions: order and rank of a round's
// candidates, one candidate's figures and questions, and the download sheets.

import {
  REPORT_EXAM_STATUS_LABELS,
  collegeCodeOf,
  eventTimeMs,
  pausedMs,
  questionTimesMs,
  toSeconds,
  type CandidateReportDto,
  type CandidateReportQuestionDto,
  type CandidateReportRowDto,
  type ReportExamStatus,
} from '@exam/shared';
import { num } from '../evaluation/evaluation.mapper.js';
import type { SheetSpec } from '../results/index.js';
import { driveIsOver, rankByMarks, type AnalyticsEvent } from './analytics.compute.js';
import type { ReportCandidate, ReportIndexRow } from './analytics.repository.js';

export interface Ranked extends ReportIndexRow {
  rank: number | null;
  examStatus: ReportExamStatus;
}

const STATUS_ORDER = Object.keys(REPORT_EXAM_STATUS_LABELS) as ReportExamStatus[];

/** Evaluated candidates best first with their rank, then the rest by exam status; `rows` come in candidate code order. */
export function rankRound(rows: ReportIndexRow[], now: Date): { rows: Ranked[]; evaluated: number } {
  const appeared = new Map<string, number>();
  for (const r of rows) if (r.attemptStatus) appeared.set(r.driveId, (appeared.get(r.driveId) ?? 0) + 1);
  const withStatus = rows.map((r) => ({
    ...r,
    examStatus: r.attemptStatus ?? (driveIsOver({ isOpen: r.isOpen, windowEnd: r.windowEnd, appeared: appeared.get(r.driveId) ?? 0 }, now) ? ('ABSENT' as const) : ('NOT_YET_APPEARED' as const)),
  }));
  const marked = withStatus.flatMap((r) => (r.totalMarks === null ? [] : [{ ...r, totalMarks: r.totalMarks }])).sort((a, b) => b.totalMarks - a.totalMarks);
  const rest = withStatus.filter((r) => r.totalMarks === null).sort((a, b) => STATUS_ORDER.indexOf(a.examStatus) - STATUS_ORDER.indexOf(b.examStatus));
  return { rows: [...rankByMarks(marked), ...rest.map((r) => ({ ...r, rank: null }))], evaluated: marked.length };
}

export interface BuiltReport {
  row: CandidateReportRowDto;
  questions: CandidateReportQuestionDto[];
}

const round = (n: number, digits: number): number => Math.round(n * 10 ** digits) / 10 ** digits;
const sum = (xs: number[]): number => round(xs.reduce((a, b) => a + b, 0), 2);

export function buildReport(c: ReportCandidate, place: Pick<Ranked, 'rank' | 'examStatus'>, events: AnalyticsEvent[]): BuiltReport {
  const a = c.attempts[0];
  const submitted = a?.submittedAt ? a : null;
  const evaluated = submitted?.evaluation?.status === 'SUBMITTED';
  let times = new Map<string, number>();
  let minutesTaken: number | null = null;
  if (a && a.submittedAt) {
    const window = { start: a.startedAt.getTime(), end: a.submittedAt.getTime() };
    const marks = events.map((e) => ({ type: e.eventType, questionId: e.questionId, at: eventTimeMs(e.createdAt, e.metadata) }));
    times = questionTimesMs(marks, window);
    minutesTaken = round((window.end - window.start - pausedMs(marks, window)) / 60_000, 1);
  }
  const questions = (submitted?.questions ?? []).map((q): CandidateReportQuestionDto => {
    const isMcq = q.typeSnapshot === 'MCQ';
    const picked = q.answer?.selectedOption ?? null;
    const answered = isMcq ? picked !== null : (q.answer?.wordCount ?? 0) > 0;
    return {
      order: q.order,
      type: q.typeSnapshot,
      text: q.textSnapshot,
      outcome: !answered ? 'UNATTEMPTED' : !isMcq ? 'ANSWERED' : picked === q.correctSnapshot ? 'CORRECT' : 'INCORRECT',
      marks: isMcq ? num(q.autoMarks) : evaluated ? num(q.evaluation?.marks ?? null) : null,
      aiMarks: isMcq ? null : num(q.aiScores[0]?.marks ?? null),
      maxMarks: num(q.maxMarksSnapshot) ?? 0,
      seconds: toSeconds(times.get(q.id)),
      comment: evaluated ? (q.evaluation?.comment ?? null) : null,
    };
  });
  const mcq = questions.filter((q) => q.type === 'MCQ');
  const written = questions.filter((q) => q.type !== 'MCQ');
  const count = (outcome: CandidateReportQuestionDto['outcome']) => mcq.filter((q) => q.outcome === outcome).length;
  const correct = count('CORRECT');
  const incorrect = count('INCORRECT');
  const ai = written.flatMap((q) => (q.aiMarks === null ? [] : [q.aiMarks]));
  const row: CandidateReportRowDto = {
    candidateId: c.id,
    candidateCode: c.candidateCode,
    fullName: c.fullName,
    rollNumber: c.rollNumber,
    programme: c.programme,
    discipline: c.discipline,
    xPercentage: num(c.xPercentage),
    xiiPercentage: num(c.xiiPercentage),
    majorCpi: num(c.majorCpi),
    collegeShortCode: collegeCodeOf(c.drive.college),
    batch: c.drive.batch,
    examStatus: place.examStatus,
    evaluated,
    result: c.result,
    rank: place.rank,
    submittedAt: submitted?.submittedAt?.toISOString() ?? null,
    minutesTaken,
    questionCount: questions.length,
    answeredCount: questions.filter((q) => q.outcome !== 'UNATTEMPTED').length,
    mcqCorrect: mcq.length > 0 ? correct : null,
    mcqIncorrect: mcq.length > 0 ? incorrect : null,
    mcqUnattempted: mcq.length > 0 ? count('UNATTEMPTED') : null,
    mcqAccuracyPct: correct + incorrect > 0 ? round((correct / (correct + incorrect)) * 100, 1) : null,
    mcqMarks: submitted && mcq.length > 0 ? num(submitted.mcqMarks) : null,
    mcqMaxMarks: submitted ? (num(submitted.mcqMaxMarks) ?? 0) : 0,
    writtenMaxMarks: sum(written.map((q) => q.maxMarks)),
    aiMarks: written.length > 0 && ai.length === written.length ? sum(ai) : null,
    examinerMarks: evaluated && written.length > 0 ? sum(written.map((q) => q.marks ?? 0)) : null,
    totalMarks: evaluated ? num(submitted!.totalMarks) : null,
    maxMarks: submitted ? num(submitted.maxMarks) : null,
    percentage: evaluated ? num(submitted!.percentage) : null,
  };
  return { row, questions };
}

const OUTCOME_LABELS: Record<CandidateReportQuestionDto['outcome'], string> = { CORRECT: 'Correct', INCORRECT: 'Incorrect', ANSWERED: 'Answered', UNATTEMPTED: 'Unattempted' };
const RESULT_LABELS = { SHORTLISTED: 'Shortlisted', REJECTED: 'Rejected' } as const;

export interface SheetRow extends BuiltReport {
  email: string;
  mobile: string | null;
}

export function summarySheet(round: Pick<CandidateReportDto, 'jobRoleName' | 'roundNumber'>, rows: SheetRow[]): SheetSpec {
  const headers = [
    'Rank', 'Candidate code', 'Name', 'Email', 'Mobile', 'Roll number', 'Job profile', 'Round', 'College', 'Batch', 'Programme', 'Discipline', 'X %', 'XII %', 'Major CPI',
    'Exam status', 'Evaluated', 'Result', 'Submitted at', 'Time taken (min)', 'Questions', 'Answered', 'MCQ correct', 'MCQ incorrect', 'MCQ unattempted', 'MCQ accuracy %',
    'MCQ marks', 'MCQ max', 'AI marks (written)', 'Examiner marks (written)', 'Written max', 'Total', 'Max', 'Percentage',
  ];
  return {
    name: 'Candidates',
    columns: headers.map((header) => ({ header })),
    rows: rows.map(({ row: r, email, mobile }) => [
      r.rank, r.candidateCode, r.fullName, email, mobile, r.rollNumber, round.jobRoleName, round.roundNumber, r.collegeShortCode, r.batch, r.programme, r.discipline, r.xPercentage, r.xiiPercentage, r.majorCpi,
      REPORT_EXAM_STATUS_LABELS[r.examStatus], r.evaluated ? 'Yes' : 'No', r.result ? RESULT_LABELS[r.result] : null, r.submittedAt ? new Date(r.submittedAt) : null, r.minutesTaken, r.questionCount, r.answeredCount,
      r.mcqCorrect, r.mcqIncorrect, r.mcqUnattempted, r.mcqAccuracyPct, r.mcqMarks, r.mcqMaxMarks, r.aiMarks, r.examinerMarks, r.writtenMaxMarks, r.totalMarks, r.maxMarks, r.percentage,
    ]),
  };
}

/** One row per candidate and question, in the order that candidate saw them. */
export function questionSheet(rows: SheetRow[]): SheetSpec {
  return {
    name: 'Questions',
    columns: [
      { header: 'Candidate code', width: 18 }, { header: 'Name', width: 28 }, { header: 'Question no.' }, { header: 'Type' }, { header: 'Question', width: 60 }, { header: 'Outcome' },
      { header: 'Marks' }, { header: 'AI marks' }, { header: 'Max' }, { header: 'Time (s)' }, { header: 'Examiner comment', width: 50 },
    ],
    rows: rows.flatMap(({ row: r, questions }) =>
      questions.map((q) => [r.candidateCode, r.fullName, q.order, q.type === 'MCQ' ? 'MCQ' : 'Written', q.text, OUTCOME_LABELS[q.outcome], q.marks, q.aiMarks, q.maxMarks, q.seconds, q.comment]),
    ),
  };
}
