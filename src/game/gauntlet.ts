// The death run behind the catacombs. Pure maths (no Three.js) so it can be tested.
import { GAUNTLET, LEVELS } from '../world/layout.ts';
import type { Box, Position } from '../world/physics.ts';

export const FLOOR = LEVELS.basement;
const MIDDLE = (GAUNTLET.x0 + GAUNTLET.x1) / 2;

export const START_LINE = -31.5;
export const CHECKPOINT = -54.4;
// Near enough to the prize that you cannot pick it up without having crossed the line first.
export const FINISH = -74.2;

export const BLADES = [-35, -38.5, -42].map((z, i) => ({ z, phase: i * 2.1 }));
export const BLADE = { pivot: 3.4, length: 2.7, swing: 0.86, speed: 2.1, radius: 0.5 };
export const PITS = [{ near: -46, far: -47.6 }, { near: -50.4, far: -52 }];
export const SPIKES = [{ near: -56, far: -57.2, offset: 0 }, { near: -59.4, far: -60.6, offset: 1.3 }];
export const CRUSHERS = [{ z: -64, offset: 0 }, { z: -67, offset: 1.5 }];
export const CRUSHER = { depth: 1.3, raised: 2.3, height: 1.1 };
export const LOGS = { from: -73.8, to: -68.8, speed: 2.6, every: 2.6, radius: 0.3 };

const SPIKE_CYCLE = 2.8;
const CRUSH_CYCLE = 3;
const wrap = (t: number, length: number) => ((t % length) + length) % length;

/** Where the blade's edge is: x across the tunnel and height above the floor. */
export function bladeAt(i: number, t: number): { x: number; y: number } {
  const angle = Math.sin(t * BLADE.speed + BLADES[i].phase) * BLADE.swing;
  return { x: MIDDLE + Math.sin(angle) * BLADE.length, y: BLADE.pivot - Math.cos(angle) * BLADE.length };
}

/** 0 hidden, small while the tips peek out as a warning, 1 fully up. */
export function spikeHeight(i: number, t: number): number {
  const at = wrap(t + SPIKES[i].offset, SPIKE_CYCLE);
  if (at < 1.5) return 0;
  if (at < 1.85) return 0.18;
  return 1;
}

/** Height of the underside of a crusher above the floor. */
export function crusherBottom(i: number, t: number): number {
  const at = wrap(t + CRUSHERS[i].offset, CRUSH_CYCLE);
  if (at < 1.7) return CRUSHER.raised;
  if (at < 1.9) return CRUSHER.raised * (1 - ((at - 1.7) / 0.2) ** 2);
  if (at < 2.3) return 0;
  return CRUSHER.raised * ((at - 2.3) / (CRUSH_CYCLE - 2.3));
}

export const crusherBox = (i: number): Box => ({
  x0: GAUNTLET.x0, x1: GAUNTLET.x1, y0: FLOOR, y1: FLOOR + CRUSHER.height,
  z0: CRUSHERS[i].z - CRUSHER.depth / 2, z1: CRUSHERS[i].z + CRUSHER.depth / 2,
});

/** Is this crusher a wall right now? Never once the run is beaten, and not while you are under it. */
export const crusherBlocks = (i: number, t: number, playerZ: number, done: boolean): boolean =>
  !done && crusherBottom(i, t) < 1.6 && Math.abs(playerZ - CRUSHERS[i].z) >= CRUSHER.depth / 2;

/** The logs rolling at this moment, as positions along the tunnel. */
export function logsAt(t: number): number[] {
  const travel = (LOGS.from - LOGS.to) / -LOGS.speed;
  const out: number[] = [];
  for (let age = wrap(t, LOGS.every); age < travel; age += LOGS.every) out.push(LOGS.from + age * LOGS.speed);
  return out;
}

/** The next log lowering into place before it rolls: 0 just appeared to 1 about to go, or null. */
export const LOG_WARNING = 0.65;
export function logComing(t: number): number | null {
  const wait = LOGS.every - wrap(t, LOGS.every);
  return wait < LOG_WARNING ? 1 - wait / LOG_WARNING : null;
}

export type Death = 'blade' | 'pit' | 'spikes' | 'crusher' | 'log';

export const inside = (p: Position): boolean =>
  p.y < FLOOR + 1 && p.x > GAUNTLET.x0 && p.x < GAUNTLET.x1 && p.z < GAUNTLET.z1 && p.z > GAUNTLET.z0;

/** What, if anything, has just got you. `lift` is your height above the floor in a jump. */
export function caught(p: Position, lift: number, t: number): Death | null {
  if (!inside(p)) return null;
  for (let i = 0; i < BLADES.length; i++) {
    if (Math.abs(p.z - BLADES[i].z) > 0.4) continue;
    const b = bladeAt(i, t);
    if (Math.abs(p.x - b.x) < 0.7 && b.y - BLADE.radius < lift + 1.7 && b.y + BLADE.radius > lift) return 'blade';
  }
  if (lift < 0.02 && PITS.some((pit) => p.z < pit.near - 0.1 && p.z > pit.far + 0.1)) return 'pit';
  if (lift < 0.4 && SPIKES.some((s, i) => p.z < s.near && p.z > s.far && spikeHeight(i, t) === 1)) return 'spikes';
  if (CRUSHERS.some((c, i) => Math.abs(p.z - c.z) < CRUSHER.depth / 2 && crusherBottom(i, t) < 1.6)) return 'crusher';
  if (lift < 0.35 && logsAt(t).some((z) => Math.abs(p.z - z) < 0.4)) return 'log';
  return null;
}

export interface Run {
  time: number | null; // seconds on the clock, null when not running
  checkpoint: boolean;
  done: boolean; // finished: the traps rest until you leave
  best: number | null;
}

export const newRun = (best: number | null = null): Run => ({ time: null, checkpoint: false, done: false, best });

export type RunEvent = 'start' | 'checkpoint' | 'finish' | 'caught';

/** Advances the clock. On 'caught', the caller moves the player to `respawn(run)`. */
export function stepRun(run: Run, p: Position, lift: number, t: number, dt: number): { event: RunEvent; death?: Death } | null {
  if (!inside(p)) {
    // Walking out of the tunnel puts everything back.
    run.time = null;
    run.checkpoint = run.done = false;
    return null;
  }
  if (run.done) return null;
  if (run.time !== null) run.time += dt;
  const death = caught(p, lift, t);
  if (death) return { event: 'caught', death };
  if (run.time === null && p.z < START_LINE) {
    run.time = 0;
    return { event: 'start' };
  }
  if (!run.checkpoint && p.z < CHECKPOINT && p.z > SPIKES[0].near) {
    run.checkpoint = true;
    return { event: 'checkpoint' };
  }
  if (p.z < FINISH && run.time !== null) {
    run.done = true;
    run.best = Math.min(run.best ?? Infinity, run.time);
    return { event: 'finish' };
  }
  return null;
}

export const respawn = (run: Run): Position => ({ x: MIDDLE, y: FLOOR, z: run.checkpoint ? CHECKPOINT : START_LINE + 0.6 });
