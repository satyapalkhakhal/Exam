// schemas/candidates.ts
// Zod contracts and DTOs for candidate management, shared by the API and the
// admin forms. normalizeMobile lives here so the import parser and the edit
// form accept exactly the same mobile formats (design §6.1).

import { z } from 'zod';
import { JOB_PROFILE_TYPES, type JobProfileType } from './drives.js';
import type { ProjectKind, RoundType } from '../enums.js';
import type { ResumeInfoDto } from './auth.js';
import type { ProjectSubmissionDto } from './candidateExams.js';

/**
 * Exam progress, the only statuses written. Being evaluated (marks confirmed) is not a
 * status: it is read from the attempt's submitted evaluation and shown under Result
 * (user decision 2026-11-16), so the status keeps saying how the exam ended.
 */
export const CANDIDATE_PROGRESS_STATUSES = ['NOT_STARTED', 'IN_PROGRESS', 'SUBMITTED', 'AUTO_SUBMITTED'] as const;
/** Every DB value: EVALUATED / SHORTLISTED / REJECTED survive only on old history rows. */
const CANDIDATE_STATUSES = [...CANDIDATE_PROGRESS_STATUSES, 'EVALUATED', 'SHORTLISTED', 'REJECTED'] as const;
export type CandidateStatus = (typeof CANDIDATE_STATUSES)[number];

/** HR's outcome for an application, kept apart from its exam progress (status). */
export const CANDIDATE_RESULTS = ['SHORTLISTED', 'REJECTED'] as const;
export type CandidateResult = (typeof CANDIDATE_RESULTS)[number];

/** Strips a +91 / 91 / 0 prefix and separators; null unless 10 digits starting 6-9. */
export function normalizeMobile(raw: string): string | null {
  let s = raw.replace(/[\s\-()]/g, '');
  if (s.startsWith('+91')) s = s.slice(3);
  else if (s.length === 12 && s.startsWith('91')) s = s.slice(2);
  else if (s.length === 11 && s.startsWith('0')) s = s.slice(1);
  return /^[6-9]\d{9}$/.test(s) ? s : null;
}

/**
 * Where the candidate came from. CAMPUS = a college drive; LINKEDIN and
 * INTERNAL_REFERENCE are off-campus hires, for whom academic details are optional.
 */
export const CANDIDATE_SOURCES = ['CAMPUS', 'LINKEDIN', 'INTERNAL_REFERENCE'] as const;
export type CandidateSource = (typeof CANDIDATE_SOURCES)[number];
export const CANDIDATE_SOURCE_LABELS: Record<CandidateSource, string> = {
  CAMPUS: 'Campus',
  LINKEDIN: 'LinkedIn',
  INTERNAL_REFERENCE: 'Internal reference',
};
/** What the source detail holds for each source (form label). */
export const CANDIDATE_SOURCE_DETAIL_LABELS: Record<CandidateSource, string | null> = {
  CAMPUS: null,
  LINKEDIN: 'LinkedIn profile URL',
  INTERNAL_REFERENCE: 'Referred by (name / employee code)',
};

/** Length caps shared by the edit form and the import parser. */
export const CANDIDATE_NAME_MAX = 150;
export const CANDIDATE_TEXT_MAX = 200;

const name = z.string().trim().min(2).max(CANDIDATE_NAME_MAX);
const email = z
  .string()
  .trim()
  .toLowerCase()
  .email()
  .max(254)
  // The API only ever shows masked addresses (a****z@x); one must never be saved back.
  .refine((v) => !v.includes('*'), 'Click Show to see and edit the full email');
const mobile = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const m = normalizeMobile(v);
    if (m === null) ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a 10-digit Indian mobile number' });
    return m ?? '';
  });
const optText = z.string().trim().max(CANDIDATE_TEXT_MAX).nullable();
const pct = z.number().min(0).max(100).nullable();
const cpi = z.number().min(0).max(10).nullable();
const source = z.enum(CANDIDATE_SOURCES);
const sourceDetail = z.string().trim().max(500).nullable();

