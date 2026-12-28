// schemas/exam.ts
// Zod contracts for the candidate exam engine (design §7.4–§7.6), shared by the
// API (validation) and the exam screen. The server owns the clock and the
// session: every save and event batch carries the attempt-session id issued by
// start/resume, and saves carry a client sequence so late ones are ignored.

import { z } from 'zod';
import { LocationPermissionSchema, LocationStageSchema } from './auth.js';

/** The hard limit on one answer, in UTF-16 code units (what a textarea's maxLength counts). */
export const ANSWER_MAX_CHARS = 20_000;
export const EXAM_EVENTS_MAX_BATCH = 50;

export const EXAM_EVENT_TYPES = [
  'QUESTION_VIEWED',
  'PASTE_ATTEMPT',
  'COPY_ATTEMPT',
  'CUT_ATTEMPT',
  'DROP_ATTEMPT',
  'CONTEXT_MENU',
  'TAB_HIDDEN',
  'TAB_VISIBLE',
  'WINDOW_BLUR',
  'WINDOW_FOCUS',
  'PAGE_UNLOAD',
  'NETWORK_OFFLINE',
  'NETWORK_ONLINE',
  // Camera proctoring (docs/camera-proctoring.md): the face or the camera went missing / came back.
  'FACE_MISSING',
  'FACE_VISIBLE',
  'CAMERA_LOST',
  'CAMERA_RESTORED',
  // Looking away, a phone, a second person: seen / over. The last one: a check could not run.
  'LOOKING_AWAY',
  'LOOKING_BACK',
  'PHONE_DETECTED',
  'PHONE_GONE',
  'MULTIPLE_PEOPLE',
  'ONE_PERSON_AGAIN',
  'PROCTOR_CHECK_UNAVAILABLE',
] as const;
export const ExamEventTypeSchema = z.enum(EXAM_EVENT_TYPES);
export type ExamEventType = z.infer<typeof ExamEventTypeSchema>;

const sessionId = z.string().min(1).max(100);
const INT32_MAX = 2_147_483_647;

// The start location is the same capture as at login; `stage` may be sent and
// is ignored (the server always records EXAM_START).
export const ExamStartSchema = z.object({
  location: z
    .object({
      stage: LocationStageSchema.optional(),
      permission: LocationPermissionSchema,
      latitude: z.number().min(-90).max(90).optional(),
      longitude: z.number().min(-180).max(180).optional(),
      accuracyM: z.number().min(0).max(1_000_000).optional(),
    })
    .superRefine((v, ctx) => {
      if (v.permission !== 'GRANTED') return;
      if (v.latitude === undefined) ctx.addIssue({ code: 'custom', path: ['latitude'], message: 'latitude is required when permission is GRANTED' });
      if (v.longitude === undefined) ctx.addIssue({ code: 'custom', path: ['longitude'], message: 'longitude is required when permission is GRANTED' });
    }),
});
export type ExamStartInput = z.infer<typeof ExamStartSchema>;

export const SaveAnswerSchema = z.object({
  sessionId,
  clientSeq: z.number().int().min(1).max(INT32_MAX),
  text: z.string().max(ANSWER_MAX_CHARS),
  typedChars: z.number().int().min(0).max(INT32_MAX),
  /** Characters brought back by Undo/Redo, up to what was deleted: counts toward growth, not the typing rate. */
  restoredChars: z.number().int().min(0).max(INT32_MAX).optional(),
  intervalMs: z.number().int().min(0).max(INT32_MAX),
  markedForReview: z.boolean().optional(),
  visited: z.boolean().optional(),
});
export type SaveAnswerInput = z.infer<typeof SaveAnswerSchema>;

/** An MCQ choice: the option index in the order this candidate sees them, or null to clear. */
export const SaveChoiceSchema = z.object({
  sessionId,
  clientSeq: z.number().int().min(1).max(INT32_MAX),
  selectedOption: z.number().int().min(0).max(3).nullable(),
  markedForReview: z.boolean().optional(),
  visited: z.boolean().optional(),
});
export type SaveChoiceInput = z.infer<typeof SaveChoiceSchema>;

