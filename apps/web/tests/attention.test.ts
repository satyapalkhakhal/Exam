import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createAttentionTracker, gazeOf, headAngles, type FacePose } from '../src/lib/proctor/attention';

const pose = (p: Partial<FacePose> = {}): FacePose => ({ yaw: 0, pitch: 0, gazeX: 0, gazeY: 0, ...p });
const ready = (normal: FacePose = pose()) => {
  const t = createAttentionTracker();
  for (let i = 0; i < 4; i++) t.isAway(normal);
  return t;
};

test('small natural movements and reading across the screen are not looking away', () => {
  const t = ready();
  for (const p of [{ yaw: 10 }, { yaw: -15 }, { pitch: -12 }, { gazeX: 0.5 }, { gazeY: -0.5 }, { yaw: 8, gazeX: 0.4 }]) assert.equal(t.isAway(pose(p)), false, JSON.stringify(p));
});

test('a turned head, or eyes off the screen, is looking away; it ends when they look back', () => {
  const t = ready();
  for (const p of [{ yaw: 30 }, { yaw: -30 }, { pitch: -25 }, { pitch: 25 }, { gazeX: 0.9 }, { gazeX: -0.9 }, { gazeY: -0.9 }, { yaw: 15, gazeX: 0.5 }]) assert.equal(t.isAway(pose(p)), true, JSON.stringify(p));
  assert.equal(t.isAway(pose()), false);
});

test('a webcam to one side sets the normal position, but only up to a limit', () => {
  const side = ready(pose({ yaw: 10 }));
  assert.equal(side.isAway(pose({ yaw: 28 })), false);
  assert.equal(side.isAway(pose({ yaw: -16 })), true);
  assert.equal(ready(pose({ yaw: 45 })).isAway(pose({ yaw: 45 })), true, 'starting turned away is not normal');
  assert.equal(createAttentionTracker().isAway(pose({ yaw: 45 })), true, 'also before the normal position is known');
});

test('a face that cannot be measured keeps the last answer; reset forgets it', () => {
  const t = ready();
  assert.equal(t.isAway(null), false);
  t.isAway(pose({ yaw: 40 }));
  assert.equal(t.isAway(null), true);
  t.reset();
  assert.equal(t.isAway(null), false);
});

test('angles and gaze: positive is the picture\'s right and up', () => {
  const m = new Array(16).fill(0);
  [m[8], m[9], m[10]] = [Math.sin(Math.PI / 6), 0, Math.cos(Math.PI / 6)];
  assert.ok(Math.abs(headAngles(m).yaw - 30) < 0.01);
  const s: Record<string, number> = { eyeLookOutLeft: 0.6, eyeLookInRight: 0.6, eyeLookDownLeft: 0.4, eyeLookDownRight: 0.4 };
  assert.deepEqual(gazeOf((n) => s[n] ?? 0), { gazeX: 0.6, gazeY: -0.4 });
});
