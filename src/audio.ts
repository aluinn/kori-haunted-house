// Every sound is synthesised here with the Web Audio API - no audio files.
import { settings } from './settings';

let ctx: AudioContext | null = null;
let master: GainNode;
let drone: GainNode | null = null;
let noise: AudioBuffer;
const oneShots = new Set<AudioScheduledSourceNode>();

/** Must be called from a click or key press, or the browser keeps audio muted. */
export function unlockAudio(): void {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = settings.volume;
    master.connect(ctx.destination);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  }
  void ctx.resume();
}

export function applyVolume(): void {
  if (ctx) master.gain.setTargetAtTime(settings.volume, ctx.currentTime, 0.02);
}

export function startDrone(): void {
  if (!ctx || drone) return;
  const t = ctx.currentTime;
  drone = ctx.createGain();
  drone.gain.setValueAtTime(0, t);
  drone.gain.linearRampToValueAtTime(0.22, t + 2);
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 220;
  filter.connect(drone).connect(master);
  const lfo = ctx.createOscillator();
  const depth = ctx.createGain();
  lfo.frequency.value = 0.12;
  depth.gain.value = 90;
  lfo.connect(depth).connect(filter.frequency);
  lfo.start();
  for (const freq of [41.2, 41.6, 61.7, 87.3]) {
    const osc = ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.value = freq;
    osc.connect(filter);
    osc.start();
  }
}

/** Lower the drone once the menu is up. */
export function setDroneLevel(level: number): void {
  if (ctx && drone) drone.gain.setTargetAtTime(level, ctx.currentTime, 0.8);
}

