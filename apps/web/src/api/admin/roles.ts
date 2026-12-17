// src/api/admin/roles.ts
// Why: job profiles (code: job roles) with their type and rounds (spec 2026-11-10).
// A Super Admin's and an HOD's list carry each round's drives (an HOD's are read-only, for the
// leaderboard); an Evaluator's never does. An HOD sees only their department's job profiles.
// Round settings and drives are edited through ./drives.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { JobProfileType, JobRoleDto } from '@exam/shared';
import { apiFetch } from '@/lib/api';

export type JobRole = JobRoleDto;

export const rolesKey = ['admin', 'roles'] as const;

export function useRoles() {
  return useQuery({ queryKey: rolesKey, queryFn: () => apiFetch<JobRole[]>('admin', '/roles') });
}

/** POST a new job profile (name required, Round 1 is created with it), or PATCH an existing one. */
export type SaveRole =
  | { id?: undefined; name: string; description: string; atsPassScore?: number; type: JobProfileType; refApplicantCount?: number; departmentId?: string }
  | { id: string; name?: string; description?: string; atsPassScore?: number; type?: JobProfileType; refApplicantCount?: number; active?: boolean; departmentId?: string | null };

export function useSaveRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: SaveRole) =>
      id
        ? apiFetch<JobRole>('admin', `/roles/${id}`, { method: 'PATCH', json: body })
        : apiFetch<JobRole>('admin', '/roles', { method: 'POST', json: body }),
    onSuccess: () => qc.invalidateQueries({ queryKey: rolesKey }),
  });
}

/** Upload a JD file (PDF or DOCX): the server returns its text verbatim, to fill the job description field. */
export function useJdFromFile() {
  return useMutation({
    mutationFn: (file: File) => {
      const body = new FormData();
      body.append('file', file);
      return apiFetch<{ text: string; fileName: string }>('admin', '/roles/jd-file', { method: 'POST', body });
    },
  });
}
