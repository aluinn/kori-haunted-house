// Every sound in the game, and how it is made. Change a recipe here and the sound changes.
import { brown, drive, filter, finish, hit, mix, modes, noise, room, seeded, shape, stickSlip, voice, type Curve, type Rand } from './dsp.ts';

export interface Recipe {
  /** Shown on the sound test page. */
  title: string;
  group: 'Guns' | 'Fighting' | 'Creatures' | 'Scares' | 'The house' | 'Finding things';
  /** How many different takes to make, so repeats do not sound identical. */
  takes: number;
  level: number; // loudness in the game
  echo: number; // how much goes to the room reverb
  render(sr: number, rand: Rand): Float32Array;
}

const blank = (sr: number, seconds: number) => new Float32Array(Math.floor(sr * seconds));
const len = (sr: number, seconds: number) => Math.floor(sr * seconds);

/** A short burst of filtered noise: the basis of knocks, clicks and rustles. */
function puff(sr: number, rand: Rand, seconds: number, kind: 'low' | 'high' | 'band', frequency: Curve, q: number, attack: number, decay: number): Float32Array {
  return hit(filter(noise(len(sr, seconds), rand), sr, kind, frequency, q), sr, attack, decay);
}

/** Small pieces of steel meeting. */
function clack(sr: number, rand: Rand, pitch: number, weight = 1): Float32Array {
  const out = blank(sr, 0.12);
  mix(out, puff(sr, rand, 0.03, 'high', 2500, 0.8, 0.0003, 0.003), sr, 0, 0.9);
  mix(out, modes(sr, 0.11, [[pitch, 0.012, 0.5], [pitch * 1.71, 0.009, 0.35], [pitch * 2.63, 0.006, 0.25], [pitch * 0.42, 0.016, 0.3 * weight]], rand), sr);
  mix(out, puff(sr, rand, 0.05, 'band', pitch * 0.6, 1.5, 0.001, 0.01), sr, 0.002, 0.7 * weight);
  return out;
}

/** Metal or plastic dragging on metal. */
function slide(sr: number, rand: Rand, seconds: number, from: number, to: number): Float32Array {
  const grit = stickSlip(sr, seconds, [[0, 380], [seconds, 620]], [[from, 3, 1], [from * 2.3, 5, 0.6]], rand);
  mix(grit, filter(noise(grit.length, rand), sr, 'band', [[0, from], [seconds, to]], 1.2), sr, 0, 0.25);
  return shape(grit, sr, [[0, 0], [seconds * 0.15, 1], [seconds * 0.8, 0.8], [seconds, 0]]);
}

/**
 * A gunshot: the supersonic crack, the blast of gas, the chest thump, then the action cycling.
 */
function shot(sr: number, rand: Rand, size: { blast: number; body: number; thump: number; length: number }): Float32Array {
  const out = blank(sr, size.length);
  mix(out, puff(sr, rand, 0.02, 'high', 1800, 0.7, 0.0001, 0.0022), sr, 0, 2.2); // crack
  mix(out, hit(drive(filter(noise(len(sr, 0.5), rand), sr, 'low', [[0, 9000], [0.04, 2600], [0.3, 500]]), 2), sr, 0.0004, size.blast), sr, 0, 1.5);
  mix(out, puff(sr, rand, 0.4, 'band', [[0, size.body * 1.8], [0.15, size.body]], 0.9, 0.001, size.blast * 1.7), sr, 0.001, 1.3);
  mix(out, hit(filter(brown(len(sr, 0.6), rand), sr, 'low', size.thump * 2.2, 1.1), sr, 0.002, size.blast * 2.2), sr, 0, 1.4);
  mix(out, modes(sr, 0.3, [[size.thump, size.blast, 0.9], [size.thump * 1.5, size.blast * 0.7, 0.4]], rand), sr, 0.001, 0.7);
  drive(out, 2.6);
  // The air in the room still moving.
  mix(out, puff(sr, rand, size.length - 0.05, 'low', [[0, 3200], [size.length, 300]], 0.7, 0.03, size.length / 5), sr, 0.04, 0.16);
  return out;
}

/** A brass case landing on floorboards. */
function casing(sr: number, rand: Rand): Float32Array {
  const out = blank(sr, 0.45);
  let t = 0;
  for (const [gap, loud] of [[0, 1], [0.11, 0.55], [0.065, 0.3], [0.035, 0.18]]) {
    t += gap * (0.85 + rand() * 0.3);
    const pitch = 3800 + rand() * 900;
    mix(out, modes(sr, 0.12, [[pitch, 0.018, 0.5], [pitch * 1.53, 0.012, 0.3], [pitch * 2.4, 0.007, 0.15]], rand), sr, t, loud);
    mix(out, puff(sr, rand, 0.02, 'band', 1400, 1, 0.0005, 0.004), sr, t, loud * 0.5);
  }
  return out;
}

/** A catch or sear snapping: very short and dry, with no ring to speak of. */
function tick(sr: number, rand: Rand, pitch: number): Float32Array {
  const out = blank(sr, 0.04);
  mix(out, puff(sr, rand, 0.012, 'high', 1800, 0.7, 0.0001, 0.0012), sr, 0, 1.4);
  mix(out, puff(sr, rand, 0.03, 'band', pitch * (0.92 + rand() * 0.16), 3, 0.0002, 0.0045), sr, 0, 1.6);
  return out;
}

