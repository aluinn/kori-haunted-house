import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCollision, cameraBlockers, GAUNTLET, HOUSE, levelAt, ROOMS, roomAt, SPAWN, YARD } from '../src/world/layout.ts';
import { move, PLAYER_RADIUS, rayFraction, type Position } from '../src/world/physics.ts';
import { fall, grounded, JUMP_SPEED } from '../src/world/physics.ts';

const world = buildCollision();

/** Walks everywhere reachable from the spawn using the real movement code. */
function explore(): Position[] {
  const CELL = 0.4;
  const key = (p: Position) => `${Math.round(p.x / CELL)},${Math.round(p.z / CELL)},${levelAt(p.y)}`;
  const seen = new Set([key(SPAWN)]);
  const found: Position[] = [SPAWN];
  for (let i = 0; i < found.length; i++) {
    for (const [dx, dz] of [[CELL, 0], [-CELL, 0], [0, CELL], [0, -CELL]]) {
      const next = move(world, found[i], dx, dz);
      const k = key(next);
      if (!seen.has(k)) {
        seen.add(k);
        found.push(next);
      }
    }
  }
  return found;
}

const reachable = explore();

test('every room on every floor can be walked to from the gate', () => {
  const visited = new Set(reachable.map((p) => roomAt(p.x, p.y, p.z)));
  for (const room of ROOMS) assert.ok(visited.has(room.name), `cannot reach ${room.name}`);
});

test('nobody can leave the grounds or drop out of the world', () => {
  for (const p of reachable) {
    // Only the tunnel runs past the fence, and only underground.
    const tunnel = p.y < -3 && p.x > GAUNTLET.x0 && p.x < GAUNTLET.x1 && p.z > GAUNTLET.z0;
    assert.ok(tunnel || (p.x >= YARD.x0 && p.x <= YARD.x1 && p.z >= YARD.z0 && p.z <= YARD.z1), JSON.stringify(p));
    assert.ok(p.y >= -3.61 && p.y <= 3.61, JSON.stringify(p));
  }
});

test('a sprinting player on a very slow frame cannot pass through a wall', () => {
  const p = move(world, { x: -8, y: 0, z: -2 }, 0, 6);
  assert.ok(p.z <= HOUSE.z1 - PLAYER_RADIUS, `ended at z=${p.z}`);
});

test('stairs lead up and down', () => {
  const up = move(world, { x: -2.9, y: 0, z: -5 }, 0, -8.5);
  assert.equal(up.y, 3.6);
  assert.equal(move(world, up, 0, 8.5).y, 0);
  const down = move(world, { x: 2.9, y: 0, z: -5 }, 0, -8.5);
  assert.equal(down.y, -3.6);
  assert.equal(move(world, down, 0, 8.5).y, 0);
});

test('the camera stops at walls', () => {
  const hit = rayFraction(cameraBlockers(), { x: -8, y: 1.6, z: -2 }, { x: -8, y: 1.6, z: 2 }, 0.2);
  assert.ok(hit < 0.5, `fraction ${hit}`);
});

test('a jump rises about two thirds of a metre and lands quickly', () => {
  let jump = { lift: 0, rise: JUMP_SPEED };
  let highest = 0;
  let seconds = 0;
  do {
    jump = fall(jump, 1 / 60);
    highest = Math.max(highest, jump.lift);
    seconds += 1 / 60;
  } while (!grounded(jump) && seconds < 3);
  assert.ok(highest > 0.6 && highest < 0.75, `apex ${highest}`);
  assert.ok(seconds > 0.45 && seconds < 0.65, `airtime ${seconds}`);
});