export const AttemptQuestionParamsSchema = z.object({ attemptQuestionId: z.string().uuid() });

const METADATA_MAX_JSON = 2_000;
export const ExamEventsSchema = z.object({
  sessionId,
  events: z
    .array(
      z.object({
        type: ExamEventTypeSchema,
        questionId: z.string().uuid().optional(),
        at: z.string().datetime({ offset: true }),
        metadata: z
          .record(z.unknown())
          .optional()
          .refine((m) => m === undefined || JSON.stringify(m).length <= METADATA_MAX_JSON, 'metadata is too large'),
      }),
    )
    .min(1)
    .max(EXAM_EVENTS_MAX_BATCH),
});
export type ExamEventsInput = z.infer<typeof ExamEventsSchema>;

export const SubmitExamSchema = z.object({ sessionId });

// ---- camera proctoring (docs/camera-proctoring.md) ----

/** Why the exam paused: seen by the camera check for the whole grace period of that reason. */
export const PROCTOR_PAUSE_REASONS = ['FACE_MISSING', 'CAMERA_LOST', 'LOOKING_AWAY', 'PHONE_DETECTED', 'MULTIPLE_PEOPLE'] as const;
export type ProctorPauseReason = (typeof PROCTOR_PAUSE_REASONS)[number];
export const PROCTOR_PAUSE_LABELS: Record<ProctorPauseReason, string> = {
  FACE_MISSING: 'Face not visible to the camera',
  CAMERA_LOST: 'Camera disconnected or blocked',
  LOOKING_AWAY: 'Looking away from the screen',
  PHONE_DETECTED: 'Phone in view',
  MULTIPLE_PEOPLE: 'More than one person in view',
};
/**
 * Seconds each problem may last before the exam pauses. Strict by decision (2026-12-23):
 * the candidate must keep looking at the screen. A lost camera gets longer, since it is
 * usually a technical fault. The phone check runs less often, so 3 s is about 3 sightings.
 */
export const PROCTOR_PAUSE_GRACE_SECONDS: Record<ProctorPauseReason, number> = {
  FACE_MISSING: 2,
  LOOKING_AWAY: 2,
  MULTIPLE_PEOPLE: 2,
  PHONE_DETECTED: 3,
  CAMERA_LOST: 10,
};

export const ExamPauseSchema = z.object({ sessionId, reason: z.enum(PROCTOR_PAUSE_REASONS) }).strict();
export type ExamPauseInput = z.infer<typeof ExamPauseSchema>;

/** HOD / Super Admin resuming or ending a paused exam: an optional note for the record. */
export const ProctorDecisionSchema = z.object({ note: z.string().trim().max(500).optional() }).strict();
export type ProctorDecisionInput = z.infer<typeof ProctorDecisionSchema>;

// ---- camera snapshots ----
export const PROCTOR_SNAPSHOT_KINDS = ['START', 'PERIODIC', 'VIOLATION'] as const;
export type ProctorSnapshotKind = (typeof PROCTOR_SNAPSHOT_KINDS)[number];
/** One picture every this many seconds while all is well. */
export const PROCTOR_SNAPSHOT_EVERY_SECONDS = 90;
/** A 640x480 JPEG is about 40 KB; anything far above that is not one of ours. */
export const PROCTOR_SNAPSHOT_MAX_BYTES = 300 * 1024;

/** The text fields sent with the picture (multipart, file field "file"). */
export const ProctorSnapshotSchema = z
  .object({ sessionId, kind: z.enum(PROCTOR_SNAPSHOT_KINDS), reason: z.enum(PROCTOR_PAUSE_REASONS).optional() })
  .strict()
  .refine((v) => (v.kind === 'VIOLATION') === (v.reason !== undefined), { message: 'A reason is needed for a violation, and only then', path: ['reason'] });
