import test from 'node:test';
import assert from 'node:assert/strict';
import {
  ambushPoint, canSee, damageEnemy, KINDS, newArsenal, PICKUP_REACH, PICKUPS, reload, shoot, spawnEnemy, stepEnemy,
  takeAmmo, takeWeapon, tickArsenal, use, WEAPONS,
} from '../src/game/combat.ts';
import { buildCollision, roomAt } from '../src/world/layout.ts';
import { groundHeight, move } from '../src/world/physics.ts';

const world = buildCollision();
const open = { x: 0, y: 0, z: -2.5 }; // clear floor in the foyer

test('a magazine empties, clicks, and reloads from the spare rounds', () => {
  const a = newArsenal();
  assert.equal(use(a), 'punched');
  takeWeapon(a, 'pistol');
  assert.equal(a.current, 'pistol');
  for (let i = 0; i < WEAPONS.pistol.magazine; i++) {
    tickArsenal(a, 1);
    assert.equal(use(a), 'fired');
  }
  tickArsenal(a, 1);
  assert.equal(use(a), 'empty');
  assert.ok(reload(a));
  assert.equal(use(a), 'busy');
  tickArsenal(a, 2);
  assert.deepEqual(a.owned.pistol, { mag: 12, spare: 24 });
  assert.ok(takeAmmo(a));
  assert.equal(a.owned.pistol!.spare, 42);
});

test('an arriving enemy cannot hurt you, then telegraphs a blow you can step away from', () => {
  const e = spawnEnemy('zombie', 'floor', { x: 0, y: 0, z: -3.4 });
  let damage = 0;
  for (let i = 0; i < 90; i++) damage += stepEnemy(e, open, 1 / 60, world, []);
  assert.equal(damage, 0);
  while (e.state !== 'attacking') stepEnemy(e, open, 1 / 60, world, []);
  const away = { x: 0, y: 0, z: 0 - 0.6 };
  for (let i = 0; i < 90; i++) assert.equal(stepEnemy(e, away, 1 / 60, world, []) > 0 && e.clock < KINDS.zombie.windup, false);
  while (e.state !== 'attacking') stepEnemy(e, open, 1 / 60, world, []);
  let landed = 0;
  for (let i = 0; i < 80; i++) landed += stepEnemy(e, open, 1 / 60, world, []);
  assert.equal(landed, KINDS.zombie.damage);
});

test('shots hit the nearest enemy, count heads, and stop at walls', () => {
  const near = spawnEnemy('zombie', 'dark', { x: 0, y: 0, z: -6 });
  near.state = 'chasing';
  const hit = shoot(world.solids, [near], { x: 0, y: 1.1, z: -2 }, { x: 0, y: 0, z: -1 }, 30);
  assert.equal(hit?.enemy, near);
  assert.equal(hit?.head, false);
  assert.equal(shoot(world.solids, [near], { x: 0, y: 1.55, z: -2 }, { x: 0, y: 0, z: -1 }, 30)?.head, true);
  const behindWall = spawnEnemy('zombie', 'dark', { x: -6, y: 0, z: -6 });
  behindWall.state = 'chasing';
  assert.equal(shoot(world.solids, [behindWall], { x: 0, y: 1.1, z: -6 }, { x: -1, y: 0, z: 0 }, 30), null);
  assert.equal(damageEnemy(near, 40), 'hurt');
  assert.equal(damageEnemy(near, 80), 'killed');
  assert.equal(damageEnemy(near, 80), 'ignored');
});

test('ambushes appear in your room, on its floor, in sight, and never outdoors', () => {
  let seed = 5;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const player of [open, { x: -8, y: 0, z: -3 }, { x: 8, y: 3.6, z: -4 }, { x: 0, y: -3.6, z: -8 }]) {
    for (let i = 0; i < 20; i++) {
      const at = ambushPoint(world, player, random() * 6, random);
      assert.ok(at, `no spot near ${JSON.stringify(player)}`);
      assert.equal(roomAt(at.x, at.y, at.z), roomAt(player.x, player.y, player.z));
      assert.ok(Math.hypot(at.x - player.x, at.z - player.z) >= 2.5);
      assert.ok(canSee(world.solids, at, player));
    }
  }
  assert.equal(ambushPoint(world, { x: 0, y: 0, z: 10 }, 0, random), null);
});

test('every pickup can be reached on foot', () => {
  for (const [kind, x, y, z] of PICKUPS) {
    const floor = Math.round(y / 3.6) * 3.6;
    let reachable = false;
    for (let a = 0; a < 16 && !reachable; a++) {
      for (const r of [0, 0.6, 1.2, PICKUP_REACH - 0.1]) {
        const p = { x: x + Math.cos(a) * r, y: floor, z: z + Math.sin(a) * r };
        const h = groundHeight(world, p.x, p.z, p.y);
        const settled = move(world, p, 0.001, 0);
        if (h === floor && Math.hypot(settled.x - p.x, settled.z - p.z) < 0.01) reachable = true;
      }
    }
    assert.ok(reachable, `${kind} at ${x},${y},${z}`);
  }
});
