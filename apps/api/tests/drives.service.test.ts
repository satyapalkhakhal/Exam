// drives module service rules on a fake repository: round numbering, inactive
// colleges, the drive DTO (display name, counts) and round weights.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RoundSettingsSchema } from '@exam/shared';
import type { AppError } from '../src/shared/errors.js';
import {
  createDrivesService,
  type CollegeRow,
  type DriveRow,
  type DrivesRepository,
  type RoundGuardState,
  type RoundRow,
} from '../src/modules/drives/drives.service.js';

const actor = { id: 'admin', ip: null };
const college = (over: Partial<CollegeRow> = {}): CollegeRow => ({ id: 'c1', name: 'IIT Guwahati', shortCode: 'IITG', active: true, driveCount: 0, ...over });
const round = (over: Partial<RoundRow> = {}): RoundRow => ({
  id: 'r1', jobRoleId: 'j1', roundNumber: 1, name: null, type: 'TEST', projectKind: 'CODE', durationMinutes: 60, questionsLocked: false,
  weightExam: 70, weightX: 10, weightXii: 10, weightCpi: 10, mcqNegativeMarks: 0, questionCount: 0, ...over,
});
const drive = (over: Partial<DriveRow> = {}): DriveRow => ({
  id: 'd1', roundId: 'r1', roundNumber: 1, jobRoleId: 'j1', jobRoleName: 'Quant Analyst', jobProfileType: 'PLACEMENT',
  college: { id: 'c1', name: 'IIT Guwahati', shortCode: 'IITG' }, batch: 'Nov 2026', windowStart: null, windowEnd: null,
  isOpen: false, instructions: '', active: true, candidateCount: 3, startedCount: 1, roundType: 'TEST', ...over,
});

function setup(over: Partial<DrivesRepository> = {}) {
  const calls: { addRound: number[]; addRoundData: unknown[]; createDrive: unknown[]; updateRound: unknown[]; updateDrive: unknown[] } = {
    addRound: [],
    addRoundData: [],
    createDrive: [],
    updateRound: [],
    updateDrive: [],
  };
  const repo: DrivesRepository = {
    listColleges: async () => [college()],
    findCollege: async () => college(),
    createCollege: async (data) => college({ ...data }),
    updateCollege: async (_id, data) => college({ ...data }),
    roleExists: async () => true,
    addRound: async (jobRoleId, data, audit) => {
      const n = 2;
      calls.addRound.push(n);
      calls.addRoundData.push(data);
      audit('r2', n);
      return round({ id: 'r2', jobRoleId, roundNumber: n });
    },
    findRound: async () => round(),
    updateRound: async (_id, data) => {
      calls.updateRound.push(data);
      return round({ durationMinutes: data.durationMinutes, ...(data.weights ? { weightExam: data.weights.exam, weightX: data.weights.x, weightXii: data.weights.xii, weightCpi: data.weights.cpi } : {}) });
    },
    listDrives: async () => [drive()],
    findDrive: async () => drive(),
    createDrive: async (data) => {
      calls.createDrive.push(data);
      return drive({ batch: data.batch });
    },
    updateDrive: async (_id, data) => {
      calls.updateDrive.push(data);
      return drive();
    },
    findDriveFor: async () => null,
    nextRound: async () => null,
    promote: async () => ({ targetDriveId: 'd2', moved: 0, alreadyThere: 0, skipped: [] }),
    ...over,
  };
  return { service: createDrivesService(repo), calls };
}

test('addRound numbers sequentially and audits the number', async () => {
  const { service, calls } = setup();
  const dto = await service.addRound('j1', { name: 'Interview prep' }, actor);
  assert.equal(dto.roundNumber, 2);
  assert.deepEqual(calls.addRound, [2]);
});

test('createDrive refuses an inactive college with COLLEGE_INACTIVE', async () => {
  const { service, calls } = setup({ findCollege: async () => college({ active: false }) });
  await assert.rejects(
    service.createDrive('r1', { collegeId: 'c1', batch: 'Nov 2026', instructions: '', isOpen: false }, actor),
    (e: { statusCode: number; code: string }) => e.statusCode === 409 && e.code === 'COLLEGE_INACTIVE',
  );
  assert.equal(calls.createDrive.length, 0);
});

