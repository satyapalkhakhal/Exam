// src/types/auth.ts
// Shapes of the /me and verify-otp payloads. CandidateSelf is the shared account-level
// shape (docs/multi-exam.md); per-role data lives in CandidateExamDto.

import type { AdminRole, FeatureKey, CandidateSelf } from '@exam/shared';

export interface AdminSelf {
  id: string;
  name: string;
  email: string;
  role: AdminRole;
  /** The department this admin leads: an HOD's, or a Super Admin's if they lead one; else null. */
  department: { id: string; name: string } | null;
  /** HOD only: a Super Admin let them add off-campus drives. */
  canAddDrives?: boolean;
  /** Features the role has (Feature Control); Super Admin has all. Missing on older API builds. */
  features?: FeatureKey[];
}

export type { CandidateSelf };
