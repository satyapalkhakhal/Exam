// src/api/admin/featureControl.ts
// Feature Control (Super Admin): the per-role feature switches, and ATS screening on / off.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AtsSettingDto, FeatureControlDto, FeatureSwitchInput } from '@exam/shared';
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

const atsKey = ['admin', 'ats-setting'] as const;

export function useAtsSetting() {
  return useQuery({ queryKey: atsKey, queryFn: () => apiFetch<AtsSettingDto>('admin', '/ats-setting') });
}

export function useSetAts() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) => apiFetch<AtsSettingDto>('admin', '/ats-setting', { method: 'PUT', json: { enabled } }),
    onSuccess: async (s) => {
      qc.setQueryData(atsKey, s);
      // Candidate pages say whether the exam is visible.
      await qc.invalidateQueries({ queryKey: ['admin', 'candidates'] });
    },
  });
}
