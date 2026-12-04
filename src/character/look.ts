// Everything a player can choose about their character, saved between visits. No Three.js here.
import { WARDROBE } from '../config.ts';

export const SEXES = [['female', 'Female'], ['male', 'Male']] as const;

/** Skin: which painted skin to use and how to tint it. */
export const SKINS = [
  { id: 'porcelain', base: 'light', tint: '#ffffff', swatch: '#e8c3ae' },
  { id: 'warm', base: 'light', tint: '#ecd3c2', swatch: '#d3a589' },
  { id: 'olive', base: 'tan', tint: '#ffffff', swatch: '#c18e6c' },
  { id: 'bronze', base: 'tan', tint: '#c9ab94', swatch: '#9a6c4e' },
  { id: 'brown', base: 'deep', tint: '#ffffff', swatch: '#7b4f39' },
  { id: 'deep', base: 'deep', tint: '#b9a8a2', swatch: '#55352a' },
] as const;

export const FACES = [['natural', 'Natural'], ['face_sharp', 'Sharp'], ['face_broad', 'Broad'], ['face_soft', 'Soft']] as const;
export const EYES = [['brown', '#6b3f1f'], ['green', '#4f7a45'], ['blue', '#3f6fa8'], ['grey', '#7d8790'], ['ice', '#b9d9e8']] as const;
export const BUILDS = [['slim', 'Slim'], ['average', 'Average'], ['muscle', 'Athletic'], ['heavy', 'Heavy']] as const;
export const HAIR = [
  ['liberty', 'Liberty spikes'], ['mohawk', 'Mohawk'], ['crop', 'Spiked crop'], ['shaved', 'Shaved'], ['long', 'Long dyed'],
] as const;
export const HAIR_COLOURS = ['#15121a', '#4a2f20', '#d9c08a', '#f1eef4', '#c4102c', '#ff2f9a', '#7a35d6', '#1565d8', '#12b3a4', '#39c43a', '#f08a12', '#f5e11a'];
export const PIERCINGS = [
  ['septum', 'Septum'], ['nose', 'Nose stud'], ['eyebrow', 'Eyebrow'], ['lip', 'Lip'],
  ['stretchers', 'Ear stretchers'], ['earchains', 'Ear chains'],
] as const;
export const TATTOOS = [['arms', 'Arms'], ['neck', 'Neck'], ['chest', 'Chest'], ['hands', 'Hands'], ['face', 'Face']] as const;
const wearable = <S extends 'top' | 'bottom'>(slot: S) =>
  WARDROBE.filter((p): p is Extract<(typeof WARDROBE)[number], { slot: S }> => p.slot === slot).map((p) => [p.id, p.name] as const);
export const TOPS = [['basic', 'Plain tee'] as const, ...wearable('top')];
export const BOTTOMS = [['basic', 'Plain trousers'] as const, ...wearable('bottom')];
export const MAKEUP = [['eyeliner', 'Eyeliner'], ['nails', 'Black nails']] as const;

type Id<T extends readonly (readonly [string, string])[]> = T[number][0];

export interface Look {
  sex: Id<typeof SEXES>;
  skin: (typeof SKINS)[number]['id'];
  face: Id<typeof FACES>;
  eyes: (typeof EYES)[number][0];
  build: Id<typeof BUILDS>;
  top: (typeof TOPS)[number][0];
  bottom: (typeof BOTTOMS)[number][0];
  hair: Id<typeof HAIR>;
  hairColour: string;
  piercings: Id<typeof PIERCINGS>[];
  tattoos: Id<typeof TATTOOS>[];
  makeup: Id<typeof MAKEUP>[];
}

export const DEFAULT_LOOK: Look = {
  sex: 'female',
  skin: 'porcelain',
  face: 'natural',
  eyes: 'green',
  build: 'average',
  top: 'basic',
  bottom: 'basic',
  hair: 'liberty',
  hairColour: '#c4102c',
  piercings: ['septum', 'stretchers', 'earchains'],
  tattoos: ['arms', 'chest'],
  makeup: ['eyeliner', 'nails'],
};

const ids = (list: readonly (readonly [string, ...unknown[]])[]) => list.map((entry) => entry[0]);

/** Turns anything (old or hand-edited saved data) into a valid look. */
export function sanitise(value: unknown): Look {
  const v = (value && typeof value === 'object' ? value : {}) as Record<string, unknown>;
  const one = <T extends string>(key: keyof Look, allowed: readonly string[]) =>
    (allowed.includes(v[key] as string) ? v[key] : DEFAULT_LOOK[key]) as T;
  const some = <T extends string>(key: keyof Look, allowed: readonly string[]) =>
    (Array.isArray(v[key]) ? allowed.filter((id) => (v[key] as unknown[]).includes(id)) : [...(DEFAULT_LOOK[key] as string[])]) as T[];
  return {
    sex: one('sex', ids(SEXES)),
    skin: one('skin', SKINS.map((s) => s.id)),
    face: one('face', ids(FACES)),
    eyes: one('eyes', ids(EYES)),
    build: one('build', ids(BUILDS)),
    top: one('top', ids(TOPS)),
    bottom: one('bottom', ids(BOTTOMS)),
    hair: one('hair', ids(HAIR)),
    hairColour: typeof v.hairColour === 'string' && /^#[0-9a-f]{6}$/i.test(v.hairColour) ? v.hairColour : DEFAULT_LOOK.hairColour,
    piercings: some('piercings', ids(PIERCINGS)),
    tattoos: some('tattoos', ids(TATTOOS)),
    makeup: some('makeup', ids(MAKEUP)),
  };
}

/** A random look for the chosen body. */
export function randomLook(sex: Look['sex'], random: () => number = Math.random): Look {
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)];
  const mix = <T extends string>(list: readonly (readonly [T, string])[], chance: number) =>
    list.filter(() => random() < chance).map((entry) => entry[0]);
  return {
    sex,
    skin: pick(SKINS).id,
    face: pick(FACES)[0],
    eyes: pick(EYES)[0],
    build: pick(BUILDS)[0],
    top: pick(TOPS)[0],
    bottom: pick(BOTTOMS)[0],
    hair: pick(HAIR)[0],
    hairColour: pick(HAIR_COLOURS),
    piercings: mix(PIERCINGS, 0.4),
    tattoos: mix(TATTOOS, 0.35),
    makeup: mix(MAKEUP, 0.55),
  };
}

const KEY = 'kori-look';

export function loadLook(): Look {
  try {
    return sanitise(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
  } catch {
    return sanitise(null);
  }
}

export function saveLook(look: Look): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(look));
  } catch {
    // Storage can be blocked; the look still applies for this visit.
  }
}