/** The weight behind a part stopping: dull, not a chime. */
function knock(sr: number, rand: Rand, pitch: number): Float32Array {
  const out = blank(sr, 0.08);
  mix(out, puff(sr, rand, 0.07, 'band', pitch, 1.6, 0.0004, 0.011), sr, 0, 2.2);
  return mix(out, puff(sr, rand, 0.07, 'low', pitch, 0.9, 0.0008, 0.016), sr, 0, 1.2);
}

/** Steel sliding on steel: a gritty hiss. */
function scrape(sr: number, rand: Rand, seconds: number, from: number, to: number): Float32Array {
  const out = filter(noise(len(sr, seconds), rand), sr, 'band', [[0, from], [seconds, to]], 2.2);
  let grain = 1;
  for (let i = 0; i < out.length; i++) {
    if (i % len(sr, 0.0025) === 0) grain = 0.25 + rand() * 0.75;
    out[i] *= grain;
  }
  return shape(out, sr, [[0, 0], [seconds * 0.2, 1], [seconds * 0.85, 0.8], [seconds, 0]]);
}

/** Brass cartridges clicking against each other. */
function rounds(sr: number, rand: Rand, count: number, over: number): Float32Array {
  const out = blank(sr, over + 0.07);
  for (let i = 0; i < count; i++) {
    const t = ((i + rand() * 0.8) / count) * over;
    const pitch = 3400 + rand() * 2200;
    const loud = 0.4 + rand() * 0.6;
    mix(out, modes(sr, 0.05, [[pitch, 0.006, 0.5], [pitch * 1.52, 0.004, 0.35]], rand), sr, t, loud);
    mix(out, puff(sr, rand, 0.012, 'high', 2500, 0.8, 0.0001, 0.0014), sr, t, loud * 0.8);
  }
  return out;
}

/** Wood being hit hard. */
function woodHit(sr: number, rand: Rand, pitch: number, weight: number): Float32Array {
  const out = blank(sr, 0.9);
  mix(out, puff(sr, rand, 0.05, 'low', 3500, 0.7, 0.0005, 0.008), sr, 0, 0.9);
  mix(out, modes(sr, 0.9, [[pitch, 0.11, 1], [pitch * 1.58, 0.08, 0.7], [pitch * 2.31, 0.05, 0.5], [pitch * 3.9, 0.03, 0.3]], rand), sr, 0, weight);
  mix(out, hit(filter(brown(len(sr, 0.5), rand), sr, 'low', 180), sr, 0.004, 0.1), sr, 0, 1.2 * weight);
  return out;
}

/** Something wet and heavy being struck. */
function flesh(sr: number, rand: Rand): Float32Array {
  const out = blank(sr, 0.4);
  mix(out, hit(filter(brown(len(sr, 0.25), rand), sr, 'low', 260, 1.2), sr, 0.001, 0.05), sr, 0, 1.8);
  mix(out, puff(sr, rand, 0.1, 'low', 1600, 0.8, 0.0005, 0.018), sr, 0, 1);
  for (let i = 0; i < 14; i++) {
    mix(out, puff(sr, rand, 0.03, 'band', 500 + rand() * 1900, 5, 0.001, 0.006), sr, 0.008 + rand() ** 2 * 0.13, 0.9 * (1 - i / 20));
  }
  if (rand() < 0.7) mix(out, clack(sr, rand, 900 + rand() * 500, 0.4), sr, 0.012, 0.35); // bone
  return drive(out, 1.8);
}

const vowel = (a: number, b: number, c: number, q = 6): [Curve, number, number][] => [[a, q, 1], [b, q * 1.4, 0.55], [c, q * 1.8, 0.25]];

/** The dead: a low, wet, uneven moan that changes shape as the jaw moves. */
function moan(sr: number, rand: Rand): Float32Array {
  const long = 1.3 + rand() * 0.9;
  const base = 58 + rand() * 34;
  const f1 = 380 + rand() * 280;
  const out = voice(sr, long, {
    pitch: [[0, base * 0.8], [long * 0.3, base * (1.2 + rand() * 0.4)], [long * 0.7, base], [long, base * 0.65]],
    formants: [
      [[[0, f1 * 0.7], [long * 0.4, f1 * 1.3], [long, f1 * 0.8]], 5, 1],
      [[[0, 900], [long * 0.5, 1300 + rand() * 300], [long, 800]], 8, 0.6],
      [2500, 10, 0.2],
    ],
    breath: 0.16, rough: 0.2, gurgle: 0.75,
  }, rand);
  // A second, deeper throat underneath makes it unnatural.
  mix(out, voice(sr, long, { pitch: base * 0.5, formants: vowel(f1 * 0.6, 850, 2200), breath: 0.08, rough: 0.25, gurgle: 0.6 }, rand), sr, 0.05, 0.7);
  mix(out, voice(sr, long, { pitch: base * 0.5, formants: [[140, 2, 0.5]], breath: 0.05, rough: 0.2, gurgle: 0.5 }, rand), sr, 0.05, 0.8); // chest
  shape(out, sr, [[0, 0], [long * 0.18, 1], [long * 0.7, 0.8], [long, 0]]);
  return filter(drive(finish(out, sr), 1.6), sr, 'low', 2600);
}

