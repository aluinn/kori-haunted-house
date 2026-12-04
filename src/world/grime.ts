// Textures of neglect, painted in code: torn wallpaper, blood, stains, cracks and mist.
import * as THREE from 'three';

/** Repeatable randomness, so the house looks the same on every visit. */
export function seeded(seed: number): () => number {
  let s = seed;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
}

function canvas(w: number, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return { c, g: c.getContext('2d')! };
}

function textureFrom(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A soft round smudge. */
function blot(g: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, alpha: number): void {
  const fade = g.createRadialGradient(x, y, 0, x, y, r);
  fade.addColorStop(0, `rgba(${rgb},${alpha})`);
  fade.addColorStop(0.6, `rgba(${rgb},${alpha * 0.55})`);
  fade.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = fade;
  g.fillRect(x - r, y - r, r * 2, r * 2);
}

/** A wandering line that splits now and then. */
function crack(g: CanvasRenderingContext2D, random: () => number, x: number, y: number, angle: number, length: number, width: number): void {
  g.beginPath();
  g.moveTo(x, y);
  for (let travelled = 0; travelled < length; travelled += 14) {
    angle += (random() - 0.5) * 0.9;
    x += Math.cos(angle) * 14;
    y += Math.sin(angle) * 14;
    g.lineTo(x, y);
    if (width > 1 && random() < 0.07) {
      g.stroke();
      crack(g, random, x, y, angle + (random() < 0.5 ? 1 : -1), length * 0.3, width * 0.6);
      g.beginPath();
      g.moveTo(x, y);
    }
  }
  g.lineWidth = width;
  g.stroke();
}

function ragged(g: CanvasRenderingContext2D, random: () => number, x: number, y: number, rx: number, ry: number): void {
  g.beginPath();
  for (let i = 0; i <= 26; i++) {
    const a = (i / 26) * Math.PI * 2;
    const r = 0.65 + random() * 0.55;
    g.lineTo(x + Math.cos(a) * rx * r, y + Math.sin(a) * ry * r);
  }
  g.closePath();
}

/**
 * One storey (3.6 m) of rotting wall: faded damask paper torn back to the plaster,
 * damp running down from the ceiling and mould creeping up from the floor.
 * `paper` is an "r,g,b" colour.
 */
export function wallpaper(plaster: CanvasImageSource, paper: string, seed: number): THREE.CanvasTexture {
  const S = 1024;
  const random = seeded(seed);
  const under = canvas(S);
  under.g.drawImage(plaster, 0, 0, S / 2, S / 2);
  under.g.drawImage(plaster, S / 2, 0, S / 2, S / 2);
  under.g.drawImage(plaster, 0, S / 2, S / 2, S / 2);
  under.g.drawImage(plaster, S / 2, S / 2, S / 2, S / 2);
  under.g.globalCompositeOperation = 'multiply';
  under.g.fillStyle = '#e8ddca';
  under.g.fillRect(0, 0, S, S);
  // Bare plaster is paler than the paper that covered it, so a tear reads as a tear.
  under.g.globalCompositeOperation = 'screen';
  under.g.fillStyle = '#4a443a';
  under.g.fillRect(0, 0, S, S);

  const top = canvas(S);
  const g = top.g;
  g.fillStyle = `rgb(${paper})`;
  g.fillRect(0, 0, S, S);
  for (let x = 0; x < S; x += 64) {
    g.fillStyle = 'rgba(0,0,0,0.2)';
    g.fillRect(x, 0, 26, S);
    g.fillStyle = 'rgba(220,200,170,0.12)';
    g.fillRect(x + 29, 0, 2, S);
    // Damask motif, half dropped between stripes.
    for (let y = (x / 64) % 2 ? 48 : 0; y < S + 48; y += 96) {
      g.save();
      g.translate(x + 45, y);
      g.fillStyle = 'rgba(15,8,10,0.38)';
      for (const side of [-1, 1]) {
        g.beginPath();
        g.moveTo(0, -22);
        g.quadraticCurveTo(side * 20, -12, side * 5, 0);
        g.quadraticCurveTo(side * 18, 14, 0, 24);
        g.fill();
      }
      g.beginPath();
      g.arc(0, -29, 3.5, 0, Math.PI * 2);
      g.arc(0, 31, 3, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }
  }
  for (let i = 0; i < 70; i++) blot(g, random() * S, random() * S, 30 + random() * 150, '25,18,10', 0.18);
  // Seams lifting between the strips of paper.
  g.fillStyle = 'rgba(0,0,0,0.55)';
  for (let x = 120; x < S; x += 192) g.fillRect(x + (random() - 0.5) * 6, 0, 2, S);

  // Torn away: cut holes, showing the plaster, with a pale torn lip and a shadow.
  for (let i = 0; i < 16; i++) {
    const x = random() * S;
    const y = i < 7 ? random() * 260 : random() * S;
    const rx = 18 + random() * 70;
    const ry = rx * (0.8 + random() * 2);
    const shape = seeded(seed * 31 + i);
    ragged(g, shape, x, y, rx, ry);
    g.save();
    g.globalCompositeOperation = 'destination-out';
    g.fill();
    g.restore();
    g.strokeStyle = 'rgba(150,132,105,0.2)';
    g.lineWidth = 1.5;
    g.stroke();
  }
  under.g.globalCompositeOperation = 'source-over';
  under.g.shadowColor = 'rgba(0,0,0,0.8)';
  under.g.shadowBlur = 10;
  under.g.shadowOffsetY = 5;
  under.g.drawImage(top.c, 0, 0);
  under.g.shadowColor = 'transparent';

  const out = under.g;
  // Damp from above.
  for (let i = 0; i < 26; i++) {
    const x = random() * S;
    const length = 80 + random() * 520;
    const width = 4 + random() * 26;
    const run = out.createLinearGradient(0, 0, 0, length);
    run.addColorStop(0, 'rgba(32,20,6,0.6)');
    run.addColorStop(1, 'rgba(32,20,6,0)');
    out.fillStyle = run;
    out.beginPath();
    out.moveTo(x - width, 0);
    out.quadraticCurveTo(x - width * 0.3, length * 0.6, x + (random() - 0.5) * 12, length);
    out.quadraticCurveTo(x + width * 0.4, length * 0.5, x + width, 0);
    out.fill();
  }
  // Mould along the floor and in patches.
  for (let i = 0; i < 1500; i++) {
    const low = random() < 0.8;
    const x = random() * S;
    const y = low ? S - random() ** 2 * 330 : random() * 160;
    blot(out, x, y, 2 + random() ** 3 * 22, random() < 0.5 ? '8,14,6' : '20,26,12', 0.25 + random() * 0.4);
  }
  out.strokeStyle = 'rgba(8,6,4,0.8)';
  for (let i = 0; i < 6; i++) crack(out, random, random() * S, random() * S * 0.5, Math.PI / 2, 120 + random() * 300, 2.4);

  const t = textureFrom(under.c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

export type Smear = 'hands' | 'drag' | 'splatter' | 'stain' | 'crack';

/** Marks laid flat on walls and floors. */
export function smear(kind: Smear, seed: number): THREE.CanvasTexture {
  const random = seeded(seed);
  const { c, g } = canvas(512);
  const blood = (alpha: number) => `rgba(${40 + random() * 28},4,3,${alpha})`;
  const drop = (x: number, y: number, r: number, alpha = 0.92) => {
    g.fillStyle = blood(alpha);
    g.beginPath();
    g.arc(x, y, r, 0, Math.PI * 2);
    g.fill();
  };
  if (kind === 'hands') {
    for (const [x, y, turn] of [[170, 180, -0.4], [330, 250, 0.35]]) {
      g.save();
      g.translate(x, y);
      g.rotate(turn);
      g.fillStyle = blood(0.9);
      g.beginPath();
      g.ellipse(0, 20, 42, 52, 0, 0, Math.PI * 2);
      g.fill();
      for (const [a, length] of [[-1.25, 62], [-0.45, 92], [-0.05, 100], [0.35, 90], [0.75, 70]]) {
        g.strokeStyle = blood(0.88);
        g.lineCap = 'round';
        g.lineWidth = 20;
        g.beginPath();
        g.moveTo(Math.sin(a) * 36, 4 - Math.cos(a) * 20);
        g.lineTo(Math.sin(a) * length, -Math.cos(a) * length);
        g.stroke();
      }
      // Dragged downwards as the hand slid.
      for (let i = 0; i < 8; i++) {
        g.fillStyle = blood(0.35);
        g.fillRect(-38 + random() * 76, 45, 3 + random() * 9, 50 + random() * 170);
      }
      g.restore();
    }
  } else if (kind === 'drag') {
    for (let i = 0; i < 46; i++) {
      g.strokeStyle = blood(0.22 + random() * 0.5);
      g.lineWidth = 2 + random() * 16;
      g.beginPath();
      const x = 180 + random() * 150;
      g.moveTo(x, 20 + random() * 120);
      g.bezierCurveTo(x - 30 + random() * 40, 200, x + random() * 50, 300, x - 20 + random() * 60, 380 + random() * 120);
      g.stroke();
    }
    for (let i = 0; i < 90; i++) drop(150 + random() * 210, 30 + random() * 140, 2 + random() ** 2 * 26, 0.7);
  } else if (kind === 'splatter') {
    for (let i = 0; i < 420; i++) {
      const a = random() * Math.PI * 2;
      const r = random() ** 2 * 230;
      drop(256 + Math.cos(a) * r, 230 + Math.sin(a) * r * 0.8, Math.max(1, (1 - r / 250) * random() * 20));
    }
    for (let i = 0; i < 12; i++) {
      g.fillStyle = blood(0.85);
      g.fillRect(180 + random() * 150, 230, 3 + random() * 5, 40 + random() * 220);
    }
  } else if (kind === 'stain') {
    for (let i = 0; i < 26; i++) blot(g, 256 + (random() - 0.5) * 260, 256 + (random() - 0.5) * 260, 40 + random() * 100, '12,8,3', 0.42);
  } else {
    g.strokeStyle = 'rgba(4,2,1,0.95)';
    for (let i = 0; i < 4; i++) crack(g, random, 256, 256, (i / 4) * Math.PI * 2 + random(), 150 + random() * 90, 4);
  }
  return textureFrom(c);
}

export function softDot(rgb: string): THREE.CanvasTexture {
  const { c, g } = canvas(128);
  blot(g, 64, 64, 64, rgb, 1);
  return textureFrom(c);
}

/** One of the brand logos, as supplied, set on aged card or torn paper. */
export function agedCard(logo: HTMLImageElement, paper: string, w: number, h: number, seed: number, torn = false): THREE.CanvasTexture {
  const random = seeded(seed);
  const { c, g } = canvas(w, h);
  g.fillStyle = paper;
  if (torn) {
    ragged(g, seeded(seed + 1), w / 2, h / 2, w * 0.52, h * 0.52);
    g.fill();
    g.clip();
  } else g.fillRect(0, 0, w, h);
  const scale = Math.min((w * 0.76) / logo.width, (h * 0.72) / logo.height);
  g.drawImage(logo, (w - logo.width * scale) / 2, (h - logo.height * scale) / 2, logo.width * scale, logo.height * scale);
  // Dust and foxing lie over the top; the artwork underneath is unchanged.
  for (let i = 0; i < 60; i++) blot(g, random() * w, random() * h, 6 + random() * 50, '70,48,22', 0.16);
  return textureFrom(c);
}
