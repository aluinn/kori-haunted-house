// The floor plan of the mansion and grounds. Walls, collisions, visuals and
// (later) the minimap are all generated from this file. Units are metres.
// The front door faces +z; you start outside the gate looking towards -z.
import type { Box, Collision, Ramp, Slab } from './physics.ts';

export const FLOOR_HEIGHT = 3.6;
export const LEVELS = { basement: -FLOOR_HEIGHT, ground: 0, upper: FLOOR_HEIGHT } as const;
export type Level = keyof typeof LEVELS;

export const HOUSE = { x0: -12, x1: 12, z0: -30, z1: 0 };
export const YARD = { x0: -22, x1: 22, z0: -36, z1: 26 };
export const WING = -18; // where the back wing begins
/** The death run: a tunnel under the back garden, reached from the catacombs. */
export const GAUNTLET = { x0: -10.5, x1: -5.5, z0: -78, z1: HOUSE.z0 };
export const GATE = { z: 14, halfWidth: 2 };
export const SPAWN = { x: 0, y: 0, z: 21 };

const WALL = 0.3;
const DOOR_HEIGHT = 2.7;

export interface Room { name: string; level: Level; x0: number; x1: number; z0: number; z1: number }

export const ROOMS: Room[] = [
  { name: 'Foyer', level: 'ground', x0: -4, x1: 4, z0: -18, z1: 0 },
  { name: 'Living Room', level: 'ground', x0: -12, x1: -4, z0: -9, z1: 0 },
  { name: 'Kitchen', level: 'ground', x0: -12, x1: -4, z0: -18, z1: -9 },
  { name: 'Library', level: 'ground', x0: 4, x1: 12, z0: -18, z1: 0 },
  { name: 'Landing', level: 'upper', x0: -4, x1: 4, z0: -18, z1: 0 },
  { name: 'Bedroom', level: 'upper', x0: -12, x1: -4, z0: -9, z1: 0 },
  { name: 'Walk-in Wardrobe', level: 'upper', x0: -12, x1: -4, z0: -18, z1: -9 },
  { name: 'Attic', level: 'upper', x0: 4, x1: 12, z0: -18, z1: 0 },
  { name: 'Crypt', level: 'basement', x0: -12, x1: 12, z0: -18, z1: 0 },
  // The back wing
  { name: 'Dining Room', level: 'ground', x0: -12, x1: -4, z0: -30, z1: -18 },
  { name: 'Chapel', level: 'ground', x0: -4, x1: 4, z0: -30, z1: -18 },
  { name: 'Music Room', level: 'ground', x0: 4, x1: 12, z0: -30, z1: -18 },
  { name: 'Nursery', level: 'upper', x0: -12, x1: -4, z0: -30, z1: -18 },
  { name: 'Portrait Gallery', level: 'upper', x0: -4, x1: 4, z0: -30, z1: -18 },
  { name: 'Sick Room', level: 'upper', x0: 4, x1: 12, z0: -30, z1: -18 },
  { name: 'Catacombs', level: 'basement', x0: -12, x1: 12, z0: -30, z1: -18 },
  { name: 'The Death Run', level: 'basement', ...GAUNTLET },
];

/** A wall along one axis. `at` is the fixed coordinate; doors are centres along the wall. */
export interface Wall {
  level: Level;
  axis: 'x' | 'z'; // direction the wall runs
  at: number;
  from: number;
  to: number;
  doors: { at: number; width: number }[];
  exterior?: 1 | -1; // which side faces outdoors
}

const door = (at: number, width = 1.8) => ({ at, width });

function shell(level: Level, frontDoors: Wall['doors']): Wall[] {
  const { x0, x1, z0, z1 } = HOUSE;
  return [
    { level, axis: 'x', at: z1, from: x0, to: x1, doors: frontDoors, exterior: 1 },
    { level, axis: 'x', at: z0, from: x0, to: x1, doors: [], exterior: -1 },
    { level, axis: 'z', at: x0, from: z0, to: z1, doors: [], exterior: -1 },
    { level, axis: 'z', at: x1, from: z0, to: z1, doors: [], exterior: 1 },
  ];
}

