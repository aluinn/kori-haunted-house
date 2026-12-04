// Things that fall as you pass. Pure maths (no Three.js) so it can be tested.
import type { Box, Position } from '../world/physics.ts';
import { LEVELS, type Level } from '../world/layout.ts';

export type TrapKind = 'beam' | 'chandelier' | 'cabinet';

export interface Trap {
  kind: TrapKind;
  level: Level;
  x: number; z: number; // beam and chandelier: where it lands. cabinet: where it stands
  span: number; // width of a beam
  toward: 1 | -1; // which way along x a cabinet topples
}

const trap = (kind: TrapKind, level: Level, x: number, z: number, span = 1, toward: 1 | -1 = 1): Trap => ({ kind, level, x, z, span, toward });

export const TRAPS: Trap[] = [
  trap('beam', 'ground', 0, -13.8, 4.6), // foyer
  trap('cabinet', 'ground', -4.45, -7, 1.3, -1), // living room
  trap('cabinet', 'ground', 4.45, -9, 1.3, 1), // library
  trap('beam', 'ground', 0, -22.8, 4.4), // chapel
  trap('chandelier', 'ground', -6.1, -22), // dining room
  trap('chandelier', 'ground', 7, -22.5), // music room
  trap('beam', 'upper', 0, -22.6, 4.4), // gallery
  trap('cabinet', 'upper', -4.45, -27, 1.3, -1), // nursery
  trap('cabinet', 'upper', 4.45, -21.8, 1.3, 1), // sick room
  trap('beam', 'basement', 0, -21.4, 5), // catacombs
];

export const WARNING_SECONDS = 0.85; // creak and dust: time to get clear
export const FALL_SECONDS = 0.45;
export const TRAP_DAMAGE = 18;
const SENSE = 2.2;

const CABINET = { depth: 0.55, height: 2.2 };

const box = (x0: number, x1: number, z0: number, z1: number, y: number, height: number, low?: boolean): Box =>
  ({ x0, x1, y0: y, y1: y + height, z0, z1, low });

/** The solid a trap leaves behind: low enough to jump. */
export function debris(t: Trap): Box {
  const y = LEVELS[t.level];
  if (t.kind === 'beam') return box(t.x - t.span / 2, t.x + t.span / 2, t.z - 0.17, t.z + 0.17, y, 0.4, true);
  if (t.kind === 'chandelier') return box(t.x - 0.5, t.x + 0.5, t.z - 0.5, t.z + 0.5, y, 0.4, true);
  const hinge = t.x + t.toward * (CABINET.depth / 2);
  const end = hinge + t.toward * CABINET.height;
  return box(Math.min(hinge, end), Math.max(hinge, end), t.z - t.span / 2, t.z + t.span / 2, y, CABINET.depth, true);
}

/** What stands there before it falls (only cabinets are in the way). */
export function standing(t: Trap): Box | null {
  if (t.kind !== 'cabinet') return null;
  return box(t.x - CABINET.depth / 2, t.x + CABINET.depth / 2, t.z - t.span / 2, t.z + t.span / 2, LEVELS[t.level], CABINET.height);
}

export interface TrapState {
  trap: Trap;
  state: 'idle' | 'warning' | 'falling' | 'down';
  clock: number;
}

export type TrapEvent = 'warn' | 'crash' | 'hit';

export function stepTrap(s: TrapState, player: Position, dt: number): TrapEvent[] {
  if (s.state === 'down') return [];
  s.clock += dt;
  const area = debris(s.trap);
  const level = Math.abs(player.y - LEVELS[s.trap.level]) < 1;
  // Distance from the player to where it will land.
  const away = Math.hypot(player.x - Math.max(area.x0, Math.min(player.x, area.x1)), player.z - Math.max(area.z0, Math.min(player.z, area.z1)));
  if (s.state === 'idle') {
    if (!level || away > SENSE) return [];
    s.state = 'warning';
    s.clock = 0;
    return ['warn'];
  }
  if (s.state === 'warning') {
    if (s.clock >= WARNING_SECONDS) {
      s.state = 'falling';
      s.clock = 0;
    }
    return [];
  }
  if (s.clock < FALL_SECONDS) return [];
  s.state = 'down';
  return level && away < 0.3 ? ['crash', 'hit'] : ['crash'];
}
