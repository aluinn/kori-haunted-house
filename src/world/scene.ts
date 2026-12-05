// Builds the mansion: architecture, interiors, furniture and the things that move.
import * as THREE from 'three';
import { Builder } from './builder';
import { createDecay } from './decay';
import { createForest } from './forest';
import {
  BUTTRESSES, COLUMNS, FLOOR_HEIGHT, GATE, HOUSE, HOUSE_FLOORS, LEVELS, PROPS, STAIRS, WALLS, wallBoxes, YARD,
  type Level, type Prop, type Wall,
} from './layout';
import { createInterior, curtains, rug } from './interior';
import { loadMaterials, type Materials } from './materials';
import type { Box, Position, Ramp } from './physics';
import { arch, extrude, rod, soft, turned } from './shapes';
import { createWeather, type Weather } from './weather';
import { createWing } from './wing';
import type { Graphics } from '../graphics';

export interface LightSource {
  position: THREE.Vector3;
  color: number;
  intensity: number;
  flicker: boolean;
}

export interface World {
  materials: Materials;
  scene: THREE.Scene;
  lights: LightSource[];
  weather: Weather;
  /** Moves everything that moves. `viewer` is whoever the doors should open for. */
  update(dt: number, camera: THREE.Camera, viewer: Position, indoors: number): boolean; // true when a door creaks
  /** Slams an open inner door far from the viewer; false if none is open. */
  slamDoor(viewer: Position): boolean;
  setGraphics(g: Graphics): void;
  /** Pictures the grounds from by the gate, for puddles that reflect the real scene. */
  reflect(renderer: THREE.WebGLRenderer, hide: THREE.Object3D): void;
  /** Closes the doors again for a new run. */
  reset(): void;
}

