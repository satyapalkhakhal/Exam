// modules/departments/departments.repository.ts
// departments rows with their active HODs and job profile count. The unique
// lower(name) index (departments_name_key) turns a duplicate into P2002.

import { prisma } from '../../infrastructure/db/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { conflict } from '../../shared/errors.js';
import { writeAudit } from '../audit/index.js';
import type { DepartmentsRepository } from './departments.service.js';

const select = {
  id: true,
  name: true,
  active: true,
  hods: { where: { active: true, role: { in: ['HOD', 'SUPER_ADMIN'] } }, select: { id: true, name: true }, orderBy: { name: 'asc' } },
  _count: { select: { jobRoles: true } },
} satisfies Prisma.DepartmentSelect;

type Row = Prisma.DepartmentGetPayload<{ select: typeof select }>;
const toDto = ({ _count, ...d }: Row) => ({ ...d, counts: { jobRoles: _count.jobRoles } });

const TAKEN = 'A department with this name already exists.';
const isTaken = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002';

export const departmentsRepository: DepartmentsRepository = {
  async list(onlyId) {
    const rows = await prisma.department.findMany({ where: onlyId ? { id: onlyId } : {}, select, orderBy: { name: 'asc' } });
    return rows.map(toDto);
  },
  async findById(id) {
    const row = await prisma.department.findUnique({ where: { id }, select });
    return row ? toDto(row) : null;
  },
  async create(name, audit) {
    try {
      return await prisma.$transaction(async (tx) => {
        const row = await tx.department.create({ data: { name }, select });
        await writeAudit(tx, audit(row.id));
        return toDto(row);
      });
    } catch (err) {
      if (isTaken(err)) throw conflict(TAKEN);
      throw err;
    }
  },
  async update(id, data, audit) {
    try {
      return await prisma.$transaction(async (tx) => {
        const row = await tx.department.update({ where: { id }, data, select });
        await writeAudit(tx, audit);
        return toDto(row);
      });
    } catch (err) {
      if (isTaken(err)) throw conflict(TAKEN);
      throw err;
    }
  },
};
