// The rules of the fight: weapons, ammo, enemies and where they ambush from.
// Pure maths (no Three.js) so it can be tested.
import { groundHeight, move, rayFraction, type Box, type Collision, type Position } from '../world/physics.ts';
import { roomAt } from '../world/layout.ts';

// ------------------------------------------------------------------ weapons
export const WEAPON_IDS = ['pistol', 'shotgun', 'smg', 'axe'] as const; // in the order of keys 1-4
export type WeaponId = (typeof WEAPON_IDS)[number];

export interface WeaponSpec {
  name: string;
  damage: number; // per pellet or swing
  pellets: number;
  spread: number; // radians
  interval: number; // seconds between uses
  automatic: boolean;
  magazine: number; // 0 for melee
  reserve: number; // spare rounds when first picked up, and per ammo box
  reload: number;
  range: number;
}

export const WEAPONS: Record<WeaponId, WeaponSpec> = {
  pistol: { name: 'Pistol', damage: 34, pellets: 1, spread: 0.008, interval: 0.32, automatic: false, magazine: 12, reserve: 36, reload: 1.4, range: 40 },
  shotgun: { name: 'Shotgun', damage: 17, pellets: 8, spread: 0.07, interval: 0.9, automatic: false, magazine: 6, reserve: 18, reload: 2.1, range: 16 },
  smg: { name: 'SMG', damage: 17, pellets: 1, spread: 0.03, interval: 0.095, automatic: true, magazine: 30, reserve: 60, reload: 1.8, range: 30 },
  axe: { name: 'Fire axe', damage: 60, pellets: 1, spread: 0, interval: 0.75, automatic: false, magazine: 0, reserve: 0, reload: 0, range: 2 },
};
export const PUNCH = { damage: 18, interval: 0.55, range: 1.5 };

export interface Rounds { mag: number; spare: number }

export interface Arsenal {
  owned: Partial<Record<WeaponId, Rounds>>;
  current: WeaponId | null; // null: bare hands
  cooldown: number;
  reloading: number; // seconds left
}

export const newArsenal = (): Arsenal => ({ owned: {}, current: null, cooldown: 0, reloading: 0 });

export function select(a: Arsenal, id: WeaponId): boolean {
  if (!a.owned[id] || a.current === id) return false;
  a.current = id;
  a.reloading = 0;
  a.cooldown = 0.25;
  return true;
}

export function cycle(a: Arsenal, direction: 1 | -1): boolean {
  const have = WEAPON_IDS.filter((id) => a.owned[id]);
  if (have.length < 2) return false;
  const at = a.current ? have.indexOf(a.current) : 0;
  return select(a, have[(at + direction + have.length) % have.length]);
}

export function takeWeapon(a: Arsenal, id: WeaponId): void {
  const spec = WEAPONS[id];
  const had = a.owned[id];
  if (had) had.spare += spec.reserve;
  else {
    a.owned[id] = { mag: spec.magazine, spare: spec.reserve };
    select(a, id);
  }
}

/** An ammo box tops up every gun you carry. False if you have none. */
export function takeAmmo(a: Arsenal): boolean {
  let any = false;
  for (const id of WEAPON_IDS) {
    const rounds = a.owned[id];
    if (!rounds || !WEAPONS[id].magazine) continue;
    rounds.spare += Math.ceil(WEAPONS[id].reserve / 2);
    any = true;
  }
  return any;
}

export function reload(a: Arsenal): boolean {
  const id = a.current;
  if (!id || a.reloading > 0) return false;
  const rounds = a.owned[id]!;
  if (!rounds.spare || rounds.mag >= WEAPONS[id].magazine) return false;
  a.reloading = WEAPONS[id].reload;
  return true;
}

export type Use = 'fired' | 'swung' | 'punched' | 'empty' | 'busy';

