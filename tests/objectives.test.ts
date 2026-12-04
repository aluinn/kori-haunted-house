import test from 'node:test';
import assert from 'node:assert/strict';
import { newProgress, OBJECTIVES, stepObjectives } from '../src/game/objectives.ts';
import { buildCollision, roomAt } from '../src/world/layout.ts';
import { move } from '../src/world/physics.ts';

test('every marker is somewhere you can stand', () => {
  const world = buildCollision();
  for (const o of OBJECTIVES) {
    const p = move(world, o.spot, 0.001, 0);
    assert.ok(Math.hypot(p.x - o.spot.x, p.z - o.spot.z) < 0.05, `${o.title} is inside something`);
    assert.equal(p.y, o.spot.y);
  }
});

test('objectives complete in order and end with the death run', () => {
  const progress = newProgress();
  const last = OBJECTIVES.at(-1)!;
  assert.equal(last.done, 'run');
  assert.equal(roomAt(last.spot.x, last.spot.y, last.spot.z), 'The Death Run');
  assert.equal(stepObjectives(progress, OBJECTIVES[3].spot, false, false), null); // skipping ahead does nothing
  for (const o of OBJECTIVES.slice(0, -1)) assert.equal(stepObjectives(progress, o.spot, true, false), o);
  assert.equal(stepObjectives(progress, last.spot, true, false), null); // standing there is not enough
  assert.equal(stepObjectives(progress, last.spot, true, true), last);
  assert.equal(progress.step, OBJECTIVES.length);
});

test('finishing the death run early still counts when you get to it', () => {
  const progress = newProgress();
  stepObjectives(progress, { x: 0, y: 0, z: 20 }, false, true);
  progress.step = OBJECTIVES.length - 1;
  assert.ok(stepObjectives(progress, { x: 0, y: 0, z: 20 }, true, false));
});