const EAVES = LEVELS.upper + FLOOR_HEIGHT;
const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export async function createWorld(): Promise<World> {
  const scene = new THREE.Scene();
  const m = await loadMaterials();
  const forest = await createForest(m);
  const weather = createWeather();
  scene.add(forest.group, weather.group);

  const b = new Builder();
  const lights: LightSource[] = [];
  const light = (x: number, y: number, z: number, color: number, intensity: number, flicker = false) => {
    const source = { position: v(x, y, z), color, intensity, flicker };
    lights.push(source);
    return source;
  };
  const flames: { x: number; y: number; z: number; size: number }[] = [];
  const add = (material: THREE.Material, g: THREE.BufferGeometry, x = 0, y = 0, z = 0, turn = 0) =>
    b.add(material, g.rotateY(turn).translate(x, y, z));

  // ====================================================================== walls and floors
  const paper: Record<Level, THREE.Material> = { ground: m.plum, upper: m.teal, basement: m.crypt };
  function cladding(wall: Wall, box: Box): Box {
    const side = wall.exterior!;
    const outer = wall.at + side * 0.15;
    const [a, z] = [Math.min(outer, outer + side * 0.06), Math.max(outer, outer + side * 0.06)];
    return wall.axis === 'x'
      ? { ...box, x0: box.x0 - (box.x0 === wall.from ? 0.21 : 0), x1: box.x1 + (box.x1 === wall.to ? 0.21 : 0), z0: a, z1: z }
      : { ...box, x0: a, x1: z };
  }

  /** Panelling, skirting and cornice along one face of a stretch of wall. */
  function panelling(wall: Wall, from: number, to: number, face: 1 | -1) {
    if (to - from < 0.2) return;
    const y = LEVELS[wall.level];
    const strip = (material: THREE.Material, a: number, c: number, y0: number, y1: number, depth: number) => {
      const near = wall.at + face * 0.15;
      const far = wall.at + face * (0.15 + depth);
      const [lo, hi] = [Math.min(near, far), Math.max(near, far)];
      b.box(material, wall.axis === 'x'
        ? { x0: a, x1: c, y0: y + y0, y1: y + y1, z0: lo, z1: hi }
        : { x0: lo, x1: hi, y0: y + y0, y1: y + y1, z0: a, z1: c });
    };
    strip(m.darkwood, from, to, 0, 1.0, 0.025);
    strip(m.wood, from, to, 0, 0.14, 0.05);
    strip(m.wood, from, to, 0.98, 1.06, 0.06);
    strip(m.wood, from, to, 3.24, 3.39, 0.07);
    strip(m.darkwood, from, to, 3.18, 3.24, 0.045);
    const count = Math.floor((to - from) / 0.75);
    const step = (to - from) / Math.max(count, 1);
    for (let i = 0; i < count; i++) strip(m.wood, from + i * step + 0.1, from + (i + 1) * step - 0.1, 0.24, 0.86, 0.04);
  }

  for (const wall of WALLS) {
    const y = LEVELS[wall.level];
    for (const box of wallBoxes(wall)) {
      const reachesAbove = box.y1 === y + FLOOR_HEIGHT;
      const storey = wall.level === 'basement' ? undefined : y;
      b.box(paper[wall.level], reachesAbove ? { ...box, y1: box.y1 - 0.01 } : box, storey === undefined ? 2 : FLOOR_HEIGHT, storey);
      if (wall.exterior) b.box(m.facade, cladding(wall, box));
      if (wall.level !== 'basement' && box.y0 === y) {
        const [from, to] = wall.axis === 'x' ? [box.x0, box.x1] : [box.z0, box.z1];
        if (wall.exterior) panelling(wall, from, to, -wall.exterior as 1 | -1);
        else {
          panelling(wall, from, to, 1);
          panelling(wall, from, to, -1);
        }
      }
    }
    // Doorway frames
    for (const d of wall.doors) {
      if (wall.exterior === 1 && wall.axis === 'x' && wall.level === 'ground') continue; // the porch does this one
      const turn = wall.axis === 'x' ? 0 : Math.PI / 2;
      const [x, z] = wall.axis === 'x' ? [d.at, wall.at] : [wall.at, d.at];
      const frame = arch(d.width + 0.3, 2.66, 0, 0.22);
      frame.holes.push(new THREE.Path(arch(d.width - 0.06, 2.55, 0, 0.14).getPoints(12)));
      add(m.darkwood, extrude(frame, 0.42), x, y, z, turn);
    }
  }
  for (const [level, slabs] of Object.entries(HOUSE_FLOORS)) {
    for (const s of slabs) b.box(level === 'basement' ? m.stone : m.floor, { ...s, y0: s.y - 0.2, y1: s.y });
  }
  b.box(m.darkwood, { ...HOUSE, y0: EAVES, y1: EAVES + 0.2 });
  // Pale plaster between the dark beams.
  for (const s of HOUSE_FLOORS.upper) b.box(m.ceiling, { ...s, y0: s.y - 0.22, y1: s.y - 0.2 });
  b.box(m.ceiling, { ...HOUSE, y0: EAVES - 0.02, y1: EAVES });
  // Stone ceiling over the crypt, with the stairwell left open.
  for (const s of HOUSE_FLOORS.ground) b.box(m.crypt, { ...s, y0: s.y - 0.22, y1: s.y - 0.2 });
  // Ceiling beams, clear of the stairwell.
  for (let z = HOUSE.z0 + 1.5; z < -1; z += 2.6) {
    for (const [x0, x1] of [[-11.8, -4.2], [4.2, 11.8]]) {
      b.box(m.darkwood, { x0, x1, y0: 3.24, y1: 3.4, z0: z - 0.08, z1: z + 0.08 });
      b.box(m.darkwood, { x0, x1, y0: 7.03, y1: 7.2, z0: z - 0.08, z1: z + 0.08 });
    }
    if (z < -12.4 || z > -5.6) b.box(m.darkwood, { x0: -3.8, x1: 3.8, y0: 3.24, y1: 3.4, z0: z - 0.08, z1: z + 0.08 });
    b.box(m.darkwood, { x0: -3.8, x1: 3.8, y0: 7.03, y1: 7.2, z0: z - 0.08, z1: z + 0.08 });
  }

  // ====================================================================== stairs
  const baluster = () => turned([[0.045, 0], [0.045, 0.12], [0.025, 0.18], [0.04, 0.4], [0.022, 0.62], [0.032, 0.8], [0.032, 0.92]], 8);
  const newel = () => turned([[0.11, 0], [0.11, 0.18], [0.07, 0.22], [0.07, 1.0], [0.1, 1.03], [0.1, 1.09], [0.05, 1.12], [0.085, 1.2], [0.06, 1.29], [0, 1.31]], 10);
  function stairs(s: Ramp) {
    const steps = 16;
    const low = Math.min(s.yAtZ0, s.yAtZ1);
    const high = Math.max(s.yAtZ0, s.yAtZ1);
    const depth = (s.z1 - s.z0) / steps;
    const inner = Math.abs(s.x0) < Math.abs(s.x1) ? s.x0 : s.x1;
    const height = (z: number) => s.yAtZ0 + ((z - s.z0) / (s.z1 - s.z0)) * (s.yAtZ1 - s.yAtZ0);
    for (let i = 0; i < steps; i++) {
      const z = s.z0 + i * depth;
      const top = height(z + depth / 2);
      b.box(m.darkwood, { x0: s.x0, x1: s.x1, y0: low, y1: top - 0.045, z0: z, z1: z + depth }, 1);
      b.box(m.wood, { x0: s.x0, x1: s.x1, y0: top - 0.045, y1: top, z0: z - 0.025, z1: z + depth + 0.025 }, 1);
      add(m.wood, baluster(), inner, top, z + depth / 2);
    }
    add(m.darkwood, rod(v(inner, height(s.z0) + 0.95, s.z0), v(inner, height(s.z1) + 0.95, s.z1), 0.055, 8));
    add(m.darkwood, newel(), inner, height(s.z0), s.z0);
    add(m.darkwood, newel(), inner, height(s.z1), s.z1);
    // Railing round the stairwell on the floor above.
    const closedEnd = s.yAtZ0 > s.yAtZ1 ? s.z1 : s.z0;
    for (let z = s.z0 + 0.2; z < s.z1; z += 0.32) add(m.wood, baluster(), inner, high, z);
    add(m.darkwood, rod(v(inner, high + 0.95, s.z0), v(inner, high + 0.95, s.z1), 0.055, 8));
    for (let x = s.x0 + 0.2; x < s.x1; x += 0.32) add(m.wood, baluster(), x, high, closedEnd);
    add(m.darkwood, rod(v(s.x0, high + 0.95, closedEnd), v(s.x1, high + 0.95, closedEnd), 0.055, 8));
    for (const x of [s.x0, s.x1]) for (const z of [s.z0, s.z1]) add(m.darkwood, newel(), x, high, z);
  }
  STAIRS.forEach(stairs);

  // ====================================================================== exterior
  // Plinth, string course and cornice wrapping the house.
  const { x0, x1, z0, z1 } = HOUSE;
  function band(material: THREE.Material, y: number, h: number, out: number, gap = 0) {
    const o = 0.21 + out;
    if (gap) {
      b.box(material, { x0: x0 - o, x1: -gap, y0: y, y1: y + h, z0: z1 + 0.15, z1: z1 + o });
      b.box(material, { x0: gap, x1: x1 + o, y0: y, y1: y + h, z0: z1 + 0.15, z1: z1 + o });
    } else b.box(material, { x0: x0 - o, x1: x1 + o, y0: y, y1: y + h, z0: z1 + 0.15, z1: z1 + o });
    b.box(material, { x0: x0 - o, x1: x1 + o, y0: y, y1: y + h, z0: z0 - o, z1: z0 - 0.15 });
    b.box(material, { x0: x0 - o, x1: x0 - 0.15, y0: y, y1: y + h, z0: z0 - 0.2, z1: z1 + 0.2 });
    b.box(material, { x0: x1 + 0.15, x1: x1 + o, y0: y, y1: y + h, z0: z0 - 0.2, z1: z1 + 0.2 });
  }
  band(m.trimstone, 0, 0.35, 0.09, 1.75);
  band(m.trimstone, 3.46, 0.16, 0.07, 1.75);
  band(m.trimstone, EAVES - 0.1, 0.16, 0.1);
  band(m.trimstone, EAVES + 0.06, 0.2, 0.2);
  for (const x of [x0 - 0.12, x1 + 0.12]) {
    for (const z of [z0 - 0.12, z1 + 0.12]) {
      for (let i = 0, y = 0.35; y < EAVES - 0.5; y += 0.42, i++) {
        b.block(m.trimstone, x, y, z, i % 2 ? 0.34 : 0.5, 0.36, i % 2 ? 0.5 : 0.34);
      }
    }
  }
  // Stepped buttresses with pinnacles.
  for (const [x, z, size] of BUTTRESSES) {
    b.block(m.facade, x, 0, z, size, 2.9, size);
    b.block(m.trimstone, x, 2.9, z, size + 0.1, 0.14, size + 0.1);
    b.block(m.facade, x, 3.04, z, size * 0.72, 2.6, size * 0.72);
    b.block(m.trimstone, x, 5.64, z, size * 0.85, 0.12, size * 0.85);
    add(m.trimstone, new THREE.ConeGeometry(size * 0.42, 1.1, 4).rotateY(Math.PI / 4), x, 6.31, z);
  }

  // ---------- windows ----------
  const litGlass = new THREE.MeshBasicMaterial({ color: 0xc97a2c });
  const darkGlass = new THREE.MeshStandardMaterial({ color: 0x0b121c, roughness: 0.12, metalness: 0.8 });
  const paneRain = new THREE.ShaderMaterial({
    uniforms: { time: { value: 0 }, flash: { value: 0 } },
    vertexShader: `varying vec3 w; void main() {
      vec4 p = modelMatrix * vec4(position, 1.0); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }`,
    fragmentShader: `uniform float time; uniform float flash; varying vec3 w;
      float hash(float n) { return fract(sin(n) * 43758.5453); }
      void main() {
        float across = (w.x + w.z) * 26.0;
        float column = floor(across);
        float h = hash(column);
        float fall = fract(w.y * (0.8 + h) + time * (0.25 + h * 0.7) + h * 7.0);
        float streak = smoothstep(0.75, 1.0, 1.0 - fall) * step(0.45, h) * (1.0 - abs(fract(across) - 0.5) * 2.0);
        vec3 night = mix(vec3(0.025, 0.04, 0.065), vec3(0.07, 0.1, 0.15), fract(w.y * 0.31));
        gl_FragColor = vec4(night + streak * vec3(0.35, 0.45, 0.6) + flash * vec3(0.55, 0.62, 0.85), 1.0);
      }`,
  });
  function windowAt(x: number, y: number, z: number, turn: number, lit: boolean) {
    // Local space: x along the wall, z out of it.
    const place = (material: THREE.Material, g: THREE.BufferGeometry, out: number) => {
      g.translate(0, 0, out);
      add(material, g, x, y, z, turn);
    };
    const surround = arch(1.46, 1.25, -0.16);
    surround.holes.push(new THREE.Path(arch(1.08, 1.22, 0).getPoints(12)));
    place(m.trimstone, extrude(surround, 0.2, 2, 0.025), 0.1);
    const glass = new THREE.ShapeGeometry(arch(1.1, 1.22, 0), 10);
    place(lit ? litGlass : darkGlass, glass, 0.03);
    place(m.iron, rod(v(0, 0, 0), v(0, 1.88, 0), 0.026), 0.06);
    for (const h of [0.55, 1.22]) place(m.iron, rod(v(-0.54, h, 0), v(0.54, h, 0), 0.02), 0.06);
    for (const s of [-1, 1]) {
      place(m.iron, rod(v(s * 0.54, 1.22, 0), v(0, 1.62, 0), 0.016), 0.06);
      place(m.iron, rod(v(s * 0.27, 0, 0), v(s * 0.27, 1.5, 0), 0.012), 0.06);
    }
    place(m.trimstone, soft(1.6, 0.11, 0.3, 0, -0.2, 0, 0.03), 0.12);
    const hood = arch(1.64, 1.25, 1.2);
    hood.holes.push(new THREE.Path(arch(1.46, 1.25, 1.22).getPoints(12)));
    place(m.trimstone, extrude(hood, 0.1), 0.2);
  }
  function pane(x: number, y: number, z: number, turn: number, draped = true) {
    if (draped) curtains(m, add, x, y, z, turn);
    const g = new THREE.ShapeGeometry(arch(1.1, 1.22, 0), 10);
    add(paneRain, g.translate(0, 0, 0.012), x, y, z, turn);
    const frame = arch(1.26, 1.22, -0.08);
    frame.holes.push(new THREE.Path(arch(1.08, 1.21, 0).getPoints(12)));
    add(m.wood, extrude(frame, 0.08).translate(0, 0, 0.03), x, y, z, turn);
    add(m.darkwood, rod(v(0, 0, 0.03), v(0, 1.88, 0.03), 0.022), x, y, z, turn);
    add(m.darkwood, rod(v(-0.54, 0.75, 0.03), v(0.54, 0.75, 0.03), 0.022), x, y, z, turn);
  }
  let n = 0;
  for (const y of [1.05, 4.5]) {
    for (const x of [-9.6, -6.9, 6.9, 9.6]) {
      windowAt(x, y, 0.21, 0, n++ % 3 !== 1);
      pane(x, y, -0.15, Math.PI);
    }
    for (const x of [-9, -5.5, 0, 5.5, 9]) {
      windowAt(x, y, HOUSE.z0 - 0.21, Math.PI, n++ % 4 === 0);
      pane(x, y, HOUSE.z0 + 0.15, 0);
    }
    for (const z of [-2.2, -7, -11, -15.6, -20.8, -27]) {
      windowAt(-12.21, y, z, -Math.PI / 2, n++ % 3 === 0);
      windowAt(12.21, y, z, Math.PI / 2, n++ % 3 === 0);
      if (!(y < 3 && z < -10 && z > -18)) pane(-11.85, y, z, Math.PI / 2, !(y < 3 && (z < -9 || z === -4.5)));
      if (y > 3 || z < -18) pane(11.85, y, z, -Math.PI / 2);
    }
  }

  // ---------- porch and front doors ----------
  const porch = arch(3.35, 2.62, 0, 0.3);
  porch.holes.push(new THREE.Path(arch(2.6, 2.62, 0, 0.12).getPoints(14)));
  add(m.trimstone, extrude(porch, 0.4, 2, 0.04), 0, 0, 0.27);
  for (const [x, z] of COLUMNS) {
    add(m.trimstone, turned([[0.24, 0], [0.24, 0.12], [0.18, 0.2], [0.14, 0.3], [0.125, 2.4], [0.17, 2.5], [0.14, 2.56], [0.23, 2.72], [0.23, 2.86]], 14), x, 0, z);
    add(m.trimstone, new THREE.ConeGeometry(0.2, 0.5, 4).rotateY(Math.PI / 4), x, 3.11, z);
    // Lantern beside the door.
    add(m.iron, rod(v(0, 0, 0), v(0, 0, 0.3), 0.018), Math.sign(x) * 1.55, 2.1, 0.45);
    add(m.iron, new THREE.ConeGeometry(0.14, 0.14, 6), Math.sign(x) * 1.55, 2.14, 0.78);
    flames.push({ x: Math.sign(x) * 1.55, y: 1.9, z: 0.78, size: 1.2 });
    light(Math.sign(x) * 1.55, 2.0, 1.1, 0xffa24a, 9, true);
  }
  add(m.trimstone, soft(4.4, 0.08, 1.1, 0, -0.065, 0.75, 0.02));

  const doors = new THREE.Group();
  const leaves = [-1, 1].map((side) => {
    const hinge = new THREE.Group();
    hinge.position.set(side * 1.29, 0, 0.1);
    const parts = new Builder();
    parts.add(m.darkwood, soft(1.28, 2.66, 0.09, -side * 0.645, 0, 0, 0.02));
    for (const [y, h] of [[0.18, 0.65], [0.98, 0.65], [1.8, 0.66]]) {
      parts.add(m.wood, soft(0.86, h, 0.14, -side * 0.645, y, 0, 0.03));
    }
    for (const y of [0.1, 0.9, 1.7, 2.52]) {
      parts.add(m.iron, soft(1.2, 0.055, 0.12, -side * 0.64, y, 0, 0.01));
    }
    parts.add(m.brass, new THREE.TorusGeometry(0.075, 0.014, 8, 20).translate(-side * 1.12, 1.18, 0.1));
    parts.add(m.brass, new THREE.SphereGeometry(0.045, 10, 8).translate(-side * 1.12, 1.27, 0.09));
    parts.build(hinge);
    doors.add(hinge);
    return { hinge, side };
  });
  scene.add(doors);
  let doorOpen = 0;
  let doorsMoving = false;

  // ---------- roof ----------
  function prism(width: number, rise: number, depth: number, x: number, y: number, z: number, turn = 0) {
    const shape = new THREE.Shape([new THREE.Vector2(-width / 2, 0), new THREE.Vector2(width / 2, 0), new THREE.Vector2(0, rise)]);
    add(m.roof, extrude(shape, depth, 2.5), x, y, z, turn);
  }
  const ridge = (HOUSE.z0 + HOUSE.z1) / 2;
  prism(HOUSE.z1 - HOUSE.z0 + 1.2, 4.8, 24.7, 0, EAVES + 0.26, ridge, Math.PI / 2);
  for (let x = -12; x <= 12; x += 0.5) add(m.iron, new THREE.ConeGeometry(0.06, 0.5, 4), x, EAVES + 5.28, ridge);
  add(m.iron, rod(v(-12.35, EAVES + 5.08, ridge), v(12.35, EAVES + 5.08, ridge), 0.07));
  // Gables over the front.
  function gable(x: number, width: number, rise: number) {
    prism(width, rise, 2.6, x, EAVES + 0.26, -0.9);
    const face = new THREE.Shape([new THREE.Vector2(-width / 2 + 0.2, 0), new THREE.Vector2(width / 2 - 0.2, 0), new THREE.Vector2(0, rise - 0.15)]);
    add(m.facade, extrude(face, 0.12), x, EAVES + 0.26, 0.42);
    for (const s of [-1, 1]) add(m.trimstone, rod(v(s * width / 2, 0, 0), v(0, rise, 0), 0.1, 8), x, EAVES + 0.26, 0.5);
    add(m.trimstone, turned([[0.12, 0], [0.07, 0.3], [0.14, 0.42], [0, 0.85]], 8), x, EAVES + 0.2 + rise, 0.5);
    add(m.trimstone, new THREE.TorusGeometry(Math.min(0.62, width / 11), 0.09, 8, 28), x, EAVES + 0.26 + rise * 0.42, 0.52);
    add(darkGlass, new THREE.CircleGeometry(Math.min(0.62, width / 11), 28), x, EAVES + 0.26 + rise * 0.42, 0.5);
  }
  gable(0, 9.4, 3.9);
  gable(-8.4, 4.6, 2.6);
  gable(8.4, 4.6, 2.6);
  for (const [x, z] of [[-7.5, -11.5], [-2.5, -13], [7.5, -11.5]]) {
    b.block(m.facade, x, EAVES + 1, z, 1, 4.9, 0.8);
    b.block(m.trimstone, x, EAVES + 5.9, z, 1.2, 0.18, 1);
    for (const s of [-0.25, 0.25]) add(m.darkwood, new THREE.CylinderGeometry(0.13, 0.16, 0.5, 10), x + s, EAVES + 6.33, z);
  }
  // Turrets
  for (const p of PROPS.filter((prop) => prop.kind === 'tower')) {
    add(m.facade, new THREE.CylinderGeometry(1.4, 1.5, 10.2, 8, 1).rotateY(Math.PI / 8), p.x, 5.1, p.z);
    for (const [y, r] of [[0.2, 1.62], [3.54, 1.55], [7.3, 1.58], [10.2, 1.7]]) {
      add(m.trimstone, new THREE.CylinderGeometry(r, r, 0.24, 8).rotateY(Math.PI / 8), p.x, y, p.z);
    }
    add(m.roof, new THREE.ConeGeometry(1.75, 5.4, 8, 3, true).rotateY(Math.PI / 8), p.x, 13, p.z);
    add(m.iron, turned([[0.1, 0], [0.04, 0.5], [0.13, 0.62], [0.02, 0.75], [0, 1.6]], 8), p.x, 15.5, p.z);
    for (const y of [1.2, 4.6, 8.1]) windowAt(p.x, y, p.z + 1.3, 0, y > 4);
  }

  // A stone rose window above the door.
  {
    const y = 5.15;
    add(m.trimstone, new THREE.TorusGeometry(1.35, 0.15, 10, 48), 0, y, 0.3);
    add(m.trimstone, new THREE.TorusGeometry(1.58, 0.055, 8, 48), 0, y, 0.27);
    add(litGlass, new THREE.CircleGeometry(1.3, 48), 0, y, 0.235);
    add(m.iron, new THREE.TorusGeometry(0.42, 0.04, 8, 28), 0, y, 0.27);
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const at = (r: number, turn: number) => v(Math.cos(turn) * r, y + Math.sin(turn) * r, 0.27);
      add(m.iron, rod(at(0.42, a), at(1.28, a), 0.028));
      add(m.iron, new THREE.TorusGeometry(0.24, 0.022, 6, 16), at(0.97, a + Math.PI / 10).x, at(0.97, a + Math.PI / 10).y, 0.27);
    }
    light(0, 4.6, 2.2, 0xffa860, 7);
  }

  // ====================================================================== grounds
  // Iron fence with spear points.
  const barGeometry = new THREE.CylinderGeometry(0.022, 0.026, 1, 5);
  const tipGeometry = new THREE.ConeGeometry(0.06, 0.22, 4);
  function bar(x: number, z: number, h = 2.2) {
    add(m.iron, barGeometry.clone().scale(1, h, 1), x, h / 2, z);
    add(m.iron, tipGeometry.clone(), x, h + 0.1, z);
  }
  const rail = (ax: number, az: number, cx: number, cz: number, h: number) => add(m.iron, rod(v(ax, h, az), v(cx, h, cz), 0.032));
  for (const side of [-1, 1]) {
    for (let x = GATE.halfWidth + 0.7; x <= YARD.x1; x += 0.36) bar(side * x, GATE.z, 2.1 + (Math.round(x * 3) % 2) * 0.18);
    for (const h of [0.35, 1.8]) rail(side * 2.3, GATE.z, side * YARD.x1, GATE.z, h);
    // Gate pillars with lanterns.
    b.block(m.facade, side * 2.35, 0, GATE.z, 0.65, 3, 0.65);
    b.block(m.trimstone, side * 2.35, 0, GATE.z, 0.82, 0.3, 0.82);
    b.block(m.trimstone, side * 2.35, 3, GATE.z, 0.85, 0.16, 0.85);
    add(m.trimstone, new THREE.ConeGeometry(0.45, 0.3, 4).rotateY(Math.PI / 4), side * 2.35, 3.31, GATE.z);
    add(m.iron, new THREE.ConeGeometry(0.17, 0.18, 6), side * 2.35, 3.87, GATE.z);
    for (let i = 0; i < 4; i++) {
      add(m.iron, rod(v(0, 3.4, 0), v(0, 3.8, 0), 0.012), side * 2.35 + Math.cos(i * 1.571 + 0.785) * 0.12, 0, GATE.z + Math.sin(i * 1.571 + 0.785) * 0.12);
    }
    flames.push({ x: side * 2.35, y: 3.55, z: GATE.z, size: 1.7 });
    light(side * 2.35, 3.6, GATE.z + 0.4, 0xffa24a, 14, true);
    // Gate leaves standing open.
    for (let d = 0.2; d < 2; d += 0.24) bar(side * 2.02, GATE.z - d - 0.2, 2.1 + Math.sin((d / 2) * 1.4) * 0.6);
    for (const h of [0.3, 1.7]) rail(side * 2.02, GATE.z - 0.3, side * 2.02, GATE.z - 2.2, h);
  }
  add(m.iron, new THREE.TorusGeometry(2.35, 0.04, 6, 40, Math.PI).scale(1, 0.5, 1), 0, 3.2, GATE.z);
  for (let z = YARD.z0; z <= YARD.z1; z += 0.55) {
    bar(YARD.x0, z, 1.8);
    bar(YARD.x1, z, 1.8);
  }
  for (let x = YARD.x0; x <= YARD.x1; x += 0.55) {
    bar(x, YARD.z0, 1.8);
    if (Math.abs(x) > 2) bar(x, YARD.z1, 1.8);
  }
  for (const h of [0.35, 1.55]) {
    rail(YARD.x0, YARD.z0, YARD.x0, YARD.z1, h);
    rail(YARD.x1, YARD.z0, YARD.x1, YARD.z1, h);
    rail(YARD.x0, YARD.z0, YARD.x1, YARD.z0, h);
    rail(YARD.x0, YARD.z1, -2, YARD.z1, h);
    rail(2, YARD.z1, YARD.x1, YARD.z1, h);
  }

  // Headstones: rounded, pointed and crosses, all leaning a little.
  const mound = new THREE.SphereGeometry(1, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2);
  function headstone(p: Prop, kind: number) {
    let shape: THREE.Shape;
    if (kind === 0) shape = arch(p.w, 0.7, 0, 0.55);
    else if (kind === 1) {
      shape = new THREE.Shape();
      shape.moveTo(-p.w / 2, 0);
      shape.lineTo(p.w / 2, 0);
      shape.lineTo(p.w / 2, 0.82);
      shape.absarc(0, 0.82, p.w / 2, 0, Math.PI, false);
      shape.closePath();
    } else {
      const points: [number, number][] = [[-0.11, 0], [0.11, 0], [0.11, 0.72], [0.38, 0.72], [0.38, 0.94], [0.11, 0.94], [0.11, 1.28],
        [-0.11, 1.28], [-0.11, 0.94], [-0.38, 0.94], [-0.38, 0.72], [-0.11, 0.72]];
      shape = new THREE.Shape(points.map(([a, c]) => new THREE.Vector2(a, c)));
    }
    const g = extrude(shape, 0.17, 1.2, 0.025);
    g.rotateZ(Math.sin(p.x * 7 + p.z) * 0.09).rotateX(Math.sin(p.x + p.z * 3) * 0.07);
    add(m.stone, g, p.x, -0.04, p.z, Math.sin(p.x * 3 + p.z * 5) * 0.15);
    add(m.path, mound.clone().scale(0.45, 0.14, 0.85), p.x, 0, p.z + 1);
    add(m.trimstone, soft(p.w + 0.12, 0.1, 0.34, 0, 0, 0, 0.02), p.x, 0, p.z);
  }

  // ====================================================================== furniture
  const leg = (h: number) => turned([[0.03, 0], [0.05, h * 0.1], [0.032, h * 0.22], [0.062, h * 0.62], [0.035, h * 0.74], [0.055, h * 0.84], [0.055, h]], 8);
  function candle(x: number, y: number, z: number, lit = true) {
    add(m.brass, turned([[0.08, 0], [0.08, 0.015], [0.022, 0.04], [0.018, 0.11], [0.045, 0.13]], 10), x, y, z);
    add(m.wax, new THREE.CylinderGeometry(0.022, 0.026, 0.16, 8), x, y + 0.21, z);
    flames.push({ x, y: y + 0.33, z, size: 0.55 });
    if (lit) light(x, y + 0.6, z, 0xffa24a, 7, true);
  }
  function candelabrum(x: number, level: number, z: number) {
    add(m.iron, turned([[0.19, 0], [0.06, 0.07], [0.025, 0.18], [0.022, 0.9], [0.05, 0.96], [0.022, 1.02], [0.022, 1.28]], 8), x, level, z);
    for (const s of [-1, 1]) add(m.iron, new THREE.TorusGeometry(0.17, 0.014, 6, 12, Math.PI / 2).rotateZ(s < 0 ? Math.PI : -Math.PI / 2), x + s * 0.17, level + 1.28, z);
    candle(x - 0.17, level + 1.12, z, false);
    candle(x + 0.17, level + 1.12, z, false);
    candle(x, level + 1.28, z);
  }
  function knobbed(x: number, y: number, z: number, w: number, h: number, d: number, alongZ: boolean, face: number) {
    // A raised drawer or cupboard front with a brass knob, on the side of a cabinet.
    if (alongZ) {
      add(m.wood, soft(0.03, h, d, x + face * (w / 2 + 0.005), y, z, 0.012));
      add(m.brass, new THREE.SphereGeometry(0.025, 8, 6), x + face * (w / 2 + 0.04), y + h * 0.62, z);
    } else {
      add(m.wood, soft(w, h, 0.03, x, y, z + face * (d / 2 + 0.005), 0.012));
      add(m.brass, new THREE.SphereGeometry(0.025, 8, 6), x, y + h * 0.62, z + face * (d / 2 + 0.04));
    }
  }

  let graves = 0;
  function furniture(p: Prop) {
    const y = LEVELS[p.level];
    const { x, z, w, d, h } = p;
    const alongZ = d > w;
    // Which side of a piece faces into the room.
    const face = alongZ ? (x > 0 ? -1 : 1) * (Math.abs(x) > 4 ? 1 : -1) : z < -9 ? 1 : -1;
    switch (p.kind) {
      case 'sofa':
        add(m.cloth, soft(w, 0.24, d, x, y + 0.14, z, 0.07));
        for (const s of [-1, 0, 1]) add(m.cloth, soft(w - 0.28, 0.17, d / 3.5, x - 0.1, y + 0.36, z + (s * d) / 3.65, 0.08));
        add(m.cloth, soft(0.3, h - 0.28, d - 0.1, x + w / 2 - 0.17, y + 0.3, z, 0.14));
        for (const s of [-1, 1]) {
          add(m.cloth, soft(w, 0.38, 0.24, x, y + 0.2, z + (s * (d - 0.24)) / 2, 0.11));
          for (const t of [-1, 1]) add(m.darkwood, leg(0.15), x + t * (w / 2 - 0.1), y, z + s * (d / 2 - 0.12));
        }
        break;
      case 'table':
        add(m.wood, soft(w, 0.065, d, x, y + h - 0.065, z, 0.025));
        add(m.darkwood, soft(w - 0.18, 0.09, d - 0.18, x, y + h - 0.155, z, 0.015));
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(m.darkwood, leg(h - 0.07), x + sx * (w / 2 - 0.1), y, z + sz * (d / 2 - 0.1));
        candle(x, y + h, z);
        break;
      case 'fireplace': {
        const surround = new THREE.Shape([new THREE.Vector2(-d / 2, 0), new THREE.Vector2(d / 2, 0), new THREE.Vector2(d / 2, h), new THREE.Vector2(-d / 2, h)]);
        surround.holes.push(new THREE.Path(arch(d * 0.56, 0.65, 0.02, 0.45).getPoints(14)));
        add(m.trimstone, extrude(surround, w * 0.6, 1.4, 0.03), x + w * 0.2, y, z, Math.PI / 2);
        b.block(m.black, x - w * 0.22, y, z, 0.14, 1.15, d * 0.62);
        add(m.trimstone, soft(w + 0.24, 0.13, d + 0.3, x + 0.04, y + h, z, 0.04));
        add(m.trimstone, soft(w + 0.25, 0.07, d + 0.2, x + 0.1, y, z, 0.02));
        b.block(m.stone, x - 0.14, y + h + 0.1, z, 0.42, FLOOR_HEIGHT - h - 0.35, d * 0.62);
        for (const s of [-1, 1]) {
          add(m.trimstone, turned([[0.08, 0], [0.05, 0.1], [0.045, h - 0.16], [0.085, h - 0.06], [0.085, h]], 10), x + w / 2 + 0.02, y, z + s * (d / 2 - 0.14));
          candle(x + 0.05, y + h + 0.13, z + s * (d / 2 - 0.2), false);
        }
        add(m.darkwood, rod(v(0, 0, -0.35), v(0.1, 0.1, 0.35), 0.06), x + 0.06, y + 0.12, z);
        add(m.darkwood, rod(v(0.1, 0, 0.35), v(0, 0.12, -0.3), 0.055), x + 0.06, y + 0.12, z);
        for (const s of [-0.22, 0, 0.2]) flames.push({ x: x + 0.12, y: y + 0.3, z: z + s, size: 3.2 - Math.abs(s) * 4 });
        light(x + 0.9, y + 0.6, z, 0xff6a2a, 14, true);
        break;
      }
      case 'counter': {
        add(m.darkwood, soft(w, h - 0.07, d, x, y, z, 0.02));
        add(m.trimstone, soft(w + 0.08, 0.07, d + 0.08, x, y + h - 0.07, z, 0.02));
        const length = alongZ ? d : w;
        const count = Math.round(length / 0.8);
        for (let i = 0; i < count; i++) {
          const o = ((i + 0.5) / count - 0.5) * length;
          knobbed(alongZ ? x : x + o, y + 0.1, alongZ ? z + o : z, alongZ ? w : length / count - 0.1, 0.7, alongZ ? length / count - 0.1 : d, alongZ, face);
        }
        break;
      }
      case 'shelf': {
        const length = alongZ ? d : w;
        const depth = alongZ ? w : d;
        const part = (material: THREE.Material, along: number, across: number, y0: number, len: number, high: number, deep: number) =>
          b.box(material, alongZ
            ? { x0: x + across - deep / 2, x1: x + across + deep / 2, y0: y + y0, y1: y + y0 + high, z0: z + along - len / 2, z1: z + along + len / 2 }
            : { x0: x + along - len / 2, x1: x + along + len / 2, y0: y + y0, y1: y + y0 + high, z0: z + across - deep / 2, z1: z + across + deep / 2 });
        part(m.darkwood, 0, 0, 0, 0.06, h, depth); // centre divider: books on both sides
        for (let o = -length / 2; o <= length / 2 + 0.01; o += length / Math.ceil(length / 1.4)) part(m.wood, o, 0, 0, 0.07, h, depth + 0.02);
        part(m.wood, 0, 0, h - 0.08, length + 0.14, 0.12, depth + 0.1);
        part(m.wood, 0, 0, 0, length + 0.08, 0.14, depth + 0.06);
        part(m.darkwood, 0, 0, 0.14, 0.03, h - 0.2, 0.06);
        for (let row = 0.14, r = 0; row < h - 0.5; row += 0.52, r++) {
          part(m.darkwood, 0, 0, row + 0.46, length, 0.035, depth);
          let o = -length / 2 + 0.08;
          let k = r * 7;
          while (o < length / 2 - 0.1) {
            const thick = 0.05 + ((k * 13) % 5) * 0.012;
            const tall = 0.27 + ((k * 7) % 6) * 0.027;
            for (const s of [-1, 1]) part(m.books[(k + (s > 0 ? 2 : 0)) % 4], o + thick / 2, s * depth * 0.27, row + 0.035, thick - 0.006, tall, depth * 0.38);
            o += thick + (k % 17 === 0 ? 0.12 : 0);
            k++;
          }
        }
        break;
      }
      case 'bed': {
        add(m.darkwood, soft(w, 0.24, d, x, y + 0.16, z, 0.04));
        add(m.linen, soft(w - 0.18, 0.24, d - 0.14, x + 0.03, y + 0.36, z, 0.1));
        add(m.cloth, soft(w * 0.66, 0.16, d - 0.02, x + w * 0.15, y + 0.5, z, 0.075));
        for (const s of [-1, 1]) add(m.linen, soft(0.42, 0.16, d / 2 - 0.22, x - w / 2 + 0.45, y + 0.58, z + (s * d) / 4.4, 0.08));
        add(m.darkwood, extrude(arch(d, 1.0, 0.15, 0.4), 0.11, 1.4, 0.025), x - w / 2 + 0.04, y, z, Math.PI / 2);
        for (const sz of [-1, 1]) for (const sx of [-1, 1]) {
          const top = sx < 0 ? 2.1 : 0.95;
          add(m.wood, turned([[0.07, 0], [0.09, 0.15], [0.055, 0.35], [0.075, 0.6], [0.045, top - 0.2], [0.07, top - 0.1], [0, top]], 10), x + sx * (w / 2 - 0.05), y, z + sz * (d / 2 - 0.05));
        }
        break;
      }
      case 'dresser':
        add(m.darkwood, soft(w, h - 0.12, d, x, y + 0.08, z, 0.02));
        add(m.wood, soft(w + 0.08, 0.05, d + 0.08, x, y + h - 0.05, z, 0.015));
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(m.darkwood, leg(0.1), x + sx * (w / 2 - 0.08), y, z + sz * (d / 2 - 0.08));
        for (let i = 0; i < 3; i++) for (const s of [-1, 1]) {
          const dy = y + 0.14 + i * ((h - 0.26) / 3);
          if (alongZ) knobbed(x, dy, z + (s * d) / 4, w, (h - 0.26) / 3 - 0.05, d / 2 - 0.08, true, face);
          else knobbed(x + (s * w) / 4, dy, z, w / 2 - 0.08, (h - 0.26) / 3 - 0.05, d, false, face);
        }
        candle(x - (alongZ ? 0 : w / 3), y + h, z - (alongZ ? d / 3 : 0));
        break;
      case 'rail': {
        const length = alongZ ? d : w;
        const end = (o: number, high: number) => v(x + (alongZ ? 0 : o), y + high, z + (alongZ ? o : 0));
        for (const s of [-1, 0, 1]) {
          const o = (s * length) / 2;
          add(m.iron, rod(end(o, 0.05), end(o, h), 0.028, 8));
          add(m.brass, new THREE.SphereGeometry(0.05, 10, 8).translate(...end(o, h + 0.03).toArray()));
          add(m.iron, new THREE.CylinderGeometry(0.14, 0.16, 0.05, 12).translate(...end(o, 0.025).toArray()));
        }
        add(m.brass, rod(end(-length / 2, h), end(length / 2, h), 0.022, 8));
        for (let o = -length / 2 + 0.3; o < length / 2 - 0.2; o += 0.34) {
          add(m.iron, new THREE.TorusGeometry(0.035, 0.006, 5, 10, Math.PI * 1.5).rotateY(alongZ ? Math.PI / 2 : 0), end(o, h).x, end(o, h).y, end(o, h).z);
          const left = end(o, h - 0.14);
          const out = alongZ ? v(0.2, 0, 0) : v(0, 0, 0.2);
          for (const s of [-1, 1]) add(m.wood, rod(end(o, h - 0.035), left.clone().addScaledVector(out, s), 0.01, 5));
        }
        break;
      }
      case 'crate':
        add(m.wood, soft(w - 0.06, h - 0.06, d - 0.06, x, y + 0.03, z, 0.01));
        for (const sx of [-1, 1]) for (const sz of [-1, 1]) add(m.darkwood, soft(0.1, h, 0.1, x + sx * (w / 2 - 0.05), y, z + sz * (d / 2 - 0.05), 0.012));
        for (const yy of [0, h - 0.09]) {
          for (const s of [-1, 1]) {
            add(m.darkwood, soft(w, 0.09, 0.09, x, y + yy, z + s * (d / 2 - 0.045), 0.012));
            add(m.darkwood, soft(0.09, 0.09, d, x + s * (w / 2 - 0.045), y + yy, z, 0.012));
          }
        }
        for (const s of [-1, 1]) add(m.darkwood, rod(v(x - w / 2 + 0.1, y + 0.1, z + s * (d / 2 - 0.02)), v(x + w / 2 - 0.1, y + h - 0.1, z + s * (d / 2 - 0.02)), 0.03, 4));
        break;
      case 'coffin': {
        const outline = (grow: number) => new THREE.Shape(
          ([[-0.28, -0.5], [0.28, -0.5], [0.5, 0.18], [0.3, 0.5], [-0.3, 0.5], [-0.5, 0.18]] as const)
            .map(([a, c]) => new THREE.Vector2(a * (w + grow), c * (d + grow))));
        const flat = (shape: THREE.Shape, high: number, bevel = 0.025) => extrude(shape, high, 1.4, bevel).rotateX(-Math.PI / 2);
        add(m.trimstone, flat(outline(0.2), 0.2), x, y + 0.1, z);
        add(m.darkwood, flat(outline(0), h - 0.38), x, y + 0.2 + (h - 0.38) / 2, z);
        add(m.wood, flat(outline(0.05), 0.09), x, y + h - 0.135, z);
        add(m.darkwood, flat(outline(-0.2), 0.08), x, y + h - 0.055, z);
        add(m.brass, soft(0.07, 0.03, d * 0.45, x, y + h - 0.02, z, 0.01));
        add(m.brass, soft(w * 0.38, 0.03, 0.07, x, y + h - 0.02, z - d * 0.11, 0.01));
        for (const s of [-1, 1]) for (const o of [-0.25, 0.12]) add(m.brass, new THREE.TorusGeometry(0.07, 0.012, 6, 12).rotateY(Math.PI / 2), x + s * (w * 0.4), y + h * 0.5, z + o * d);
        break;
      }
      case 'pillar':
        add(m.trimstone, new THREE.CylinderGeometry(0.32, 0.34, h - 0.7, 8), x, y + h / 2 - 0.05, z);
        for (const [yy, size] of [[0.09, 0.82], [0.27, 0.72], [h - 0.4, 0.74], [h - 0.22, 0.86]]) add(m.trimstone, soft(size, 0.18, size, x, y + yy - 0.09, z, 0.04));
        break;
      case 'grave':
        headstone(p, graves++ % 3);
        break;
    }
  }
  PROPS.forEach(furniture);

  // Stone arches between the crypt pillars.
  for (const x of [-4, 6]) {
    for (const z of [-11.25, -6.75]) {
      const span = new THREE.Shape([new THREE.Vector2(-2.25, 2.1), new THREE.Vector2(-1.95, 2.1)]);
      span.quadraticCurveTo(-1.6, 3.0, 0, 3.15);
      span.quadraticCurveTo(1.6, 3.0, 1.95, 2.1);
      span.lineTo(2.25, 2.1);
      span.lineTo(2.25, 3.4);
      span.lineTo(-2.25, 3.4);
      add(m.crypt, extrude(span, 0.5), x, LEVELS.basement, z, Math.PI / 2);
    }
  }

  for (const [x, level, z] of [[-3.3, 0, -0.9], [3.3, 0, -0.9], [-1.7, 0, -17.2], [-11.2, 0, -16.8], [4.8, 0, -17], [-3.3, 3.6, -0.9],
    [3.3, 3.6, -17.2], [4.8, 3.6, -12], [-11, -3.6, -1.2], [11, -3.6, -16.8], [-2, -3.6, -16.6], [1, -3.6, -2],
    // the back wing
    [-11.2, 0, -29.2], [-4.8, 0, -18.8], [-1.7, 0, -29], [1.7, 0, -29], [11.2, 0, -18.8], [-4.8, 3.6, -29.2], [3.3, 3.6, -18.8],
    [4.8, 3.6, -29.2], [-11, -3.6, -29], [11, -3.6, -29], [2, -3.6, -28.8]]) {
    candelabrum(x, level, z);
  }
  // A little cold spill so no room is a black hole.
  for (const [x, y, z, color] of [[-8, 2.4, -4.5, 0x7a8cc0], [-8, 2.4, -13.5, 0x5f7cb0], [8, 2.4, -9, 0x6a5a9a], [-8, 6, -4.5, 0x8a5a80],
    [-8, 6, -13.5, 0x7080b0], [8, 6, -9, 0x5a70a0], [-8, -1.2, -9, 0x3f9a72], [8, -1.2, -9, 0x6a48b0], [-8, 2.4, -24, 0x5a6a90], [0, 2.8, -27, 0x8a2830], [8, 2.4, -24, 0x6a70a0],
    [-8, 6, -24, 0x6a80a0], [0, 6, -24, 0x70608a], [8, 6, -24, 0x70a090], [-6, -1.2, -25, 0x3f9a72], [6, -1.2, -25, 0x6a48b0]]) {
    light(x, y, z, color, 2.5);
  }

  const interior = createInterior(m, light);
  const decay = await createDecay(m, add, { ground: (m.plum as THREE.MeshLambertMaterial).map!, upper: (m.teal as THREE.MeshLambertMaterial).map! }, light);
  const wing = createWing(m, add, light, candle);
  scene.add(interior.group, decay.group, wing.group);

  rug(m, add, 0, 0, -3.4, 3.1, 2.4); // foyer
  rug(m, add, -8.9, 0, -4.5, 3.2, 3.8); // living room
  rug(m, add, 8, 0, -3, 3, 2.4); // library
  rug(m, add, -8.4, LEVELS.upper, -4.5, 3, 3.4); // bedroom
  rug(m, add, 0, LEVELS.upper, -14.5, 3, 4.6); // landing

  b.build(scene);
  // Solid things throw and catch the torch's shadows.
  scene.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const material = mesh.material as THREE.Material | undefined;
    if (!mesh.isMesh || !material || material.transparent || material instanceof THREE.MeshBasicMaterial || material instanceof THREE.ShaderMaterial) return;
    if (forest.group.getObjectById(mesh.id)) return;
    mesh.castShadow = mesh.receiveShadow = true;
  });

  // ====================================================================== moving parts
  const flameMesh = new THREE.InstancedMesh(
    turned([[0, -0.045], [0.026, -0.02], [0.022, 0.015], [0.008, 0.055], [0, 0.085]], 8),
    new THREE.MeshBasicMaterial({ color: 0xffbd52, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }),
    flames.length,
  );
  flameMesh.frustumCulled = false;
  scene.add(flameMesh);
  const dummy = new THREE.Object3D();
  let time = 0;

  const water = forest.water;
  let wantsScene = false; // puddles should reflect the scene, and it has not been pictured yet
  let mirror: THREE.WebGLCubeRenderTarget | null = null;
  function reflecting(map: THREE.Texture | null) {
    if (water.envMap === map) return;
    water.envMap = map;
    water.roughness = map ? 0.03 : 0.5;
    water.needsUpdate = true;
  }

  return {
    materials: m,
    setGraphics(g) {
      forest.setDetail(g.foliage, g.treeDistance);
      weather.setDetail(g.rain, g.splashes, g.mist);
      decay.setDetail(g.motes, g.mist);
      if (g.reflections === 'off') reflecting(null);
      else if (g.reflections === 'sky') reflecting(forest.sky);
      else reflecting(mirror?.texture ?? forest.sky);
      wantsScene = g.reflections === 'scene' && !mirror;
    },
    reflect(renderer, hide) {
      if (!wantsScene) return;
      wantsScene = false;
      mirror = new THREE.WebGLCubeRenderTarget(256);
      const eye = new THREE.CubeCamera(0.1, 200, mirror);
      eye.position.set(0, 0.5, 9);
      const shown = hide.visible;
      hide.visible = false;
      reflecting(null);
      eye.update(renderer, scene);
      hide.visible = shown;
      reflecting(mirror.texture);
    },
    scene,
    lights,
    weather,
    slamDoor: (viewer) => interior.slam(viewer),
    reset() {
      doorOpen = 0;
      doorsMoving = false;
      interior.reset();
      wing.reset();
    },
    update(dt, camera, viewer, indoors) {
      time += dt;
      let creaked = interior.update(dt, time, viewer, camera.position);
      decay.update(dt, time, camera, viewer, indoors);
      wing.update(dt, time, viewer);
      forest.update(time);
      weather.update(dt, camera, indoors);
      paneRain.uniforms.time.value = time;
      paneRain.uniforms.flash.value = weather.flash * 0.7;
      flames.forEach((f, i) => {
        const lick = 1 + Math.sin(time * 13 + i * 5) * 0.16 + Math.sin(time * 29 + i * 11) * 0.1;
        dummy.position.set(f.x + Math.sin(time * 7 + i) * 0.004, f.y, f.z);
        dummy.scale.set(f.size * (2 - lick), f.size * lick, f.size * (2 - lick));
        dummy.updateMatrix();
        flameMesh.setMatrixAt(i, dummy.matrix);
      });
      flameMesh.instanceMatrix.needsUpdate = true;
      // The front doors swing open as someone walks up to them.
      const wanted = Math.hypot(viewer.x, viewer.z) < 7 && Math.abs(viewer.y) < 2 ? 1 : 0;
      if (wanted === 1 && !doorsMoving) doorsMoving = creaked = true;
      if (doorsMoving) doorOpen = Math.min(1, doorOpen + dt / 1.6);
      const eased = doorOpen * doorOpen * (3 - 2 * doorOpen);
      for (const { hinge, side } of leaves) hinge.rotation.y = side * eased * 1.75;
      return creaked;
    },
  };
}
