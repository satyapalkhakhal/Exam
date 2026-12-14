// schemas/departments.ts
// Departments (BRD 2.0 HOD module). The Super Admin manages them; each job
// profile and each HOD belongs to one. Names are unique, case-insensitively.

import { z } from 'zod';

const departmentName = z.string().trim().min(1, 'Enter a department name').max(120);

export const DepartmentCreateSchema = z.object({ name: departmentName });
export type DepartmentCreateInput = z.infer<typeof DepartmentCreateSchema>;

export const DepartmentUpdateSchema = z
  .object({ name: departmentName.optional(), active: z.boolean().optional() })
  .refine((v) => v.name !== undefined || v.active !== undefined, { message: 'Nothing to update' });
export type DepartmentUpdateInput = z.infer<typeof DepartmentUpdateSchema>;

export interface DepartmentDto {
  id: string;
  name: string;
  active: boolean;
  /** Active HODs, by name. */
  hods: { id: string; name: string }[];
  counts: { jobRoles: number };
}
