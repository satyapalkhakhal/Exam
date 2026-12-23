// src/api/admin/proctoring.ts
// Why: camera proctoring (docs/camera-proctoring.md): the exams paused right now (an HOD
// gets only their own department's) and the resume / end decision. The list is polled, since
// a candidate is sitting in front of a stopped exam until someone acts.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { PausedExamDto } from '@exam/shared';
import { apiFetch } from '@/lib/api';

export const pausedExamsKey = ['admin', 'proctoring', 'paused'] as const;
const POLL_MS = 15_000;

export function usePausedExams(enabled = true) {
  return useQuery({
    queryKey: pausedExamsKey,
    queryFn: () => apiFetch<PausedExamDto[]>('admin', '/proctoring/paused'),
    enabled,
    refetchInterval: POLL_MS,
  });
}

export type ProctorDecision = 'resume' | 'end';

export function useDecidePausedExam() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ attemptId, decision, note }: { attemptId: string; decision: ProctorDecision; note: string }) =>
      apiFetch<{ attemptId: string; status: string }>('admin', `/proctoring/attempts/${attemptId}/${decision}`, {
        method: 'POST',
        json: note ? { note } : {},
      }),
    // Also after a refusal: "not paused" means someone else has already decided.
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: pausedExamsKey });
      void qc.invalidateQueries({ queryKey: ['admin', 'candidates'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'submissions'] });
    },
  });
}
