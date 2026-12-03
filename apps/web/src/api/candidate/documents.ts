// src/api/candidate/documents.ts
// Why: the student's resume and project uploads (GET/POST /api/candidate/documents).
// One file of each kind per student; uploading again replaces it on the server.
// Downloads stream the file, so they go through fetch + blob rather than apiFetch's JSON envelope.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CandidateDocumentDto, CandidateDocumentKind, CandidateDocumentsDto } from '@exam/shared';
import { ApiError, apiFetch } from '@/lib/api';

export const documentsKey = ['candidate', 'documents'] as const;
const segment = (kind: CandidateDocumentKind) => (kind === 'RESUME' ? 'resume' : 'project');

export function useCandidateDocuments() {
  return useQuery({
    queryKey: documentsKey,
    queryFn: () => apiFetch<CandidateDocumentsDto>('candidate', '/documents'),
  });
}

export function useUploadCandidateDocument(kind: CandidateDocumentKind) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (file: File) => {
      const body = new FormData();
      body.append('file', file);
      return apiFetch<CandidateDocumentDto>('candidate', `/documents/${segment(kind)}`, { method: 'POST', body });
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: documentsKey }),
  });
}

/** Only PDFs open in the browser; other types are download-only. */
export const canPreview = (mimeType: string) => mimeType === 'application/pdf';

/** Opens the student's own PDF in a new tab (the session cookie goes with it). */
export function previewCandidateDocument(kind: CandidateDocumentKind): void {
  window.open(`/api/candidate/documents/${segment(kind)}/file?inline=1`, '_blank', 'noopener');
}

/** Fetches the student's own file and hands it to the browser as a download. */
export async function downloadCandidateDocument(kind: CandidateDocumentKind, fileName: string): Promise<void> {
  const url = `/api/candidate/documents/${segment(kind)}/file`;
  let res = await fetch(url, { credentials: 'include' });
  if (res.status === 401) {
    // Let apiFetch rotate the session (or send the student to sign in), then retry once.
    await apiFetch<CandidateDocumentsDto>('candidate', '/documents');
    res = await fetch(url, { credentials: 'include' });
  }
  if (!res.ok) {
    let message = 'Could not download the file';
    try {
      const p = (await res.json()) as { error?: { message?: string } };
      if (p.error?.message) message = p.error.message;
    } catch {
      /* not JSON */
    }
    throw new ApiError(res.status, 'INTERNAL_ERROR', message);
  }
  const blob = await res.blob();
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}