export function use(a: Arsenal): Use {
  if (a.cooldown > 0 || a.reloading > 0) return 'busy';
  if (!a.current) {
    a.cooldown = PUNCH.interval;
    return 'punched';
  }
  const spec = WEAPONS[a.current];
  a.cooldown = spec.interval;
  if (!spec.magazine) return 'swung';
  const rounds = a.owned[a.current]!;
  if (!rounds.mag) return 'empty';
  rounds.mag -= 1;
  return 'fired';
}

export function tickArsenal(a: Arsenal, dt: number): void {
  a.cooldown = Math.max(0, a.cooldown - dt);
  if (a.reloading > 0) {
    a.reloading -= dt;
    if (a.reloading <= 0 && a.current) {
      a.reloading = 0;
      const rounds = a.owned[a.current]!;
      const moved = Math.min(rounds.spare, WEAPONS[a.current].magazine - rounds.mag);
      rounds.mag += moved;
      rounds.spare -= moved;
    }
  }
}

// ------------------------------------------------------------------ enemies
export type Kind = 'zombie' | 'vampire' | 'ghost';
export type Entrance = 'floor' | 'ceiling' | 'dark' | 'wall';

export const KINDS: Record<Kind, { health: number; speed: number; damage: number; reach: number; windup: number; swing: number; entrances: Entrance[] }> = {
  zombie: { health: 100, speed: 1.15, damage: 14, reach: 1.25, windup: 0.75, swing: 1.5, entrances: ['floor', 'ceiling', 'dark'] },
  vampire: { health: 80, speed: 2.5, damage: 12, reach: 1.2, windup: 0.55, swing: 1.2, entrances: ['ceiling', 'dark'] },
  ghost: { health: 55, speed: 1.6, damage: 10, reach: 1.15, windup: 0.65, swing: 1.4, entrances: ['wall', 'floor'] },
};

/** Seconds to arrive. Nothing can hurt you while it is still arriving. */
export const ENTRANCE_SECONDS: Record<Entrance, number> = { floor: 1.6, ceiling: 1, dark: 0.9, wall: 1.3 };
const STAGGER = 0.35;

export interface Enemy {
  kind: Kind;
  entrance: Entrance;
  x: number; y: number; z: number;
  facing: number;
  health: number;
  state: 'arriving' | 'chasing' | 'attacking' | 'staggered' | 'dying';
  clock: number; // seconds in this state
  struck: boolean; // this attack has already landed or missed
  moving: boolean;
}

export const spawnEnemy = (kind: Kind, entrance: Entrance, at: Position, facing = 0): Enemy => ({
  kind, entrance, ...at, facing, health: KINDS[kind].health, state: 'arriving', clock: 0, struck: false, moving: false,
});

const become = (e: Enemy, state: Enemy['state']) => {
  e.state = state;
  e.clock = 0;
  e.struck = false;
  e.moving = false;
};

const EYE = 1.2;
export function canSee(walls: Box[], a: Position, b: Position): boolean {
  return rayFraction(walls, { x: a.x, y: a.y + EYE, z: a.z }, { x: b.x, y: b.y + EYE, z: b.z }, 0.05) >= 1;
}