/** The wall dividing old house from back wing, and the wing's two partitions. */
function wing(level: Level): Wall[] {
  return [
    { level, axis: 'x', at: WING, from: -12, to: 12, doors: [door(-6, 1.6), door(0), door(8)] },
    { level, axis: 'z', at: -4, from: -30, to: WING, doors: [door(-24)] },
    { level, axis: 'z', at: 4, from: -30, to: WING, doors: [door(-24)] },
  ];
}

export const WALLS: Wall[] = [
  ...shell('ground', [door(0, 2.6)]),
  { level: 'ground', axis: 'z', at: -4, from: -18, to: 0, doors: [door(-15), door(-3)] },
  { level: 'ground', axis: 'z', at: 4, from: -18, to: 0, doors: [door(-15), door(-3)] },
  { level: 'ground', axis: 'x', at: -9, from: -12, to: -4, doors: [door(-8)] },
  ...wing('ground'),

  ...shell('upper', []),
  { level: 'upper', axis: 'z', at: -4, from: -18, to: 0, doors: [door(-15), door(-3)] },
  { level: 'upper', axis: 'z', at: 4, from: -18, to: 0, doors: [door(-15), door(-3)] },
  { level: 'upper', axis: 'x', at: -9, from: -12, to: -4, doors: [door(-8)] },
  ...wing('upper'),

  ...shell('basement', []).map(({ exterior: _outside, ...wall }) =>
    wall.axis === 'x' && wall.at === HOUSE.z0 ? { ...wall, doors: [door((GAUNTLET.x0 + GAUNTLET.x1) / 2, 2.2)] } : wall),
  { level: 'basement', axis: 'z', at: GAUNTLET.x0, from: GAUNTLET.z0, to: GAUNTLET.z1, doors: [] },
  { level: 'basement', axis: 'z', at: GAUNTLET.x1, from: GAUNTLET.z0, to: GAUNTLET.z1, doors: [] },
  { level: 'basement', axis: 'x', at: GAUNTLET.z0, from: GAUNTLET.x0, to: GAUNTLET.x1, doors: [] },
  { level: 'basement', axis: 'x', at: WING, from: -12, to: 12, doors: [door(-9, 2.2), door(8, 2.2)] },
];

/** up: ground to upper. down: ground to basement. Both run along the foyer walls. */
export const STAIRS: Ramp[] = [
  { x0: -3.85, x1: -2, z0: -12, z1: -6, yAtZ0: LEVELS.upper, yAtZ1: LEVELS.ground },
  { x0: 2, x1: 3.85, z0: -12, z1: -6, yAtZ0: LEVELS.basement, yAtZ1: LEVELS.ground },
];

/** A rectangle with one rectangular hole, as up to four pieces. */
function withHole(y: number, hole: Ramp): Slab[] {
  const { x0, x1, z0, z1 } = HOUSE;
  return [
    { x0, x1: hole.x0, z0, z1, y },
    { x0: hole.x1, x1, z0, z1, y },
    { x0: hole.x0, x1: hole.x1, z0, z1: hole.z0, y },
    { x0: hole.x0, x1: hole.x1, z0: hole.z1, z1, y },
  ];
}

export const HOUSE_FLOORS: Record<Level, Slab[]> = {
  basement: [{ ...HOUSE, y: LEVELS.basement }],
  ground: withHole(LEVELS.ground, STAIRS[1]),
  upper: withHole(LEVELS.upper, STAIRS[0]),
};

/** Outdoor ground, left open under the house so the basement stairs show. */
export const YARD_FLOORS: Slab[] = [
  { x0: YARD.x0, x1: YARD.x1, z0: HOUSE.z1, z1: YARD.z1, y: 0 },
  { x0: YARD.x0, x1: YARD.x1, z0: YARD.z0, z1: HOUSE.z0, y: 0 },
  { x0: YARD.x0, x1: HOUSE.x0, z0: HOUSE.z0, z1: HOUSE.z1, y: 0 },
  { x0: HOUSE.x1, x1: YARD.x1, z0: HOUSE.z0, z1: HOUSE.z1, y: 0 },
];

