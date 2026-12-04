import test from 'node:test';
import assert from 'node:assert/strict';
import { complete, escaped, mission, newMission, spotOf } from '../src/collect/mission.ts';
import { ITEMS, KEY_SPOT, WARDROBE } from '../src/config.ts';
import { buildCollision } from '../src/world/layout.ts';
import { move } from '../src/world/physics.ts';

test('every piece and the key hide somewhere you can stand, and each unlocks a real wardrobe option', () => {
  const world = buildCollision();
  for (const hide of [...ITEMS.map((i) => i.hide), KEY_SPOT]) {
    const spot = spotOf(hide);
    const p = move(world, spot, 0.001, 0);
    assert.ok(Math.hypot(p.x - spot.x, p.z - spot.z) < 0.05 && p.y === spot.y, `${JSON.stringify(hide)} is inside something`);
  }
  for (const item of ITEMS) assert.ok(WARDROBE.some((w) => w.id === item.wardrobe), item.wardrobe);
});

test('you win only by leaving through the front door with every piece', () => {
  const m = newMission();
  const inside = { x: 0, y: 0, z: -0.3 };
  const outside = { x: 0, y: 0, z: 0.4 };
  assert.equal(escaped(m, inside, outside), false);
  for (const item of ITEMS) {
    assert.equal(mission(m).next, item);
    m.found.push(item.id);
  }
  assert.ok(complete(m));
  assert.equal(mission(m).title, 'Escape through the front door');
  assert.equal(escaped(m, inside, outside), true);
  assert.equal(escaped(m, outside, inside), false); // coming back in
  assert.equal(escaped(m, { x: 0, y: 0, z: 5 }, { x: 0, y: 0, z: 6 }), false); // out in the garden
});