// One candidate added by hand from the admin panel; same fields and rules as an import row.
export const CandidateCreateSchema = z.object({
  fullName: name,
  email,
  mobile: mobile.nullable().optional(),
  rollNumber: optText.optional(),
  xPercentage: pct.optional(),
  xiiPercentage: pct.optional(),
  majorCpi: cpi.optional(),
  discipline: optText.optional(),
  programme: optText.optional(),
  source: source.default('CAMPUS'),
  sourceDetail: sourceDetail.optional(),
  driveId: z.string().uuid(),
});
export type CandidateCreateInput = z.infer<typeof CandidateCreateSchema>;

// Multipart form fields arrive as strings. updateExisting=true lets the import move
// existing (not yet started) candidates of the chosen drive and refresh their details.
export const CandidateImportPreviewBodySchema = z.object({
  driveId: z.string().uuid(),
  updateExisting: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});
export type CandidateImportPreviewBody = z.infer<typeof CandidateImportPreviewBodySchema>;

export const CandidateUpdateSchema = z
  .object({
    fullName: name.optional(),
    email: email.optional(),
    mobile: mobile.nullable().optional(),
    rollNumber: optText.optional(),
    xPercentage: pct.optional(),
    xiiPercentage: pct.optional(),
    majorCpi: cpi.optional(),
    discipline: optText.optional(),
    programme: optText.optional(),
    source: source.optional(),
    sourceDetail: sourceDetail.optional(),
    driveId: z.string().uuid().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update' });
export type CandidateUpdateInput = z.infer<typeof CandidateUpdateSchema>;

/**
 * Move several candidates into one drive. Within the same round anyone can move
 * (the questions are the same); into another round only those who have not started.
 */
export const CANDIDATE_BULK_MAX = 1000;
/** "Add to another drive": a second entry for the same person; their details are copied by the server. */
export const CandidateAddToDriveSchema = z.object({ driveId: z.string().uuid() }).strict();

export const CandidateMoveToDriveSchema = z.object({
  candidateIds: z
    .array(z.string().uuid())
    .min(1, 'Select at least one candidate')
    .max(CANDIDATE_BULK_MAX, `At most ${CANDIDATE_BULK_MAX} candidates at a time`)
    .transform((ids) => [...new Set(ids)]),
  driveId: z.string().uuid(),
});
export type CandidateMoveToDriveInput = z.infer<typeof CandidateMoveToDriveSchema>;

export type CandidateMoveSkipReason = 'STARTED' | 'SAME_DRIVE' | 'NOT_FOUND' | 'SAME_ROUND_BATCH';
export interface CandidateMoveResultDto {
  updated: number;
  skipped: { candidateId: string; candidateCode: string | null; fullName: string | null; reason: CandidateMoveSkipReason }[];
}

export const CandidateEligibilitySchema = z.object({ eligible: z.boolean() });
export const CandidateLocationExemptSchema = z.object({
  exempt: z.boolean(),
  reason: z.string().trim().min(3).max(500),
});
export const CandidateResetSchema = z.object({ reason: z.string().trim().min(10).max(500) });

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

export const CANDIDATE_SORT_KEYS = ['fullName', 'majorCpi', 'xPercentage', 'xiiPercentage', 'createdAt', 'timeTaken', 'marks'] as const;
/**
 * Result filter. EVALUATED = marks confirmed, no decision yet; NOT_EVALUATED = marks not
 * confirmed (includes not started); NONE = no decision (either of those), kept for old links.
 */
export const CANDIDATE_RESULT_FILTERS = ['SHORTLISTED', 'REJECTED', 'EVALUATED', 'NOT_EVALUATED', 'NONE'] as const;
const pctMin = z.coerce.number().min(0).max(100).optional();
export const CandidateListQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  jobRoleId: z.string().uuid().optional(),
  roundId: z.string().uuid().optional(),
  collegeId: z.string().uuid().optional(),
  driveId: z.string().uuid().optional(),
  /** Campus dashboard links (spec 2026-11-11): the drive's batch and the round number across profiles. */
  batch: z.string().trim().min(1).max(60).optional(),
  roundNumber: z.coerce.number().int().min(1).max(20).optional(),
  jobProfileType: z.enum(JOB_PROFILE_TYPES).optional(),
  source: z.enum(CANDIDATE_SOURCES).optional(),
  status: z.enum(CANDIDATE_PROGRESS_STATUSES).optional(),
  result: z.enum(CANDIDATE_RESULT_FILTERS).optional(),
  flagged: bool.optional(),
  /** The person has a resume in our storage (true) or not (false). */
  hasResume: bool.optional(),
  /** Minimums: a row with no value in that column is excluded once a minimum is set. */
  xMin: pctMin,
  xiiMin: pctMin,
  cpiMin: z.coerce.number().min(0).max(10).optional(),
  /** Exam marks as a percentage of max marks; only evaluated attempts have one. */
  marksPctMin: pctMin,
  sort: z.enum(CANDIDATE_SORT_KEYS).default('createdAt'),
  dir: z.enum(['asc', 'desc']).default('desc'),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
});
export type CandidateListQuery = z.infer<typeof CandidateListQuerySchema>;

