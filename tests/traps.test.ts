import test from 'node:test';
import assert from 'node:assert/strict';
import { debris, standing, stepTrap, TRAPS, type TrapState } from '../src/game/traps.ts';
import { buildCollision, LEVELS, roomAt, ROOMS, SPAWN } from '../src/world/layout.ts';
import { move, type Position } from '../src/world/physics.ts';

test('once everything has fallen, every room can still be walked to by jumping the debris', () => {
  const world = buildCollision();
  world.solids.push(...TRAPS.map(debris));
  const key = (p: Position) => `${Math.round(p.x / 0.4)},${Math.round(p.z / 0.4)},${Math.round(p.y / 3.6)}`;
  const seen = new Set([key(SPAWN)]);
  const found: Position[] = [SPAWN];
  for (let i = 0; i < found.length; i++) {
    for (const [dx, dz] of [[0.4, 0], [-0.4, 0], [0, 0.4], [0, -0.4]]) {
      const next = move(world, found[i], dx, dz, 0.4);
      if (!seen.has(key(next))) {
        seen.add(key(next));
        found.push(next);
      }
    }
  }
  const visited = new Set(found.map((p) => roomAt(p.x, p.y, p.z)));
  for (const room of ROOMS) assert.ok(visited.has(room.name), `cannot reach ${room.name}`);
});

test('fallen beams stop a walker but not a jumper', () => {
  const world = buildCollision();
  world.solids.push(debris(TRAPS[0]));
  const from = { x: 0, y: 0, z: -12.8 };
  assert.ok(move(world, from, 0, -2).z > -13.4);
  assert.ok(move(world, from, 0, -2, 0.4).z < -14.7);
});

test('nothing that stands or falls blocks a doorway for good, and there is time to dodge', () => {
  for (const t of TRAPS) {
    const world = buildCollision();
    const stands = standing(t);
    const area = debris(t);
    for (const b of [stands, area]) {
      if (!b) continue;
      const hit = world.solids.find((s) => s.y0 < b.y0 + 0.3 && s.y1 > b.y0 + 0.2 &&
        s.x0 < b.x1 - 0.05 && s.x1 > b.x0 + 0.05 && s.z0 < b.z1 - 0.05 && s.z1 > b.z0 + 0.05);
      assert.equal(hit, undefined, `${t.kind} at ${t.x},${t.z} overlaps ${JSON.stringify(hit)}`);
    }
    const y = LEVELS[t.level];
    const player = { x: (area.x0 + area.x1) / 2, y, z: (area.z0 + area.z1) / 2 };
    const s: TrapState = { trap: t, state: 'idle', clock: 0 };
    assert.deepEqual(stepTrap(s, player, 0.016), ['warn']);
    let seconds = 0;
    let events: string[] = [];
    while (s.state !== 'down') {
      events = stepTrap(s, player, 0.016);
      seconds += 0.016;
    }
    assert.ok(seconds > 1.1, `${seconds}`);
    assert.deepEqual(events, ['crash', 'hit']);
  }
});