/** Advances one enemy. Returns the damage it does to the player on this step. */
export function stepEnemy(e: Enemy, player: Position, dt: number, world: Collision, trail: Position[]): number {
  const stats = KINDS[e.kind];
  e.clock += dt;
  e.moving = false;
  const dx = player.x - e.x;
  const dz = player.z - e.z;
  const distance = Math.hypot(dx, dz);
  const level = Math.abs(player.y - e.y) < 1.2;
  const toPlayer = Math.atan2(-dx, -dz);

  if (e.state === 'dying') return 0;
  if (e.state === 'arriving') {
    e.facing = toPlayer;
    if (e.clock >= ENTRANCE_SECONDS[e.entrance]) become(e, 'chasing');
    return 0;
  }
  if (e.state === 'staggered') {
    if (e.clock >= STAGGER) become(e, 'chasing');
    return 0;
  }
  if (e.state === 'attacking') {
    let damage = 0;
    if (!e.struck && e.clock >= stats.windup) {
      e.struck = true;
      // Stepping out of reach during the wind-up dodges the blow.
      if (distance <= stats.reach + 0.25 && level) damage = stats.damage;
    }
    if (e.clock >= stats.swing) become(e, 'chasing');
    return damage;
  }

  const sees = canSee(world.solids, e, player);
  if (distance <= stats.reach && level && sees) {
    e.facing = toPlayer;
    become(e, 'attacking');
    return 0;
  }
  // Ghosts drift through everything; others follow your footsteps round corners.
  let goal: Position = player;
  if (e.kind !== 'ghost' && (!sees || !level)) {
    for (let i = trail.length - 1; i >= 0; i--) {
      if (Math.abs(trail[i].y - e.y) < 1.2 && canSee(world.solids, e, trail[i])) {
        goal = trail[i];
        break;
      }
    }
  }
  const gx = goal.x - e.x;
  const gz = goal.z - e.z;
  const length = Math.hypot(gx, gz);
  if (length < 0.05) return 0;
  const step = Math.min(length, stats.speed * dt);
  e.facing = Math.atan2(-gx, -gz);
  e.moving = true;
  if (e.kind === 'ghost') {
    e.x += (gx / length) * step;
    e.z += (gz / length) * step;
    e.y += Math.max(-dt * 1.5, Math.min(dt * 1.5, player.y - e.y));
  } else {
    Object.assign(e, move(world, e, (gx / length) * step, (gz / length) * step, 1)); // they clamber over debris
  }
  return 0;
}

export function damageEnemy(e: Enemy, amount: number): 'killed' | 'hurt' | 'ignored' {
  if (e.state === 'dying') return 'ignored';
  e.health -= amount;
  if (e.health <= 0) {
    become(e, 'dying');
    return 'killed';
  }
  // A solid hit knocks them off their attack.
  if (amount >= 30 && e.state !== 'arriving') become(e, 'staggered');
  return 'hurt';
}

export interface Ray { x: number; y: number; z: number }
export interface Hit { enemy: Enemy; distance: number; head: boolean }

const BODY_RADIUS = 0.38;

/** The first living enemy along a ray (direction of length 1), ignoring anything behind a wall. */
export function shoot(walls: Box[], enemies: Enemy[], from: Position, dir: Ray, range: number, skip = 0): Hit | null {
  const end = { x: from.x + dir.x * range, y: from.y + dir.y * range, z: from.z + dir.z * range };
  let nearest = rayFraction(walls, from, end, 0) * range;
  let found: Hit | null = null;
  for (const enemy of enemies) {
    if (enemy.state === 'dying' || (enemy.state === 'arriving' && enemy.clock < ENTRANCE_SECONDS[enemy.entrance] * 0.45)) continue;
    const ox = from.x - enemy.x;
    const oz = from.z - enemy.z;
    const a = dir.x * dir.x + dir.z * dir.z;
    if (a < 1e-6) continue;
    const b = 2 * (ox * dir.x + oz * dir.z);
    const c = ox * ox + oz * oz - BODY_RADIUS * BODY_RADIUS;
    const root = b * b - 4 * a * c;
    if (root < 0) continue;
    const t = (-b - Math.sqrt(root)) / (2 * a);
    if (t < skip || t > nearest) continue;
    const height = from.y + dir.y * t - enemy.y;
    if (height < 0 || height > 1.85) continue;
    nearest = t;
    found = { enemy, distance: t, head: height > 1.38 };
  }
  return found;
}

/** Everything within an arm's (or axe's) reach and roughly in front. */
export function strike(walls: Box[], enemies: Enemy[], from: Position, yaw: number, range: number): Enemy[] {
  return enemies.filter((e) => {
    if (e.state === 'dying' || Math.abs(e.y - from.y) > 1.2) return false;
    const dx = e.x - from.x;
    const dz = e.z - from.z;
    const d = Math.hypot(dx, dz);
    const ahead = (-Math.sin(yaw) * dx - Math.cos(yaw) * dz) / (d || 1);
    return d <= range + 0.3 && ahead > 0.4 && canSee(walls, from, e);
  });
}

