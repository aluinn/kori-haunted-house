// Collision and ground-following. Pure maths (no Three.js) so it can be tested.

/** Axis-aligned box. */
export interface Box {
  x0: number; x1: number;
  y0: number; y1: number;
  z0: number; z1: number;
  low?: boolean; // fallen debris: can be jumped, and the dead clamber over it
}

/** A walkable flat rectangle. */
export interface Slab {
  x0: number; x1: number;
  z0: number; z1: number;
  y: number;
}

/** A staircase running along z. Height goes from yAtZ0 to yAtZ1. */
export interface Ramp {
  x0: number; x1: number;
  z0: number; z1: number;
  yAtZ0: number;
  yAtZ1: number;
}

export interface Collision {
  solids: Box[];
  slabs: Slab[];
  ramps: Ramp[];
}

export interface Position { x: number; y: number; z: number }

export const PLAYER_RADIUS = 0.35;
export const PLAYER_HEIGHT = 1.7;
const STEP = 0.5; // highest ledge you can walk up

const within = (v: number, a: number, b: number) => v >= a && v <= b;

/** Highest walkable surface at (x, z) that is reachable from height y. */
export function groundHeight(world: Collision, x: number, z: number, y: number): number | null {
  let best: number | null = null;
  const consider = (h: number) => {
    if (h <= y + STEP && (best === null || h > best)) best = h;
  };
  for (const s of world.slabs) if (within(x, s.x0, s.x1) && within(z, s.z0, s.z1)) consider(s.y);
  for (const r of world.ramps) {
    if (within(x, r.x0, r.x1) && within(z, r.z0, r.z1)) {
      consider(r.yAtZ0 + ((z - r.z0) / (r.z1 - r.z0)) * (r.yAtZ1 - r.yAtZ0));
    }
  }
  return best;
}

function pushOut(world: Collision, p: Position, lift: number): void {
  const r = PLAYER_RADIUS;
  for (const b of world.solids) {
    // Ignore anything entirely below the knees or above the head.
    if (b.y1 <= p.y + 0.15 || b.y0 >= p.y + PLAYER_HEIGHT) continue;
    if (b.low && lift > 0.1) continue;
    const nx = Math.max(b.x0, Math.min(p.x, b.x1));
    const nz = Math.max(b.z0, Math.min(p.z, b.z1));
    const dx = p.x - nx;
    const dz = p.z - nz;
    const d2 = dx * dx + dz * dz;
    if (d2 >= r * r) continue;
    if (d2 > 1e-9) {
      const d = Math.sqrt(d2);
      p.x = nx + (dx / d) * r;
      p.z = nz + (dz / d) * r;
    } else {
      // Centre is inside the box: leave by the nearest face.
      const exits = [p.x - b.x0, b.x1 - p.x, p.z - b.z0, b.z1 - p.z];
      const i = exits.indexOf(Math.min(...exits));
      if (i === 0) p.x = b.x0 - r;
      else if (i === 1) p.x = b.x1 + r;
      else if (i === 2) p.z = b.z0 - r;
      else p.z = b.z1 + r;
    }
  }
}

export const JUMP_SPEED = 4.5;
export const RISING_GRAVITY = 15;
const FALLING_GRAVITY = 23; // coming down faster than going up feels less floaty

/** A jump is a height above the floor, so walls, furniture and stairs behave as when walking. */
export interface Jump { lift: number; rise: number }

export const grounded = (j: Jump): boolean => j.lift === 0 && j.rise <= 0;

export function fall(j: Jump, dt: number): Jump {
  if (grounded(j)) return { lift: 0, rise: 0 };
  const rise = j.rise - (j.rise > 0 ? RISING_GRAVITY : FALLING_GRAVITY) * dt;
  const lift = j.lift + ((j.rise + rise) / 2) * dt;
  return lift > 0 ? { lift, rise } : { lift: 0, rise: 0 };
}

/** Move by (dx, dz), sliding along walls and following floors and stairs. */
export function move(world: Collision, from: Position, dx: number, dz: number, lift = 0): Position {
  const p = { ...from };
  // Small sub-steps so a slow frame can never tunnel through a wall.
  const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.1));
  for (let i = 0; i < steps; i++) {
    const before = { ...p };
    p.x += dx / steps;
    p.z += dz / steps;
    pushOut(world, p, lift);
    const h = groundHeight(world, p.x, p.z, p.y);
    if (h === null || p.y - h > STEP) Object.assign(p, before); // no floor there
    else p.y = h;
  }
  return p;
}

/** Fraction (0..1) of the way from a to b at which the line first hits a box. */
export function rayFraction(boxes: Box[], a: Position, b: Position, margin: number): number {
  let nearest = 1;
  const d = [b.x - a.x, b.y - a.y, b.z - a.z];
  const o = [a.x, a.y, a.z];
  for (const box of boxes) {
    const lo = [box.x0 - margin, box.y0 - margin, box.z0 - margin];
    const hi = [box.x1 + margin, box.y1 + margin, box.z1 + margin];
    let enter = 0;
    let exit = nearest;
    for (let i = 0; i < 3 && enter <= exit; i++) {
      if (Math.abs(d[i]) < 1e-9) {
        if (o[i] < lo[i] || o[i] > hi[i]) enter = Infinity;
        continue;
      }
      const t1 = (lo[i] - o[i]) / d[i];
      const t2 = (hi[i] - o[i]) / d[i];
      enter = Math.max(enter, Math.min(t1, t2));
      exit = Math.min(exit, Math.max(t1, t2));
    }
    // enter === 0 means the start is already within the margin; ignore that box.
    if (enter > 0 && enter <= exit) nearest = enter;
  }
  return nearest;
}
