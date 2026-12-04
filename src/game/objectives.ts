// The trail through the house that ends at the death run. Pure maths so it can be tested.
import { LEVELS, type Level } from '../world/layout.ts';
import type { Position } from '../world/physics.ts';

export interface Objective {
  title: string;
  hint: string; // how to get there
  spot: Position; // where the marker glows
  done: 'reach' | 'weapon' | 'run'; // what completes it
}

const at = (level: Level, x: number, z: number): Position => ({ x, y: LEVELS[level], z });

export const OBJECTIVES: Objective[] = [
  { title: 'Get inside the house', hint: 'Through the gate, up the path', spot: at('ground', 0, -3), done: 'reach' },
  { title: 'Arm yourself', hint: 'A pistol lies in the foyer · E to pick up', spot: at('ground', 0.9, -2.6), done: 'weapon' },
  { title: 'Search the library', hint: 'The door on your right as you come in', spot: at('ground', 6, -3), done: 'reach' },
  { title: 'Find the music room', hint: 'Back wing, ground floor, far right', spot: at('ground', 7.6, -25), done: 'reach' },
  { title: 'Visit the nursery', hint: 'Upstairs by the left stairs · back wing, left', spot: at('upper', -7.6, -23), done: 'reach' },
  { title: 'Check the sick room', hint: 'Upstairs · back wing, right', spot: at('upper', 7.4, -24), done: 'reach' },
  { title: 'Go down to the catacombs', hint: 'Right-hand stairs in the foyer, down and to the far end', spot: at('basement', -8, -27.5), done: 'reach' },
  { title: 'Survive the death run', hint: 'Through the iron-toothed door · reach the far end', spot: at('basement', -8, -76), done: 'run' },
];

export const REACH = 1.8;

export interface Progress {
  step: number; // index of the current objective; OBJECTIVES.length when all are done
  ranIt: boolean; // the death run has been finished, even if early
}

export const newProgress = (): Progress => ({ step: 0, ranIt: false });

/** Returns the objective just completed, if any. */
export function stepObjectives(p: Progress, player: Position, armed: boolean, finishedRun: boolean): Objective | null {
  p.ranIt ||= finishedRun;
  const current = OBJECTIVES[p.step];
  if (!current) return null;
  const there = Math.abs(player.y - current.spot.y) < 1 && Math.hypot(player.x - current.spot.x, player.z - current.spot.z) < REACH;
  const complete = current.done === 'weapon' ? armed : current.done === 'run' ? p.ranIt : there;
  if (!complete) return null;
  p.step += 1;
  return current;
}