function burst(
  type: BiquadFilterType,
  from: number,
  to: number,
  peak: number,
  attack: number,
  length: number,
): void {
  if (!ctx) return;
  const t = ctx.currentTime;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.setValueAtTime(from, t);
  filter.frequency.exponentialRampToValueAtTime(to, t + length);
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(peak, t + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  src.connect(filter).connect(gain).connect(master);
  track(src);
  src.start(t);
  src.stop(t + length);
}

function track(node: AudioScheduledSourceNode): void {
  oneShots.add(node);
  node.onended = () => oneShots.delete(node);
}

export const thunder = (): void => burst('lowpass', 2400, 60, 0.9, 0.02, 1.8);
export const scratch = (): void => burst('bandpass', 5200, 1400, 0.18, 0.08, 1.9);

export function drip(): void {
  if (!ctx) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const base = 380 + Math.random() * 420;
  osc.frequency.setValueAtTime(base, t);
  osc.frequency.exponentialRampToValueAtTime(base * 0.35, t + 0.09);
  gain.gain.setValueAtTime(0.09, t);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
  osc.connect(gain).connect(master);
  track(osc);
  osc.start(t);
  osc.stop(t + 0.13);
}

/** Cut any intro effects still ringing, e.g. when the intro is skipped. */
export function stopEffects(): void {
  for (const node of oneShots) node.stop();
  oneShots.clear();
}

// ---------- weather ----------
let weather: { out: GainNode; muffle: BiquadFilterNode; wind: GainNode } | null = null;

function loopNoise(type: BiquadFilterType, frequency: number, level: number, into: AudioNode): GainNode {
  const src = ctx!.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  src.playbackRate.value = 0.9 + Math.random() * 0.2;
  const filter = ctx!.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = frequency;
  const gain = ctx!.createGain();
  gain.gain.value = level;
  src.connect(filter).connect(gain).connect(into);
  src.start();
  return gain;
}

/** Steady rain and gusting wind. Call setShelter() as the listener goes in and out. */
export function startWeather(): void {
  if (!ctx || weather) return;
  const out = ctx.createGain();
  out.gain.value = 0;
  const muffle = ctx.createBiquadFilter();
  muffle.type = 'lowpass';
  muffle.frequency.value = 12000;
  muffle.connect(out).connect(master);
  loopNoise('highpass', 1800, 0.09, muffle); // patter
  loopNoise('lowpass', 700, 0.12, muffle); // downpour
  const wind = loopNoise('bandpass', 320, 0.12, muffle);
  const gust = ctx.createOscillator();
  const depth = ctx.createGain();
  gust.frequency.value = 0.13;
  depth.gain.value = 0.09;
  gust.connect(depth).connect(wind.gain);
  gust.start();
  weather = { out, muffle, wind };
  out.gain.setTargetAtTime(1, ctx.currentTime, 0.8);
}

/** 0 outdoors, 1 indoors: rain under a roof is quieter and duller. */
export function setShelter(indoors: number): void {
  if (!ctx || !weather) return;
  weather.muffle.frequency.setTargetAtTime(12000 - indoors * 11300, ctx.currentTime, 0.2);
  weather.out.gain.setTargetAtTime(1 - indoors * 0.45, ctx.currentTime, 0.2);
}

export function stopWeather(): void {
  if (!ctx || !weather) return;
  const old = weather;
  weather = null;
  old.out.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
  setTimeout(() => old.out.disconnect(), 1500);
}

export function rumble(delay: number, strength: number): void {
  setTimeout(() => burst('lowpass', 900 * strength + 200, 45, 0.9 * strength, 0.12, 2.6), delay * 1000);
}

export const creak = (): void => burst('bandpass', 420, 190, 0.35, 0.3, 1.5);

// ---------- the house at night ----------
/** A noise hit placed to one side, `delay` seconds from now. */
function placed(type: BiquadFilterType, frequency: number, q: number, peak: number, attack: number, length: number, delay: number, pan: number): void {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource();
  src.buffer = noise;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = frequency;
  filter.Q.value = q;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(peak, t + attack);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  const side = ctx.createStereoPanner();
  side.pan.value = pan;
  src.connect(filter).connect(gain).connect(side).connect(master);
  track(src);
  src.start(t, Math.random());
  src.stop(t + length + 0.05);
}

/** Slow, heavy steps crossing the floor above. */
export function footstepsOverhead(): void {
  const from = Math.random() < 0.5 ? -0.8 : 0.8;
  const count = 4 + Math.floor(Math.random() * 4);
  for (let i = 0; i < count; i++) {
    const at = i * (0.62 + Math.random() * 0.1);
    const pan = from * (1 - (2 * i) / count);
    placed('lowpass', 130, 1, 0.9, 0.008, 0.28, at, pan);
    placed('bandpass', 520, 6, 0.09, 0.05, 0.4, at + 0.06, pan); // the board complaining
  }
}

/** Breathy syllables that are almost words. */
export function whisper(): void {
  const pan = Math.random() < 0.5 ? -0.9 : 0.9;
  let at = 0;
  for (let i = 0; i < 7; i++) {
    const length = 0.12 + Math.random() * 0.22;
    for (const formant of [900 + Math.random() * 900, 2400 + Math.random() * 1400]) {
      placed('bandpass', formant, 9, 0.28, length * 0.4, length, at, pan);
    }
    at += length * (0.8 + Math.random() * 0.5);
  }
}

export function doorSlam(): void {
  placed('lowpass', 260, 1, 1.1, 0.004, 0.6, 0.2, 0);
  placed('bandpass', 1500, 2, 0.35, 0.002, 0.14, 0.2, 0);
  placed('lowpass', 90, 1, 0.8, 0.02, 1.4, 0.22, 0);
}

// ---------- the fight ----------
/** A pitched note that slides, with a hard edge for impacts and voices. */
function tone(type: OscillatorType, from: number, to: number, peak: number, length: number, delay = 0, pan = 0, lowpass = 6000): void {
  if (!ctx) return;
  const t = ctx.currentTime + delay;
  const osc = ctx.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, t);
  osc.frequency.exponentialRampToValueAtTime(to, t + length);
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = lowpass;
  const gain = ctx.createGain();
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(peak, t + Math.min(0.03, length * 0.2));
  gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
  const side = ctx.createStereoPanner();
  side.pan.value = pan;
  osc.connect(filter).connect(gain).connect(side).connect(master);
  track(osc);
  osc.start(t);
  osc.stop(t + length + 0.05);
}

export function gunshot(kind: 'pistol' | 'shotgun' | 'smg'): void {
  const big = kind === 'shotgun' ? 1.5 : kind === 'smg' ? 0.7 : 1;
  placed('highpass', 900, 0.7, 0.55 * Math.min(1.2, big), 0.001, 0.09, 0, 0);
  placed('lowpass', 1400, 0.7, 0.9 * big, 0.002, 0.18 + 0.2 * big, 0, 0);
  tone('triangle', 160 / big, 40, 0.5 * big, 0.16);
}

export const dryClick = (): void => placed('bandpass', 3200, 8, 0.5, 0.001, 0.04, 0, 0);

export function reloadSound(seconds: number): void {
  for (const [at, pitch] of [[0.1, 1800], [0.55, 1200], [0.68, 2600], [0.92, 2000]]) {
    placed('bandpass', pitch, 5, 0.45, 0.002, 0.07, at * seconds, 0.15);
  }
}

export const swish = (): void => placed('bandpass', 900, 2, 0.35, 0.09, 0.24, 0.12, 0);

