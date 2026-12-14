// schemas/roles.ts
// Zod contracts for job roles (UI: job profiles) with their rounds, shared by the API and
// the web forms. Datetimes are ISO strings with an offset (UTC on the wire).

import { z } from 'zod';
import { JOB_PROFILE_TYPES, type JobProfileType, type RoundDto } from './drives.js';

const roleName = z.string().trim().min(1).max(120);
const refCount = z.number().int().min(0).max(100_000);

export const JobRoleCreateSchema = z.object({
  name: roleName,
  type: z.enum(JOB_PROFILE_TYPES).default('PLACEMENT'),
  refApplicantCount: refCount.optional(),
  /** Super Admin: optional. An HOD's job profile always goes to their own department (this is ignored). */
  departmentId: z.string().uuid().optional(),
});
export type JobRoleCreateInput = z.infer<typeof JobRoleCreateSchema>;

export const JobRoleUpdateSchema = z
  .object({
    name: roleName.optional(),
    type: z.enum(JOB_PROFILE_TYPES).optional(),
    refApplicantCount: refCount.optional(),
    active: z.boolean().optional(),
    /** Super Admin only; null removes the department. */
    departmentId: z.string().uuid().nullable().optional(),
  })
  .refine((v) => Object.values(v).some((x) => x !== undefined), { message: 'Nothing to update' });
export type JobRoleUpdateInput = z.infer<typeof JobRoleUpdateSchema>;

export interface JobRoleDto {
  id: string;
  name: string;
  type: JobProfileType;
  refApplicantCount: number;
  active: boolean;
  /** null = no department: the Super Admin qualifies its candidates. Otherwise only the department's HOD does. */
  department: { id: string; name: string } | null;
  /** Round 1 first. Evaluators get rounds without drives. */
  rounds: RoundDto[];
  counts: { candidates: number };
}