/** A hissing, rising snarl. */
function snarl(sr: number, rand: Rand): Float32Array {
  const out = blank(sr, 1);
  const hiss = filter(noise(len(sr, 0.9), rand), sr, 'band', [[0, 2600], [0.3, 5200], [0.9, 3400]], 1.6);
  for (let i = 0; i < hiss.length; i++) hiss[i] *= 0.65 + 0.35 * Math.sin((i / sr) * 2 * Math.PI * 31); // rattling tongue
  mix(out, shape(hiss, sr, [[0, 0], [0.12, 1], [0.55, 0.7], [0.9, 0]]), sr, 0, 0.8);
  const growl = voice(sr, 0.85, { pitch: [[0, 130], [0.35, 215], [0.85, 100]], formants: vowel(720, 1500, 2900, 5), breath: 0.4, rough: 0.35, gurgle: 0.4 }, rand);
  mix(out, shape(finish(growl, sr), sr, [[0, 0], [0.2, 1], [0.6, 0.8], [0.85, 0]]), sr, 0.08, 0.8);
  return drive(out, 1.8);
}

/** A thin, far-off wail that bends like it is being pulled away. */
function wail(sr: number, rand: Rand): Float32Array {
  const long = 2.2;
  const base = 420 + rand() * 160;
  const wobble = (offset: number): [number, number][] =>
    Array.from({ length: 24 }, (_, i) => {
      const t = (long * i) / 23;
      return [t, offset * (1 + Math.sin(t * 14) * 0.025) * (1 + Math.sin(t * 1.7 + 1) * 0.16 - (t / long) * 0.25)];
    });
  const out = blank(sr, long);
  for (const [offset, loud] of [[base, 1], [base * 1.012, 0.7], [base * 1.498, 0.25]]) {
    mix(out, voice(sr, long, { pitch: wobble(offset), formants: [[[[0, 600], [1.1, 950], [long, 500]], 7, 1], [[[0, 1100], [long, 2000]], 9, 0.45]], breath: 0.7, rough: 0.05 }, rand), sr, 0, loud);
  }
  mix(out, filter(noise(out.length, rand), sr, 'band', wobble(base * 3), 14), sr, 0, 0.5);
  return shape(out, sr, [[0, 0], [0.8, 1], [1.5, 0.7], [long, 0]]);
}

/** A voice tearing itself. */
function shriek(sr: number, rand: Rand, long: number): Float32Array {
  const pitch: [number, number][] = [[0, 480], [0.12, 1050 + rand() * 200], [long * 0.6, 920], [long, 520]];
  const out = voice(sr, long, { pitch, formants: [[1050, 4, 1], [2700, 5, 0.8], [3900, 7, 0.5]], breath: 0.5, rough: 0.5, gurgle: 0.5 }, rand);
  mix(out, voice(sr, long, { pitch: pitch.map(([t, f]) => [t, f * 1.07]), formants: vowel(1300, 3100, 4400, 4), breath: 0.3, rough: 0.6 }, rand), sr, 0, 0.7);
  shape(out, sr, [[0, 0], [0.03, 1], [long * 0.6, 0.75], [long, 0]]);
  return drive(finish(out, sr), 3);
}

/** Bowed metal: a scraping, sour screech. */
function screech(sr: number, rand: Rand, long: number): Float32Array {
  const out = blank(sr, long);
  for (const f of [1130, 1197, 1711, 2540, 3295]) {
    const tone = stickSlip(sr, long, [[0, f / 4], [long, f / 4.6]], [[f, 60, 1]], rand);
    mix(out, finish(tone, sr), sr, 0, 0.35);
  }
  return out;
}

function creakOf(sr: number, rand: Rand, long: number): Float32Array {
  const slow = 14 + rand() * 18;
  const wood: [number, number, number][] = [[240 + rand() * 120, 14, 1], [620 + rand() * 300, 18, 0.7], [1500 + rand() * 600, 22, 0.35]];
  const out = stickSlip(sr, long, [[0, slow], [long * 0.35, slow * 4 + rand() * 60], [long * 0.6, slow * 1.5], [long, slow * (2 + rand() * 4)]], wood, rand);
  return shape(out, sr, [[0, 0], [long * 0.2, 1], [long * 0.55, 0.5], [long * 0.75, 0.9], [long, 0]]);
}

/** Cloth being gathered up. */
function rustle(sr: number, rand: Rand): Float32Array {
  const out = blank(sr, 0.35);
  for (let i = 0; i < 22; i++) {
    mix(out, puff(sr, rand, 0.06, 'band', 1500 + rand() * 3500, 0.8, 0.012, 0.016), sr, rand() * 0.26, 0.3 + rand() * 0.5);
  }
  return out;
}