export type PropKind =
  | 'sofa' | 'table' | 'fireplace' | 'counter' | 'shelf' | 'bed' | 'rail' | 'dresser'
  | 'crate' | 'coffin' | 'pillar' | 'grave' | 'tree' | 'tower' | 'clock'
  | 'set'; // solid pieces of the back wing, drawn by wing.ts

export interface Prop { kind: PropKind; level: Level; x: number; z: number; w: number; d: number; h: number }

const prop = (kind: PropKind, level: Level, x: number, z: number, w: number, d: number, h: number): Prop =>
  ({ kind, level, x, z, w, d, h });

export const PROPS: Prop[] = [
  // Living room
  prop('fireplace', 'ground', -11.5, -4.5, 0.7, 2.6, 1.6),
  prop('sofa', 'ground', -8.2, -4.5, 1, 2.8, 0.9),
  prop('table', 'ground', -9.8, -4.5, 0.9, 1.4, 0.45),
  // Foyer
  prop('clock', 'ground', -2.4, -17.6, 0.6, 0.4, 2.4),
  // Kitchen
  prop('counter', 'ground', -11.4, -13.5, 0.9, 6, 0.95),
  prop('counter', 'ground', -9, -17.4, 3, 0.9, 0.95),
  prop('table', 'ground', -7.5, -13, 2.2, 1.3, 0.8),
  // Library
  prop('shelf', 'ground', 11.55, -9, 0.6, 15, 2.8),
  prop('shelf', 'ground', 8, -6.5, 3.6, 0.6, 2.4),
  prop('shelf', 'ground', 8, -11.5, 3.6, 0.6, 2.4),
  prop('table', 'ground', 8, -3, 1.8, 1.1, 0.8),
  // Bedroom
  prop('bed', 'upper', -10.4, -4.5, 2.8, 2, 0.7),
  prop('dresser', 'upper', -6.5, -0.6, 1.8, 0.6, 1.1),
  // Wardrobe
  prop('rail', 'upper', -11.3, -13.5, 0.7, 6.5, 1.9),
  prop('rail', 'upper', -9.4, -17.3, 3, 0.7, 1.9),
  prop('dresser', 'upper', -8, -13.5, 1.2, 2, 0.9),
  // Attic
  prop('crate', 'upper', 10.8, -16.6, 1.4, 1.4, 1.2),
  prop('crate', 'upper', 10.8, -15.1, 1.1, 1.1, 0.9),
  prop('crate', 'upper', 11, -9, 1.3, 1.3, 1.3),
  prop('crate', 'upper', 6.8, -7, 1, 1, 0.8),
  prop('coffin', 'upper', 9, -3.5, 1, 2.3, 0.7),
  // Crypt
  prop('coffin', 'basement', -8, -4, 1.1, 2.4, 0.9),
  prop('coffin', 'basement', -8, -9, 1.1, 2.4, 0.9),
  prop('coffin', 'basement', -8, -14, 1.1, 2.4, 0.9),
  prop('coffin', 'basement', 8, -9, 1.1, 2.4, 0.9),
  prop('coffin', 'basement', 0, -15.5, 1.4, 2.8, 1.1),
  ...[-4.5, -9, -13.5].flatMap((z) => [-4, 6].map((x) => prop('pillar', 'basement', x, z, 0.8, 0.8, FLOOR_HEIGHT))),
  // Dining room: the long table and sideboard
  prop('set', 'ground', -8.8, -24, 1.5, 5, 0.8),
  prop('set', 'ground', -11.5, -24, 0.7, 3.2, 1),
  // Chapel: pews and altar
  ...[-21, -26].flatMap((z) => [-2.4, 2.4].map((x) => prop('set', 'ground', x, z, 2, 0.6, 0.9))),
  prop('set', 'ground', 0, -28.8, 2.4, 0.9, 1.1),
  // Music room: the piano and its stool
  prop('set', 'ground', 9.6, -27.4, 2.2, 1.6, 1.1),
  prop('set', 'ground', 9.6, -25.8, 0.7, 0.4, 0.55),
  // Nursery: three cots and the rocking chair
  ...[-20.6, -24, -27.6].map((z) => prop('set', 'upper', -11, z, 1.5, 0.85, 1)),
  prop('set', 'upper', -7, -28.4, 0.8, 0.8, 1),
  // Gallery: busts on plinths
  ...[-20.4, -27.4].flatMap((z) => [-3.3, 3.3].map((x) => prop('set', 'upper', x, z, 0.55, 0.55, 1.6))),
  // Sick room: iron beds
  ...[-20.6, -24, -27.6].map((z) => prop('set', 'upper', 10.6, z, 2.2, 1.05, 0.85)),
  // Catacombs
  prop('coffin', 'basement', -8, -24, 1.1, 2.4, 0.9),
  prop('coffin', 'basement', 0, -27.5, 1.4, 2.6, 1.1),
  prop('coffin', 'basement', 8, -24, 1.1, 2.4, 0.9),
  ...[-4, 4].flatMap((x) => [-22, -26.5].map((z) => prop('pillar', 'basement', x, z, 0.8, 0.8, FLOOR_HEIGHT))),
  // Graveyard, either side of the path
  ...[3.5, 7, 10.5].flatMap((z) =>
    [-15, -11.5, -8, 8, 11.5, 15].map((x) => prop('grave', 'ground', x + ((z * 7) % 1.3) - 0.6, z, 0.9, 0.3, 1.1)),
  ),
  // Turrets at the front corners of the house
  prop('tower', 'ground', -13.45, -0.2, 2.8, 2.8, 11),
  prop('tower', 'ground', 13.45, -0.2, 2.8, 2.8, 11),
  // Pines inside the grounds
  ...([[-4.6, 17], [4.8, 18], [-10, 20], [10.5, 19], [-18, 3], [18, 1.5], [-18.5, 12], [18, 12.5], [-17, -16], [17.5, -19],
    [-9, -33], [8, -33.5], [-16, 23], [16.5, 23.5]] as const).map(([x, z]) => prop('tree', 'ground', x, z, 0.5, 0.5, 9)),
];

