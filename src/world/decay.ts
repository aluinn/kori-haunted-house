// Ruin laid over the house: peeling paper, blood, boards, broken furniture, cobwebs,
// dust, mist, failing bulbs, and two small signs of the brand.
import * as THREE from 'three';
import { settings } from '../settings';
import { Builder } from './builder';
import { agedCard, seeded, smear, softDot, type Smear } from './grime';
import { cobwebTexture } from './interior';
import { HOUSE, LEVELS, ROOMS } from './layout';
import type { Materials } from './materials';
import type { Position } from './physics';
import { rod, soft, turned } from './shapes';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
type Add = (material: THREE.Material, g: THREE.BufferGeometry, x?: number, y?: number, z?: number, turn?: number) => void;

export interface Lamp {
  position: THREE.Vector3;
  color: number;
  intensity: number;
  flicker: boolean;
}

export interface Decay {
  group: THREE.Group;
  update(dt: number, time: number, camera: THREE.Camera, viewer: Position, indoors: number): void;
  setDetail(motes: number, mist: number): void;
}

const UP = LEVELS.upper;
const DOWN = LEVELS.basement;

export async function createDecay(
  m: Materials,
  add: Add,
  paper: Record<'ground' | 'upper', THREE.Texture>,
  light: (x: number, y: number, z: number, color: number, intensity: number, flicker?: boolean) => Lamp,
): Promise<Decay> {
  const group = new THREE.Group();
  const random = seeded(97);
  const between = (a: number, c: number) => a + random() * (c - a);
  const base = `${import.meta.env.BASE_URL}assets/`;

  // ---------------------------------------------------------------- blood, stains and cracks
  const marks = new Map<string, THREE.MeshLambertMaterial>();
  const markMaterial = (kind: Smear, seed: number) => {
    const key = kind + seed;
    if (!marks.has(key)) {
      marks.set(key, new THREE.MeshLambertMaterial({
        map: smear(kind, seed), transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
      }));
    }
    return marks.get(key)!;
  };
  /** `facing` is a turn about y for walls, or 'floor' / 'ceiling'. */
  function mark(kind: Smear, seed: number, x: number, y: number, z: number, size: number, facing: number | 'floor' | 'ceiling', spin = 0) {
    const g = new THREE.PlaneGeometry(size, size);
    if (facing === 'floor') g.rotateX(-Math.PI / 2).rotateY(spin);
    else if (facing === 'ceiling') g.rotateX(Math.PI / 2).rotateY(spin);
    else g.rotateY(facing);
    add(markMaterial(kind, seed), g, x, y, z);
  }
  const EAST = -Math.PI / 2; // a mark on an east wall faces west
  const WEST = Math.PI / 2;
  // Wall faces: outer walls at x = ±11.85, z = -0.15 / -17.85; foyer partitions at x = ±3.85 / ±4.15.
  mark('hands', 3, -3.82, 1.45, -4.8, 1.1, WEST);
  mark('hands', 5, 2.2, 1.5, -17.82, 1.2, 0);
  mark('splatter', 7, 3.82, 1.7, -16.7, 1.5, EAST);
  mark('hands', 3, -4.18, UP + 1.5, -5.3, 1.0, EAST);
  mark('splatter', 9, -8.8, UP + 1.8, -0.18, 1.7, Math.PI);
  mark('hands', 5, -11.82, DOWN + 1.5, -6.5, 1.3, WEST);
  mark('splatter', 7, 4, DOWN + 1.7, -17.82, 2.2, 0);
  mark('drag', 11, 0.7, 0.036, -13, 2.6, 'floor', 0.15);
  mark('drag', 11, -4.1, 0.012, -3.2, 2.0, 'floor', 1.5);
  mark('drag', 13, -8, UP + 0.036, -5.8, 2.4, 'floor', -0.9);
  mark('splatter', 9, -7.6, 0.012, -12.2, 1.6, 'floor');
  mark('drag', 13, 0, DOWN + 0.012, -13, 3, 'floor', 0.05);
  for (const room of ROOMS) {
    const y = LEVELS[room.level];
    const spot = () => [between(room.x0 + 1, room.x1 - 1), between(room.z0 + 1, room.z1 - 1)];
    for (let i = 0; i < 6; i++) {
      const [x, z] = spot();
      // Floors above a stairwell are left alone so nothing floats over the hole.
      if (Math.abs(x) < 4.2 && z > -13 && z < -5) continue;
      mark(i % 3 ? 'stain' : 'crack', 17 + (i % 4), x, y + 0.014 + i * 0.001, z, between(0.8, 2.2), 'floor', random() * 6);
    }
    if (room.level !== 'basement') {
      for (let i = 0; i < 2; i++) {
        const [x, z] = spot();
        mark('stain', 21 + i, x, y + 3.37, z, between(1.4, 3), 'ceiling', random() * 6);
      }
    }
  }

  // ---------------------------------------------------------------- paper hanging off the walls
  const flapMaterial = (map: THREE.Texture) => new THREE.MeshLambertMaterial({ map, side: THREE.DoubleSide, color: 0xbdb3a4 });
  const flaps = { ground: flapMaterial(paper.ground), upper: flapMaterial(paper.upper) };
  /** A strip that has come away at the top and curls out and down. */
  function peel(level: 'ground' | 'upper', x: number, z: number, turn: number) {
    const width = between(0.22, 0.55);
    const length = between(0.5, 1.4);
    const g = new THREE.PlaneGeometry(width, length, 3, 10);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    const uv = g.getAttribute('uv') as THREE.BufferAttribute;
    const offset = random();
    for (let i = 0; i < p.count; i++) {
      const down = 0.5 - p.getY(i) / length; // 0 where it is still stuck, 1 at the loose end
      const narrowing = 1 - down * down * between(0.5, 0.8);
      p.setXYZ(i, p.getX(i) * narrowing, -length * down * (1 - 0.18 * down), 0.015 + down * down * length * 0.34);
      uv.setXY(i, offset + uv.getX(i) * (width / 3.6), 0.4 + uv.getY(i) * (length / 3.6));
    }
    g.computeVertexNormals();
    add(flaps[level], g, x, LEVELS[level] + between(2.5, 3.15), z, turn);
  }
  for (const level of ['ground', 'upper'] as const) {
    for (const z of [-1.4, -4.9, -13, -17]) {
      peel(level, -3.84, z, WEST);
      if (z < -5) peel(level, 3.84, z + 0.4, EAST);
    }
    for (const x of [-10.8, -7.8, -4.9, 5.1, 7.4, 10.9]) {
      peel(level, x, -0.16, Math.PI);
      peel(level, x + 0.4, HOUSE.z0 + 0.16, 0);
    }
    for (const z of [-3, -8.2, -12.4, -22.6, -25.8]) {
      peel(level, -11.84, z, WEST);
      if (z < -18) peel(level, 11.84, z, EAST);
    }
  }

  // ---------------------------------------------------------------- windows boarded over from inside
  function boards(x: number, y: number, z: number, turn: number, seed: number) {
    const r = seeded(seed);
    for (let i = 0; i < 4; i++) {
      const plank = soft(1.5 + r() * 0.35, 0.17 + r() * 0.07, 0.04, 0, 0, 0, 0.008);
      plank.rotateZ((r() - 0.5) * 0.42);
      plank.translate((r() - 0.5) * 0.12, 0.15 + i * 0.43 + (r() - 0.5) * 0.12, 0.19);
      add(i % 2 ? m.wood : m.darkwood, plank, x, y, z, turn);
      for (const side of [-1, 1]) add(m.iron, new THREE.SphereGeometry(0.016, 6, 5).translate(side * 0.65, 0.23 + i * 0.43, 0.215), x, y, z, turn);
    }
  }
  boards(-9.6, 1.05, -0.15, Math.PI, 3);
  boards(6.9, 1.05, -0.15, Math.PI, 4);
  boards(0, 1.05, HOUSE.z0 + 0.15, 0, 5);
  boards(-11.85, 1.05, -7, WEST, 6);
  boards(-6.9, UP + 1.05, -0.15, Math.PI, 7);
  boards(11.85, UP + 1.05, -7, EAST, 8);
  boards(5.5, UP + 1.05, HOUSE.z0 + 0.15, 0, 9);
  boards(-9, UP + 1.05, HOUSE.z0 + 0.15, 0, 10);
  boards(-11.85, 1.05, -20.8, WEST, 11);
  boards(11.85, 1.05, -27, EAST, 12);
  boards(-11.85, UP + 1.05, -27, WEST, 13);

  // ---------------------------------------------------------------- broken furniture and rubble
  /** A chair assembled lying however `pose` leaves it. */
  function chair(x: number, y: number, z: number, turn: number, pose: 'toppled' | 'back' | 'missing') {
    const parts: [THREE.Material, THREE.BufferGeometry][] = [[m.wood, soft(0.46, 0.05, 0.44, 0, 0.44, 0, 0.012)]];
    for (const [lx, lz] of [[-0.19, -0.18], [0.19, -0.18], [-0.19, 0.18], [0.19, 0.18]]) {
      if (pose === 'missing' && lx > 0 && lz > 0) continue;
      parts.push([m.darkwood, rod(v(lx, 0, lz), v(lx, 0.45, lz), 0.026, 6)]);
    }
    for (const lx of [-0.19, 0.19]) parts.push([m.darkwood, rod(v(lx, 0.45, -0.19), v(lx, 1.02, -0.23), 0.026, 6)]);
    parts.push([m.wood, soft(0.46, 0.11, 0.04, 0, 0.9, -0.22, 0.012)]);
    parts.push([m.wood, soft(0.07, 0.42, 0.025, 0.02, 0.5, -0.2, 0.006)]);
    for (const [material, g] of parts) {
      if (pose === 'toppled') g.rotateZ(Math.PI / 2).translate(0.5, 0.23, 0);
      else if (pose === 'back') g.rotateX(-Math.PI / 2).translate(0, 0.25, 0.5);
      else g.rotateZ(-0.2).rotateX(0.06);
      add(material, g, x, y, z, turn);
    }
  }
  chair(-2.9, 0, -15.2, 0.9, 'toppled');
  chair(-6.1, 0, -11.2, 2.2, 'back');
  chair(-8.9, 0, -14.6, -0.5, 'missing');
  chair(6.2, 0, -2.2, 1.9, 'toppled');
  chair(-5.4, UP, -7.9, -2.4, 'back');
  chair(6, UP, -14.5, 0.4, 'toppled');
  chair(7.4, UP, -4.8, 1.2, 'missing');
  chair(3, DOWN, -3.2, 2.8, 'back');

  const scrap = new THREE.MeshLambertMaterial({ color: 0x8f8775, side: THREE.DoubleSide });
  /** Splinters, fallen paper and loose books scattered round a spot. */
  function litter(x: number, y: number, z: number, spread: number, books = false) {
    for (let i = 0; i < 9; i++) {
      const length = between(0.12, 0.7);
      const g = soft(length, between(0.012, 0.035), between(0.03, 0.09), 0, 0, 0, 0.004);
      add(i % 2 ? m.darkwood : m.wood, g, x + between(-spread, spread), y + 0.004 + i * 0.002, z + between(-spread, spread), random() * 6);
    }
    for (let i = 0; i < 6; i++) {
      add(scrap, new THREE.PlaneGeometry(0.21, 0.29).rotateX(-Math.PI / 2), x + between(-spread, spread), y + 0.022 + i * 0.001,
        z + between(-spread, spread), random() * 6);
    }
    if (books) {
      for (let i = 0; i < 24; i++) {
        const g = soft(0.19, between(0.035, 0.07), 0.27, 0, 0, 0, 0.006);
        add(m.books[i % 4], g, x + between(-spread, spread) * 0.9, y + between(0, 0.05), z + between(-spread, spread) * 0.9, random() * 6);
      }
    }
  }
  litter(-2.9, 0, -14.8, 0.8);
  litter(-5.2, 0, -7.6, 0.9);
  litter(-9.4, 0, -11, 1.1);
  litter(6.5, 0, -8.6, 1.2, true);
  litter(10, 0, -13.8, 1.1, true);
  litter(-9, UP, -2, 0.9);
  litter(-6.4, UP, -15.4, 1);
  litter(7.8, UP, -12.6, 1.4);
  litter(2.6, UP, -2.4, 0.8);
  // A fallen picture, frame split.
  for (const [x, y, z, turn] of [[3.4, 0, -15.8, 0.5], [-4.7, UP, -2.2, 2.1]]) {
    add(m.black, soft(0.62, 0.02, 0.82, 0, 0, 0, 0.004), x, y + 0.01, z, turn);
    for (const s of [-1, 1]) {
      add(m.brass, soft(0.05, 0.04, 0.9, s * 0.34, 0, 0, 0.008), x, y + 0.02, z, turn);
      add(m.brass, soft(0.7, 0.04, 0.05, 0.03 * s, 0, s * 0.43, 0.008).rotateY(s * 0.05), x, y + 0.02, z, turn);
    }
  }
  // Rubble in the crypt.
  for (let i = 0; i < 90; i++) {
    const wall = random() < 0.5 ? -1 : 1;
    const r = between(0.03, 0.16) * (i % 9 === 0 ? 1.8 : 1);
    add(m.crypt, new THREE.DodecahedronGeometry(r, 0).scale(1, 0.6, 1), wall * between(9.8, 11.6), DOWN + r * 0.4, between(HOUSE.z0 + 0.6, -1), random() * 6);
  }

  // ---------------------------------------------------------------- cobwebs everywhere
  const web = new THREE.MeshBasicMaterial({
    map: cobwebTexture(), color: 0x8d909a, transparent: true, opacity: 0.6, side: THREE.DoubleSide, depthWrite: false,
  });
  for (const room of ROOMS) {
    const ceiling = LEVELS[room.level] + 3.34;
    for (const [x, dx] of [[room.x0 + 0.16, 1], [room.x1 - 0.16, -1]] as const) {
      for (const [z, dz] of [[room.z0 + 0.16, 1], [room.z1 - 0.16, -1]] as const) {
        if (random() < 0.2) continue;
        const size = between(0.6, 1.4);
        for (const alongX of [true, false]) {
          const g = new THREE.PlaneGeometry(size, size).translate(size / 2, -size / 2, 0);
          const mesh = new THREE.Mesh(g, web);
          mesh.position.set(x + (alongX ? 0 : dx * 0.04), ceiling, z + (alongX ? dz * 0.04 : 0));
          mesh.rotation.y = alongX ? (dx > 0 ? 0 : Math.PI) : (dz > 0 ? -Math.PI / 2 : Math.PI / 2);
          group.add(mesh);
        }
      }
    }
  }

  // ---------------------------------------------------------------- two small signs of the brand
  const logo = async (file: string) => {
    const img = new Image();
    img.src = base + file;
    await img.decode();
    return img;
  };
  const [white, black] = await Promise.all([logo('kori_logo_white.png'), logo('kori_logo_black.png')]);
  // A dusty print hung crooked on the living room chimney.
  const print = new THREE.Group();
  print.position.set(-11.2, 2.4, -4.5);
  print.rotation.set(0, Math.PI / 2, 0);
  const card = new THREE.Mesh(new THREE.PlaneGeometry(0.72, 0.48),
    new THREE.MeshLambertMaterial({ map: agedCard(white, '#15110f', 768, 512, 5), emissive: 0x0c0a08 }));
  card.position.z = 0.032;
  print.add(card);
  const frame = new Builder();
  frame.add(m.darkwood, soft(0.86, 0.62, 0.05, 0, -0.31, 0, 0.015));
  for (const s of [-1, 1]) {
    frame.add(m.brass, soft(0.76, 0.022, 0.02, 0, s * 0.255 - 0.011, 0.034, 0.005));
    frame.add(m.brass, soft(0.022, 0.52, 0.02, s * 0.38, -0.26, 0.034, 0.005));
  }
  frame.build(print);
  print.rotation.z = -0.09;
  group.add(print);
  // A torn shipping label on an attic crate.
  const label = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 0.42),
    new THREE.MeshLambertMaterial({ map: agedCard(black, '#b8ab8c', 640, 432, 9, true), transparent: true, alphaTest: 0.5 }));
  label.position.set(10.23, UP + 0.5, -15.1);
  label.rotation.set(0, -Math.PI / 2, 0.11);
  group.add(label);

  // ---------------------------------------------------------------- bare bulbs that keep failing
  const glass = new THREE.SphereGeometry(0.055, 10, 8);
  const bulbs = ([
    [0, 2.35, -14.2], [-8, 2.3, -11.2], [6, 2.35, -14.6], [0, UP + 2.3, -3], [8, UP + 2.35, -13.5],
    [-9.5, UP + 2.35, -11], [-5, DOWN + 2.4, -6], [5, DOWN + 2.4, -12.5],
  ] as const).map(([x, y, z], i) => {
    const pivot = new THREE.Group();
    const roof = y + 0.95;
    pivot.position.set(x, roof, z);
    const material = new THREE.MeshBasicMaterial({ color: 0xffd9a0 });
    const bulb = new THREE.Mesh(glass, material);
    bulb.position.y = y - roof;
    const cord = new Builder();
    cord.add(m.black, rod(v(0, 0, 0), v(0, y - roof + 0.1, 0), 0.007, 5));
    cord.add(m.iron, turned([[0.03, 0], [0.035, 0.07], [0.012, 0.1]], 8).translate(0, y - roof + 0.03, 0));
    cord.build(pivot);
    pivot.add(bulb);
    group.add(pivot);
    return { pivot, material, lamp: light(x, y - 0.12, z, 0xffc888, 9), phase: i * 3.1, off: 0, next: between(0.5, 5) };
  });

  // ---------------------------------------------------------------- dust in the air and mist on the floor
  const MOTES = 700; // the most any graphics level draws
  const BOX = 7;
  const seeds = Array.from({ length: MOTES }, () => [random() * BOX, random() * 3, random() * BOX, random() * 6]);
  const motePositions = new Float32Array(MOTES * 3);
  const moteGeometry = new THREE.BufferGeometry();
  moteGeometry.setAttribute('position', new THREE.BufferAttribute(motePositions, 3));
  const motes = new THREE.Points(moteGeometry, new THREE.PointsMaterial({
    map: softDot('230,220,200'), size: 0.025, transparent: true, depthWrite: false, opacity: 0.5, color: 0xbdb4a4,
  }));
  motes.frustumCulled = false;
  group.add(motes);

  const mistMap = softDot('120,130,150');
  const mist = Array.from({ length: 143 }, (_, i) => {
    // The first 110 are the standard mist; the rest are Ultra's, spread over all three floors.
    const level = i >= 110 ? [DOWN, 0, UP][i % 3] : i < 42 ? DOWN : i < 80 ? 0 : UP;
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: mistMap, transparent: true, depthWrite: false, opacity: level === DOWN ? 0.13 : 0.065,
    }));
    const [x, z] = [between(HOUSE.x0 + 1.5, HOUSE.x1 - 1.5), between(HOUSE.z0 + 1.5, HOUSE.z1 - 1.5)];
    sprite.position.set(x, level + 0.28, z);
    sprite.scale.set(between(2, 3.6), between(0.5, 0.8), 1);
    group.add(sprite);
    return { sprite, x, z, phase: random() * 6, level, opacity: sprite.material.opacity };
  });

  const wrap = (value: number, size: number) => ((value % size) + size) % size;

  return {
    group,
    setDetail(count, share) {
      moteGeometry.setDrawRange(0, count);
      mist.forEach(({ sprite, opacity }, i) => {
        // Thinned evenly across floors; the ones left are thicker so the dark hides as much.
        sprite.visible = share >= 1 ? i < 110 * share : i < 110 && (i * share) % 1 < share;
        sprite.material.opacity = opacity / Math.min(1, share) ** 0.9;
      });
    },
    update(dt, time, camera, viewer, indoors) {
      for (const b of bulbs) {
        b.next -= dt;
        if (b.next <= 0) {
          b.off = 0.05 + Math.random() * 0.5;
          b.next = b.off + 0.3 + Math.random() ** 2 * 7;
        }
        b.off -= dt;
        // With "reduce flashing" on, the bulbs only waver gently.
        const level = settings.reduceFlashing
          ? 0.85 + Math.sin(time * 1.5 + b.phase) * 0.1
          : b.off > 0 ? (Math.random() < 0.25 ? 0.5 : 0.04) : 0.9 + Math.sin(time * 31 + b.phase) * 0.1;
        b.lamp.intensity = 9 * level;
        b.material.color.setRGB(1, 0.72, 0.4).multiplyScalar(0.12 + level);
        b.pivot.rotation.z = Math.sin(time * 1.3 + b.phase) * 0.07;
        b.pivot.rotation.x = Math.sin(time * 0.9 + b.phase * 2) * 0.05;
      }
      motes.visible = indoors > 0.5;
      if (motes.visible) {
        const c = camera.position;
        seeds.forEach(([sx, sy, sz, phase], i) => {
          motePositions[i * 3] = c.x - BOX / 2 + wrap(sx + Math.sin(time * 0.2 + phase) * 0.4 - c.x, BOX);
          motePositions[i * 3 + 1] = viewer.y + wrap(sy - time * 0.04 + Math.sin(time * 0.5 + phase) * 0.15, 3);
          motePositions[i * 3 + 2] = c.z - BOX / 2 + wrap(sz + Math.cos(time * 0.17 + phase) * 0.4 - c.z, BOX);
        });
        moteGeometry.getAttribute('position').needsUpdate = true;
      }
      for (const { sprite, x, z, phase } of mist) {
        sprite.position.x = x + Math.sin(time * 0.11 + phase) * 0.9;
        sprite.position.z = z + Math.cos(time * 0.09 + phase) * 0.9;
      }
    },
  };
}
