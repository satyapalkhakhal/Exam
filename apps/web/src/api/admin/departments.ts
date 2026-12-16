// src/api/admin/departments.ts
// Why: departments (BRD 2.0). GET is open to every admin (an HOD gets only their own);
// create and update are Super Admin only. A save refreshes job profiles and users too,
// since both embed the department name.

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { DepartmentCreateInput, DepartmentDto, DepartmentUpdateInput } from '@exam/shared';
import { apiFetch } from '@/lib/api';

export const departmentsKey = ['admin', 'departments'] as const;

export function useDepartments(enabled = true) {
  return useQuery({ queryKey: departmentsKey, queryFn: () => apiFetch<DepartmentDto[]>('admin', '/departments'), enabled });
}

export type SaveDepartment = ({ id?: undefined } & DepartmentCreateInput) | ({ id: string } & DepartmentUpdateInput);

export function useSaveDepartment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, ...body }: SaveDepartment) =>
      id
        ? apiFetch<DepartmentDto>('admin', `/departments/${id}`, { method: 'PATCH', json: body })
        : apiFetch<DepartmentDto>('admin', '/departments', { method: 'POST', json: body }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: departmentsKey });
      void qc.invalidateQueries({ queryKey: ['admin', 'roles'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'users'] });
    },
  });
}
