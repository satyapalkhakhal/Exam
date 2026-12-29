// src/lib/adminNav.ts
// Why: which screens an admin sees, and where they land. Every screen but Feature
// Control is a Feature Control feature: shown while the admin's role has it on
// (Super Admin: always). Pure so it is unit tested and the route guard, the login
// redirect and the sidebar can never disagree about it.

import { AdminRole, FEATURE_KEYS, type FeatureKey } from '@exam/shared';

export interface NavEntry {
  label: string;
  to: string;
  /** Feature Control: shown while the admin's role has any of these. */
  features: readonly FeatureKey[];
  /** Set only where a screen is not a switchable feature (Feature Control: Super Admin). */
  roles?: readonly AdminRole[];
  end?: boolean;
}

const SA: readonly AdminRole[] = [AdminRole.SUPER_ADMIN];

export const NAV_ENTRIES: NavEntry[] = [
  { label: 'Dashboard', to: '/admin', features: ['DASHBOARD'], end: true },
  { label: 'Candidates', to: '/admin/candidates', features: ['CANDIDATES'] },
  { label: 'Questions', to: '/admin/questions', features: ['QUESTIONS', 'QUESTION_IMPORT'] },
  { label: 'Job profiles', to: '/admin/settings', features: ['JOB_PROFILES', 'DRIVES'] },
  { label: 'Colleges', to: '/admin/colleges', features: ['COLLEGES'] },
  { label: 'Departments', to: '/admin/departments', features: ['DEPARTMENTS'] },
  { label: 'Submissions', to: '/admin/submissions', features: ['SUBMISSIONS'] },
  { label: 'Paused exams', to: '/admin/paused-exams', features: ['PROCTORING'] },
  { label: 'Leaderboard', to: '/admin/leaderboard', features: ['LEADERBOARD'] },
  { label: 'Analytics', to: '/admin/analytics', features: ['ANALYTICS'] },
  { label: 'Security reports', to: '/admin/security', features: ['SECURITY_REPORTS'] },
  { label: 'Candidate feedback', to: '/admin/feedback', features: ['FEEDBACK'] },
  { label: 'Email templates', to: '/admin/email-templates', features: ['EMAIL_TEMPLATES'] },
  { label: 'Admin Users', to: '/admin/users', features: ['ADMIN_USERS'] },
  { label: 'Integrations', to: '/admin/integrations', features: ['INTEGRATIONS'] },
  { label: 'Audit log', to: '/admin/audit', features: ['AUDIT_LOG'] },
  { label: 'Feature control', to: '/admin/feature-control', features: [], roles: SA },
];

/** `features` omitted = every feature (older API builds, and Super Admin). */
export const navFor = (role: AdminRole, features: readonly FeatureKey[] = FEATURE_KEYS): NavEntry[] =>
  NAV_ENTRIES.filter((e) => (e.roles ? e.roles.includes(role) : e.features.some((f) => features.includes(f)))).map((e) =>
    e.to === '/admin/settings' && features.includes('DRIVES') ? { ...e, label: 'Job profiles & drives' } : e,
  );

/** Where an admin with no screen at all lands. */
export const NO_ACCESS_PATH = '/admin/no-access';

/** Landing page after sign-in, and where a blocked route bounces to: the first screen the admin has. */
export const adminHome = (role: AdminRole, features: readonly FeatureKey[] = FEATURE_KEYS): string => {
  const screens = navFor(role, features);
  // An HOD starts on their job profiles, as before Feature Control.
  if (role === AdminRole.HOD && screens.some((e) => e.to === '/admin/settings')) return '/admin/settings';
  return screens[0]?.to ?? NO_ACCESS_PATH;
};