export function thud(): void {
  placed('lowpass', 500, 1, 0.6, 0.002, 0.14, 0, 0);
  tone('sine', 150, 55, 0.35, 0.13);
}

export function pickupSound(): void {
  placed('bandpass', 2400, 4, 0.3, 0.003, 0.09, 0, 0);
  tone('triangle', 520, 780, 0.12, 0.16, 0.05);
}

export function groan(kind: 'zombie' | 'vampire' | 'ghost', pan: number, loudness: number): void {
  if (kind === 'ghost') {
    tone('sine', 620, 330, 0.16 * loudness, 1.6, 0, pan);
    tone('sine', 645, 352, 0.12 * loudness, 1.6, 0.05, pan);
  } else if (kind === 'vampire') {
    placed('highpass', 2600, 1, 0.4 * loudness, 0.15, 0.7, 0, pan);
    tone('sawtooth', 340, 210, 0.08 * loudness, 0.6, 0, pan, 1500);
  } else {
    const pitch = 70 + Math.random() * 35;
    tone('sawtooth', pitch * 1.4, pitch * 0.8, 0.35 * loudness, 1.1, 0, pan, 520);
    tone('sawtooth', pitch * 1.43, pitch * 0.76, 0.25 * loudness, 1.1, 0.04, pan, 700);
    placed('bandpass', 480, 3, 0.2 * loudness, 0.3, 1, 0, pan);
  }
}

/** The jolt when something comes for you. Loud, but it obeys the volume slider. */
export function sting(): void {
  for (const pitch of [233, 247, 466, 698, 740]) tone('sawtooth', pitch * 1.06, pitch * 0.94, 0.13, 1.1, 0, 0, 3200);
  placed('highpass', 3000, 0.7, 0.45, 0.004, 0.45, 0, 0);
  tone('sine', 90, 34, 0.8, 0.9);
}

export function hurtSound(): void {
  placed('lowpass', 700, 1, 0.8, 0.002, 0.2, 0, 0);
  tone('sawtooth', 190, 90, 0.2, 0.28, 0.02, 0, 800);
}

export function heartbeat(strength: number): void {
  tone('sine', 62, 38, 0.7 * strength, 0.14);
  tone('sine', 54, 34, 0.5 * strength, 0.14, 0.17);
}

/** A few slow, sour notes from an out-of-tune piano. */
export function piano(): void {
  const notes = [220, 233, 311, 207, 370, 196];
  let at = 0;
  for (let i = 0; i < 4; i++) {
    const f = notes[Math.floor(Math.random() * notes.length)];
    tone('triangle', f, f * 0.992, 0.22, 1.4, at, 0.2);
    tone('sine', f * 2.01, f * 2, 0.08, 0.7, at, 0.2);
    at += 0.45 + Math.random() * 0.5;
  }
}

export function crash(): void {
  placed('lowpass', 900, 0.8, 1.2, 0.003, 0.7, 0, 0);
  placed('highpass', 2200, 0.8, 0.45, 0.002, 0.35, 0.02, 0.2);
  placed('bandpass', 600, 2, 0.5, 0.01, 0.5, 0.18, -0.2);
  tone('sine', 110, 32, 0.8, 0.6);
}

/** The low, wavering hum of something waiting to be found. Set its loudness from 0 to 1. */
export function createHum() {
  let gain: GainNode | null = null;
  return {
    set(level: number): void {
      if (!ctx) return;
      if (!gain) {
        if (!level) return;
        gain = ctx.createGain();
        gain.gain.value = 0;
        gain.connect(master);
        const wobble = ctx.createOscillator();
        const depth = ctx.createGain();
        wobble.frequency.value = 3.1;
        depth.gain.value = 2.5;
        wobble.connect(depth);
        wobble.start();
        for (const [frequency, volume] of [[98, 0.5], [147.5, 0.25], [392, 0.07], [588.7, 0.04]]) {
          const osc = ctx.createOscillator();
          const part = ctx.createGain();
          osc.frequency.value = frequency;
          part.gain.value = volume;
          depth.connect(osc.frequency);
          osc.connect(part).connect(gain);
          osc.start();
        }
      }
      gain.gain.setTargetAtTime(level * 0.4, ctx.currentTime, 0.15);
    },
  };
}

/** A rising, ghostly chime. */
export function collected(): void {
  [392, 523.3, 622.3, 784, 1046.5].forEach((f, i) => {
    tone('sine', f, f * 1.004, 0.2, 1.4, i * 0.09, 0.02);
    tone('triangle', f * 2, f * 2.01, 0.05, 0.9, i * 0.09, 0.02);
  });
}
