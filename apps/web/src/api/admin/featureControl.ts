// src/api/admin/featureControl.ts
// Feature Control (Super Admin): the per-role feature switches.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { FeatureControlDto, FeatureSwitchInput } from '@exam/shared';
import { apiFetch } from '@/lib/api';

const key = ['admin', 'feature-control'] as const;

export function useFeatureControl() {
  return useQuery({ queryKey: key, queryFn: () => apiFetch<FeatureControlDto>('admin', '/feature-control') });
}

export function useSetFeature() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: FeatureSwitchInput) => apiFetch<FeatureControlDto>('admin', '/feature-control', { method: 'PUT', json: input }),
    onSuccess: (m) => qc.setQueryData(key, m),
  });
}
