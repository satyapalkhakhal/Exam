// src/lib/adminNav.ts
// Why: which admin roles see which screens, and where each role lands. Pure so the
// role matrix (SUPER_ADMIN / EVALUATOR / HOD) is unit tested and the route guard, the
// login redirect and the sidebar can never disagree about it.

import { AdminRole } from '@exam/shared';

export interface NavEntry {
  label: string;
  to: string;
  roles: readonly AdminRole[];
  end?: boolean;
}

const SA: readonly AdminRole[] = [AdminRole.SUPER_ADMIN];
/** Dashboard: Super Admin and Evaluator, not HOD. */
const DASH: readonly AdminRole[] = [AdminRole.SUPER_ADMIN, AdminRole.EVALUATOR];
const SA_HOD: readonly AdminRole[] = [AdminRole.SUPER_ADMIN, AdminRole.HOD];
const MARKERS: readonly AdminRole[] = [AdminRole.SUPER_ADMIN, AdminRole.EVALUATOR, AdminRole.HOD];

export const ROLE_GROUPS = { SA, DASH, SA_HOD, MARKERS } as const;

export const NAV_ENTRIES: NavEntry[] = [
  { label: 'Dashboard', to: '/admin', roles: DASH, end: true },
  { label: 'Candidates', to: '/admin/candidates', roles: SA_HOD },
  { label: 'Questions', to: '/admin/questions', roles: SA_HOD },
  { label: 'Job profiles & drives', to: '/admin/settings', roles: SA },
  { label: 'Job profiles', to: '/admin/settings', roles: [AdminRole.HOD] },
  { label: 'Colleges', to: '/admin/colleges', roles: SA },
  { label: 'Departments', to: '/admin/departments', roles: SA },
  { label: 'Submissions', to: '/admin/submissions', roles: MARKERS },
  { label: 'Leaderboard', to: '/admin/leaderboard', roles: SA_HOD },
  { label: 'Candidate feedback', to: '/admin/feedback', roles: SA_HOD },
  { label: 'Email templates', to: '/admin/email-templates', roles: SA },
  { label: 'Admin Users', to: '/admin/users', roles: SA },
  { label: 'Integrations', to: '/admin/integrations', roles: SA },
  { label: 'Audit log', to: '/admin/audit', roles: SA },
];

export const navFor = (role: AdminRole): NavEntry[] => NAV_ENTRIES.filter((e) => e.roles.includes(role));

/** Landing page after sign-in, and where a blocked route bounces to. An HOD has no dashboard. */
export const adminHome = (role: AdminRole): string => (role === AdminRole.HOD ? '/admin/settings' : '/admin');