/** A struck bell, deep and imperfect. */
function bell(sr: number, rand: Rand, pitch: number, long: number): Float32Array {
  const partials: [number, number, number][] = [[0.5, 1, 0.5], [1, 0.8, 1], [1.19, 0.7, 0.6], [1.56, 0.5, 0.35], [2, 0.4, 0.45], [2.66, 0.28, 0.25], [3.76, 0.18, 0.15]]
    .flatMap(([ratio, ring, loud]): [number, number, number][] => [
      [pitch * ratio, ring * long * 0.4, loud],
      [pitch * ratio * 1.004, ring * long * 0.35, loud * 0.6], // slow beating
    ]);
  return mix(modes(sr, long, partials, rand), puff(sr, rand, 0.04, 'band', pitch * 4, 1, 0.001, 0.008), sr, 0, 0.8);
}

/** An old piano string: slightly wrong overtones and a felt thump. */
function pianoNote(sr: number, rand: Rand, f: number): Float32Array {
  const partials: [number, number, number][] = [];
  for (let n = 1; n <= 9; n++) {
    const stretched = f * n * Math.sqrt(1 + 0.0006 * n * n);
    partials.push([stretched, 1.4 / n ** 0.6, 1 / n ** 1.3], [stretched * 1.006, 0.9 / n ** 0.6, 0.6 / n ** 1.3]);
  }
  return mix(modes(sr, 2.4, partials, rand), puff(sr, rand, 0.05, 'low', 900, 0.7, 0.001, 0.012), sr, 0, 1.4);
}

function step(sr: number, rand: Rand, surface: 'wood' | 'stone' | 'gravel'): Float32Array {
  const out = blank(sr, 0.3);
  mix(out, hit(filter(brown(len(sr, 0.15), rand), sr, 'low', surface === 'stone' ? 500 : 280), sr, 0.002, 0.025), sr, 0, 1);
  if (surface === 'wood') {
    mix(out, modes(sr, 0.2, [[95 + rand() * 30, 0.035, 0.8], [240 + rand() * 80, 0.02, 0.4]], rand), sr);
    mix(out, puff(sr, rand, 0.05, 'low', 2200, 0.7, 0.001, 0.008), sr, 0, 0.35);
  } else if (surface === 'stone') {
    mix(out, puff(sr, rand, 0.08, 'band', 1800 + rand() * 700, 1.2, 0.001, 0.012), sr, 0, 0.7);
  } else {
    for (let i = 0; i < 18; i++) mix(out, puff(sr, rand, 0.02, 'band', 2000 + rand() * 4000, 2, 0.001, 0.004), sr, rand() * 0.11, 0.35);
  }
  return out;
}

const gun = { group: 'Guns' as const };
const house = { group: 'The house' as const };
const fight = { group: 'Fighting' as const };
const dead = { group: 'Creatures' as const };
const scare = { group: 'Scares' as const };
const find = { group: 'Finding things' as const };