/** The solid pieces of a wall: everything except its doorways, plus the lintels above them. */
export function wallBoxes(wall: Wall): Box[] {
  const y = LEVELS[wall.level];
  const box = (from: number, to: number, y0: number, y1: number): Box =>
    wall.axis === 'x'
      ? { x0: from, x1: to, y0, y1, z0: wall.at - WALL / 2, z1: wall.at + WALL / 2 }
      : { x0: wall.at - WALL / 2, x1: wall.at + WALL / 2, y0, y1, z0: from, z1: to };
  const boxes: Box[] = [];
  let cursor = wall.from;
  for (const d of [...wall.doors].sort((a, b) => a.at - b.at)) {
    boxes.push(box(cursor, d.at - d.width / 2, y, y + FLOOR_HEIGHT));
    boxes.push(box(d.at - d.width / 2, d.at + d.width / 2, y + DOOR_HEIGHT, y + FLOOR_HEIGHT));
    cursor = d.at + d.width / 2;
  }
  boxes.push(box(cursor, wall.to, y, y + FLOOR_HEIGHT));
  return boxes;
}

export const propBox = (p: Prop): Box => ({
  x0: p.x - p.w / 2, x1: p.x + p.w / 2,
  y0: LEVELS[p.level], y1: LEVELS[p.level] + p.h,
  z0: p.z - p.d / 2, z1: p.z + p.d / 2,
});

