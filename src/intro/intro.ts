// The ~8 second intro, drawn on a single 2D canvas.
//   0.0s  black + drone
//   0.5s  lightning
//   1.1s  logo scratches into view
//   2.8s  blood drips from the letters (drips only - it never fills the screen)
//   6.4s  logo and drips fade to the menu
import * as audio from '../audio';
import { settings } from '../settings';
import { findDripPoints } from './drips';

const T = { flash: 0.5, wipe: 1.1, wipeEnd: 2.9, drip: 2.7, fade: 6.4, end: 7.6 };
const BLOOD = '#9c0008';
const BLOOD_SHINE = 'rgba(255, 90, 90, 0.55)';

interface Drop {
  x: number;
  y: number; // anchor on the letter
  start: number;
  hang: number; // seconds spent stretching
  radius: number;
  length: number; // how far it stretches before letting go
  fallY: number;
  speed: number;
  state: 'waiting' | 'hanging' | 'falling' | 'gone';
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const rand = (a: number, b: number) => a + Math.random() * (b - a);

export function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image();
  img.src = src;
  return img.decode().then(() => img);
}

/** Plays the intro. Resolves when it ends or is skipped. */
export function playIntro(canvas: HTMLCanvasElement, logo: HTMLImageElement): { done: Promise<void>; skip: () => void } {
  const g = canvas.getContext('2d')!;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  let W = 0;
  let H = 0;
  const logoLayer = document.createElement('canvas'); // logo at screen size
  const revealLayer = document.createElement('canvas'); // logo masked by the wipe
  let box = { x: 0, y: 0, w: 0, h: 0 };
  let drops: Drop[] = [];
  let rows: number[] = []; // ragged edge of the wipe, per strip

  function layout() {
    W = canvas.width = Math.round(window.innerWidth * dpr);
    H = canvas.height = Math.round(window.innerHeight * dpr);
    // Uniform scale only, so the logo is never distorted.
    const scale = Math.min((W * 0.82) / logo.width, (H * 0.62) / logo.height);
    const w = Math.round(logo.width * scale);
    const h = Math.round(logo.height * scale);
    box = { x: Math.round((W - w) / 2), y: Math.round(H * 0.42 - h / 2), w, h };

    logoLayer.width = revealLayer.width = w;
    logoLayer.height = revealLayer.height = h;
    const lg = logoLayer.getContext('2d', { willReadFrequently: true })!;
    lg.drawImage(logo, 0, 0, w, h);

    const count = Math.round(Math.min(90, w / 14));
    const points = findDripPoints(lg.getImageData(0, 0, w, h).data, w, h, count, Math.max(4, w / 160));
    drops = points.map((p) => ({
      x: box.x + p.x + 0.5,
      y: box.y + p.y,
      start: T.drip + Math.random() ** 1.5 * 2.4,
      hang: rand(0.5, 1.4),
      radius: rand(2.2, 4.8) * dpr,
      length: rand(14, 70) * dpr,
      fallY: 0,
      speed: 0,
      state: 'waiting',
    }));
    rows = Array.from({ length: Math.ceil(h / (4 * dpr)) }, () => rand(-0.09, 0.09));
  }

  function lightning(t: number): number {
    const since = t - T.flash;
    if (since < 0) return 0;
    // Reduced flashing: one soft, slow glow instead of two sharp strikes.
    if (settings.reduceFlashing) return since < 1.2 ? 0.12 * Math.sin((since / 1.2) * Math.PI) : 0;
    if (since < 0.12) return 0.85 * (1 - since / 0.12);
    if (since > 0.35 && since < 0.85) return 0.7 * (1 - (since - 0.35) / 0.5);
    return 0;
  }

  function drawLogo(t: number) {
    const progress = clamp((t - T.wipe) / (T.wipeEnd - T.wipe));
    if (progress <= 0) return;
    const rg = revealLayer.getContext('2d')!;
    rg.globalCompositeOperation = 'source-over';
    rg.clearRect(0, 0, box.w, box.h);
    const strip = 4 * dpr;
    const front = progress * 1.2 - 0.1;
    rg.fillStyle = '#fff';
    rows.forEach((offset, i) => {
      const jitter = progress < 1 ? rand(-0.015, 0.015) : 0;
      const edge = progress >= 1 ? 1 : clamp(front + offset + jitter);
      rg.fillRect(0, i * strip, edge * box.w, strip + 1);
    });
    rg.globalCompositeOperation = 'source-in';
    rg.drawImage(logoLayer, 0, 0);

    const flicker = !settings.reduceFlashing && progress < 1 && Math.random() < 0.18 ? 0.35 : 1;
    g.globalAlpha = settings.reduceFlashing ? progress : flicker;
    g.drawImage(revealLayer, box.x, box.y);
    g.globalAlpha = 1;

    if (progress < 1) {
      // Scratches travelling with the wipe front.
      g.strokeStyle = 'rgba(255, 210, 210, 0.5)';
      g.lineWidth = dpr;
      g.beginPath();
      for (let i = 0; i < 14; i++) {
        const x = box.x + clamp(front) * box.w + rand(-50, 30) * dpr;
        const y = box.y + rand(0, box.h);
        g.moveTo(x, y);
        g.lineTo(x + rand(10, 60) * dpr, y - rand(4, 30) * dpr);
      }
      g.stroke();
    }
  }

  function updateDrops(t: number, dt: number) {
    for (const d of drops) {
      if (d.state === 'waiting' && t >= d.start) d.state = 'hanging';
      if (d.state === 'hanging' && t >= d.start + d.hang) {
        d.state = 'falling';
        d.fallY = d.y + d.length;
        d.speed = 60 * dpr;
      }
      if (d.state === 'falling') {
        d.speed += 1500 * dpr * dt;
        d.fallY += d.speed * dt;
        if (d.fallY >= H) {
          d.state = 'gone'; // it leaves the bottom of the screen; nothing collects there
          if (Math.random() < 0.5) audio.drip();
        }
      }
    }
  }

  function bead(x: number, y: number, r: number, stretch: number) {
    g.fillStyle = BLOOD;
    g.beginPath();
    g.ellipse(x, y, r, r * stretch, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = BLOOD_SHINE;
    g.beginPath();
    g.arc(x - r * 0.3, y - r * 0.2, r * 0.26, 0, Math.PI * 2);
    g.fill();
  }

  function drawDrops(t: number) {
    for (const d of drops) {
      if (d.state === 'waiting') continue;
      const p = clamp((t - d.start) / d.hang);
      const reach = d.state === 'hanging' ? d.length * p * p : d.length * 0.35; // wet streak left behind
      const neck = d.radius * (d.state === 'hanging' ? 0.75 - 0.45 * p : 0.4);
      // Tapered thread from the letter down to the bead.
      g.fillStyle = BLOOD;
      g.beginPath();
      g.moveTo(d.x - d.radius * 0.8, d.y - 1);
      g.quadraticCurveTo(d.x - neck * 0.5, d.y + reach * 0.4, d.x - neck * 0.5, d.y + reach);
      g.lineTo(d.x + neck * 0.5, d.y + reach);
      g.quadraticCurveTo(d.x + neck * 0.5, d.y + reach * 0.4, d.x + d.radius * 0.8, d.y - 1);
      g.fill();
      if (d.state === 'hanging') bead(d.x, d.y + reach, d.radius * (0.5 + 0.5 * p), 1 + 0.5 * p);
      else bead(d.x, d.y + reach, d.radius * 0.45, 1);
      if (d.state === 'falling') bead(d.x, d.fallY, d.radius * 0.85, 1 + Math.min(1.4, d.speed / (900 * dpr)));
    }
  }

  let raf = 0;
  let finish!: () => void;
  const done = new Promise<void>((resolve) => (finish = resolve));
  let t = 0;
  let last: number | null = null;
  const cues: [number, () => void][] = [
    [T.flash, audio.thunder],
    [T.wipe, audio.scratch],
  ];
  let ended = false;

  function end() {
    if (ended) return;
    ended = true;
    cancelAnimationFrame(raf);
    window.removeEventListener('resize', layout);
    finish();
  }

  function frame(now: number) {
    // Capped step: switching tabs pauses the intro instead of jumping to the end.
    const dt = last === null ? 0 : Math.min(0.05, (now - last) / 1000);
    last = now;
    t += dt;
    while (cues.length && t >= cues[0][0]) cues.shift()![1]();

    g.clearRect(0, 0, W, H);
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    const light = lightning(t);
    if (light > 0) {
      g.fillStyle = `rgba(196, 205, 255, ${light})`;
      g.fillRect(0, 0, W, H);
    }
    drawLogo(t);
    updateDrops(t, dt);
    drawDrops(t);
    // Fading the whole canvas reveals the menu underneath.
    canvas.style.opacity = String(1 - clamp((t - T.fade) / (T.end - T.fade)));

    if (t >= T.end) end();
    else raf = requestAnimationFrame(frame);
  }

  layout();
  window.addEventListener('resize', layout);
  audio.startDrone();
  raf = requestAnimationFrame(frame);

  return {
    done,
    skip: () => {
      audio.stopEffects();
      end();
    },
  };
}
