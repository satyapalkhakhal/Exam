import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFaceWatch } from '../src/lib/proctor/faceWatch';

const face = { kind: 'faces', count: 1 } as const;
const none = { kind: 'faces', count: 0 } as const;
const noCam = { kind: 'noCamera' } as const;

test('a face seen is no problem', () => {
  const w = createFaceWatch(10_000);
  assert.deepEqual(w.observe(face, 0), { problem: null, msLeft: null, pause: null, changed: null });
  assert.equal(w.observe({ kind: 'faces', count: 2 }, 500).problem, null);
});

test('face missing counts down and asks for one pause at the end of the grace', () => {
  const w = createFaceWatch(10_000);
  const first = w.observe(none, 1_000);
  assert.equal(first.problem, 'FACE_MISSING');
  assert.equal(first.msLeft, 10_000);
  assert.deepEqual(first.changed, { from: null, to: 'FACE_MISSING' });
  assert.equal(w.observe(none, 6_000).msLeft, 5_000);
  assert.equal(w.observe(none, 6_000).changed, null);
  assert.equal(w.observe(none, 10_999).pause, null);
  assert.equal(w.observe(none, 11_000).pause, 'FACE_MISSING');
  assert.equal(w.observe(none, 12_000).pause, null, 'asked only once');
});

test('the face coming back clears the countdown', () => {
  const w = createFaceWatch(10_000);
  w.observe(none, 0);
  const back = w.observe(face, 9_000);
  assert.deepEqual(back.changed, { from: 'FACE_MISSING', to: null });
  assert.equal(w.observe(none, 10_000).msLeft, 10_000, 'a new absence gets the full grace');
});

test('camera lost and face missing are one continuous absence', () => {
  const w = createFaceWatch(10_000);
  w.observe(none, 0);
  const lost = w.observe(noCam, 4_000);
  assert.equal(lost.problem, 'CAMERA_LOST');
  assert.equal(lost.msLeft, 6_000);
  assert.equal(w.observe(noCam, 10_000).pause, 'CAMERA_LOST', 'the reason is what is wrong when the grace ends');
});

test('a pause can be asked again after a face was seen in between', () => {
  const w = createFaceWatch(1_000);
  w.observe(none, 0);
  assert.equal(w.observe(none, 1_000).pause, 'FACE_MISSING');
  w.observe(face, 2_000);
  w.observe(none, 3_000);
  assert.equal(w.observe(none, 4_000).pause, 'FACE_MISSING');
});

test('reset starts the grace again (after the HOD resumes)', () => {
  const w = createFaceWatch(10_000);
  w.observe(none, 0);
  w.observe(none, 10_000);
  w.reset();
  const after = w.observe(none, 50_000);
  assert.equal(after.msLeft, 10_000);
  assert.deepEqual(after.changed, { from: null, to: 'FACE_MISSING' });
  assert.equal(w.observe(none, 60_000).pause, 'FACE_MISSING');
});
