import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createFaceWatch as create } from '../src/lib/proctor/faceWatch';

const createFaceWatch = (ms: number) =>
  create({ FACE_MISSING: ms / 1000, CAMERA_LOST: ms / 1000, LOOKING_AWAY: ms / 1000, PHONE_DETECTED: ms / 1000, MULTIPLE_PEOPLE: ms / 1000 }, { limitMs: Infinity, windowMs: 30_000 });

const face = { kind: 'faces', count: 1 } as const;
const none = { kind: 'faces', count: 0 } as const;
const noCam = { kind: 'noCamera' } as const;

test('a face seen is no problem', () => {
  const w = createFaceWatch(10_000);
  assert.deepEqual(w.observe(face, 0), { problem: null, msLeft: null, pause: null, changed: null });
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

test('a second person, a phone and looking away are problems, the most serious one first', () => {
  const w = create();
  assert.equal(w.observe({ kind: 'faces', count: 1, lookingAway: true }, 0).problem, 'LOOKING_AWAY');
  assert.equal(w.observe({ kind: 'faces', count: 1, lookingAway: true, phone: true }, 100).problem, 'PHONE_DETECTED');
  assert.equal(w.observe({ kind: 'faces', count: 0, phone: true }, 200).problem, 'PHONE_DETECTED', 'a phone hiding the face');
  assert.equal(w.observe({ kind: 'faces', count: 2, phone: true }, 300).problem, 'MULTIPLE_PEOPLE');
});

test('default grace: looking away pauses after 2 s, a lost camera after 10 s', () => {
  const w = create();
  const away = { kind: 'faces', count: 1, lookingAway: true } as const;
  w.observe(away, 0);
  assert.equal(w.observe(away, 1_500).pause, null);
  assert.equal(w.observe(away, 2_000).pause, 'LOOKING_AWAY');
  w.reset();
  w.observe(noCam, 0);
  assert.equal(w.observe(noCam, 9_500).pause, null);
  assert.equal(w.observe(noCam, 10_000).pause, 'CAMERA_LOST');
});

test('changing from one problem to another never gains time, and a shorter grace applies', () => {
  const w = create();
  w.observe({ kind: 'faces', count: 1, lookingAway: true }, 0);
  w.observe({ kind: 'faces', count: 1, phone: true }, 1_500);
  assert.equal(w.observe({ kind: 'faces', count: 1, phone: true }, 2_000).pause, 'PHONE_DETECTED');
  w.reset();
  w.observe(noCam, 0);
  assert.equal(w.observe(none, 3_000).msLeft, 2_000);
});

/** Samples every 500 ms: each cycle is `awayMs` looking away, then `backMs` back. Returns when the pause came, or null. */
function glancing(w: ReturnType<typeof create>, awayMs: number, backMs: number, forMs: number, from = 0): number | null {
  for (let t = 0; t < forMs; t += 500) {
    const lookingAway = t % (awayMs + backMs) < awayMs;
    if (w.observe({ kind: 'faces', count: 1, lookingAway }, from + t).pause) return t;
  }
  return null;
}

test('short glances away add up to a pause', () => {
  const at = glancing(create(), 1_500, 1_500, 60_000);
  assert.ok(at !== null && at >= 10_000 && at <= 12_000, String(at));
});

test('an occasional glance never pauses', () => {
  assert.equal(glancing(create(), 1_000, 9_000, 300_000), null);
});

test('the countdown shows the glance time left, and a reset clears it', () => {
  const w = create();
  // 3 glances of 1.5 s, then 1 s: 5.5 s used.
  assert.equal(glancing(w, 1_500, 1_500, 9_000), null);
  w.observe({ kind: 'faces', count: 1, lookingAway: true }, 9_000);
  w.observe(face, 10_000);
  assert.equal(w.observe({ kind: 'faces', count: 1, lookingAway: true }, 10_500).msLeft, 500);
  w.reset();
  assert.equal(w.observe({ kind: 'faces', count: 1, lookingAway: true }, 11_000).msLeft, 2_000);
});
