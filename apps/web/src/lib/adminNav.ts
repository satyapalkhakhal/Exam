// src/lib/adminNav.ts
// Why: which admin roles see which screens, and where each role lands. Pure so the
// role matrix (SUPER_ADMIN / EVALUATOR / HOD) is unit tested and the route guard, the
// login redirect and the sidebar can never disagree about it. A screen tied to a
// Feature Control feature is shown only while the admin's role has it switched on.

import { AdminRole, FEATURE_KEYS, type FeatureKey } from '@exam/shared';

export interface NavEntry {
  label: string;
  to: string;
  roles: readonly AdminRole[];
  /** Feature Control switch for this screen. */
  feature?: FeatureKey;
  end?: boolean;
}

const SA: readonly AdminRole[] = [AdminRole.SUPER_ADMIN];
/** Dashboard: Super Admin and Evaluator, not HOD. */
const DASH: readonly AdminRole[] = [AdminRole.SUPER_ADMIN, AdminRole.EVALUATOR];
const SA_HOD: readonly AdminRole[] = [AdminRole.SUPER_ADMIN, AdminRole.HOD];
const MARKERS: readonly AdminRole[] = [AdminRole.SUPER_ADMIN, AdminRole.EVALUATOR, AdminRole.HOD];

export const ROLE_GROUPS = { SA, DASH, SA_HOD, MARKERS } as const;

export const NAV_ENTRIES: NavEntry[] = [
  { label: 'Dashboard', to: '/admin', roles: DASH, feature: 'DASHBOARD', end: true },
  { label: 'Candidates', to: '/admin/candidates', roles: SA_HOD, feature: 'CANDIDATES' },
  { label: 'Questions', to: '/admin/questions', roles: SA_HOD, feature: 'QUESTIONS' },
  { label: 'Job profiles & drives', to: '/admin/settings', roles: SA },
  { label: 'Job profiles', to: '/admin/settings', roles: [AdminRole.HOD] },
  { label: 'Colleges', to: '/admin/colleges', roles: SA },
  { label: 'Departments', to: '/admin/departments', roles: SA },
  { label: 'Submissions', to: '/admin/submissions', roles: MARKERS, feature: 'SUBMISSIONS' },
  { label: 'Leaderboard', to: '/admin/leaderboard', roles: SA_HOD, feature: 'LEADERBOARD' },
  { label: 'Candidate feedback', to: '/admin/feedback', roles: SA_HOD, feature: 'FEEDBACK' },
  { label: 'Email templates', to: '/admin/email-templates', roles: SA },
  { label: 'Admin Users', to: '/admin/users', roles: SA },
  { label: 'Integrations', to: '/admin/integrations', roles: SA },
  { label: 'Audit log', to: '/admin/audit', roles: SA },
  { label: 'Feature control', to: '/admin/feature-control', roles: SA },
];

/** `features` omitted = every feature (older API builds, and Super Admin). */
export const navFor = (role: AdminRole, features: readonly FeatureKey[] = FEATURE_KEYS): NavEntry[] =>
  NAV_ENTRIES.filter((e) => e.roles.includes(role) && (!e.feature || features.includes(e.feature)));

/** Where an admin with no screen at all lands (an Evaluator with everything switched off). */
export const NO_ACCESS_PATH = '/admin/no-access';

/** Landing page after sign-in, and where a blocked route bounces to: the first screen the admin has. An HOD has no dashboard. */
export const adminHome = (role: AdminRole, features: readonly FeatureKey[] = FEATURE_KEYS): string => {
  if (role === AdminRole.HOD) return '/admin/settings';
  return navFor(role, features)[0]?.to ?? NO_ACCESS_PATH;
};
