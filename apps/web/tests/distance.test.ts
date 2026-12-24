import { test } from 'node:test';
import assert from 'node:assert/strict';
import { faceDistance } from '../src/lib/proctor/distance';

test('a face at a normal laptop distance is fine; a small or huge one is not', () => {
  assert.equal(faceDistance(0.28, null), 'OK');
  assert.equal(faceDistance(0.15, null), 'TOO_FAR');
  assert.equal(faceDistance(0.75, null), 'TOO_CLOSE');
});

test('near a limit the answer does not flicker', () => {
  assert.equal(faceDistance(0.21, 'OK'), 'OK');
  assert.equal(faceDistance(0.21, 'TOO_FAR'), 'TOO_FAR');
  assert.equal(faceDistance(0.19, 'OK'), 'TOO_FAR');
  assert.equal(faceDistance(0.63, 'OK'), 'OK');
  assert.equal(faceDistance(0.63, 'TOO_CLOSE'), 'TOO_CLOSE');
});
