import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createLeaveWatch, leaveWarningText, type LeaveWarning } from '../src/lib/leaveWatch';

const here = { hidden: false, focused: true };
const blurred = { hidden: false, focused: false };
const hidden = { hidden: true, focused: false };
const hiddenFocused = { hidden: true, focused: true };

function setup(initialCount = 0) {
  let at = 0;
  let pending: { fn: () => void; due: number } | null = null;
  const seen: LeaveWarning[] = [];
  const watch = createLeaveWatch({
    initialCount,
    onWarning: (w) => seen.push(w),
    now: () => at,
    timers: {
      setTimeout: (fn, ms) => (pending = { fn, due: at + ms }),
      clearTimeout: () => {
        pending = null;
      },
    },
  });
  const pass = (ms: number) => {
    at += ms;
    if (pending && pending.due <= at) {
      const { fn } = pending;
      pending = null;
      fn();
    }
  };
  return { watch, seen, pass };
}

test('a tab switch warns at once and says how long on return', () => {
  const { watch, seen, pass } = setup();
  watch.update(hidden);
  assert.deepEqual(seen, [{ kind: 'TAB', count: 1, awaySeconds: null }]);
  pass(12_300);
  watch.update(here);
  assert.deepEqual(seen.at(-1), { kind: 'TAB', count: 1, awaySeconds: 12 });
});

test('tab switch and focus loss together count once, in either order', () => {
  for (const order of [[blurred, hidden], [hiddenFocused, hidden]]) {
    const { watch, seen, pass } = setup();
    order.forEach((s) => watch.update(s));
    pass(5_000);
    watch.update(blurred); // visible again before the focus event
    watch.update(here);
    assert.deepEqual(seen, [
      { kind: 'TAB', count: 1, awaySeconds: null },
      { kind: 'TAB', count: 1, awaySeconds: 5 },
    ]);
  }
});

test('focus loss warns after the grace, not for a blink', () => {
  const { watch, seen, pass } = setup();
  watch.update(blurred);
  pass(900);
  watch.update(here);
  pass(5_000);
  assert.deepEqual(seen, []);
  watch.update(blurred);
  pass(1_000);
  assert.deepEqual(seen, [{ kind: 'WINDOW', count: 1, awaySeconds: null }]);
});

test('a window leave that becomes a tab switch is still one leave', () => {
  const { watch, seen, pass } = setup();
  watch.update(blurred);
  pass(1_000);
  watch.update(hidden);
  assert.deepEqual(seen.at(-1), { kind: 'TAB', count: 1, awaySeconds: null });
});

test('each leave adds one, carrying on from the earlier count', () => {
  const { watch, seen } = setup(2);
  watch.update(hidden);
  watch.update(here);
  watch.update(hidden);
  assert.deepEqual(seen.map((w) => w.count), [3, 3, 4]);
});

test('reset drops the leave and its pending grace', () => {
  const { watch, seen, pass } = setup();
  watch.update(blurred);
  watch.reset();
  pass(5_000);
  watch.update(here);
  assert.deepEqual(seen, []);
});

test('wording', () => {
  assert.deepEqual(leaveWarningText({ kind: 'TAB', count: 1, awaySeconds: 1 }), {
    title: 'You switched away from the exam tab',
    body: 'You were away for 1 second. This is the first time.',
  });
  assert.deepEqual(leaveWarningText({ kind: 'WINDOW', count: 3, awaySeconds: null }), {
    title: 'You left the exam window',
    body: 'You have now left the exam 3 times.',
  });
});