/** Invisible barriers that stop you entering stairs sideways or falling down stairwells. */
function stairGuards(s: Ramp): Box[] {
  const low = Math.min(s.yAtZ0, s.yAtZ1);
  const high = Math.max(s.yAtZ0, s.yAtZ1);
  const topIsZ0 = s.yAtZ0 > s.yAtZ1;
  const end = (z: number, y0: number, y1: number): Box =>
    ({ x0: s.x0, x1: s.x1, y0, y1, z0: z - 0.05, z1: z + 0.05 });
  const side = (x: number): Box => ({ x0: x - 0.05, x1: x + 0.05, y0: low, y1: high + 1.1, z0: s.z0, z1: s.z1 });
  return [
    side(s.x0),
    side(s.x1),
    end(topIsZ0 ? s.z0 : s.z1, low, high - 0.6), // under the top step
    end(topIsZ0 ? s.z1 : s.z0, high, high + 1.1), // upstairs, above the bottom step
  ];
}

function boundary(): Box[] {
  const { x0, x1, z0, z1 } = YARD;
  const side = (ax: number, bx: number, az: number, bz: number): Box => ({ x0: ax, x1: bx, y0: 0, y1: 3, z0: az, z1: bz });
  return [
    side(x0 - 0.5, x0, z0, z1),
    side(x1, x1 + 0.5, z0, z1),
    side(x0, x1, z0 - 0.5, z0),
    side(x0, x1, z1, z1 + 0.5),
    // The iron fence either side of the open gate.
    side(x0, -GATE.halfWidth, GATE.z - 0.15, GATE.z + 0.15),
    side(GATE.halfWidth, x1, GATE.z - 0.15, GATE.z + 0.15),
  ];
}

/** Stone buttresses and porch columns that stand proud of the walls: [x, z, size]. */
export const BUTTRESSES: [number, number, number][] = [
  ...[-11.5, -5, 5, 11.5].map((x): [number, number, number] => [x, 0.42, 0.5]),
  ...[-5, -9, -13, -18, -23.5].flatMap((z): [number, number, number][] => [[-12.42, z, 0.5], [12.42, z, 0.5]]),
];
export const COLUMNS: [number, number][] = [[-1.85, 0.55], [1.85, 0.55]];

const postBox = (x: number, z: number, size: number): Box =>
  ({ x0: x - size / 2, x1: x + size / 2, y0: 0, y1: 2.8, z0: z - size / 2, z1: z + size / 2 });

export function buildCollision(): Collision {
  return {
    solids: [...WALLS.flatMap(wallBoxes), ...PROPS.map(propBox), ...STAIRS.flatMap(stairGuards), ...boundary(),
      ...BUTTRESSES.map(([x, z, size]) => postBox(x, z, size)), ...COLUMNS.map(([x, z]) => postBox(x, z, 0.36))],
    slabs: [...Object.values(HOUSE_FLOORS).flat(), ...YARD_FLOORS, { ...GAUNTLET, y: LEVELS.basement }],
    ramps: STAIRS,
  };
}

/** What the camera must not pass through: walls, tall furniture, floors and ceilings. */
export function cameraBlockers(): Box[] {
  const slabBox = (s: Slab): Box => ({ ...s, y0: s.y - 0.2, y1: s.y });
  const ceiling: Slab = { ...HOUSE, y: LEVELS.upper + FLOOR_HEIGHT + 0.2 };
  return [
    ...WALLS.flatMap(wallBoxes),
    ...PROPS.filter((p) => p.h > 1.8 && p.kind !== 'tree').map(propBox),
    ...[...Object.values(HOUSE_FLOORS).flat(), ...YARD_FLOORS, ceiling, { ...GAUNTLET, y: 0 }].map(slabBox),
  ];
}

export function levelAt(y: number): Level {
  if (y < -FLOOR_HEIGHT / 2) return 'basement';
  return y > FLOOR_HEIGHT / 2 ? 'upper' : 'ground';
}

export function roomAt(x: number, y: number, z: number): string {
  const level = levelAt(y);
  const room = ROOMS.find((r) => r.level === level && x >= r.x0 && x <= r.x1 && z >= r.z0 && z <= r.z1);
  return room?.name ?? 'Grounds';
}