test('DriveDto.displayName uses driveDisplayName and carries counts', async () => {
  const { service } = setup();
  const [dto] = await service.listDrives({});
  assert.equal(dto!.displayName, 'Quant Analyst · Round 1 · IITG · Nov 2026');
  assert.deepEqual(dto!.counts, { candidates: 3, started: 1 });
});

test('updateRound passes weights through when given, and omits them when not', async () => {
  const { service, calls } = setup();
  const dto = await service.updateRound('r1', { durationMinutes: 90, weights: { exam: 50, x: 20, xii: 20, cpi: 10 } }, actor);
  assert.deepEqual(dto.weights, { exam: 50, x: 20, xii: 20, cpi: 10 });
  await service.updateRound('r1', { durationMinutes: 90 }, actor);
  assert.equal((calls.updateRound[1] as { weights?: unknown }).weights, undefined);
});

test('RoundSettingsSchema rejects weights that do not add up to 100 or give the exam no weight', () => {
  const parse = (weights: unknown) => RoundSettingsSchema.safeParse({ durationMinutes: 60, weights }).success;
  assert.equal(parse({ exam: 70, x: 10, xii: 10, cpi: 10 }), true);
  assert.equal(parse({ exam: 70, x: 10, xii: 10, cpi: 5 }), false);
  assert.equal(parse({ exam: 0, x: 40, xii: 30, cpi: 30 }), false);
  assert.equal(RoundSettingsSchema.safeParse({ durationMinutes: 5 }).success, false);
});

// ---- round type (TEST / PROJECT) ----------------------------------------------

const guardState = (over: Partial<RoundGuardState> = {}): RoundGuardState => ({
  questionsLocked: false,
  mcqNegativeMarks: 0,
  minMcqMarks: null,
  type: 'TEST',
  projectKind: 'CODE',
  hasActivity: false,
  openDrivesWithoutDeadline: [],
  ...over,
});

/** A repo whose updateRound runs the guard against `state`, as the real one does under the row lock. */
function withGuard(state: RoundGuardState) {
  return setup({
    updateRound: async (_id, data, _audit, guard) => {
      guard?.(state);
      return round({ type: data.type ?? state.type, projectKind: data.projectKind ?? state.projectKind });
    },
  });
}

test('addRound passes the type to the repo, TEST when omitted', async () => {
  const { service, calls } = setup();
  await service.addRound('j1', { name: null, type: 'PROJECT' }, actor);
  await service.addRound('j1', { name: 'R' }, actor);
  await service.addRound('j1', { name: null, type: 'PROJECT', projectKind: 'DOCUMENT' }, actor);
  assert.deepEqual(calls.addRoundData, [
    { name: null, type: 'PROJECT', projectKind: 'CODE' },
    { name: 'R', type: 'TEST', projectKind: 'CODE' },
    { name: null, type: 'PROJECT', projectKind: 'DOCUMENT' },
  ]);
});

test('what a project round asks for can change until someone submits, then it is fixed (409)', async () => {
  const idle = withGuard(guardState({ type: 'PROJECT' }));
  const dto = await idle.service.updateRound('r1', { durationMinutes: 60, projectKind: 'DOCUMENT' }, actor);
  assert.equal(dto.projectKind, 'DOCUMENT');
  const busy = withGuard(guardState({ type: 'PROJECT', hasActivity: true }));
  await assert.rejects(
    () => busy.service.updateRound('r1', { durationMinutes: 60, projectKind: 'DOCUMENT' }, actor),
    (e: AppError) => e.statusCode === 409 && /already submitted in this round, so what they submit can't change/.test(e.message),
  );
  // Sending the stored value is not a change.
  assert.equal((await busy.service.updateRound('r1', { durationMinutes: 60, projectKind: 'CODE' }, actor)).projectKind, 'CODE');
});

