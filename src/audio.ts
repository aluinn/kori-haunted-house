// Every sound is made by the game itself - no audio files. The recipes are in sound/recipes.ts.
import { settings } from './settings';
import { seeded } from './sound/dsp';
import { LOOPS, RECIPES, render, room, type SoundName } from './sound/recipes';

let ctx: AudioContext | null = null;
let master: GainNode;
let echo: ConvolverNode;
let echoLevel: GainNode;
let drone: GainNode | null = null;
let noise: AudioBuffer;
const oneShots = new Set<AudioScheduledSourceNode>();
const takes = new Map<string, AudioBuffer>();
const lastTake = new Map<SoundName, number>();

/** Must be called from a click or key press, or the browser keeps audio muted. */
export function unlockAudio(): void {
  if (!ctx) {
    ctx = new AudioContext();
    master = ctx.createGain();
    master.gain.value = settings.volume;
    // Stops several loud things at once from crackling.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -8;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.2;
    master.connect(limiter).connect(ctx.destination);
    echo = ctx.createConvolver();
    const sides = room(ctx.sampleRate, 2.2, seeded(5));
    const tail = ctx.createBuffer(2, sides[0].length, ctx.sampleRate);
    sides.forEach((side, i) => tail.getChannelData(i).set(side));
    echo.buffer = tail;
    echoLevel = ctx.createGain();
    echoLevel.gain.value = 0.55;
    echo.connect(echoLevel).connect(master);
    noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    prepare();
  }
  void ctx.resume();
}

function buffer(key: string, make: (sampleRate: number) => Float32Array): AudioBuffer {
  let found = takes.get(key);
  if (!found) {
    const samples = make(ctx!.sampleRate);
    found = ctx!.createBuffer(1, samples.length, ctx!.sampleRate);
    found.getChannelData(0).set(samples);
    takes.set(key, found);
  }
  return found;
}

/** Makes every sound ahead of time in the background, so none has to be made mid-fight. */
function prepare(): void {
  const worker = new Worker(new URL('./sound/worker.ts', import.meta.url), { type: 'module' });
  worker.onmessage = (e: MessageEvent<{ key: string; samples: Float32Array }>) => {
    const { key, samples } = e.data;
    buffer(key, () => samples);
  };
  // If it cannot run, each sound is simply made the first time it is needed.
  worker.postMessage(ctx!.sampleRate);
}

interface Playing {
  pan?: number; // -1 left to 1 right
  loud?: number;
  delay?: number; // seconds
  rate?: number;
}

/** Plays one of a sound's takes, never the same one twice running. */
export function play(name: SoundName, { pan = 0, loud = 1, delay = 0, rate }: Playing = {}): void {
  if (!ctx) return;
  const recipe = RECIPES[name];
  let take = Math.floor(Math.random() * recipe.takes);
  if (recipe.takes > 1 && take === lastTake.get(name)) take = (take + 1) % recipe.takes;
  lastTake.set(name, take);
  const src = ctx.createBufferSource();
  src.buffer = buffer(`${name} ${take}`, (sr) => render(name, take, sr));
  src.playbackRate.value = rate ?? 0.96 + Math.random() * 0.08;
  const gain = ctx.createGain();
  gain.gain.value = recipe.level * loud;
  const side = ctx.createStereoPanner();
  side.pan.value = pan;
  src.connect(gain).connect(side).connect(master);
  if (recipe.echo) {
    const send = ctx.createGain();
    send.gain.value = recipe.echo;
    side.connect(send).connect(echo);
  }
  track(src);
  src.start(ctx.currentTime + delay);
}

export function applyVolume(): void {
  if (ctx) master.gain.setTargetAtTime(settings.volume, ctx.currentTime, 0.02);
}

export function startDrone(): void {
  if (!ctx || drone) return;
  drone = ctx.createGain();
  drone.gain.setValueAtTime(0, ctx.currentTime);
  drone.gain.linearRampToValueAtTime(0.55, ctx.currentTime + 2);
  drone.connect(master);
  const src = ctx.createBufferSource();
  src.buffer = buffer('drone', LOOPS.drone);
  src.loop = true;
  src.connect(drone);
  src.start();
}

