// src/api/admin/proctoring.ts
// Why: camera proctoring (docs/camera-proctoring.md): the exams paused right now (an HOD
// gets only their own department's) and the resume / end decision. The list is polled, since
// a candidate is sitting in front of a stopped exam until someone acts.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AttemptSnapshotsDto, PausedExamDto } from '@exam/shared';
import { apiFetch, apiFetchBlob } from '@/lib/api';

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

export function useCandidateSnapshots(candidateId: string) {
  return useQuery({
    queryKey: ['admin', 'proctoring', 'snapshots', candidateId],
    queryFn: () => apiFetch<AttemptSnapshotsDto[]>('admin', `/proctoring/candidates/${candidateId}/snapshots`),
    staleTime: 60_000, // each load is audited
  });
}

const toDataUrl = (blob: Blob) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result as string);
    r.onerror = () => reject(new Error('Could not read the picture'));
    r.readAsDataURL(blob);
  });

/**
 * One picture as a data: URL. Fetched rather than linked in <img src>, so an expired
 * session is renewed like any other call; the site's CSP allows data: but not blob: images.
 */
export function useSnapshotImage(attemptId: string, id: string) {
  return useQuery({
    queryKey: ['admin', 'proctoring', 'snapshot-image', id],
    queryFn: () => apiFetchBlob('admin', `/proctoring/attempts/${attemptId}/snapshots/${id}/image`).then(toDataUrl),
    staleTime: Infinity,
  });
}
