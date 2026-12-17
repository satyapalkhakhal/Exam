// src/lib/decisionRules.ts
// Why: who may qualify a candidate and what the actions are called. Only a department's
// HOD decides its job profile's candidates; the Super Admin decides the ones with no
// department and sees the rest read-only. An interview round is "Selected" / "Rejected".
// Pure so the matrix is unit tested; the API enforces the same rules (HOD_DECIDES).

import { AdminRole, type CandidateResult } from '@exam/shared';

export type DecisionAccess = 'DECIDE' | 'READ_ONLY';

/** `canDecide`: the role has Feature Control's "Shortlist / reject" (Super Admin: always). */
export function decisionAccess(role: AdminRole | undefined, hasDepartment: boolean, canDecide = role === AdminRole.SUPER_ADMIN || role === AdminRole.HOD): DecisionAccess {
  if (!role || !canDecide) return 'READ_ONLY';
  if (role === AdminRole.HOD) return 'DECIDE';
  return hasDepartment ? 'READ_ONLY' : 'DECIDE';
}

/** Verb for the action button / dialog title, and the past participle for the summary. */
export function decisionWords(decision: CandidateResult, interview: boolean): { verb: string; done: string; result: string } {
  if (decision === 'SHORTLISTED') return interview ? { verb: 'Select', done: 'selected', result: 'Selected' } : { verb: 'Shortlist', done: 'shortlisted', result: 'Shortlisted' };
  return { verb: 'Reject', done: 'rejected', result: 'Rejected' };
}

/** Candidate result text as shown in a table. */
export const resultText = (result: CandidateResult, interview: boolean): string => decisionWords(result, interview).result;