test('updateRound refuses a type change once a candidate has started or submitted (409)', async () => {
  const { service } = withGuard(guardState({ hasActivity: true }));
  await assert.rejects(
    () => service.updateRound('r1', { durationMinutes: 60, type: 'PROJECT' }, actor),
    (e: AppError) => e.statusCode === 409 && /already started this round, so its type can't change/.test(e.message),
  );
});

test('updateRound allows a type change while nobody has started, and the same type is always fine', async () => {
  const idle = withGuard(guardState({ hasActivity: false }));
  assert.equal((await idle.service.updateRound('r1', { durationMinutes: 60, type: 'PROJECT' }, actor)).type, 'PROJECT');
  const busy = withGuard(guardState({ hasActivity: true }));
  assert.equal((await busy.service.updateRound('r1', { durationMinutes: 60, type: 'TEST' }, actor)).type, 'TEST');
});

test('switching a round to PROJECT while one of its drives is open with no deadline is refused (409), naming the drives', async () => {
  const { service } = withGuard(guardState({ openDrivesWithoutDeadline: ['Backend · R2 · IITG · Nov 2026', 'Backend · R2 · NITK · Nov 2026'] }));
  await assert.rejects(
    () => service.updateRound('r1', { durationMinutes: 60, type: 'PROJECT' }, actor),
    (e: AppError) =>
      e.statusCode === 409 &&
      e.message === 'Set a deadline on these open drives before making this a project round: Backend · R2 · IITG · Nov 2026, Backend · R2 · NITK · Nov 2026.',
  );
  // Already a project round (no switch), or switching to TEST: the open drives don't matter here.
  const same = withGuard(guardState({ type: 'PROJECT', openDrivesWithoutDeadline: ['X'] }));
  assert.equal((await same.service.updateRound('r1', { durationMinutes: 60, type: 'PROJECT' }, actor)).type, 'PROJECT');
  const toTest = withGuard(guardState({ type: 'PROJECT', openDrivesWithoutDeadline: ['X'] }));
  assert.equal((await toTest.service.updateRound('r1', { durationMinutes: 60, type: 'TEST' }, actor)).type, 'TEST');
});

test('opening a PROJECT-round drive with no deadline is refused (400); with one it is fine', async () => {
  const { service, calls } = setup({ findDrive: async () => drive({ roundType: 'PROJECT', windowEnd: null }) });
  await assert.rejects(
    () => service.updateDrive('d1', { isOpen: true }, actor),
    (e: AppError) => e.statusCode === 400 && e.message === 'Set a deadline before opening a project round.',
  );
  await service.updateDrive('d1', { isOpen: true, windowEnd: '2026-12-20T18:00:00+05:30' }, actor);
  assert.equal(calls.updateDrive.length, 1);
  // Clearing the deadline of an open project drive is the same hole.
  const open = setup({ findDrive: async () => drive({ roundType: 'PROJECT', isOpen: true, windowEnd: new Date('2026-12-20T12:30:00Z') }) });
  await assert.rejects(() => open.service.updateDrive('d1', { windowEnd: null }, actor), /Set a deadline/);
});

test('a TEST-round drive may still open with no end (unchanged)', async () => {
  const { service, calls } = setup({ findDrive: async () => drive({ roundType: 'TEST', windowEnd: null }) });
  await service.updateDrive('d1', { isOpen: true }, actor);
  assert.equal(calls.updateDrive.length, 1);
});

test('createDrive for a PROJECT round: open with no deadline is refused, closed is fine', async () => {
  const { service, calls } = setup({ findRound: async () => round({ type: 'PROJECT' }) });
  const base = { collegeId: '00000000-0000-4000-8000-000000000001', batch: 'Dec 2026', instructions: '' };
  await assert.rejects(
    () => service.createDrive('r1', { ...base, isOpen: true }, actor),
    (e: AppError) => e.statusCode === 400 && e.message === 'Set a deadline before opening a project round.',
  );
  await service.createDrive('r1', { ...base, isOpen: false }, actor);
  assert.equal(calls.createDrive.length, 1);
});
