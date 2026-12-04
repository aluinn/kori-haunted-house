import test from 'node:test';
import assert from 'node:assert/strict';
import { findDripPoints } from '../src/intro/drips.ts';

function image(width: number, height: number, bars: number[]) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (const y of bars) for (let x = 0; x < width; x++) data[(y * width + x) * 4 + 3] = 255;
  return data;
}

test('drips only start on the underside of solid strokes', () => {
  const points = findDripPoints(image(100, 60, [10, 11, 12, 40, 41]), 100, 60, 20, 5);
  assert.ok(points.length > 0);
  for (const p of points) assert.ok(p.y === 12 || p.y === 41, `unexpected y ${p.y}`);
  assert.ok(points.some((p) => p.y === 12), 'upper stroke drips too');
});

test('a fully transparent image gives no drips', () => {
  assert.deepEqual(findDripPoints(image(20, 20, []), 20, 20, 10, 2), []);
});

test('never returns more than requested', () => {
  assert.ok(findDripPoints(image(500, 20, [5]), 500, 20, 12, 1).length <= 12);
});
