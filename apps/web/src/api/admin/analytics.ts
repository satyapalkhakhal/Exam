// src/api/admin/analytics.ts
// Why: HR analytics of a test round and its top candidates (an HOD is scoped by the API).

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { AnalyticsDto, CandidateReportDto, CandidateReportListDto, TopCandidatesDto } from '@exam/shared';
import { apiFetch } from '@/lib/api';
import { analyticsQuery, type AnalyticsFilter } from '@/lib/analytics';

export function useAnalytics(f: AnalyticsFilter) {
  return useQuery({
    queryKey: ['admin', 'analytics', f.roundId, f.driveId ?? ''],
    enabled: Boolean(f.roundId),
    queryFn: () => apiFetch<AnalyticsDto>('admin', `/analytics${analyticsQuery(f)}`),
  });
}

export function useTopCandidates(f: AnalyticsFilter, limit: number) {
  return useQuery({
    queryKey: ['admin', 'analytics', 'top', f.roundId, f.driveId ?? '', limit],
    enabled: Boolean(f.roundId),
    queryFn: () => apiFetch<TopCandidatesDto>('admin', `/analytics/top${analyticsQuery(f, { limit })}`),
    // Keep the list while only the limit changes; never show another round's candidates.
    placeholderData: (prev, q) => (q?.queryKey[3] === f.roundId && q.queryKey[4] === (f.driveId ?? '') ? keepPreviousData(prev) : undefined),
  });
}

export const topCsvUrl = (f: AnalyticsFilter, limit: number) => `/api/admin/analytics/top.csv${analyticsQuery(f, { limit })}`;

export function useCandidateReports(f: AnalyticsFilter, opts: { q: string; page: number; pageSize: number }) {
  return useQuery({
    queryKey: ['admin', 'analytics', 'report', f.roundId, f.driveId ?? '', opts],
    enabled: Boolean(f.roundId),
    queryFn: () => apiFetch<CandidateReportListDto>('admin', `/analytics/report${analyticsQuery(f, opts)}`),
  });
}

export function useCandidateReport(candidateId: string) {
  return useQuery({
    queryKey: ['admin', 'analytics', 'candidate', candidateId],
    queryFn: () => apiFetch<CandidateReportDto>('admin', `/analytics/candidates/${encodeURIComponent(candidateId)}/report`),
  });
}

export const reportDownloadUrl = (f: AnalyticsFilter, format: 'xlsx' | 'csv') => `/api/admin/analytics/report.${format}${analyticsQuery(f)}`;
export const candidateReportXlsxUrl = (candidateId: string) => `/api/admin/analytics/candidates/${encodeURIComponent(candidateId)}/report.xlsx`;
