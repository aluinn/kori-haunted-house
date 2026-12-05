// The building blocks for making sounds sample by sample. Pure maths, so it runs in tests too.

export type Rand = () => number;

export function seeded(seed: number): Rand {
  let s = (seed * 2654435761) % 2147483647 || 1;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

/** A value that changes over time: a number, or [time, value] points joined by straight lines. */
export type Curve = number | [number, number][];

export function at(curve: Curve, t: number): number {
  if (typeof curve === 'number') return curve;
  if (t <= curve[0][0]) return curve[0][1];
  for (let i = 1; i < curve.length; i++) {
    const [t1, v1] = curve[i];
    if (t <= t1) {
      const [t0, v0] = curve[i - 1];
      return v0 + ((v1 - v0) * (t - t0)) / (t1 - t0 || 1);
    }
  }
  return curve[curve.length - 1][1];
}

export type FilterKind = 'low' | 'high' | 'band';

/** A resonant filter (RBJ biquad) whose frequency can move. */
export function filter(input: Float32Array, sr: number, kind: FilterKind, frequency: Curve, q: Curve = 0.707): Float32Array {
  const out = new Float32Array(input.length);
  let b0 = 0, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < input.length; i++) {
    if (i % 32 === 0) {
      const w = (2 * Math.PI * Math.min(sr * 0.45, Math.max(10, at(frequency, i / sr)))) / sr;
      const alpha = Math.sin(w) / (2 * at(q, i / sr));
      const cos = Math.cos(w);
      const a0 = 1 + alpha;
      if (kind === 'low') [b0, b1, b2] = [(1 - cos) / 2, 1 - cos, (1 - cos) / 2];
      else if (kind === 'high') [b0, b1, b2] = [(1 + cos) / 2, -(1 + cos), (1 + cos) / 2];
      else [b0, b1, b2] = [alpha, 0, -alpha];
      b0 /= a0;
      b1 /= a0;
      b2 /= a0;
      a1 = (-2 * cos) / a0;
      a2 = (1 - alpha) / a0;
    }
    const x = input[i];
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    out[i] = y;
  }
  return out;
}

export function noise(length: number, rand: Rand): Float32Array {
  const out = new Float32Array(length);
  for (let i = 0; i < length; i++) out[i] = rand() * 2 - 1;
  return out;
}

/** Noise heavy in the low end, like rumbling air. */
export function brown(length: number, rand: Rand): Float32Array {
  const out = new Float32Array(length);
  let v = 0;
  for (let i = 0; i < length; i++) {
    v = (v + 0.04 * (rand() * 2 - 1)) / 1.02;
    out[i] = v * 6;
  }
  return out;
}

/** Fast rise, then dies away. `decay` is the time to fall to about a third. */
export function hit(samples: Float32Array, sr: number, attack: number, decay: number): Float32Array {
  for (let i = 0; i < samples.length; i++) {
    const t = i / sr;
    samples[i] *= t < attack ? t / attack : Math.exp(-(t - attack) / decay);
  }
  return samples;
}

export function shape(samples: Float32Array, sr: number, curve: Curve): Float32Array {
  for (let i = 0; i < samples.length; i++) samples[i] *= at(curve, i / sr);
  return samples;
}

/** Adds `part` into `into`, starting `delay` seconds in. */
export function mix(into: Float32Array, part: Float32Array, sr: number, delay = 0, gain = 1): Float32Array {
  const start = Math.floor(delay * sr);
  for (let i = 0; i < part.length && start + i < into.length; i++) into[start + i] += part[i] * gain;
  return into;
}

/** Gently flattens peaks, which makes bangs sound bigger without cracking up. */
export function drive(samples: Float32Array, amount: number): Float32Array {
  const norm = Math.tanh(amount);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.tanh(samples[i] * amount) / norm;
  return samples;
}

/** Scales so the loudest point is `peak`, and fades the last few milliseconds. */
export function finish(samples: Float32Array, sr: number, peak = 0.95): Float32Array {
  let top = 0;
  for (const v of samples) top = Math.max(top, Math.abs(v));
  if (top > 0) for (let i = 0; i < samples.length; i++) samples[i] *= peak / top;
  const fade = Math.min(samples.length, Math.floor(sr * 0.02));
  for (let i = 0; i < fade; i++) samples[samples.length - 1 - i] *= i / fade;
  return samples;
}