export const RECIPES = {
  // ---------------------------------------------------------------- guns
  pistol: { ...gun, title: 'Pistol shot', takes: 4, level: 0.8, echo: 0.45, render(sr, r) {
    const out = blank(sr, 1.1);
    mix(out, shot(sr, r, { blast: 0.032, body: 900, thump: 130, length: 0.75 }), sr);
    mix(out, clack(sr, r, 2300), sr, 0.055, 0.16);
    return mix(out, casing(sr, r), sr, 0.45 + r() * 0.12, 0.07);
  } },
  shotgun: { ...gun, title: 'Shotgun blast and pump', takes: 3, level: 1, echo: 0.55, render(sr, r) {
    const out = blank(sr, 1.5);
    mix(out, shot(sr, r, { blast: 0.075, body: 480, thump: 72, length: 1.2 }), sr);
    // Pump back, pump forward.
    mix(out, slide(sr, r, 0.09, 1500, 900), sr, 0.42, 0.3);
    mix(out, clack(sr, r, 1100, 1.6), sr, 0.5, 0.38);
    mix(out, slide(sr, r, 0.08, 1100, 1900), sr, 0.6, 0.28);
    return mix(out, clack(sr, r, 1400, 1.6), sr, 0.67, 0.45);
  } },
  smg: { ...gun, title: 'SMG round', takes: 5, level: 0.62, echo: 0.3, render(sr, r) {
    const out = blank(sr, 0.5);
    mix(out, shot(sr, r, { blast: 0.019, body: 1300, thump: 170, length: 0.36 }), sr);
    return mix(out, clack(sr, r, 2900), sr, 0.035, 0.14);
  } },
  dryClick: { ...gun, title: 'Empty gun', takes: 2, level: 0.5, echo: 0.08, render(sr, r) {
    const out = blank(sr, 0.2);
    mix(out, clack(sr, r, 2600, 0.6), sr);
    return mix(out, clack(sr, r, 1700, 0.4), sr, 0.07, 0.35);
  } },
  magOut: { ...gun, title: 'Magazine out', takes: 2, level: 0.5, echo: 0.06, render(sr, r) {
    // Release catch, the magazine hissing out of the grip, loose rounds shifting inside.
    const out = blank(sr, 0.42);
    mix(out, tick(sr, r, 3200), sr, 0, 0.8);
    mix(out, scrape(sr, r, 0.11, 2600, 1500), sr, 0.035, 0.55);
    mix(out, knock(sr, r, 420), sr, 0.14, 0.5);
    return mix(out, rounds(sr, r, 6, 0.16), sr, 0.16, 0.6);
  } },
  magIn: { ...gun, title: 'Magazine in', takes: 2, level: 0.6, echo: 0.06, render(sr, r) {
    // A full magazine rattles, scrapes home, then is slapped until it catches.
    const out = blank(sr, 0.45);
    mix(out, rounds(sr, r, 7, 0.13), sr, 0, 0.55);
    mix(out, scrape(sr, r, 0.08, 1500, 2800), sr, 0.12, 0.5);
    mix(out, knock(sr, r, 260), sr, 0.21, 1.2);
    mix(out, tick(sr, r, 2300), sr, 0.212, 1);
    return mix(out, tick(sr, r, 3600), sr, 0.245, 0.5);
  } },
  rack: { ...gun, title: 'Slide racked', takes: 2, level: 0.6, echo: 0.08, render(sr, r) {
    // "shk" back, stop, then "CHAK" as the spring throws it forward and a round chambers.
    const out = blank(sr, 0.42);
    mix(out, tick(sr, r, 2800), sr, 0, 0.5);
    mix(out, scrape(sr, r, 0.075, 1800, 3400), sr, 0.008, 0.8);
    mix(out, knock(sr, r, 520), sr, 0.085, 0.7);
    mix(out, tick(sr, r, 2100), sr, 0.087, 0.7);
    mix(out, scrape(sr, r, 0.035, 3600, 2200), sr, 0.17, 0.7);
    mix(out, knock(sr, r, 340), sr, 0.205, 1.2);
    mix(out, tick(sr, r, 2500), sr, 0.206, 1.2);
    return mix(out, rounds(sr, r, 2, 0.03), sr, 0.215, 0.35);
  } },
  shell: { ...gun, title: 'Shotgun shell loaded', takes: 3, level: 0.55, echo: 0.08, render(sr, r) {
    // Shells knocking in the hand, one pushed past the spring until the catch snaps behind it.
    const out = blank(sr, 0.32);
    mix(out, rounds(sr, r, 2, 0.035), sr, 0, 0.4);
    mix(out, knock(sr, r, 600), sr, 0.045, 0.6); // hollow plastic hull
    mix(out, scrape(sr, r, 0.06, 900, 1500), sr, 0.055, 0.45);
    mix(out, knock(sr, r, 300), sr, 0.12, 0.9);
    mix(out, tick(sr, r, 2700), sr, 0.123, 1);
    return mix(out, rounds(sr, r, 1, 0.01), sr, 0.15, 0.3);
  } },
  // ---------------------------------------------------------------- fighting
  swish: { ...fight, title: 'Swinging', takes: 3, level: 0.5, echo: 0.1, render(sr, r) {
    const out = puff(sr, r, 0.34, 'band', [[0, 250], [0.17, 1700 + r() * 500], [0.34, 400]], 1.8, 0.001, 9);
    mix(out, filter(brown(out.length, r), sr, 'low', [[0, 120], [0.17, 600], [0.34, 150]]), sr, 0, 0.35);
    return shape(out, sr, [[0, 0], [0.18, 1], [0.34, 0]]);
  } },
  thud: { ...fight, title: 'Hitting something', takes: 4, level: 0.8, echo: 0.2, render: (sr, r) => flesh(sr, r) },
  hurt: { ...fight, title: 'You get hurt', takes: 3, level: 0.75, echo: 0.15, render(sr, r) {
    const out = blank(sr, 0.6);
    mix(out, flesh(sr, r), sr, 0, 0.8);
    const base = 175 + r() * 50;
    const grunt = voice(sr, 0.36, { pitch: [[0, base * 1.25], [0.08, base], [0.36, base * 0.7]], formants: vowel(650, 1100, 2500, 7), breath: 0.35, rough: 0.2 }, r);
    return mix(out, shape(finish(grunt, sr), sr, [[0, 0], [0.025, 1], [0.15, 0.6], [0.36, 0]]), sr, 0.03, 0.75);
  } },
  heartbeat: { ...fight, title: 'Heartbeat when one is near', takes: 1, level: 0.9, echo: 0, render(sr, r) {
    const out = blank(sr, 0.55);
    for (const [when, pitch, loud] of [[0, 52, 1], [0.19, 46, 0.7]]) {
      mix(out, hit(filter(brown(len(sr, 0.2), r), sr, 'low', 120, 1.4), sr, 0.012, 0.045), sr, when, loud);
      mix(out, modes(sr, 0.25, [[pitch, 0.06, 1], [pitch * 2.1, 0.03, 0.25]], r), sr, when, loud * 0.8);
    }
    return out;
  } },
  // ---------------------------------------------------------------- creatures
  zombie: { ...dead, title: 'Zombie moan', takes: 6, level: 0.8, echo: 0.4, render: (sr, r) => moan(sr, r) },
  vampire: { ...dead, title: 'Vampire snarl', takes: 4, level: 0.7, echo: 0.4, render: (sr, r) => snarl(sr, r) },
  ghost: { ...dead, title: 'Ghost wail', takes: 3, level: 0.5, echo: 0.9, render: (sr, r) => wail(sr, r) },
  death: { ...dead, title: 'One of them dies', takes: 3, level: 0.75, echo: 0.45, render(sr, r) {
    const out = blank(sr, 1.4);
    const cry = voice(sr, 1, { pitch: [[0, 150 + r() * 40], [0.15, 190], [1, 45]], formants: vowel(560, 1050, 2400, 5), breath: 0.5, rough: 0.35, gurgle: 0.8 }, r);
    mix(out, drive(shape(finish(cry, sr), sr, [[0, 0], [0.04, 1], [0.5, 0.6], [1, 0]]), 2), sr);
    return mix(out, woodHit(sr, r, 80, 0.8), sr, 0.65, 0.35); // the body hits the floor
  } },
  // ---------------------------------------------------------------- scares
  sting: { ...scare, title: 'Jump scare', takes: 3, level: 0.9, echo: 0.55, render(sr, r) {
    const out = blank(sr, 1.8);
    mix(out, finish(shriek(sr, r, 0.95), sr), sr, 0, 0.75);
    mix(out, shape(finish(screech(sr, r, 1.2), sr), sr, [[0, 0], [0.01, 1], [0.4, 0.6], [1.2, 0]]), sr, 0, 0.6);
    mix(out, hit(filter(brown(len(sr, 1), r), sr, 'low', [[0, 260], [1, 60]], 1.2), sr, 0.002, 0.22), sr, 0, 1.1);
    mix(out, modes(sr, 1.2, [[44, 0.35, 1], [61, 0.25, 0.6]], r), sr, 0, 0.6);
    return drive(out, 1.5);
  } },
  whisper: { ...scare, title: 'Whispering', takes: 4, level: 0.55, echo: 0.65, render(sr, r) {
    const out = blank(sr, 2.6);
    let t = 0.05;
    while (t < 2.1) {
      const long = 0.09 + r() * 0.22;
      if (r() < 0.4) mix(out, puff(sr, r, 0.12, 'band', 3600 + r() * 1800, 2, 0.03, 0.03), sr, t, 0.12); // s, sh, t
      const from = [420 + r() * 500, 1100 + r() * 1300];
      const to = [420 + r() * 500, 1100 + r() * 1300];
      const breath = noise(len(sr, long + 0.05), r);
      const word = mix(filter(breath, sr, 'band', [[0, from[0]], [long, to[0]]], 7), filter(breath, sr, 'band', [[0, from[1]], [long, to[1]]], 11), sr, 0, 0.8);
      mix(out, shape(word, sr, [[0, 0], [long * 0.35, 1], [long, 0]]), sr, t + 0.03, 0.7 + r() * 0.5);
      t += long * (0.8 + r() * 0.8);
    }
    return filter(out, sr, 'low', 5200);
  } },
  scream: { ...scare, title: 'Distant scream', takes: 3, level: 0.3, echo: 1.2, render: (sr, r) => filter(shriek(sr, r, 1.4), sr, 'low', 2200) },
  scratch: { ...scare, title: 'Nails on wood', takes: 3, level: 0.6, echo: 0.3, render(sr, r) {
    const out = blank(sr, 2);
    for (const [when, long] of [[0, 0.7], [0.8, 0.45], [1.3, 0.65]]) {
      const drag = stickSlip(sr, long, [[0, 90 + r() * 60], [long, 190]], [[1100 + r() * 500, 7, 1], [2700, 10, 0.35], [380, 6, 0.9]], r);
      mix(drag, filter(noise(drag.length, r), sr, 'band', 1800, 0.8), sr, 0, 0.04);
      mix(out, shape(drag, sr, [[0, 0], [0.06, 1], [long * 0.8, 0.7], [long, 0]]), sr, when);
    }
    return filter(out, sr, 'low', 5000);
  } },
  // ---------------------------------------------------------------- the house
  creak: { ...house, title: 'Creaking wood', takes: 5, level: 0.55, echo: 0.5, render: (sr, r) => creakOf(sr, r, 1.1 + r() * 0.9) },
  doorSlam: { ...house, title: 'Door slams', takes: 3, level: 0.85, echo: 0.7, render(sr, r) {
    const out = blank(sr, 1.3);
    mix(out, creakOf(sr, r, 0.3), sr, 0, 0.12);
    mix(out, woodHit(sr, r, 88, 1.3), sr, 0.26);
    mix(out, clack(sr, r, 1300), sr, 0.265, 0.5);
    for (let i = 0; i < 3; i++) mix(out, clack(sr, r, 700 + r() * 500), sr, 0.36 + i * 0.05 + r() * 0.03, 0.22 / (i + 1));
    return drive(out, 1.4);
  } },
  overhead: { ...house, title: 'Footsteps overhead', takes: 3, level: 0.8, echo: 0.55, render(sr, r) {
    const out = blank(sr, 5);
    let t = 0.1;
    for (let i = 0; i < 6 && t < 4.2; i++) {
      const near = 0.55 + 0.45 * Math.sin((i / 5) * Math.PI);
      mix(out, filter(woodHit(sr, r, 62 + r() * 14, 1), sr, 'low', 420), sr, t, near);
      if (r() < 0.7) mix(out, finish(creakOf(sr, r, 0.4), sr), sr, t + 0.07, 0.18 * near);
      t += 0.6 + r() * 0.22;
    }
    return out;
  } },
  eerie: { ...house, title: 'Intro: eerie swell', takes: 1, level: 0.55, echo: 0.7, render(sr, r) {
    // Slightly-clashing notes that slowly swell and sag, with a thin high one hanging over them.
    const long = 8;
    const out = blank(sr, long);
    for (const [from, to, loud, enters] of [[110, 108, 1, 0], [116.5, 118, 0.7, 0.6], [164.8, 160, 0.5, 1.4], [622, 598, 0.12, 2.2], [659, 668, 0.09, 3]]) {
      let phase = 0;
      let wobble = 0;
      for (let i = len(sr, enters); i < out.length; i++) {
        const t = i / sr;
        wobble += (2 * Math.PI * (3.1 + enters)) / sr;
        phase += (2 * Math.PI * (from + ((to - from) * t) / long) * (1 + 0.004 * Math.sin(wobble))) / sr;
        const swell = Math.min(1, (t - enters) / 2.4) * Math.min(1, (long - t) / 2.2);
        out[i] += (Math.sin(phase) + 0.22 * Math.sin(2 * phase) + 0.1 * Math.sin(3 * phase)) * loud * swell;
      }
    }
    const air = filter(noise(out.length, r), sr, 'band', [[0, 300], [4, 900], [long, 250]], 7);
    return mix(out, shape(air, sr, [[0, 0], [3.5, 1], [long, 0]]), sr, 0, 1.2);
  } },
  thunder: { ...house, title: 'Thunder', takes: 3, level: 0.9, echo: 0.35, render(sr, r) {
    const out = blank(sr, 4.5);
    for (let i = 0; i < 5; i++) mix(out, puff(sr, r, 0.2, 'high', 600 + r() * 900, 0.7, 0.001, 0.035), sr, 0.02 + r() * 0.28, 0.7 - i * 0.08);
    // Rolling: the rumble swells and fades as echoes arrive from further off.
    const roll = filter(brown(out.length, r), sr, 'low', [[0, 900], [0.6, 320], [4.5, 90]]);
    const swells: [number, number][] = [[0, 0], [0.06, 1]];
    for (let t = 0.35; t < 4; t += 0.25 + r() * 0.35) swells.push([t, (0.3 + r() * 0.7) * (1 - t / 4.5)]);
    swells.push([4.5, 0]);
    mix(out, shape(roll, sr, swells), sr, 0, 1.6);
    return drive(out, 1.5);
  } },
  piano: { ...house, title: 'Out-of-tune piano', takes: 4, level: 0.45, echo: 0.8, render(sr, r) {
    const out = blank(sr, 5);
    const notes = [220, 233, 311, 207.6, 370, 196, 146.8];
    let t = 0.05;
    for (let i = 0; i < 4; i++) {
      mix(out, pianoNote(sr, r, notes[Math.floor(r() * notes.length)]), sr, t, 0.5 + r() * 0.5);
      t += 0.5 + r() * 0.55;
    }
    return out;
  } },
  crash: { ...house, title: 'Something crashes down', takes: 3, level: 0.9, echo: 0.65, render(sr, r) {
    const out = blank(sr, 1.8);
    mix(out, woodHit(sr, r, 64, 1.5), sr);
    for (let i = 0; i < 26; i++) {
      const t = r() ** 2 * 0.9;
      const loud = (1 - t) * (0.2 + r() * 0.4);
      if (r() < 0.5) mix(out, woodHit(sr, r, 120 + r() * 300, 0.7), sr, t, loud);
      else mix(out, clack(sr, r, 600 + r() * 3000), sr, t, loud);
    }
    mix(out, puff(sr, r, 1.4, 'low', [[0, 5000], [1.4, 300]], 0.7, 0.003, 0.25), sr, 0, 0.7);
    return drive(out, 1.7);
  } },
  cage: { ...house, title: 'Iron cage unlocking', takes: 1, level: 0.75, echo: 0.55, render(sr, r) {
    const out = blank(sr, 2.2);
    mix(out, clack(sr, r, 1900), sr, 0, 0.6); // key
    mix(out, clack(sr, r, 700, 2), sr, 0.22, 0.9); // bolt
    const groan = stickSlip(sr, 1.4, [[0, 40], [0.5, 150], [1.4, 70]], [[430, 40, 1], [1170, 50, 0.7], [2350, 60, 0.4]], r);
    mix(out, shape(finish(groan, sr), sr, [[0, 0], [0.15, 1], [1.1, 0.7], [1.4, 0]]), sr, 0.4, 0.6);
    mix(out, modes(sr, 0.8, [[190, 0.25, 0.8], [517, 0.2, 0.6], [973, 0.15, 0.4], [1620, 0.1, 0.25]], r), sr, 1.45, 0.8);
    return out;
  } },
  stepWood: { ...house, title: 'Your footstep on boards', takes: 6, level: 0.22, echo: 0.25, render: (sr, r) => step(sr, r, 'wood') },
  stepStone: { ...house, title: 'Your footstep on stone', takes: 6, level: 0.2, echo: 0.45, render: (sr, r) => step(sr, r, 'stone') },
  stepGravel: { ...house, title: 'Your footstep outside', takes: 6, level: 0.22, echo: 0.05, render: (sr, r) => step(sr, r, 'gravel') },
  // ---------------------------------------------------------------- finding things
  pickupItem: { ...find, title: 'Picking something up', takes: 3, level: 0.5, echo: 0.15, render(sr, r) {
    const out = blank(sr, 0.45);
    mix(out, rustle(sr, r), sr);
    return mix(out, clack(sr, r, 1500 + r() * 600), sr, 0.13, 0.5);
  } },
  key: { ...find, title: 'Taking the key', takes: 1, level: 0.5, echo: 0.35, render(sr, r) {
    const out = blank(sr, 0.9);
    for (let i = 0; i < 7; i++) {
      const pitch = 2200 + r() * 2600;
      mix(out, modes(sr, 0.35, [[pitch, 0.07, 0.5], [pitch * 1.47, 0.05, 0.3]], r), sr, i * 0.045 + r() * 0.03, 0.5 - i * 0.04);
    }
    return mix(out, rustle(sr, r), sr, 0, 0.3);
  } },
  collected: { ...find, title: 'Kori piece collected', takes: 1, level: 0.75, echo: 0.8, render(sr, r) {
    const out = blank(sr, 3.6);
    // A breath drawn backwards into a deep bell.
    const breath = filter(noise(len(sr, 0.6), r), sr, 'band', [[0, 500], [0.6, 3200]], 2);
    mix(out, shape(breath, sr, [[0, 0], [0.57, 1], [0.6, 0]]), sr, 0, 0.35);
    mix(out, rustle(sr, r), sr, 0.1, 0.35);
    mix(out, finish(bell(sr, r, 174, 3), sr), sr, 0.58, 0.8);
    mix(out, finish(bell(sr, r, 415, 2.2), sr), sr, 0.74, 0.28);
    return out;
  } },
  checkpoint: { ...find, title: 'Death run checkpoint', takes: 1, level: 0.6, echo: 0.6, render: (sr, r) => bell(sr, r, 233, 2) },
} satisfies Record<string, Recipe>;

