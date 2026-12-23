import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phoneInView, type SeenObject } from '../src/lib/proctor/phone';

const frame = { width: 640, height: 480 };
const obj = (name: string, score: number, x: number, y: number, w: number, h: number): SeenObject => ({ name, score, box: { x, y, w, h } });
const person = obj('person', 0.88, 40, 24, 513, 448);

test('a cell phone counts anywhere, above the score limit', () => {
  assert.equal(phoneInView([obj('cell phone', 0.4, 0, 0, 40, 80)], frame), true);
  assert.equal(phoneInView([obj('cell phone', 0.31, 0, 0, 40, 80)], frame), false);
});

test('a phone held up and labelled "laptop" counts (real reading from UAT, 2026-12-23)', () => {
  assert.equal(phoneInView([person, obj('laptop', 0.74, 212, 270, 261, 123)], frame), true);
});

test('a laptop on a desk behind, the candidate\'s own at the bottom edge, or with nobody there, does not count', () => {
  assert.equal(phoneInView([person, obj('laptop', 0.8, 520, 200, 110, 80)], frame), false);
  assert.equal(phoneInView([person, obj('laptop', 0.8, 150, 380, 300, 100)], frame), false);
  assert.equal(phoneInView([obj('laptop', 0.8, 212, 270, 261, 123)], frame), false);
  assert.equal(phoneInView([person], frame), false);
});
