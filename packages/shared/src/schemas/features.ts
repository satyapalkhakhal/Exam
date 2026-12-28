// Feature Control: which admin role may use which feature. Super Admin always has
// every feature (it is the role that controls this page, so it can never lock itself
// out); Feature Control itself is never delegated. HOD and Evaluator have a switch for
// every feature. Defaults are the access each role had before Feature Control existed,
// plus candidate emails for HODs. Department-scoped features stay limited to an HOD's
// own department; the others reach every department. The API enforces the switches;
// the admin UI only hides what is off.

import { z } from 'zod';

export const FEATURE_KEYS = [
  'DASHBOARD',
  'CANDIDATES',
  'CANDIDATE_IMPORT',
  'DECISIONS',
  'CANDIDATE_EMAILS',
  'QUESTIONS',
  'QUESTION_IMPORT',
  'JOB_PROFILES',
  'DRIVES',
  'COLLEGES',
  'DEPARTMENTS',
  'SUBMISSIONS',
  'PROCTORING',
  'REOPEN_MARKING',
  'AI_MARKING',
  'LEADERBOARD',
  'ANALYTICS',
  'SECURITY_REPORTS',
  'EXPORTS',
  'FEEDBACK',
  'EMAIL_TEMPLATES',
  'ADMIN_USERS',
  'INTEGRATIONS',
  'AUDIT_LOG',
] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

/** Roles whose features Super Admin switches. */
export const CONTROLLED_ROLES = ['HOD', 'EVALUATOR'] as const;
export type ControlledRole = (typeof CONTROLLED_ROLES)[number];

export interface FeatureDef {
  key: FeatureKey;
  label: string;
  description: string;
  /** Default per role: what the role could do before Feature Control existed (plus emails for HODs). */
  defaults: Record<ControlledRole, boolean>;
  /** Turning it on gives a role Super-Admin-level reach (the page asks to confirm). */
  sensitive?: boolean;
}

const OFF = { HOD: false, EVALUATOR: false };
const HOD_ONLY = { HOD: true, EVALUATOR: false };

export const FEATURES: readonly FeatureDef[] = [
  { key: 'DASHBOARD', label: 'Dashboard', description: 'Overview counts for every drive', defaults: { HOD: false, EVALUATOR: true } },
  { key: 'CANDIDATES', label: 'Candidates', description: 'View and edit candidates, resumes, ATS and projects (HOD: own department)', defaults: HOD_ONLY },
  { key: 'CANDIDATE_IMPORT', label: 'Add & import candidates', description: 'Add one candidate or import a spreadsheet (HOD: own department)', defaults: HOD_ONLY },
  { key: 'DECISIONS', label: 'Shortlist / reject', description: 'Record results and the ATS override (HOD: own department)', defaults: HOD_ONLY },
  { key: 'CANDIDATE_EMAILS', label: 'Send emails', description: 'Email candidates from a template (HOD: own department)', defaults: HOD_ONLY },
  { key: 'QUESTIONS', label: 'Questions', description: 'Add, edit, order and unlock round questions (HOD: own department)', defaults: HOD_ONLY },
  { key: 'QUESTION_IMPORT', label: 'Question import', description: 'Import questions from Excel, CSV, Word or PDF (HOD: own department)', defaults: HOD_ONLY },
  { key: 'JOB_PROFILES', label: 'Job profiles', description: 'Create and edit job profiles, JDs and rounds (HOD: own department)', defaults: HOD_ONLY },
  { key: 'DRIVES', label: 'Drives', description: 'List, edit and promote drives across all colleges', defaults: OFF },
  { key: 'COLLEGES', label: 'Colleges', description: 'Add and edit colleges', defaults: OFF },
  { key: 'DEPARTMENTS', label: 'Departments', description: 'Add and edit departments', defaults: OFF },
  { key: 'SUBMISSIONS', label: 'Submissions', description: 'Mark exam answers and projects', defaults: { HOD: true, EVALUATOR: true } },
  { key: 'PROCTORING', label: 'Camera proctoring', description: 'Resume or end exams paused by the camera, and review snapshots (HOD: own department)', defaults: HOD_ONLY },
  { key: 'REOPEN_MARKING', label: 'Reopen marking', description: 'Reopen a submitted evaluation for changes', defaults: OFF },
  { key: 'AI_MARKING', label: 'AI marking', description: 'Run AI evaluation and accept AI marks', defaults: OFF },
  { key: 'LEADERBOARD', label: 'Leaderboard', description: 'Ranked results per drive (HOD: own department)', defaults: HOD_ONLY },
  { key: 'ANALYTICS', label: 'Analytics', description: 'Attendance, scores, question accuracy and the top candidates of a round across colleges (HOD: own department)', defaults: HOD_ONLY },
  { key: 'SECURITY_REPORTS', label: 'Security reports', description: 'Suspicious activity, shared networks, nearby starts and device changes in a round (HOD: own department)', defaults: HOD_ONLY },
  { key: 'EXPORTS', label: 'Result exports', description: 'Download results and activity XLSX/CSV for a drive', defaults: OFF },
  { key: 'FEEDBACK', label: 'Candidate feedback', description: 'Read feedback candidates leave after the exam (HOD: own department)', defaults: HOD_ONLY },
  { key: 'EMAIL_TEMPLATES', label: 'Email templates', description: 'Edit, reset and test-send email templates', defaults: OFF },
  { key: 'ADMIN_USERS', label: 'Admin users', description: 'Add and edit HODs and Evaluators (never Super Admins)', defaults: OFF, sensitive: true },
  { key: 'INTEGRATIONS', label: 'Integrations', description: 'SMS, email and AI provider settings and keys', defaults: OFF, sensitive: true },
  { key: 'AUDIT_LOG', label: 'Audit log', description: 'Every admin action across all departments', defaults: OFF, sensitive: true },
];

export type FeatureMatrix = Record<ControlledRole, Partial<Record<FeatureKey, boolean>>>;

/** The stored switches over the defaults: what each role has now. */
export function resolveFeatures(stored: Partial<FeatureMatrix> | null | undefined): Record<ControlledRole, Record<FeatureKey, boolean>> {
  const out = {} as Record<ControlledRole, Record<FeatureKey, boolean>>;
  for (const role of CONTROLLED_ROLES) {
    out[role] = {} as Record<FeatureKey, boolean>;
    for (const f of FEATURES) {
      const saved = stored?.[role]?.[f.key];
      out[role][f.key] = typeof saved === 'boolean' ? saved : f.defaults[role];
    }
  }
  return out;
}

/** Features a role has now; Super Admin has them all. */
export function featuresFor(role: string, stored: Partial<FeatureMatrix> | null | undefined): FeatureKey[] {
  if (role === 'SUPER_ADMIN') return [...FEATURE_KEYS];
  if (!(CONTROLLED_ROLES as readonly string[]).includes(role)) return [];
  const m = resolveFeatures(stored)[role as ControlledRole];
  return FEATURE_KEYS.filter((k) => m[k]);
}

export const FeatureSwitchSchema = z
  .object({
    role: z.enum(CONTROLLED_ROLES),
    /** One feature, or omit for "All on / All off" on the role. */
    feature: z.enum(FEATURE_KEYS).optional(),
    enabled: z.boolean(),
  })
  .strict();
export type FeatureSwitchInput = z.infer<typeof FeatureSwitchSchema>;

export interface FeatureControlDto {
  features: { key: FeatureKey; label: string; description: string; sensitive: boolean; roles: Record<ControlledRole, boolean> }[];
  updatedAt: string | null;
}
