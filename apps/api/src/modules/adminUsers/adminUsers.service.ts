// modules/adminUsers/adminUsers.service.ts
// Super Admin management of admin accounts. Guard rails: a Super Admin cannot
// deactivate themselves, and the last active Super Admin can be neither
// demoted nor deactivated (the repository re-checks that under a row lock, so
// two concurrent demotions cannot both win). A password reset also clears the
// lockout. Every change is audited in the same transaction, without the password.
// A password reset, a deactivation or a role change also signs the target out
// everywhere (all refresh families and access tokens issued so far), so a
// re-activation never revives an old session.

import type { AdminRole, AdminUserCreateInput, AdminUserUpdateInput, Paginated } from '@exam/shared';
import { badRequest, conflict, notFound } from '../../shared/errors.js';
import type { AuditRecord } from '../audit/index.js';

export interface AdminUserRow {
  id: string;
  name: string;
  email: string;
  mobile: string | null;
  role: AdminRole;
  active: boolean;
  lastLoginAt: Date | null;
  lockedUntil: Date | null;
  createdAt: Date;
  department: { id: string; name: string } | null;
  /** HOD only: may add off-campus drives to their department's rounds. */
  canAddDrives: boolean;
}

export interface AdminUserChanges {
  name?: string;
  mobile?: string | null;
  role?: AdminRole;
  /** Set with an HOD role; null when the role leaves HOD. */
  departmentId?: string | null;
  /** Only an HOD may have it; cleared when the role leaves HOD. */
  canAddDrives?: boolean;
  active?: boolean;
  passwordHash?: string;
  failedLoginCount?: number;
  lockedUntil?: null;
}

export interface AdminUsersRepository {
  list(skip: number, take: number): Promise<{ items: AdminUserRow[]; total: number }>;
  findById(id: string): Promise<AdminUserRow | null>;
  findByEmail(email: string): Promise<AdminUserRow | null>;
  /** null = no such department. */
  departmentActive(id: string): Promise<boolean | null>;
  /** Throws CONFLICT when the email is taken. */
  create(data: { name: string; email: string; mobile: string; role: AdminRole; departmentId: string | null; canAddDrives: boolean; passwordHash: string }, audit: (id: string) => AuditRecord): Promise<AdminUserRow>;
  /** With keepAnotherSuperAdmin, throws CONFLICT unless another active Super Admin remains. */
  update(id: string, data: AdminUserChanges, opts: { keepAnotherSuperAdmin: boolean }, audit: AuditRecord): Promise<AdminUserRow>;
}

export interface AdminUsersDeps {
  repo: AdminUsersRepository;
  hashPassword: (plain: string) => Promise<string>;
  revokeSessions: (adminId: string) => Promise<void>;
}

export const ADMIN_USERS_PAGE_SIZE = 20;
const ENTITY = 'admin_user';

export function createAdminUsersService(deps: AdminUsersDeps) {
  /** An HOD (or a Super Admin who leads one) needs an existing, active department. */
  async function checkDepartment(id: string): Promise<void> {
    const active = await deps.repo.departmentActive(id);
    if (active === null) throw badRequest('Department not found');
    if (!active) throw badRequest('This department is inactive. Activate it first.');
  }

  async function list(page: number): Promise<Paginated<AdminUserRow>> {
    const { items, total } = await deps.repo.list((page - 1) * ADMIN_USERS_PAGE_SIZE, ADMIN_USERS_PAGE_SIZE);
    return { items, total, page, pageSize: ADMIN_USERS_PAGE_SIZE };
  }

  async function create(input: AdminUserCreateInput, actorId: string, ip: string | null): Promise<AdminUserRow> {
    // An HOD needs a department; a Super Admin may lead one; an Evaluator has none.
    const departmentId = input.role === 'EVALUATOR' ? null : (input.departmentId ?? null);
    if (input.role === 'HOD' && !departmentId) throw badRequest("Choose the HOD's department");
    if (departmentId) await checkDepartment(departmentId);
    const canAddDrives = input.role === 'HOD' && input.canAddDrives === true;
    const passwordHash = await deps.hashPassword(input.password);
    return deps.repo.create({ name: input.name, email: input.email, mobile: input.mobile, role: input.role, departmentId, canAddDrives, passwordHash }, (id) => ({
      adminId: actorId,
      action: 'ADMIN_USER_CREATED',
      entity: ENTITY,
      entityId: id,
      metadata: { role: input.role, ...(departmentId ? { departmentId } : {}), ...(canAddDrives ? { canAddDrives } : {}) },
      ip,
    }));
  }

  async function update(id: string, input: AdminUserUpdateInput, actorId: string, ip: string | null): Promise<AdminUserRow> {
    const target = await deps.repo.findById(id);
    if (!target) throw notFound('Admin user not found');
    if (id === actorId && input.active === false) throw conflict('You cannot deactivate your own account.');

    const data: AdminUserChanges = {};
    if (input.name !== undefined) data.name = input.name;
    if (input.mobile !== undefined) data.mobile = input.mobile;
    if (input.role !== undefined) data.role = input.role;
    if (input.active !== undefined) data.active = input.active;
    // The department follows the role: an HOD keeps (or gets) one, a Super Admin
    // may lead one (null = none), an Evaluator has none.
    const role = input.role ?? target.role;
    if (role === 'SUPER_ADMIN') {
      if (input.departmentId !== undefined && input.departmentId !== (target.department?.id ?? null)) {
        if (input.departmentId) await checkDepartment(input.departmentId);
        data.departmentId = input.departmentId;
      }
      if (target.canAddDrives) data.canAddDrives = false;
    } else if (role === 'HOD') {
      if (input.departmentId === null) throw badRequest("Choose the HOD's department");
      const departmentId = input.departmentId ?? target.department?.id;
      if (!departmentId) throw badRequest("Choose the HOD's department");
      if (departmentId !== target.department?.id) {
        await checkDepartment(departmentId);
        data.departmentId = departmentId;
      }
      if (input.canAddDrives !== undefined && input.canAddDrives !== target.canAddDrives) data.canAddDrives = input.canAddDrives;
    } else {
      if (target.department) data.departmentId = null;
      if (target.canAddDrives) data.canAddDrives = false;
    }
    if (input.password !== undefined) {
      data.passwordHash = await deps.hashPassword(input.password);
      data.failedLoginCount = 0;
      data.lockedUntil = null;
    }

    const losesSuperAdmin =
      target.role === 'SUPER_ADMIN' && target.active && ((input.role !== undefined && input.role !== 'SUPER_ADMIN') || input.active === false);

    const evict =
      input.password !== undefined ||
      input.active === false ||
      (input.role !== undefined && input.role !== target.role) ||
      data.departmentId !== undefined;

    const row = await deps.repo.update(id, data, { keepAnotherSuperAdmin: losesSuperAdmin }, {
      adminId: actorId,
      action: 'ADMIN_USER_UPDATED',
      entity: ENTITY,
      entityId: id,
      metadata: {
        fields: Object.keys(input).filter((k) => input[k as keyof AdminUserUpdateInput] !== undefined),
        ...(input.role !== undefined ? { role: input.role } : {}),
        ...(input.active !== undefined ? { active: input.active } : {}),
        ...(data.departmentId !== undefined ? { departmentId: data.departmentId } : {}),
        ...(data.canAddDrives !== undefined ? { canAddDrives: data.canAddDrives } : {}),
        passwordReset: input.password !== undefined,
      },
      ip,
    });
    if (evict) await deps.revokeSessions(id);
    return row;
  }

  return { list, create, update };
}

export type AdminUsersService = ReturnType<typeof createAdminUsersService>;
