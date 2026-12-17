// src/lib/useCanEmail.ts
// Whether the signed-in admin may email candidates: Feature Control's "Send emails"
// (Super Admin always; an HOD while it is switched on, own department only).

import { useAdminAuth } from '@/stores/adminAuth';

export function useCanEmail(): boolean {
  return useAdminAuth((s) => {
    const a = s.admin;
    if (!a) return false;
    if (a.role === 'SUPER_ADMIN') return true;
    return a.role === 'HOD' && (a.features?.includes('CANDIDATE_EMAILS') ?? false);
  });
}