export const CandidateDetailQuerySchema = z.object({
  activityPage: z.coerce.number().int().min(1).default(1),
});
export type CandidateDetailQuery = z.infer<typeof CandidateDetailQuerySchema>;

export interface CandidateRowDto {
  id: string;
  candidateCode: string;
  fullName: string;
  email: string;
  mobile: string | null;
  rollNumber: string | null;
  xPercentage: number | null;
  xiiPercentage: number | null;
  majorCpi: number | null;
  discipline: string | null;
  programme: string | null;
  source: CandidateSource;
  sourceDetail: string | null;
  jobRoleId: string;
  jobRoleName: string;
  jobProfileType: JobProfileType;
  driveId: string;
  driveDisplayName: string;
  roundNumber: number;
  roundType: RoundType;
  /** PROJECT rounds: something has been handed in. */
  projectSubmitted: boolean;
  collegeShortCode: string;
  status: CandidateStatus;
  result: CandidateResult | null;
  eligible: boolean;
  locationExempt: boolean;
  flagCount: number;
  createdAt: string;
  /** The person (account) has a resume in our storage. */
  hasResume: boolean;
}

/** The current (non-reset) attempt of a list row. Marks stay null until its evaluation is submitted. */
export interface CandidateExamStatsDto {
  startedAt: string;
  submittedAt: string | null;
  answeredCount: number;
  questionCount: number;
  totalMarks: number | null;
  maxMarks: number;
  percentage: number | null;
  /** The evaluation is submitted (marks confirmed); shown as "Evaluated" under Result. */
  evaluated: boolean;
}

export interface CandidateListItemDto extends CandidateRowDto {
  exam: CandidateExamStatsDto | null;
  /** Other candidates who started within 100 m and ±2 h; null without a start location. */
  nearbyCount: number | null;
  /** The same person's entries for other job profiles (other rounds of this one are in the candidate's profile). */
  otherApplications: { driveDisplayName: string; status: CandidateStatus; result: CandidateResult | null }[];
}

/** One round of a person's application to a job profile, as listed in their profile. */
export interface CandidateRoundDto {
  /** The candidate id of this round's entry. */
  id: string;
  candidateCode: string;
  roundNumber: number;
  roundName: string | null;
  roundType: RoundType;
  status: CandidateStatus;
  result: CandidateResult | null;
  resultAt: string | null;
  projectSubmitted: boolean;
  eligible: boolean;
  /** Closed automatically because an earlier round rejected the person. */
  closedByRejection: boolean;
  /** Where the person stands now. */
  current: boolean;
  evaluated: boolean;
  /** Only once the evaluation is submitted. */
  totalMarks: number | null;
  maxMarks: number | null;
  percentage: number | null;
}

type StageInput = Pick<CandidateRowDto, 'roundType' | 'projectSubmitted' | 'status'> & { evaluated: boolean; result: CandidateResult | null };