/** Lower the drone once the menu is up. */
export function setDroneLevel(level: number): void {
  if (ctx && drone) drone.gain.setTargetAtTime(level * 3.5, ctx.currentTime, 0.8);
}

function track(node: AudioScheduledSourceNode): void {
  oneShots.add(node);
  node.onended = () => oneShots.delete(node);
}

export const eerie = (): void => play('eerie', { rate: 1 });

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
  play('thunder', { delay, loud: Math.min(1, strength), rate: 0.8 + strength * 0.25 });
}

export const creak = (): void => play('creak', { pan: Math.random() * 1.6 - 0.8 });

// ---------- the house at night ----------
export const footstepsOverhead = (): void => play('overhead', { pan: Math.random() * 1.4 - 0.7 });
export const whisper = (): void => play('whisper', { pan: Math.random() < 0.5 ? -0.85 : 0.85 });
export const scream = (): void => play('scream', { pan: Math.random() * 1.6 - 0.8 });
export const scratching = (): void => play('scratch', { pan: Math.random() < 0.5 ? -0.7 : 0.7, loud: 0.8 });
export const doorSlam = (): void => play('doorSlam', { delay: 0.1 });
export const piano = (): void => play('piano', { pan: 0.2 });
export const crash = (): void => play('crash');
export const cage = (): void => play('cage');
export const footstep = (surface: 'Wood' | 'Stone' | 'Gravel', loud: number): void => play(`step${surface}`, { loud });

// ---------- the fight ----------
export const gunshot = (kind: 'pistol' | 'shotgun' | 'smg'): void => play(kind);
export const dryClick = (): void => play('dryClick');

/** The clicks and slides of reloading, spread over the time it takes. */
export function reloadSound(kind: 'pistol' | 'shotgun' | 'smg', seconds: number): void {
  if (kind === 'shotgun') {
    for (const at of [0.12, 0.32, 0.52, 0.7]) play('shell', { delay: at * seconds });
    play('rack', { delay: 0.82 * seconds, rate: 0.82 });
    return;
  }
  play('magOut', { delay: 0.05 * seconds });
  play('magIn', { delay: 0.55 * seconds });
  play('rack', { delay: 0.8 * seconds, rate: kind === 'smg' ? 0.92 : 1.05 });
}

export const swish = (): void => play('swish', { delay: 0.1 });
export const thud = (): void => play('thud');
export const pickupSound = (): void => play('pickupItem');
export const keySound = (): void => play('key');
export const checkpoint = (): void => play('checkpoint');

export const groan = (kind: 'zombie' | 'vampire' | 'ghost', pan: number, loudness: number): void => play(kind, { pan, loud: loudness });
export const deathCry = (kind: 'zombie' | 'vampire' | 'ghost'): void =>
  play(kind === 'ghost' ? 'ghost' : 'death', { rate: kind === 'vampire' ? 1.25 : kind === 'ghost' ? 1.4 : 1 });
let lastSting = -Infinity;
/** The full jolt only now and then; arrivals close together get a softer one, so it stays frightening. */
export function sting(): void {
  const now = ctx?.currentTime ?? 0;
  if (now - lastSting < 6) return;
  play('sting', { rate: 0.94 + Math.random() * 0.12, loud: now - lastSting > 25 ? 1 : 0.35 });
  lastSting = now;
}
export const hurtSound = (): void => play('hurt');
export const heartbeat = (strength: number): void => play('heartbeat', { loud: strength, rate: 1 });

/** The sound of something waiting to be found. Set its loudness from 0 to 1. */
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
        gain.connect(echo);
        const src = ctx.createBufferSource();
        src.buffer = buffer('presence', LOOPS.presence);
        src.loop = true;
        src.connect(gain);
        src.start(0, Math.random() * 8);
      }
      gain.gain.setTargetAtTime(level * 0.45, ctx.currentTime, 0.15);
    },
  };
}

export const collected = (): void => play('collected', { rate: 1 });