export type SoundName = keyof typeof RECIPES;

/** One take of one sound, ready to play. */
export function render(name: SoundName, take: number, sr: number): Float32Array {
  const index = Object.keys(RECIPES).indexOf(name);
  return finish((RECIPES[name] as Recipe).render(sr, seeded(index * 101 + take * 17 + 7)), sr);
}

/** Seamless loops for the beds of sound that never stop. */
export const LOOPS = {
  /** The house breathing: low rumble and distant groaning timbers and metal. */
  drone(sr: number): Float32Array {
    const r = seeded(91);
    const long = 16;
    const out = filter(brown(len(sr, long + 2), r), sr, 'low', 130);
    for (let i = 0; i < out.length; i++) out[i] *= 0.6 + 0.4 * Math.sin((i / sr / 8) * Math.PI * 2);
    for (let t = 0.5; t < long; t += 2.5 + r() * 2.5) {
      const groan = stickSlip(sr, 2.4, [[0, 22 + r() * 20], [2.4, 40 + r() * 30]], [[110 + r() * 90, 45, 1], [340 + r() * 200, 60, 0.4]], r);
      mix(out, shape(finish(groan, sr), sr, [[0, 0], [1.1, 1], [2.4, 0]]), sr, t, 0.16);
    }
    return seamless(out, sr, long, 0.7);
  },
  /** What a waiting piece sounds like: many breaths and a far-off, wordless choir. */
  presence(sr: number): Float32Array {
    const r = seeded(57);
    const long = 8;
    const out = blank(sr, long + 2);
    for (const [pitch, loud] of [[110, 1], [130.8, 0.7], [165, 0.55], [220.5, 0.3]]) {
      const wander: [number, number][] = Array.from({ length: 11 }, (_, i) => [i, pitch * (1 + (r() - 0.5) * 0.014)]);
      mix(out, voice(sr, long + 2, { pitch: wander, formants: vowel(450, 800, 2600, 8), breath: 0.55, rough: 0.04 }, r), sr, 0, loud);
    }
    for (let i = 0; i < out.length; i++) out[i] *= 0.7 + 0.3 * Math.sin((i / sr / 4) * Math.PI * 2);
    return seamless(out, sr, long, 0.8);
  },
};

/** Folds the extra tail back over the start so the loop has no join. */
function seamless(samples: Float32Array, sr: number, seconds: number, peak: number): Float32Array {
  const n = len(sr, seconds);
  const extra = samples.length - n;
  const out = samples.slice(0, n);
  for (let i = 0; i < extra; i++) {
    const t = i / extra;
    out[i] = samples[i] * Math.sin((t * Math.PI) / 2) + samples[n + i] * Math.cos((t * Math.PI) / 2);
  }
  let top = 0;
  for (const v of out) top = Math.max(top, Math.abs(v));
  for (let i = 0; i < n; i++) out[i] *= peak / (top || 1);
  return out;
}

export { room };
