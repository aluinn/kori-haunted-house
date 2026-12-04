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
