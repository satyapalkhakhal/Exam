// modules/jobRoles/jobRoles.service.ts
// Job roles (UI: job profiles) with their type (Placement/Internship),
// department and rounds. Round 1 is created with the role. Rounds and drives
// are edited in the drives module; here they are only listed: a Super Admin
// sees each round's drives, an HOD sees only their department's profiles (with
// drives, read-only, to reach the leaderboard), an Evaluator gets rounds
// without drives (blind marking). An HOD's new profile always goes to their own
// department. Each write is audited in the same transaction as the change.

import { ATS_PASS_SCORE_DEFAULT, JOB_DESCRIPTION_MIN, type JobProfileType, type JobRoleCreateInput, type JobRoleDto, type JobRoleUpdateInput } from '@exam/shared';
import { badRequest, forbidden, notFound } from '../../shared/errors.js';
import type { AuditRecord } from '../audit/index.js';
import { toRoundDto, type DriveRow, type RoundRow } from '../drives/index.js';

export interface JobRoleRow {
  id: string;
  name: string;
  description: string;
  atsPassScore: number;
  type: JobProfileType;
  refApplicantCount: number;
  active: boolean;
  department: { id: string; name: string } | null;
  rounds: RoundRow[];
  candidateCount: number;
}

export interface JobRolesRepository {
  /** departmentId: only that department's roles; null = all. */
  list(departmentId: string | null): Promise<JobRoleRow[]>;
  findById(id: string): Promise<JobRoleRow | null>;
  /** null = no such department. */
  departmentActive(id: string): Promise<boolean | null>;
  /** Creates the role and its Round 1; throws CONFLICT when (name, type) is taken (case-insensitive). */
  create(
    data: { name: string; description: string; atsPassScore: number; type: JobProfileType; refApplicantCount: number; departmentId: string | null },
    audit: (id: string) => AuditRecord,
  ): Promise<JobRoleRow>;
  /** Throws CONFLICT when the new (name, type) is taken. */
  update(id: string, data: JobRoleUpdateInput, audit: AuditRecord): Promise<JobRoleRow>;
}

export interface JobRolesDeps {
  /** Every drive, for the Super Admin view. */
  listDrives(): Promise<DriveRow[]>;
  /** Whether a job profile must have a job description now (ATS screening is on and scores against it). */
  jdRequired?(): Promise<boolean>;
}

export type ViewerRole = 'SUPER_ADMIN' | 'EVALUATOR' | 'HOD';

/** Who is asking: an HOD carries their department. */
export interface Viewer {
  id: string;
  role: ViewerRole;
  departmentId: string | null;
  ip: string | null;
}

const toDto = (r: JobRoleRow, drivesByRound: Map<string, DriveRow[]> | null): JobRoleDto => ({
  id: r.id,
  name: r.name,
  description: r.description,
  atsPassScore: r.atsPassScore,
  type: r.type,
  refApplicantCount: r.refApplicantCount,
  active: r.active,
  department: r.department,
  rounds: r.rounds.map((round) => toRoundDto(round, drivesByRound ? (drivesByRound.get(round.id) ?? []) : undefined)),
  counts: { candidates: r.candidateCount },
});

const ENTITY = 'job_role';

export function createJobRolesService(repo: JobRolesRepository, deps: JobRolesDeps) {
  async function drivesFor(viewer: ViewerRole): Promise<Map<string, DriveRow[]> | null> {
    if (viewer === 'EVALUATOR') return null;
    const map = new Map<string, DriveRow[]>();
    for (const d of await deps.listDrives()) map.set(d.roundId, [...(map.get(d.roundId) ?? []), d]);
    return map;
  }

  async function list(viewer: ViewerRole, departmentId: string | null = null): Promise<JobRoleDto[]> {
    if (viewer === 'HOD' && !departmentId) return [];
    const [rows, drives] = await Promise.all([repo.list(viewer === 'HOD' ? departmentId : null), drivesFor(viewer)]);
    return rows.map((r) => toDto(r, drives));
  }

  async function checkDepartment(id: string): Promise<void> {
    const active = await repo.departmentActive(id);
    if (active === null) throw badRequest('Department not found');
    if (!active) throw badRequest('This department is inactive.');
  }

  async function checkDescription(description: string): Promise<void> {
    if (description.length >= JOB_DESCRIPTION_MIN || !(await deps.jdRequired?.())) return;
    throw badRequest(`Job description must be at least ${JOB_DESCRIPTION_MIN} characters while ATS resume screening is on.`);
  }

  async function create(input: JobRoleCreateInput, viewer: Viewer): Promise<JobRoleDto> {
    if (viewer.role === 'HOD' && input.departmentId !== undefined && input.departmentId !== viewer.departmentId) {
      throw forbidden('You can only create job profiles in your own department.');
    }
    const departmentId = viewer.role === 'HOD' ? viewer.departmentId : (input.departmentId ?? null);
    if (viewer.role === 'HOD' && !departmentId) throw forbidden('Your account has no department.');
    if (departmentId) await checkDepartment(departmentId);
    await checkDescription(input.description);
    const row = await repo.create({ name: input.name, description: input.description, atsPassScore: input.atsPassScore ?? ATS_PASS_SCORE_DEFAULT, type: input.type, refApplicantCount: input.refApplicantCount ?? 0, departmentId }, (id) => ({
      adminId: viewer.id,
      action: 'JOB_ROLE_CREATED',
      entity: ENTITY,
      entityId: id,
      metadata: { name: input.name, type: input.type, ...(departmentId ? { departmentId } : {}) },
      ip: viewer.ip,
    }));
    return toDto(row, new Map());
  }

  async function update(id: string, input: JobRoleUpdateInput, viewer: Viewer): Promise<JobRoleDto> {
    const current = await repo.findById(id);
    if (!current) throw notFound('Job role not found');
    if (viewer.role === 'HOD') {
      // ownDepartment() already refused other departments; this guards direct calls.
      if (!current.department || current.department.id !== viewer.departmentId) throw forbidden('This belongs to another department.');
      if (input.departmentId !== undefined && input.departmentId !== viewer.departmentId) throw forbidden('Only HR can move a job profile to another department.');
    }
    if (input.departmentId) await checkDepartment(input.departmentId);
    if (input.description !== undefined) await checkDescription(input.description);
    const actorId = viewer.id;
    const ip = viewer.ip;
    const row = await repo.update(id, input, {
      adminId: actorId,
      action: 'JOB_ROLE_UPDATED',
      entity: ENTITY,
      entityId: id,
      metadata: {
        fields: Object.keys(input).filter((k) => input[k as keyof JobRoleUpdateInput] !== undefined),
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.type !== undefined ? { type: input.type } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        ...(input.departmentId !== undefined ? { departmentId: input.departmentId } : {}),
      },
      ip,
    });
    return toDto(row, await drivesFor(viewer.role));
  }

  return { list, create, update };
}

export type JobRolesService = ReturnType<typeof createJobRolesService>;
