// The rules of the hunt. Pure maths (no Three.js) so it can be tested.
import { ITEMS, type ClothingItem } from '../config.ts';
import { LEVELS } from '../world/layout.ts';
import type { Position } from '../world/physics.ts';

export interface Mission {
  found: string[]; // item ids, this run
  hasKey: boolean;
  cageOpen: boolean;
  entered: boolean;
}

export const newMission = (): Mission => ({ found: [], hasKey: false, cageOpen: false, entered: false });

export const complete = (m: Mission): boolean => ITEMS.every((item) => m.found.includes(item.id));

export const spotOf = (hide: { level: keyof typeof LEVELS; x: number; z: number }): Position =>
  ({ x: hide.x, y: LEVELS[hide.level], z: hide.z });

/** What the mission text says: the next piece to look for, or the way out. */
export function mission(m: Mission): { title: string; hint: string; next: ClothingItem | null } {
  const next = ITEMS.find((item) => !m.found.includes(item.id)) ?? null;
  if (!next) return { title: 'Escape through the front door', hint: 'The foyer, on the ground floor', next };
  let hint = next.hide.hint;
  if (next.hide.guard === 'cage') {
    if (m.cageOpen) hint = 'The cage in the music room is open';
    else if (m.hasKey) hint = 'You have the key · open the cage in the music room';
  }
  return { title: 'Find the lost collection', hint, next };
}

/** Walking out of the front door with everything. */
export function escaped(m: Mission, from: Position, to: Position): boolean {
  return complete(m) && Math.abs(to.y) < 0.5 && Math.abs(to.x) < 1.6 && from.z <= 0.15 && to.z > 0.15;
}
