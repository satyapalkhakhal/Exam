// HOD module (BRD 2.0): job profiles belong to a department; an HOD creates
// only in, lists only, and edits only their own department.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createJobRolesService, type JobRoleRow, type JobRolesRepository } from '../src/modules/jobRoles/jobRoles.service.js';
import { AppError } from '../src/shared/errors.js';

const D1 = '00000000-0000-4000-8000-0000000000d1';
const D2 = '00000000-0000-4000-8000-0000000000d2';
const R = '00000000-0000-4000-8000-000000000001';
const row = (over: Partial<JobRoleRow> = {}): JobRoleRow => ({
  id: R, name: 'Backend', description: 'JD', atsPassScore: 50, type: 'PLACEMENT', refApplicantCount: 0, active: true, department: { id: D1, name: 'Tech' }, rounds: [], candidateCount: 0, ...over,
});

function setup(stored: JobRoleRow | null = row(), departments: Record<string, boolean> = { [D1]: true, [D2]: true }) {
  const calls: { list: (string | null)[]; create: unknown[]; update: unknown[] } = { list: [], create: [], update: [] };
  const repo: JobRolesRepository = {
    async list(dep) { calls.list.push(dep); return stored ? [stored] : []; },
    async findById() { return stored; },
    async departmentActive(id) { return id in departments ? departments[id]! : null; },
    async create(data) { calls.create.push(data); return row({ department: data.departmentId ? { id: data.departmentId, name: 'x' } : null }); },
    async update(_id, data) { calls.update.push(data); return row(); },
  };
  return { service: createJobRolesService(repo, { listDrives: async () => [] }), calls };
}

const hod = { id: 'a', role: 'HOD' as const, departmentId: D1, ip: null };
const sa = { id: 'b', role: 'SUPER_ADMIN' as const, departmentId: null, ip: null };
const forbiddenErr = (e: unknown) => e instanceof AppError && e.statusCode === 403;

test('HOD lists only their department, with drives; Super Admin lists all', async () => {
  const { service, calls } = setup();
  const items = await service.list('HOD', D1);
  assert.deepEqual(calls.list, [D1]);
  assert.ok(items[0]!.rounds.every((r) => 'drives' in r));
  await service.list('SUPER_ADMIN', null);
  assert.deepEqual(calls.list, [D1, null]);
});

test("HOD's new profile goes to their department; another department is refused", async () => {
  const { service, calls } = setup();
  await service.create({ name: 'Data', description: 'JD', type: 'PLACEMENT' }, hod);
  assert.equal((calls.create[0] as { departmentId: string }).departmentId, D1);
  await assert.rejects(service.create({ name: 'Data', description: 'JD', type: 'PLACEMENT', departmentId: D2 }, hod), forbiddenErr);
});

test('Super Admin may set a department (checked) or none', async () => {
  const { service, calls } = setup(row(), { [D1]: true, [D2]: false });
  await service.create({ name: 'A', description: 'JD', type: 'PLACEMENT' }, sa);
  assert.equal((calls.create[0] as { departmentId: null }).departmentId, null);
  await assert.rejects(service.create({ name: 'B', description: 'JD', type: 'PLACEMENT', departmentId: D2 }, sa), (e: unknown) => e instanceof AppError && e.statusCode === 400);
});

test('HOD cannot edit another department, nor move a profile out of theirs', async () => {
  const other = setup(row({ department: { id: D2, name: 'Ops' } }));
  await assert.rejects(other.service.update(R, { name: 'X' }, hod), forbiddenErr);
  const own = setup();
  await assert.rejects(own.service.update(R, { departmentId: D2 }, hod), forbiddenErr);
  await own.service.update(R, { name: 'Renamed' }, hod);
  assert.equal(own.calls.update.length, 1);
});