/** A spot in the same room to ambush from, mostly to the side or behind. */
export function ambushPoint(world: Collision, player: Position, yaw: number, random: () => number = Math.random, others: Enemy[] = []): Position | null {
  const room = roomAt(player.x, player.y, player.z);
  if (room === 'Grounds') return null;
  for (let attempt = 0; attempt < 60; attempt++) {
    const turn = attempt < 40 ? (1.1 + random() * 2) * (random() < 0.5 ? 1 : -1) : random() * Math.PI * 2;
    const distance = 2.6 + random() * 3.4;
    const x = player.x - Math.sin(yaw + turn) * distance;
    const z = player.z - Math.cos(yaw + turn) * distance;
    const y = groundHeight(world, x, z, player.y);
    if (y === null || Math.abs(y - player.y) > 0.05) continue;
    const at = { x, y, z };
    if (roomAt(x, y, z) !== room) continue;
    if (others.some((e) => e.state !== 'dying' && Math.abs(e.y - y) < 1 && Math.hypot(e.x - x, e.z - z) < 1)) continue; // someone is there
    const settled = move(world, at, 0.001, 0);
    if (Math.hypot(settled.x - x, settled.z - z) > 0.05) continue; // inside furniture or a wall
    if (canSee(world.solids, at, player)) return at;
  }
  return null;
}

/**
 * The living enemy nearest the crosshair, and the camera turn that would point at its chest.
 * Null if nobody is close enough to the middle of the view.
 */
export function aimTarget(walls: Box[], enemies: Enemy[], eye: Position, yaw: number, pitch: number, cone = 0.2) {
  let best: { yaw: number; pitch: number } | null = null;
  let nearest = cone;
  for (const e of enemies) {
    if (e.state === 'dying') continue;
    const chest = { x: e.x, y: e.y + 1.15, z: e.z };
    if (rayFraction(walls, eye, chest, 0) < 1) continue;
    const dx = chest.x - eye.x;
    const dy = chest.y - eye.y;
    const dz = chest.z - eye.z;
    const flat = Math.hypot(dx, dz);
    const turn = { yaw: Math.atan2(-dx, -dz) - yaw, pitch: Math.atan2(-dy, flat) - pitch };
    turn.yaw = Math.atan2(Math.sin(turn.yaw), Math.cos(turn.yaw));
    const off = Math.hypot(turn.yaw, turn.pitch);
    if (off < nearest) {
      nearest = off;
      best = turn;
    }
  }
  return best;
}

// ------------------------------------------------------------------ pickups
export type PickupKind = WeaponId | 'ammo' | 'health';
export const PICKUP_REACH = 1.8;
export const MAX_HEALTH = 100;
export const HEAL = 40;

/** [what, x, y, z] */
export const PICKUPS: [PickupKind, number, number, number][] = [
  ['pistol', 0.9, 0, -2.6],
  ['axe', -5.4, 0, -7.8],
  ['shotgun', -7.5, 0.8, -13], // on the kitchen table
  ['smg', 8, 3.6, -12],
  ['ammo', -1.2, 0, -15.8], ['ammo', 6.5, 0, -8.8], ['ammo', 0.8, 3.6, -14], ['ammo', -6, 3.6, -6.5], ['ammo', 0.5, -3.6, -4],
  ['health', -5, 0, -16.4], ['health', 9.8, 0, -1.6], ['health', -6, 3.6, -16], ['health', 3.6, -3.6, -15],
  // the back wing
  ['ammo', -6, 0, -28], ['ammo', 6, 0, -19.5], ['ammo', 1.5, 3.6, -25], ['ammo', 6.5, 3.6, -28], ['ammo', -2, -3.6, -23],
  ['health', 0, 0, -27], ['health', -5.2, 3.6, -19.4], ['health', 8, 3.6, -26], ['health', 5, -3.6, -28],
  // the prize at the end of the death run
  ['shotgun', -8, -3.6, -77.3], ['ammo', -9.5, -3.6, -76.8], ['ammo', -6.5, -3.6, -76.8], ['health', -9.6, -3.6, -75.2],
];
