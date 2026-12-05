// Furniture and unsettling set pieces for the back wing: dining room, chapel, music room,
// nursery, portrait gallery, sick room and catacombs. Their collision boxes are in layout.ts.
import * as THREE from 'three';
import * as audio from '../audio';
import { Builder } from './builder';
import { seeded } from './grime';
import { LEVELS } from './layout';
import type { Materials } from './materials';
import type { Position } from './physics';
import { arch, extrude, rod, soft, turned } from './shapes';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
type Add = (material: THREE.Material, g: THREE.BufferGeometry, x?: number, y?: number, z?: number, turn?: number) => void;

const UP = LEVELS.upper;
const DOWN = LEVELS.basement;

export interface Wing {
  group: THREE.Group;
  update(dt: number, time: number, viewer: Position): void;
  reset(): void;
}

/** A gaunt sitter in a dark oil portrait. */
function portrait(seed: number): THREE.CanvasTexture {
  const random = seeded(seed);
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 340;
  const g = c.getContext('2d')!;
  g.fillStyle = '#171009';
  g.fillRect(0, 0, 256, 340);
  const oval = (x: number, y: number, rx: number, ry: number, colour: string) => {
    g.fillStyle = colour;
    g.beginPath();
    g.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2);
    g.fill();
  };
  oval(128, 360, 110 + random() * 20, 130, random() < 0.5 ? '#1c1016' : '#10171a');
  const head = 128 + (random() - 0.5) * 16;
  oval(head, 140, 52 + random() * 10, 74 + random() * 10, random() < 0.5 ? '#8d7c68' : '#9a9484');
  oval(head, 84, 62, 34, '#15100c');
  for (const side of [-1, 1]) {
    oval(head + side * 21, 128, 15, 11 + random() * 6, '#140d0a');
    oval(head + side * 21, 128, 2.6, 2.6, '#d8d2c0');
    oval(head + side * 30, 165, 12, 22, 'rgba(40,24,16,0.55)');
  }
  g.strokeStyle = '#2c1410';
  g.lineWidth = 4;
  g.beginPath();
  g.moveTo(head - 20, 188);
  g.quadraticCurveTo(head, 180 + random() * 18, head + 20, 188);
  g.stroke();
  // Cracked, yellowed varnish.
  for (let i = 0; i < 900; i++) {
    g.fillStyle = random() < 0.5 ? 'rgba(0,0,0,0.25)' : 'rgba(150,110,50,0.12)';
    g.fillRect(random() * 256, random() * 340, 1 + random() * 3, 1 + random() * 9);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function createWing(
  m: Materials,
  add: Add,
  light: (x: number, y: number, z: number, color: number, intensity: number, flicker?: boolean) => unknown,
  candle: (x: number, y: number, z: number, lit?: boolean) => void,
): Wing {
  const group = new THREE.Group();
  const random = seeded(311);
  const bone = new THREE.MeshLambertMaterial({ color: 0xa89e86 });
  const sheet = new THREE.MeshLambertMaterial({ color: 0x8f897c });
  const stain = new THREE.MeshLambertMaterial({ color: 0x3a0708 });
  const mirror = new THREE.MeshStandardMaterial({ color: 0x1b242c, roughness: 0.08, metalness: 0.95 });
  const ivory = new THREE.MeshLambertMaterial({ color: 0xbdb49c });

  /** A moving or separately placed cluster. */
  const piece = (x: number, y: number, z: number, build: (b: Builder) => void) => {
    const b = new Builder();
    build(b);
    const part = new THREE.Group();
    part.position.set(x, y, z);
    b.build(part);
    group.add(part);
    return part;
  };
  const legs = (x: number, y: number, z: number, w: number, d: number, h: number, material: THREE.Material = m.darkwood) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      add(material, rod(v(x + (sx * w) / 2, y, z + (sz * d) / 2), v(x + (sx * w) / 2, y + h, z + (sz * d) / 2), 0.045, 8));
    }
  };
  const highBack = (x: number, y: number, z: number, turn: number) => {
    add(m.darkwood, soft(0.5, 0.06, 0.48, 0, 0.45, 0, 0.012), x, y, z, turn);
    for (const sx of [-0.2, 0.2]) {
      for (const sz of [-0.19, 0.19]) add(m.darkwood, rod(v(sx, 0, sz), v(sx, 0.47, sz), 0.028, 6), x, y, z, turn);
    }
    add(m.wood, extrude(arch(0.5, 0.62, 0, 0.4), 0.05).translate(0, 0.5, -0.21), x, y, z, turn);
  };

  // ------------------------------------------------------------ dining room: a meal never cleared
  add(m.darkwood, soft(1.5, 0.08, 5, -8.8, 0.72, -24, 0.02));
  legs(-8.8, 0, -24, 1.25, 4.6, 0.74);
  add(sheet, soft(0.9, 0.012, 4.2, -8.8, 0.8, -24, 0.004));
  for (let z = -26; z <= -22; z += 1) {
    for (const side of [-1, 1]) {
      add(ivory, new THREE.CylinderGeometry(0.14, 0.12, 0.018, 14), -8.8 + side * 0.48, 0.825, z + (random() - 0.5) * 0.2);
      add(m.brass, turned([[0.035, 0], [0.008, 0.03], [0.008, 0.09], [0.045, 0.15]], 8), -8.8 + side * 0.24, 0.81, z + 0.2);
    }
  }
  for (const z of [-25.4, -23.9, -22.3]) {
    highBack(-9.85, 0, z, Math.PI / 2);
    if (z !== -23.9) highBack(-7.75, 0, z, -Math.PI / 2);
  }
  candle(-8.8, 0.81, -25.2);
  candle(-8.8, 0.81, -22.8, false);
  add(stain, new THREE.CylinderGeometry(0.3, 0.3, 0.008, 18), -8.7, 0.815, -24.1);
  add(m.darkwood, soft(0.7, 0.95, 3.2, -11.5, 0, -24, 0.03));
  add(m.wood, soft(0.76, 0.05, 3.3, -11.5, 0.95, -24, 0.012));
  for (const z of [-25, -24, -23]) candle(-11.45, 1.0, z, false);

  // ------------------------------------------------------------ chapel: pews, altar, an upturned cross
  for (const z of [-21, -26]) {
    for (const x of [-2.4, 2.4]) {
      add(m.darkwood, soft(2, 0.08, 0.5, x, 0.42, z, 0.015));
      add(m.wood, soft(2, 0.55, 0.07, x, 0.45, z + 0.24, 0.015));
      for (const s of [-0.95, 0, 0.95]) add(m.darkwood, soft(0.08, 0.5, 0.52, x + s, 0, z, 0.012));
    }
  }
  add(m.trimstone, soft(2.4, 1, 0.9, 0, 0, -28.8, 0.04));
  add(m.curtain, soft(0.8, 1.04, 0.94, 0, 0, -28.8, 0.01));
  add(m.trimstone, soft(2.6, 0.09, 1.05, 0, 1, -28.8, 0.02));
  for (const x of [-0.95, -0.6, 0.6, 0.95]) candle(x, 1.09, -28.8, x === -0.95 || x === 0.95);
  add(m.darkwood, soft(0.14, 1.7, 0.1, 0, 1.35, -29.8, 0.02));
  add(m.darkwood, soft(0.95, 0.14, 0.1, 0, 1.7, -29.8, 0.02));
  add(stain, new THREE.CylinderGeometry(0.7, 0.7, 0.006, 20), 0.2, 0.008, -27.6);

  // ------------------------------------------------------------ music room: the piano plays by itself
  add(m.black, soft(2.2, 0.28, 1.1, 9.6, 0.72, -27.65, 0.1));
  add(m.black, soft(2.2, 0.06, 0.42, 9.6, 0.7, -26.95, 0.02));
  for (let i = 0; i < 30; i++) {
    const x = 8.58 + i * 0.07;
    if (i !== 8 && i !== 19) add(ivory, soft(0.062, 0.03, 0.26, x, 0.76, -26.92, 0.004));
    if (i % 7 !== 2 && i % 7 !== 6) add(m.black, soft(0.036, 0.035, 0.15, x + 0.035, 0.78, -26.98, 0.004));
  }
  add(m.black, soft(2.1, 0.05, 1.05, 0, 0, 0, 0.02).rotateX(-0.75).translate(0, 1.4, -0.35), 9.6, 0, -27.65);
  legs(9.6, 0, -27.5, 1.9, 0.9, 0.74, m.black);
  add(m.cloth, soft(0.7, 0.1, 0.4, 9.6, 0.45, -25.8, 0.03));
  legs(9.6, 0, -25.8, 0.55, 0.28, 0.46, m.black);
  candle(10.4, 1.0, -27.7);

  // ------------------------------------------------------------ nursery: cots, blocks and a chair that rocks
  for (const z of [-20.6, -24, -27.6]) {
    add(m.linen, soft(1.4, 0.12, 0.75, -11, UP + 0.42, z, 0.04));
    for (const side of [-0.4, 0.4]) {
      for (let x = -0.68; x <= 0.69; x += 0.17) add(m.wood, rod(v(x, 0.4, side), v(x, 0.95, side), 0.016, 6), -11, UP, z);
      add(m.darkwood, rod(v(-0.72, 0.97, side), v(0.72, 0.97, side), 0.028, 8), -11, UP, z);
    }
    legs(-11, UP, z, 1.44, 0.8, 1);
  }
  const letters = [m.books[0], m.books[1], m.books[2], m.books[3]];
  for (let i = 0; i < 14; i++) {
    add(letters[i % 4], soft(0.14, 0.14, 0.14, 0, 0, 0, 0.015), -7.6 + random() * 2, UP + 0.005, -22 - random() * 3, random() * 3);
  }
  // A small doll left sitting against the wall.
  add(m.curtain, turned([[0.14, 0], [0.07, 0.24], [0.04, 0.3]], 10), -11.3, UP, -22.4);
  add(ivory, new THREE.SphereGeometry(0.085, 12, 10), -11.3, UP + 0.38, -22.4);
  for (const s of [-1, 1]) add(m.black, new THREE.SphereGeometry(0.018, 8, 6), -11.23, UP + 0.39, -22.4 + s * 0.032);
  const rocker = piece(-7, UP, -28.4, (b) => {
    b.add(m.darkwood, soft(0.55, 0.06, 0.5, 0, 0.42, 0, 0.012));
    b.add(m.wood, extrude(arch(0.55, 0.7, 0, 0.5), 0.05).translate(0, 0.46, -0.24));
    for (const s of [-0.25, 0.25]) {
      b.add(m.darkwood, rod(v(s, 0.08, -0.18), v(s, 0.66, -0.2), 0.028, 6));
      b.add(m.darkwood, rod(v(s, 0.08, 0.18), v(s, 0.66, 0.2), 0.028, 6));
      b.add(m.wood, rod(v(s, 0.66, -0.24), v(s, 0.66, 0.24), 0.03, 6));
      b.add(m.darkwood, new THREE.TorusGeometry(0.85, 0.028, 6, 20, 0.9).rotateZ(-Math.PI / 2 - 0.45).rotateY(Math.PI / 2).translate(s, 0.88, 0));
    }
  });

  // ------------------------------------------------------------ portrait gallery: eyes down both walls
  const canvases = [3, 11, 23, 41, 59, 71].map((s) => new THREE.MeshLambertMaterial({ map: portrait(s), emissive: 0x0d0a08 }));
  let hung = 0;
  for (const [x, turn] of [[-3.84, Math.PI / 2], [3.84, -Math.PI / 2]]) {
    for (const z of [-19.6, -21.8, -26.2, -28.8]) {
      const crooked = (random() - 0.5) * 0.14;
      const art = new THREE.Mesh(new THREE.PlaneGeometry(0.82, 1.08), canvases[hung++ % canvases.length]);
      art.position.set(x, UP + 2.0, z);
      art.rotation.set(0, turn, crooked, 'YXZ');
      group.add(art);
      for (const [w, h, ox, oy] of [[0.96, 0.08, 0, 0.58], [0.96, 0.08, 0, -0.58], [0.08, 1.2, -0.45, 0], [0.08, 1.2, 0.45, 0]]) {
        add(m.brass, soft(w, h, 0.06, 0, -h / 2, 0, 0.015).translate(ox, oy, 0).rotateZ(crooked), x, UP + 2.0, z, turn);
      }
    }
  }
  // A tall black mirror at the end.
  add(mirror, new THREE.ShapeGeometry(arch(1.2, 1.7, 0), 12), 0, UP + 0.25, -29.83);
  const surround = arch(1.4, 1.7, -0.1);
  surround.holes.push(new THREE.Path(arch(1.18, 1.69, 0.02).getPoints(12)));
  add(m.brass, extrude(surround, 0.08), 0, UP + 0.25, -29.8);
  for (const z of [-20.4, -27.4]) {
    for (const x of [-3.3, 3.3]) {
      add(m.trimstone, soft(0.45, 1.1, 0.45, x, UP, z, 0.03));
      add(bone, turned([[0.17, 0], [0.08, 0.1], [0.06, 0.2]], 10), x, UP + 1.1, z);
      add(bone, new THREE.SphereGeometry(0.13, 12, 10).scale(1, 1.25, 1), x, UP + 1.42, z);
      for (const s of [-1, 1]) add(m.black, new THREE.SphereGeometry(0.028, 8, 6), x - Math.sign(x) * 0.115, UP + 1.45, z + s * 0.05);
    }
  }

  // ------------------------------------------------------------ sick room: sheeted shapes
  const body = (b: Builder) => {
    b.add(sheet, new THREE.SphereGeometry(0.14, 12, 10).translate(0.62, 0.1, 0));
    b.add(sheet, soft(0.7, 0.24, 0.5, 0.2, -0.02, 0, 0.12));
  };
  const legsShape = (b: Builder) => {
    b.add(sheet, soft(0.85, 0.17, 0.42, -0.55, -0.02, 0, 0.08));
    for (const s of [-0.1, 0.1]) b.add(sheet, new THREE.SphereGeometry(0.07, 8, 6).translate(-0.95, 0.15, s));
  };
  const beds = [-20.6, -24, -27.6];
  for (const z of beds) {
    add(m.linen, soft(2.1, 0.18, 0.95, 10.6, UP + 0.5, z, 0.06));
    for (const x of [9.55, 11.65]) {
      add(m.iron, rod(v(0, 0, -0.5), v(0, 1.05, -0.5), 0.028, 8), x, UP, z);
      add(m.iron, rod(v(0, 0, 0.5), v(0, 1.05, 0.5), 0.028, 8), x, UP, z);
      add(m.iron, rod(v(0, 1.05, -0.5), v(0, 1.05, 0.5), 0.024, 8), x, UP, z);
      for (let o = -0.3; o <= 0.31; o += 0.2) add(m.iron, rod(v(0, 0.55, o), v(0, 1.05, o), 0.012, 5), x, UP, z);
    }
    add(m.iron, soft(2.1, 0.07, 1, 10.6, UP + 0.44, z, 0.015));
    add(stain, new THREE.CylinderGeometry(0.16, 0.16, 0.006, 14), 10.3, UP + 0.685, z + 0.1);
  }
  piece(10.6, UP + 0.7, beds[0], (b) => { body(b); legsShape(b); });
  piece(10.6, UP + 0.7, beds[2], legsShape);
  piece(10.6, UP + 0.7, beds[2], body);
  piece(10.6, UP + 0.7, beds[1], legsShape);
  // The middle one sits up as you come near.
  const riser = piece(10.45, UP + 0.72, beds[1], (b) => {
    b.add(sheet, soft(0.7, 0.24, 0.5, 0.35, -0.12, 0, 0.12));
    b.add(sheet, new THREE.SphereGeometry(0.15, 12, 10).translate(0.82, 0.02, 0));
  });

  // ------------------------------------------------------------ catacombs: bones, skulls and chains
  const skull = (x: number, y: number, z: number, turn: number) => {
    add(bone, new THREE.SphereGeometry(0.11, 10, 8).scale(1, 0.95, 1.1), x, y + 0.11, z, turn);
    add(bone, soft(0.1, 0.07, 0.07, 0, 0.0, 0.07, 0.02), x, y, z, turn);
    for (const s of [-1, 1]) add(m.black, new THREE.SphereGeometry(0.028, 8, 6).translate(s * 0.042, 0.115, 0.095), x, y, z, turn);
  };
  for (const [x, z] of [[-10.6, -28.6], [10.8, -19.4], [-1.8, -29], [11, -26], [-11, -21]]) {
    for (let i = 0; i < 22; i++) {
      const a = random() * 6;
      const at = v((random() - 0.5) * 1.1, random() * 0.16 + 0.03, (random() - 0.5) * 1.1);
      const to = at.clone().add(v(Math.cos(a) * 0.35, (random() - 0.5) * 0.1, Math.sin(a) * 0.35));
      add(bone, rod(at, to, 0.022, 5), x, DOWN, z);
    }
    for (let i = 0; i < 3; i++) skull(x + (random() - 0.5), DOWN + 0.05, z + (random() - 0.5), random() * 6);
  }
  // Skulls stacked along the end wall.
  for (let row = 0; row < 3; row++) {
    for (let x = -3.6 + row * 0.12; x < 3.6; x += 0.26) skull(x, DOWN + 0.9 + row * 0.22, -29.74, (random() - 0.5) * 0.5);
  }
  add(m.crypt, soft(7.6, 0.1, 0.35, 0, DOWN + 0.8, -29.7, 0.02));
  const chains = ([[-7, -20.5], [-2, -25], [3, -20.8], [6.5, -27.5], [-10, -26]] as const).map(([x, z], i) =>
    piece(x, DOWN + 3.35, z, (b) => {
      const links = 9 + (i % 3) * 3;
      for (let k = 0; k < links; k++) {
        b.add(m.iron, new THREE.TorusGeometry(0.055, 0.012, 5, 10).scale(1, 1.4, 1).rotateY(k % 2 ? Math.PI / 2 : 0).translate(0, -0.1 - k * 0.12, 0));
      }
      b.add(m.iron, new THREE.TorusGeometry(0.11, 0.018, 6, 12, 4.4).translate(0, -0.2 - links * 0.12, 0));
    }));
  light(0, DOWN + 1.6, -28.8, 0xff7a30, 4, true);

  for (const part of group.children) {
    part.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
    });
  }

  let sat = 0; // 0 lying, 1 upright
  let rising = false;
  let played = 0;

  return {
    group,
    reset() {
      sat = played = 0;
      rising = false;
      riser.rotation.z = 0;
    },
    update(dt, time, viewer) {
      const near = (x: number, y: number, z: number, reach: number) =>
        Math.abs(viewer.y - y) < 1.5 && Math.hypot(viewer.x - x, viewer.z - z) < reach;
      if (!rising && near(10.6, UP, beds[1], 3.4)) {
        rising = true;
        audio.creak();
        audio.whisper();
      }
      if (rising) sat = Math.min(1, sat + dt * 0.7);
      riser.rotation.z = sat * sat * (3 - 2 * sat) * 1.15; // hinged at the hips
      const rocking = near(-7, UP, -28.4, 9) ? 0.2 : 0.07;
      rocker.rotation.x = Math.sin(time * 2.1) * rocking;
      played -= dt;
      if (played <= 0 && near(9.6, 0, -26.5, 6)) {
        audio.piano();
        played = 18 + Math.random() * 12;
      }
      chains.forEach((c, i) => {
        c.rotation.z = Math.sin(time * 0.8 + i * 1.7) * 0.09;
        c.rotation.x = Math.sin(time * 0.6 + i) * 0.06;
      });
    },
  };
}
