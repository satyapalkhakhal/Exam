import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createSnapshotPlan } from '../src/lib/proctor/snapshotPlan';
import { canRetry, sendWithRetry } from '../src/lib/proctor/capture';

const ok = { problem: null, pausing: false } as const;
const away = { problem: 'LOOKING_AWAY', pausing: false } as const;
const awayPause = { problem: 'LOOKING_AWAY', pausing: true } as const;
const lost = { problem: 'CAMERA_LOST', pausing: true } as const;

test('one at the start, then one every 90 s', () => {
  const p = createSnapshotPlan();
  assert.deepEqual(p.due(ok, 0), { kind: 'START' });
  assert.equal(p.due(ok, 500), null);
  assert.equal(p.due(ok, 89_999), null);
  assert.deepEqual(p.due(ok, 90_000), { kind: 'PERIODIC' });
  assert.equal(p.due(ok, 179_999), null);
  assert.deepEqual(p.due(ok, 180_000), { kind: 'PERIODIC' });
});

test('one per violation, at once, and none for its pause as well', () => {
  const p = createSnapshotPlan();
  p.due(ok, 0);
  assert.deepEqual(p.due(away, 1_000), { kind: 'VIOLATION', reason: 'LOOKING_AWAY' });
  assert.equal(p.due(away, 1_500), null);
  assert.equal(p.due(awayPause, 3_000), null);
});

test('violations close together share a picture, but a pause always has one', () => {
  const p = createSnapshotPlan();
  p.due(ok, 0);
  p.due(away, 1_000);
  p.due(ok, 2_000);
  assert.equal(p.due(away, 4_000), null);
  assert.deepEqual(p.due(awayPause, 6_000), { kind: 'VIOLATION', reason: 'LOOKING_AWAY' });
});

test('a lost camera gives no picture', () => {
  const p = createSnapshotPlan();
  p.due(ok, 0);
  assert.equal(p.due(lost, 100_000), null);
});

test('after a resume the same problem is a new one', () => {
  const p = createSnapshotPlan();
  p.due(ok, 0);
  p.due(awayPause, 1_000);
  p.newEpisode();
  assert.deepEqual(p.due(away, 60_000), { kind: 'VIOLATION', reason: 'LOOKING_AWAY' });
});

test('a failed upload is retried when it may work later, and given up otherwise', async () => {
  assert.equal(canRetry(new TypeError('offline')), true);
  assert.equal(canRetry({ status: 409, code: 'SESSION_SUPERSEDED' }), false);
  assert.equal(canRetry({ status: 503, code: 'STORAGE_NOT_CONFIGURED' }), false);
  const waits: number[] = [];
  const wait = async (ms: number) => void waits.push(ms);
  let calls = 0;
  assert.equal(await sendWithRetry(async () => { if (++calls < 3) throw { status: 503 }; }, wait), true);
  assert.deepEqual([calls, waits.length], [3, 2]);
  calls = 0;
  assert.equal(await sendWithRetry(async () => { calls++; throw { status: 400 }; }, wait), false);
  assert.equal(calls, 1);
});
