// src/api/candidate/uploads.ts
// Why: resume upload (every candidate) and project submissions (PROJECT rounds),
// spec 2026-12-02. Files go up with XMLHttpRequest because fetch has no upload
// progress, and a 100 MB zip on a slow connection needs a progress bar. An
// expired access cookie is refreshed once (via /me, which runs the normal
// refresh) and the upload is retried.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ApiResponse, ProjectSubmissionDto, ResumeInfoDto } from '@exam/shared';
import { ApiError, apiFetch } from '@/lib/api';
import { useCandidateAuth } from '@/stores/candidateAuth';
import { examsKey } from './exam';

export const RESUME_MAX_BYTES = 5 * 1024 * 1024;
export const RESUME_ACCEPT = '.pdf,.doc,.docx';

function sendOnce<T>(path: string, form: FormData, onProgress?: (loaded: number, total: number) => void): Promise<{ status: number; data?: T; error?: ApiError }> {
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', `/api/candidate${path}`);
    xhr.withCredentials = true;
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onProgress?.(e.loaded, e.total);
    };
    xhr.onload = () => {
      let payload: ApiResponse<T> | null = null;
      try {
        payload = JSON.parse(xhr.responseText) as ApiResponse<T>;
      } catch {
        payload = null;
      }
      if (payload?.success) return resolve({ status: xhr.status, data: payload.data });
      const err = payload && !payload.success
        ? new ApiError(xhr.status, payload.error.code, payload.error.message, payload.error.details)
        : new ApiError(xhr.status, xhr.status === 413 ? 'PAYLOAD_TOO_LARGE' : 'INTERNAL_ERROR', xhr.status === 413 ? 'The file is too large.' : 'The upload failed. Try again.');
      resolve({ status: xhr.status, error: err });
    };
    xhr.onerror = () => resolve({ status: 0, error: new ApiError(503, 'INTERNAL_ERROR', 'The upload was interrupted. Check your connection and try again.') });
    xhr.send(form);
  });
}

/** PUT a multipart file with upload progress; one session refresh + retry on 401. */
export async function uploadFile<T>(path: string, file: Blob, fileName: string, onProgress?: (loaded: number, total: number) => void): Promise<T> {
  const form = () => {
    const f = new FormData();
    f.append('file', file, fileName);
    return f;
  };
  let res = await sendOnce<T>(path, form(), onProgress);
  if (res.status === 401) {
    await apiFetch('candidate', '/me').catch(() => undefined);
    res = await sendOnce<T>(path, form(), onProgress);
  }
  if (res.error) throw res.error;
  return res.data as T;
}

// ---- resume -----------------------------------------------------------------------

export function useUploadResume() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ file, onProgress }: { file: File; onProgress?: (loaded: number, total: number) => void }) =>
      uploadFile<ResumeInfoDto>('/resume', file, file.name, onProgress),
    onSuccess: (resume) => {
      const { candidate, setCandidate } = useCandidateAuth.getState();
      if (candidate) setCandidate({ ...candidate, resume });
      // New applications are screened on upload: their exams (or a rejection) appear now.
      void qc.invalidateQueries({ queryKey: examsKey });
    },
  });
}

// ---- project ----------------------------------------------------------------------

const projectPath = (applicationId: string) => `/exams/${encodeURIComponent(applicationId)}/project`;
const projectKey = (applicationId: string) => [...examsKey, 'project', applicationId] as const;

export function useProject(applicationId: string) {
  return useQuery({
    queryKey: projectKey(applicationId),
    queryFn: () => apiFetch<ProjectSubmissionDto | null>('candidate', projectPath(applicationId)),
    enabled: Boolean(applicationId),
  });
}

function useProjectRefresh(applicationId: string) {
  const qc = useQueryClient();
  return (dto: ProjectSubmissionDto) => {
    qc.setQueryData(projectKey(applicationId), dto);
    void qc.invalidateQueries({ queryKey: examsKey });
  };
}

export function useUploadProjectFile(applicationId: string) {
  const done = useProjectRefresh(applicationId);
  return useMutation({
    mutationFn: ({ blob, fileName, onProgress }: { blob: Blob; fileName: string; onProgress?: (loaded: number, total: number) => void }) =>
      uploadFile<ProjectSubmissionDto>(`${projectPath(applicationId)}/file`, blob, fileName, onProgress),
    onSuccess: done,
  });
}

export function useSetGithub(applicationId: string) {
  const done = useProjectRefresh(applicationId);
  return useMutation({
    mutationFn: (url: string) => apiFetch<ProjectSubmissionDto>('candidate', `${projectPath(applicationId)}/github`, { method: 'PUT', json: { url } }),
    onSuccess: done,
  });
}

export function useRemoveProjectPart(applicationId: string) {
  const done = useProjectRefresh(applicationId);
  return useMutation({
    mutationFn: (part: 'file' | 'github') => apiFetch<ProjectSubmissionDto>('candidate', `${projectPath(applicationId)}/${part}`, { method: 'DELETE' }),
    onSuccess: done,
  });
}