/** A struck object: several ringing resonances, each [frequency, how long it rings, loudness]. */
export function modes(sr: number, length: number, partials: [number, number, number][], rand: Rand): Float32Array {
  const out = new Float32Array(Math.floor(sr * length));
  for (const [frequency, ring, loud] of partials) {
    const phase = rand() * Math.PI * 2;
    const step = (2 * Math.PI * frequency) / sr;
    const fall = Math.exp(-1 / (ring * sr));
    let level = loud;
    for (let i = 0; i < out.length && level > 0.0002; i++) {
      out[i] += Math.sin(phase + step * i) * level * Math.min(1, i / (sr * 0.0008));
      level *= fall;
    }
  }
  return out;
}

/**
 * Stick and slip: the way doors, boards and hinges creak. A string of tiny jerks, `rate` per
 * second, rings the wood it is in.
 */
export function stickSlip(sr: number, length: number, rate: Curve, resonances: [number, number, number][], rand: Rand): Float32Array {
  const jerks = new Float32Array(Math.floor(sr * length));
  let next = 0;
  for (let i = 0; i < jerks.length; i++) {
    if (i < next) continue;
    jerks[i] = 0.4 + rand() * 0.6;
    next = i + (sr / at(rate, i / sr)) * (0.8 + rand() * 0.4);
  }
  const out = new Float32Array(jerks.length);
  for (const [frequency, q, loud] of resonances) mix(out, filter(jerks, sr, 'band', frequency, q), sr, 0, loud);
  return out;
}

/**
 * A throat. Buzzing vocal folds (with a wobbling, imperfect pitch) and breath, shaped by the
 * resonances of a mouth. `formants` are [frequency, sharpness, loudness].
 */
export function voice(
  sr: number,
  length: number,
  options: { pitch: Curve; formants: [Curve, number, number][]; breath?: number; rough?: number; gurgle?: number },
  rand: Rand,
): Float32Array {
  const n = Math.floor(sr * length);
  const source = new Float32Array(n);
  const { pitch, breath = 0.1, rough = 0.05, gurgle = 0 } = options;
  let phase = 0;
  let wander = 0;
  let strength = 1;
  let rattle = 1;
  let rattleFor = 0;
  for (let i = 0; i < n; i++) {
    wander = wander * 0.999 + (rand() - 0.5) * rough * 0.12;
    phase += (at(pitch, i / sr) * (1 + wander)) / sr;
    if (phase >= 1) {
      phase -= 1;
      strength = 1 - rand() * rough * 3; // each beat of the folds differs
    }
    if (gurgle && --rattleFor <= 0) {
      rattle = 1 - rand() * gurgle;
      rattleFor = sr * (0.012 + rand() * 0.04);
    }
    // One breath-puff per cycle: opens slowly, snaps shut.
    const pulse = phase < 0.6 ? 0.5 - 0.5 * Math.cos((Math.PI * phase) / 0.6) : Math.max(0, Math.cos((Math.PI * (phase - 0.6)) / 0.4));
    source[i] = ((pulse - 0.35) * strength + (rand() * 2 - 1) * breath) * rattle;
  }
  const out = new Float32Array(n);
  for (const [frequency, q, loud] of options.formants) mix(out, filter(source, sr, 'band', frequency, q), sr, 0, loud);
  return out;
}

/** A stereo room's echo, for the reverb: thickening early echoes, then a dull tail. */
export function room(sr: number, length: number, rand: Rand): [Float32Array, Float32Array] {
  const side = () => {
    const out = filter(hit(noise(Math.floor(sr * length), rand), sr, 0.012, length / 4), sr, 'low', [[0, 7000], [length, 900]]);
    for (let i = 0; i < 9; i++) out[Math.floor(sr * (0.007 + rand() * 0.07))] += (rand() - 0.5) * 3;
    return out;
  };
  return [side(), side()];
}