/** How far the person is in this round, whatever the decision. */
export function roundProgressText(r: StageInput): string {
  if (r.roundType === 'INTERVIEW') return r.result ? 'Interview done' : 'Interview pending';
  if (r.roundType === 'PROJECT') return r.projectSubmitted ? 'Project submitted' : 'Project not submitted';
  if (r.evaluated) return 'Evaluated';
  if (r.status === 'NOT_STARTED') return 'Not started';
  return r.status === 'IN_PROGRESS' ? 'In progress' : 'Submitted';
}

/** Where a person stands, in one phrase: "Round 3: Interview pending", "Rejected in Round 2". */
export function currentStatusText(r: StageInput & { roundNumber: number }): string {
  if (r.result === 'REJECTED') return `Rejected in Round ${r.roundNumber}`;
  if (r.result === 'SHORTLISTED') return r.roundType === 'INTERVIEW' ? `Selected in Round ${r.roundNumber}` : `Round ${r.roundNumber}: Shortlisted`;
  return `Round ${r.roundNumber}: ${roundProgressText(r)}`;
}

/** Every candidate matching the list filters (for "select all matching"), capped at CANDIDATE_BULK_MAX. */
export interface CandidateMatchingIdsDto {
  ids: string[];
  total: number;
  driveIdById: Record<string, string>;
}

export interface CandidateLoginLogDto {
  id: string;
  kind: 'LOGIN' | 'START';
  createdAt: string;
  permission: string;
  latitude: number | null;
  longitude: number | null;
  accuracyM: number | null;
  ip: string;
  browser: string;
  os: string;
  deviceType: string;
}

/** The exam engine's review evidence (design §7.2a, §7.4); signals for HR, never a verdict. */
export interface CandidateFlagsDto {
  integrity: { pasteAttempts: number; bulkInsert: number; tabHidden: number; blur: number; ipChanges: number };
  location: (
    | { code: 'LOGIN_START_DISTANCE'; km: number }
    | { code: 'NEARBY_CANDIDATES'; withCandidateIds: string[]; meters: number }
    | { code: 'SHARED_IP'; ip: string; count: number }
  )[];
  /** Other candidates who started within 100 m and ±2 h; null without a granted start location. */
  nearbyCount: number | null;
}

export interface CandidateDetailDto {
  candidate: CandidateRowDto & { extra: Record<string, string> };
  /** The round type of this application's drive: a PROJECT round has a submission instead of an attempt. */
  roundType: RoundType;
  /** PROJECT rounds: CODE (zip / GitHub) or DOCUMENT (one document). */
  projectKind: ProjectKind;
  /** The person's resume (one per account); downloaded through GET /admin/candidates/:id/resume. */
  resume: ResumeInfoDto | null;
  /** PROJECT rounds: the submission; zip downloaded through GET /admin/candidates/:id/project.zip. */
  project: ProjectSubmissionDto | null;
  loginLogs: CandidateLoginLogDto[];
  attempt: { id: string; status: string; startedAt: string; submittedAt: string | null; evaluated: boolean } | null;
  activity: { items: { id: string; type: string; createdAt: string; detail: unknown }[]; total: number; page: number; pageSize: number };
  flags: CandidateFlagsDto;
  /** Every round of this person's application to this job profile, in round order (this entry included). */
  rounds: CandidateRoundDto[];
  /** The same person's entries for other job profiles. */
  otherApplications: { id: string; candidateCode: string; jobRole: { id: string; name: string }; driveDisplayName: string; status: string; result: CandidateResult | null }[];
  /** A row whose fromResult differs from toResult is a result change (decision, or cleared by a reopen/reset). */
  history: {
    id: string; fromStatus: string | null; toStatus: string; fromResult: CandidateResult | null; toResult: CandidateResult | null;
    reason: string | null; actorName: string | null; createdAt: string;
  }[];
}

export interface CandidateImportRow {
  row: number;
  fullName: string;
  email: string;
  mobile: string | null;
  rollNumber: string | null;
}
