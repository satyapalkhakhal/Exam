// src/api/candidate/feedback.ts
// Why: the optional post-exam feedback call. 409 FEEDBACK_EXISTS means it was already sent
// (another tab, a retry), which for the candidate is the same as success. The code is compared
// as a string because the shared ErrorCode union may not list it yet.

import { useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch, ApiError } from '@/lib/api';
import type { ExamFeedbackInput, ExamSummaryDto } from '@exam/shared';
import { examsKey } from './exam';

export function useSubmitFeedback(applicationId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: ExamFeedbackInput) => {
      try {
        await apiFetch<{ ok: true }>('candidate', `/exams/${encodeURIComponent(applicationId)}/feedback`, { method: 'POST', json: body });
      } catch (e) {
        if (!(e instanceof ApiError && (e.code as string) === 'FEEDBACK_EXISTS')) throw e;
      }
    },
    onSuccess: () => {
      qc.setQueryData<ExamSummaryDto>([...examsKey, 'summary', applicationId], (old) => (old ? { ...old, feedbackGiven: true } : old));
      void qc.invalidateQueries({ queryKey: [...examsKey, 'summary', applicationId] });
    },
  });
}
