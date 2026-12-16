// src/api/admin/feedback.ts
// Why: the candidate-feedback report (Super Admin; an HOD is scoped to their department by the
// API) and its CSV export, a plain GET link the browser downloads with the session cookie.

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { apiFetch } from '@/lib/api';
import { feedbackQueryString } from '@/lib/feedback';
import type { FeedbackListDto } from '@exam/shared';

export interface FeedbackFilters {
  jobRoleId?: string;
  driveId?: string;
}

export function useFeedbackReport(f: FeedbackFilters, page: number, pageSize: number) {
  return useQuery({
    queryKey: ['admin', 'feedback', f.jobRoleId ?? '', f.driveId ?? '', page, pageSize],
    queryFn: () => apiFetch<FeedbackListDto>('admin', `/feedback${feedbackQueryString({ ...f, page, pageSize })}`),
    placeholderData: keepPreviousData,
  });
}

export const feedbackCsvUrl = (f: FeedbackFilters) => `/api/admin/feedback/export.csv${feedbackQueryString(f)}`;
