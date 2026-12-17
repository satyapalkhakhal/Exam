// src/lib/useHasFeature.ts
// Whether the signed-in admin's role has a Feature Control feature (Super Admin: all).
// The API enforces the same switches; this only hides controls that would be refused.

import { FEATURE_KEYS, type FeatureKey } from '@exam/shared';
import { useAdminAuth } from '@/stores/adminAuth';

export function useHasFeature(feature: FeatureKey): boolean {
  return useAdminAuth((s) => {
    const a = s.admin;
    if (!a) return false;
    if (a.role === 'SUPER_ADMIN') return true;
    return (a.features ?? FEATURE_KEYS).includes(feature);
  });
}
