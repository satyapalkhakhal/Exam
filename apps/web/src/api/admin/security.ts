// src/api/admin/security.ts
// Why: the security report of a test round (an HOD is scoped by the API).

import { useQuery } from '@tanstack/react-query';
import type { SecurityReportDto } from '@exam/shared';
import { apiFetch } from '@/lib/api';
import { analyticsQuery, type AnalyticsFilter } from '@/lib/analytics';

export function useSecurityReport(f: AnalyticsFilter) {
  return useQuery({
    queryKey: ['admin', 'security', f.roundId, f.driveId ?? ''],
    enabled: Boolean(f.roundId),
    queryFn: () => apiFetch<SecurityReportDto>('admin', `/security${analyticsQuery(f)}`),
  });
}

export const securityXlsxUrl = (f: AnalyticsFilter) => `/api/admin/security.xlsx${analyticsQuery(f)}`;
