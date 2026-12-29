// schemas/roles.ts
// Zod contracts for job roles (UI: job profiles) with their rounds, shared by the API and
// the web forms. Datetimes are ISO strings with an offset (UTC on the wire).

import { z } from 'zod';
import { JOB_PROFILE_TYPES, type JobProfileType, type RoundDto } from './drives.js';

const roleName = z.string().trim().min(1).max(120);
const refCount = z.number().int().min(0).max(100_000);
export const JOB_DESCRIPTION_MIN = 50;
export const ATS_PASS_SCORE_DEFAULT = 50;
/** ATS cut-off 0–100: resumes scoring below it are shown as Reject. */
const atsPassScore = z.number().int().min(0).max(100);
export const JOB_DESCRIPTION_MAX = 20_000;
/**
 * The job description (JD). ATS scoring matches its keywords verbatim against resumes, so it is
 * compulsory (JOB_DESCRIPTION_MIN) while ATS screening is on, which the API checks; optional while off.
 */
const jobDescription = z
  .string()
  .trim()
  .max(JOB_DESCRIPTION_MAX, `Job description must be at most ${JOB_DESCRIPTION_MAX} characters`);

export const JobRoleCreateSchema = z.object({
  name: roleName,
  description: jobDescription.default(''),
  atsPassScore: atsPassScore.optional(),
  type: z.enum(JOB_PROFILE_TYPES).default('PLACEMENT'),
  refApplicantCount: refCount.optional(),
  /** Super Admin: optional. An HOD's job profile always goes to their own department (this is ignored). */
  departmentId: z.string().uuid().optional(),
});
export type JobRoleCreateInput = z.infer<typeof JobRoleCreateSchema>;

export const JobRoleUpdateSchema = z
  .object({
    name: roleName.optional(),
    /** Can be cleared only while ATS screening is off. */
    description: jobDescription.optional(),
    atsPassScore: atsPassScore.optional(),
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
  /** '' on job profiles created before JDs were required, or while ATS screening was off. */
  description: string;
  /** ATS cut-off 0–100. */
  atsPassScore: number;
  type: JobProfileType;
  refApplicantCount: number;
  active: boolean;
  /** null = no department: the Super Admin qualifies its candidates. Otherwise only the department's HOD does. */
  department: { id: string; name: string } | null;
  /** Round 1 first. Evaluators get rounds without drives. */
  rounds: RoundDto[];
  counts: { candidates: number };
}