export type ProctorSnapshotInput = z.infer<typeof ProctorSnapshotSchema>;

export interface ProctorSnapshotDto {
  id: string;
  attemptId: string;
  kind: ProctorSnapshotKind;
  reason: ProctorPauseReason | null;
  takenAt: string;
}

/** The snapshots of one attempt, oldest first. A reset attempt keeps its own. */
export interface AttemptSnapshotsDto {
  attemptId: string;
  status: string;
  startedAt: string;
  snapshots: ProctorSnapshotDto[];
}

/** One paused exam on the HOD's "Paused exams" list. */
export interface PausedExamDto {
  attemptId: string;
  candidateId: string;
  candidateCode: string;
  fullName: string;
  jobRole: string;
  roundNumber: number;
  driveName: string;
  reason: ProctorPauseReason;
  pausedAt: string;
  remainingMs: number;
  pauseCount: number;
  /** The newest violation picture, to judge the pause by; null when there is none. */
  snapshotId: string | null;
}

export interface ExamAnswerState {
  text: string;
  wordCount: number;
  /** MCQ: the chosen option (index in the shown order) or null; always null for written. */
  selectedOption: number | null;
  clientSeq: number;
  markedForReview: boolean;
  visited: boolean;
  /** ISO time of the last accepted save; null when the answer was never saved. */
  lastSavedAt: string | null;
}

export interface ExamQuestionState {
  attemptQuestionId: string;
  order: number;
  type: 'WRITTEN' | 'MCQ';
  text: string;
  /** MCQ: the 4 options in this candidate's order; [] for written. Never says which is correct. */
  options: string[];
  maxMarks: number;
  answer: ExamAnswerState;
}

export interface ExamState {
  attemptId: string;
  /** Only returned by start and resume. */
  sessionId?: string;
  status: 'IN_PROGRESS' | 'PAUSED' | 'SUBMITTED' | 'AUTO_SUBMITTED';
  serverNow: string;
  startedAt: string;
  endsAt: string;
  durationMinutes: number;
  /** Marks lost per wrong MCQ answer (0 = none), shown to the candidate. */
  mcqNegativeMarks: number;
  /** Set while camera proctoring has paused the exam: the timer is frozen at remainingMs. */
  pause: ExamPauseState | null;
  /** Camera proctoring is on: the exam screen watches the camera and pauses when the face is gone. */
  cameraRequired: boolean;
  questions: ExamQuestionState[];
}

export interface ExamPauseState {
  reason: ProctorPauseReason;
  pausedAt: string;
  /** Exam time left when it paused; the candidate gets exactly this back on resume. */
  remainingMs: number;
}

/** The candidate's own receipt after the exam: times and counts only, never answers or marks. */
export interface ExamSummaryDto {
  status: 'IN_PROGRESS' | 'PAUSED' | 'SUBMITTED' | 'AUTO_SUBMITTED';
  submitType: 'MANUAL' | 'AUTO' | 'PROCTOR' | null;
  startedAt: string;
  submittedAt: string | null;
  questionCount: number;
  answeredCount: number;
  /**
   * MCQ instant result (BRD 2.0): the auto-marked MCQ score, shown to the candidate as soon as
   * the exam is submitted. null while in progress or when the exam has no MCQs. Written answers
   * are marked later and are not included.
   */
  mcqResult: McqResultDto | null;
  /** True once the candidate has sent the post-exam feedback for this attempt (BRD 2.0). */
  feedbackGiven: boolean;
}

export interface McqResultDto {
  /** After any negative marking; can be below 0. */
  marks: number;
  maxMarks: number;
  /** 0-100, from max(0, marks). */
  percentage: number;
  total: number;
  correct: number;
  wrong: number;
  unanswered: number;
  /** True when the exam also has written questions (marked later). */
  hasWritten: boolean;
}

export type SaveAnswerResult = { accepted: true; serverNow: string; lastSavedAt: string } | { accepted: false; reason: 'STALE' };
