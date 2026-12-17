// Feature Control: which admin role may use which feature. Super Admin always has
// every feature (it is the role that controls this page, so it can never lock itself
// out). Each other role has a switch per feature it can be given; a role a feature
// does not support (no department scoping for it yet) shows no switch. Defaults are
// the access each role had before Feature Control existed, plus candidate emails for
// HODs. The API enforces the switches; the admin UI only hides what is off.

import { z } from 'zod';

export const FEATURE_KEYS = [
  'DASHBOARD',
  'CANDIDATES',
  'CANDIDATE_EMAILS',
  'QUESTIONS',
  'SUBMISSIONS',
  'LEADERBOARD',
  'FEEDBACK',
] as const;
export type FeatureKey = (typeof FEATURE_KEYS)[number];

/** Roles whose features Super Admin switches. */
export const CONTROLLED_ROLES = ['HOD', 'EVALUATOR'] as const;
export type ControlledRole = (typeof CONTROLLED_ROLES)[number];

export interface FeatureDef {
  key: FeatureKey;
  label: string;
  description: string;
  /** Default per controlled role; a role missing here cannot be given the feature. */
  defaults: Partial<Record<ControlledRole, boolean>>;
}

export const FEATURES: readonly FeatureDef[] = [
  { key: 'DASHBOARD', label: 'Dashboard', description: 'Overview counts for every drive', defaults: { EVALUATOR: true } },
  { key: 'CANDIDATES', label: 'Candidates', description: 'View and edit candidates, resumes, ATS and shortlist/reject decisions (HOD: own department)', defaults: { HOD: true } },
  { key: 'CANDIDATE_EMAILS', label: 'Send emails', description: 'Email candidates from a template (HOD: own department)', defaults: { HOD: true } },
  { key: 'QUESTIONS', label: 'Questions', description: 'Add, import and edit round questions (HOD: own department)', defaults: { HOD: true } },
  { key: 'SUBMISSIONS', label: 'Submissions', description: 'Mark exam answers and projects', defaults: { HOD: true, EVALUATOR: true } },
  { key: 'LEADERBOARD', label: 'Leaderboard', description: 'Ranked results per drive (HOD: own department)', defaults: { HOD: true } },
  { key: 'FEEDBACK', label: 'Candidate feedback', description: 'Read feedback candidates leave after the exam (HOD: own department)', defaults: { HOD: true } },
];

export type FeatureMatrix = Record<ControlledRole, Partial<Record<FeatureKey, boolean>>>;

/** The stored switches over the defaults: what each role has now. */
export function resolveFeatures(stored: Partial<FeatureMatrix> | null | undefined): Record<ControlledRole, Record<FeatureKey, boolean>> {
  const out = {} as Record<ControlledRole, Record<FeatureKey, boolean>>;
  for (const role of CONTROLLED_ROLES) {
    out[role] = {} as Record<FeatureKey, boolean>;
    for (const f of FEATURES) {
      const supported = f.defaults[role] !== undefined;
      const saved = stored?.[role]?.[f.key];
      out[role][f.key] = supported && (typeof saved === 'boolean' ? saved : f.defaults[role]!);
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
  features: { key: FeatureKey; label: string; description: string; roles: Partial<Record<ControlledRole, boolean>> }[];
  updatedAt: string | null;
}
