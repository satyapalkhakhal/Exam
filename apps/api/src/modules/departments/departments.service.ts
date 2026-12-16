// modules/departments/departments.service.ts
// Departments (BRD 2.0 HOD module): Super Admin creates, renames and
// (de)activates them; every admin can list them (an HOD sees only their own).
// A department cannot be deactivated while it has an active HOD. Each write is
// audited in the same transaction as the change.

import type { DepartmentCreateInput, DepartmentDto, DepartmentUpdateInput } from '@exam/shared';
import { conflict, notFound } from '../../shared/errors.js';
import type { AuditRecord } from '../audit/index.js';

export interface DepartmentsRepository {
  list(onlyId: string | null): Promise<DepartmentDto[]>;
  findById(id: string): Promise<DepartmentDto | null>;
  /** Throws CONFLICT when the name is taken (case-insensitive). */
  create(name: string, audit: (id: string) => AuditRecord): Promise<DepartmentDto>;
  update(id: string, data: DepartmentUpdateInput, audit: AuditRecord): Promise<DepartmentDto>;
}

export interface Actor {
  id: string;
  ip: string | null;
}

const ENTITY = 'department';

export function createDepartmentsService(repo: DepartmentsRepository) {
  /** viewerDepartmentId: an HOD's department (they see only that one); null = all. */
  const list = (viewerDepartmentId: string | null): Promise<DepartmentDto[]> => repo.list(viewerDepartmentId);

  const create = (input: DepartmentCreateInput, actor: Actor): Promise<DepartmentDto> =>
    repo.create(input.name, (id) => ({ adminId: actor.id, action: 'DEPARTMENT_CREATED', entity: ENTITY, entityId: id, metadata: { name: input.name }, ip: actor.ip }));

  async function update(id: string, input: DepartmentUpdateInput, actor: Actor): Promise<DepartmentDto> {
    const current = await repo.findById(id);
    if (!current) throw notFound('Department not found');
    if (input.active === false && current.hods.length > 0) {
      throw conflict('This department has an active HOD. Move or deactivate the HOD first.');
    }
    return repo.update(id, input, {
      adminId: actor.id,
      action: 'DEPARTMENT_UPDATED',
      entity: ENTITY,
      entityId: id,
      metadata: { ...(input.name !== undefined ? { name: input.name } : {}), ...(input.active !== undefined ? { active: input.active } : {}) },
      ip: actor.ip,
    });
  }

  return { list, create, update };
}

export type DepartmentsService = ReturnType<typeof createDepartmentsService>;
