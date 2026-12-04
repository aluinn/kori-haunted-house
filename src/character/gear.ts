// Things worn on the back, all modelled here: punk backpack, guitar, skateboard.
// Everything is built around the outfit and hair actually being worn, so nothing cuts through them.
// Coordinates are the character's own: +x its right, +y up, +z behind it (it faces -z).
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Look } from './look';

/** Points on the surface of what is being worn, as x, y, z triples, in the standing pose. */
export interface Worn {
  cloth: Float32Array[]; // skin and clothes: straps lie on these
  hair: Float32Array[]; // items sit behind this, straps pass under it
}

export interface Gear {
  root: THREE.Group;
  materials: THREE.Material[];
  dispose(): void;
}

const MARGIN = 0.012;

function art(width: number, height: number, draw: (g: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Hand-drawn patches, pins and stickers. */
function badge(kind: 'skull' | 'star' | 'words' | 'bolt' | 'web', ink: string, ground: string, words = ''): THREE.CanvasTexture {
  return art(128, 128, (g) => {
    g.fillStyle = ground;
    g.fillRect(0, 0, 128, 128);
    g.strokeStyle = g.fillStyle = ink;
    g.lineWidth = 5;
    g.setLineDash([9, 6]);
    g.strokeRect(7, 7, 114, 114);
    g.setLineDash([]);
    if (kind === 'skull') {
      g.beginPath();
      g.arc(64, 54, 30, 0, Math.PI * 2);
      g.fill();
      g.fillRect(48, 70, 32, 26);
      g.fillStyle = ground;
      for (const x of [51, 77]) {
        g.beginPath();
        g.arc(x, 55, 9, 0, Math.PI * 2);
        g.fill();
      }
      for (const x of [56, 64, 72]) g.fillRect(x - 1.5, 80, 3, 16);
    } else if (kind === 'star') {
      g.beginPath();
      for (let i = 0; i < 10; i++) {
        const r = i % 2 ? 20 : 48;
        const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
        g.lineTo(64 + Math.cos(a) * r, 66 + Math.sin(a) * r);
      }
      g.fill();
    } else if (kind === 'bolt') {
      g.beginPath();
      for (const [x, y] of [[76, 14], [36, 70], [60, 70], [48, 116], [96, 52], [70, 52]]) g.lineTo(x, y);
      g.fill();
    } else if (kind === 'web') {
      g.lineWidth = 3;
      for (let i = 0; i < 8; i++) {
        g.beginPath();
        g.moveTo(64, 64);
        g.lineTo(64 + Math.cos((i * Math.PI) / 4) * 54, 64 + Math.sin((i * Math.PI) / 4) * 54);
        g.stroke();
      }
      for (const r of [16, 30, 45]) {
        g.beginPath();
        for (let i = 0; i <= 8; i++) g.lineTo(64 + Math.cos((i * Math.PI) / 4) * r, 64 + Math.sin((i * Math.PI) / 4) * r);
        g.stroke();
      }
    } else {
      g.font = 'bold 34px Impact, sans-serif';
      g.textAlign = 'center';
      words.split(' ').forEach((word, i, all) => g.fillText(word, 64, 76 + (i - (all.length - 1) / 2) * 38, 104));
    }
  });
}

/** Collects shapes by material, then makes one mesh for each. */
function workshop() {
  const bins = new Map<THREE.Material, THREE.BufferGeometry[]>();
  const textures: THREE.Texture[] = [];
  const materials: THREE.Material[] = [];
  const make = (p: THREE.MeshStandardMaterialParameters) => {
    const m = new THREE.MeshStandardMaterial(p);
    materials.push(m);
    return m;
  };
  return {
    materials,
    make,
    /** A flat picture: patch, pin or sticker. It keeps a little glow so it reads in the dark. */
    picture(map: THREE.Texture, extra: THREE.MeshStandardMaterialParameters = {}) {
      textures.push(map);
      return make({ map, emissive: 0x333333, emissiveMap: map, roughness: 0.75, ...extra });
    },
    add(material: THREE.Material, geometry: THREE.BufferGeometry, at: [number, number, number] = [0, 0, 0], turn: [number, number, number] = [0, 0, 0]) {
      const g = geometry.index ? geometry.toNonIndexed() : geometry;
      g.applyQuaternion(new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)));
      g.translate(...at);
      let list = bins.get(material);
      if (!list) bins.set(material, (list = []));
      list.push(g);
    },
    /** Everything added since the last call, as one group. */
    build(): THREE.Group {
      const group = new THREE.Group();
      for (const [material, list] of bins) {
        const mesh = new THREE.Mesh(mergeGeometries(list), material);
        mesh.frustumCulled = false;
        group.add(mesh);
      }
      bins.clear();
      return group;
    },
    textures,
  };
}
type Shop = ReturnType<typeof workshop>;

const box = (w: number, h: number, d: number, r = 0.004) => new RoundedBoxGeometry(w, h, d, 3, r);
const disc = (r: number, depth: number, sides = 20) => new THREE.CylinderGeometry(r, r, depth, sides).rotateX(Math.PI / 2);
const tube = (points: [number, number, number][], radius: number) =>
  new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p))), 40, radius, 6);

/** Backpack: back face at z = 0, centred on the origin. 0.31 wide, 0.4 tall. */
function backpack(shop: Shop, steel: THREE.Material, logo: HTMLImageElement) {
  const canvasCloth = shop.make({ color: 0x151418, roughness: 0.95 });
  const panel = shop.make({ color: 0x222026, roughness: 0.9 });
  const dark = shop.make({ color: 0x08080a, roughness: 0.6 });
  const red = shop.make({ color: 0x8e1218, roughness: 0.8 });
  shop.add(canvasCloth, box(0.31, 0.4, 0.125, 0.055), [0, 0, 0.0625]);
  shop.add(panel, box(0.25, 0.18, 0.045, 0.02), [0, -0.095, 0.132]); // front pocket
  shop.add(panel, box(0.3, 0.13, 0.135, 0.045), [0, 0.135, 0.068]); // top flap
  shop.add(dark, tube([[-0.05, 0.19, 0.05], [-0.03, 0.235, 0.05], [0.03, 0.235, 0.05], [0.05, 0.19, 0.05]], 0.009));
  shop.add(steel, box(0.2, 0.006, 0.004), [0, -0.025, 0.156]); // zip
  shop.add(steel, box(0.008, 0.03, 0.004), [0.095, -0.04, 0.158]);
  const spike = () => new THREE.ConeGeometry(0.009, 0.022, 4).rotateX(Math.PI / 2);
  for (let i = 0; i < 9; i++) shop.add(steel, spike(), [-0.112 + i * 0.028, 0.078, 0.143]); // along the flap
  for (let i = 0; i < 7; i++) shop.add(steel, spike(), [-0.096 + i * 0.032, -0.168, 0.162]); // along the pocket
  for (const x of [-0.138, 0.138]) for (let i = 0; i < 5; i++) shop.add(steel, spike(), [x, 0.02 - i * 0.04, 0.12]);
  // Your logo, on a black patch with a red stitched edge.
  const patch = art(512, 320, (g) => {
    g.fillStyle = '#060606';
    g.fillRect(0, 0, 512, 320);
    g.strokeStyle = '#a4161d';
    g.lineWidth = 8;
    g.setLineDash([18, 10]);
    g.strokeRect(10, 10, 492, 300);
    const w = 452;
    const h = (w * logo.naturalHeight) / logo.naturalWidth; // never squashed
    g.drawImage(logo, (512 - w) / 2, (320 - h) / 2, w, h);
  });
  shop.add(shop.picture(patch), new THREE.PlaneGeometry(0.17, 0.10625), [0, 0.135, 0.137]);
  const patches: [THREE.CanvasTexture, number, number, number, number][] = [
    [badge('skull', '#eae6da', '#0c0c0e'), -0.072, -0.085, 0.062, 0.12],
    [badge('words', '#f2e9d8', '#8e1218', 'STAY WEIRD'), 0.052, -0.11, 0.07, -0.1],
    [badge('star', '#d8d4c8', '#1a1a1e'), 0.004, -0.062, 0.044, 0.3],
  ];
  for (const [map, x, y, size, tilt] of patches) shop.add(shop.picture(map), new THREE.PlaneGeometry(size, size), [x, y, 0.1556], [0, 0, tilt]);
  const pins: [string, string, 'bolt' | 'star' | 'skull', number, number][] = [
    ['#111111', '#f5e11a', 'bolt', -0.11, 0.03],
    ['#ffffff', '#ff2f9a', 'star', -0.075, 0.045],
    ['#0a0a0a', '#e9e5da', 'skull', 0.1, 0.035],
  ];
  for (const [ink, ground, kind, x, y] of pins) {
    shop.add(steel, disc(0.019, 0.006), [x, y, 0.126]);
    shop.add(shop.picture(badge(kind, ink, ground)), new THREE.CircleGeometry(0.0165, 20), [x, y, 0.1295]);
  }
  shop.add(red, box(0.02, 0.09, 0.008), [-0.13, -0.17, 0.1], [0, 0, 0.1]); // loose strap end
  // Two chains swagged across the front.
  for (const [drop, from, to, y] of [[0.075, -0.15, 0.15, -0.075], [0.045, -0.15, 0.06, -0.14]]) {
    const at = (t: number) => new THREE.Vector3(from + (to - from) * t, y - drop * 4 * t * (1 - t), 0.158 + 0.012 * Math.sin(t * Math.PI));
    const links = Math.round((to - from) / 0.0125);
    for (let i = 0; i <= links; i++) {
      const t = i / links;
      const along = at(Math.min(1, t + 0.02)).sub(at(Math.max(0, t - 0.02)));
      const link = new THREE.TorusGeometry(0.008, 0.0022, 6, 12).scale(1.25, 0.85, 1);
      if (i % 2) link.rotateX(Math.PI / 2.3);
      const p = at(t);
      shop.add(steel, link, [p.x, p.y, p.z], [0, 0, Math.atan2(along.y, along.x)]);
    }
  }
}

/** An original electric guitar, front facing out. Body centred on the origin, neck up +y. */
function guitar(shop: Shop, steel: THREE.Material) {
  const lacquer = shop.make({ color: 0x5c0a10, roughness: 0.22, metalness: 0.35 });
  const black = shop.make({ color: 0x0b0a0c, roughness: 0.4 });
  const wood = shop.make({ color: 0x2a1a12, roughness: 0.7 });
  const bone = shop.make({ color: 0xd9d0bc, roughness: 0.6 });
  const outline = new THREE.Shape();
  const points: [number, number][] = [
    [-0.03, 0.1], [-0.085, 0.175], [-0.1, 0.09], [-0.085, 0.03], [-0.13, -0.05], [-0.165, -0.19], [-0.07, -0.13],
    [0, -0.175], [0.06, -0.12], [0.155, -0.165], [0.11, -0.03], [0.075, 0.025], [0.095, 0.085], [0.14, 0.125], [0.035, 0.1],
  ];
  points.forEach(([x, y], i) => (i ? outline.lineTo(x, y) : outline.moveTo(x, y)));
  shop.add(lacquer, new THREE.ExtrudeGeometry(outline, { depth: 0.032, bevelThickness: 0.008, bevelSize: 0.006, bevelSegments: 2 }), [0, 0, 0.008]);
  const face = 0.048;
  const guard = new THREE.Shape();
  [[-0.07, 0.02], [-0.08, -0.07], [0.02, -0.115], [0.07, -0.06], [0.045, 0.05], [-0.035, 0.075]].forEach(([x, y], i) => (i ? guard.lineTo(x, y) : guard.moveTo(x, y)));
  shop.add(black, new THREE.ShapeGeometry(guard), [0, 0, face + 0.001]);
  for (const y of [0.035, -0.04]) {
    shop.add(black, box(0.074, 0.032, 0.012), [0, y, face + 0.004]);
    for (let i = 0; i < 6; i++) shop.add(steel, disc(0.0035, 0.004, 8), [-0.025 + i * 0.01, y, face + 0.012]);
  }
  shop.add(steel, box(0.068, 0.022, 0.016), [0, -0.095, face + 0.006]); // bridge
  for (const [x, y] of [[0.06, -0.09], [0.085, -0.065]]) shop.add(steel, disc(0.012, 0.016), [x, y, face + 0.008]);
  // Neck, frets and a pointed headstock.
  shop.add(wood, box(0.044, 0.4, 0.024), [0, 0.29, 0.035]);
  for (let i = 0; i < 12; i++) shop.add(steel, box(0.044, 0.003, 0.003), [0, 0.48 - i * 0.03 - i * i * 0.0006, 0.048]);
  for (const y of [0.44, 0.36, 0.28]) shop.add(bone, disc(0.0045, 0.002, 8), [0, y, 0.048]);
  const head = new THREE.Shape();
  [[-0.024, 0], [-0.04, 0.07], [-0.015, 0.1], [0.05, 0.145], [0.028, 0.06], [0.024, 0]].forEach(([x, y], i) => (i ? head.lineTo(x, y) : head.moveTo(x, y)));
  shop.add(black, new THREE.ExtrudeGeometry(head, { depth: 0.018, bevelEnabled: false }), [0, 0.488, 0.028]);
  for (let i = 0; i < 6; i++) shop.add(steel, disc(0.008, 0.012, 10), [i < 3 ? -0.038 : 0.036, 0.52 + (i % 3) * 0.028, 0.037]);
  for (let i = 0; i < 6; i++) shop.add(steel, box(0.0011, 0.62, 0.0011, 0.0004), [-0.0165 + i * 0.0066, 0.213, face + 0.016]);
  const stickers: [THREE.CanvasTexture, number, number, number, number][] = [
    [badge('skull', '#101012', '#e8e4d8'), -0.103, -0.115, 0.058, 0.3],
    [badge('words', '#0b0b0b', '#f5e11a', 'LOUD'), 0.093, -0.115, 0.055, -0.35],
    [badge('web', '#e9e5da', '#111114'), -0.052, 0.09, 0.042, 0.1],
    [badge('star', '#ff2f9a', '#0d0d10'), 0.052, 0.068, 0.04, -0.2],
  ];
  for (const [map, x, y, size, tilt] of stickers) shop.add(shop.picture(map), new THREE.PlaneGeometry(size, size), [x, y, face + 0.003], [0, 0, tilt]);
}

const DECK = { width: 0.232, length: 0.8, thick: 0.014, kick: 0.035 };

/** Skateboard standing on end, underside out. Its curled tips come back to z = 0. */
function skateboard(shop: Shop, steel: THREE.Material, logo: HTMLImageElement) {
  const { width, length, thick, kick } = DECK;
  const half = width / 2;
  const underside = shop.make({ color: 0x08080a, roughness: 0.62 });
  const grip = shop.make({ color: 0x17171a, roughness: 1 });
  const wheel = shop.make({ color: 0xd8d2c2, roughness: 0.5 });
  const red = shop.make({ color: 0x8e1218, roughness: 0.4 });
  // The deck is built as many thin cross-slices, so the nose and tail curl smoothly to the grip side.
  const SLICES = 64;
  const slices = Array.from({ length: SLICES + 1 }, (_, i) => {
    const y = -length / 2 + (length * i) / SLICES;
    const past = Math.max(0, Math.abs(y) - (length / 2 - half));
    const t = Math.max(0, (Math.abs(y) - 0.29) / (length / 2 - 0.29));
    return { y, w: Math.max(0.002, Math.sqrt(Math.max(0, half * half - past * past))), z: kick - kick * t * t };
  });
  type Slice = (typeof slices)[number];
  /** A surface running the length of the deck between two edges of each slice. */
  const strip = (from: (s: Slice) => [number, number], to: (s: Slice) => [number, number]) => {
    const positions: number[] = [];
    const index: number[] = [];
    slices.forEach((s, i) => {
      for (const [x, z] of [from(s), to(s)]) positions.push(x, s.y, z);
      if (i < SLICES) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    });
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(new Array((positions.length / 3) * 2).fill(0), 2));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  };
  shop.add(underside, strip((s) => [-s.w, s.z + thick], (s) => [s.w, s.z + thick]));
  shop.add(grip, strip((s) => [s.w, s.z], (s) => [-s.w, s.z]));
  shop.add(red, strip((s) => [s.w, s.z + thick], (s) => [s.w, s.z])); // the painted edge of the plywood
  shop.add(red, strip((s) => [-s.w, s.z], (s) => [-s.w, s.z + thick]));
  const face = kick + thick;
  for (const y of [-0.272, 0.272]) {
    shop.add(steel, box(0.07, 0.05, 0.008), [0, y, face + 0.004]); // base plate
    shop.add(steel, box(0.17, 0.022, 0.018), [0, y, face + 0.026]); // hanger
    shop.add(steel, box(0.03, 0.034, 0.024), [0, y, face + 0.015]);
    for (const x of [-0.101, 0.101]) {
      shop.add(wheel, new THREE.CylinderGeometry(0.027, 0.027, 0.032, 22).rotateZ(Math.PI / 2), [x, y, face + 0.029]);
      shop.add(red, new THREE.CylinderGeometry(0.01, 0.01, 0.035, 12).rotateZ(Math.PI / 2), [x, y, face + 0.029]);
    }
  }
  // Your logo along the length of the deck, as large as fits between the trucks, in its true shape.
  const map = new THREE.Texture(logo);
  map.colorSpace = THREE.SRGBColorSpace;
  map.anisotropy = 8;
  map.needsUpdate = true;
  const long = 0.4;
  const print = shop.picture(map, { transparent: true, alphaTest: 0.35 });
  print.emissive.setHex(0x777777);
  shop.add(print, new THREE.PlaneGeometry(long, (long * logo.naturalHeight) / logo.naturalWidth), [0, 0, face + 0.0015], [0, 0, -Math.PI / 2]);
}

/** Visits every point of the given surfaces. */
function each(lists: Float32Array[], visit: (x: number, y: number, z: number) => void) {
  for (const p of lists) for (let i = 0; i < p.length; i += 3) visit(p[i], p[i + 1], p[i + 2]);
}

/**
 * The flattest-fitting leaning plane just behind everything inside the footprint:
 * z = at + slope * (y - middle).
 */
function restOn(worn: Worn, middle: number, inside: (x: number, y: number) => boolean) {
  const rows = new Map<number, number>();
  each([...worn.cloth, ...worn.hair], (x, y, z) => {
    if (!inside(x, y)) return;
    const row = Math.round(y / 0.025);
    if (z > (rows.get(row) ?? -1)) rows.set(row, z);
  });
  let best = { at: 0.14, slope: 0, gap: Infinity };
  for (let slope = -0.24; slope <= 0.241; slope += 0.02) {
    let at = -1;
    for (const [row, z] of rows) at = Math.max(at, z - slope * (row * 0.025 - middle));
    let gap = 0;
    for (const [row, z] of rows) gap += at + slope * (row * 0.025 - middle) - z;
    if (rows.size && gap < best.gap) best = { at, slope, gap };
  }
  return { at: best.at + MARGIN, slope: best.slope };
}

/** A flat webbing strap along a path. `across` is the direction of its width. */
function ribbon(points: THREE.Vector3[], width: number, across: THREE.Vector3): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');
  const steps = 60;
  const positions: number[] = [];
  const uvs: number[] = [];
  const index: number[] = [];
  const side = across.clone().normalize().multiplyScalar(width / 2);
  for (let i = 0; i <= steps; i++) {
    const p = curve.getPoint(i / steps);
    positions.push(p.x - side.x, p.y - side.y, p.z - side.z, p.x + side.x, p.y + side.y, p.z + side.z);
    uvs.push(0, i / steps, 1, i / steps);
    if (i < steps) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  g.setIndex(index);
  g.computeVertexNormals();
  return g;
}

/** The foremost point of the body near (x, y), and the top of the shoulder at x. */
function front(worn: Worn, x: number, y: number): number {
  let z = Infinity;
  each(worn.cloth, (px, py, pz) => {
    if (Math.abs(px - x) < 0.028 && Math.abs(py - y) < 0.028 && pz < z) z = pz;
  });
  return Number.isFinite(z) ? z - 0.009 : -0.11;
}
function shoulder(worn: Worn, x: number, neck: number): number {
  let top = neck - 0.1;
  each(worn.cloth, (px, py, pz) => {
    if (Math.abs(px - x) < 0.02 && Math.abs(pz) < 0.09 && py < neck + 0.07 && py > top) top = py;
  });
  return top + 0.009;
}

/** The outer edge of the torso at height y, on the character's left. */
function leftSide(worn: Worn, y: number): number {
  let x = -0.08;
  each(worn.cloth, (px, py) => {
    if (Math.abs(py - y) < 0.025 && px > -0.2 && px < x) x = px;
  });
  return x - 0.008;
}

export function createGear(kind: Exclude<Look['back'], 'none'>, worn: Worn, neck: number, wide: number, logo: HTMLImageElement, steel: THREE.Material): Gear {
  const shop = workshop();
  const root = new THREE.Group();
  const webbing = shop.make({ color: kind === 'guitar' ? 0x241d1a : 0x121114, roughness: 0.85, side: THREE.DoubleSide });
  const sx = 0.108 * wide;

  // Where it hangs, and the area of the back it covers.
  const middle = neck - (kind === 'backpack' ? 0.25 : kind === 'guitar' ? 0.42 : 0.34);
  const lean = kind === 'guitar' ? -0.5 : 0; // the neck points over the right shoulder
  const inside = (x: number, y: number): boolean => {
    const u = x * Math.cos(lean) + (y - middle) * Math.sin(lean);
    const v = -x * Math.sin(lean) + (y - middle) * Math.cos(lean);
    if (kind === 'backpack') return Math.abs(u) < 0.16 && Math.abs(v) < 0.2;
    if (kind === 'skateboard') return Math.abs(u) < 0.12 && Math.abs(v) < 0.4;
    return (Math.abs(u) < 0.15 && v > -0.18 && v < 0.17) || (Math.abs(u) < 0.05 && v >= 0.17 && v < 0.63);
  };
  const rest = restOn(worn, middle, inside);
  const surface = (y: number) => rest.at + rest.slope * (y - middle);

  if (kind === 'backpack') backpack(shop, steel, logo);
  else if (kind === 'guitar') guitar(shop, steel);
  else skateboard(shop, steel, logo);
  const item = shop.build();
  item.position.set(0, middle, rest.at);
  item.rotation.set(Math.atan(rest.slope), 0, lean, 'XYZ');
  root.add(item);

  // Straps: up the back, over the shoulder and down the chest, lying on whatever is worn.
  if (kind === 'guitar') {
    const top = shoulder(worn, sx, neck);
    const points = [new THREE.Vector3(0.05, neck - 0.2, surface(neck - 0.2) + 0.006), new THREE.Vector3(sx, top, 0.01)];
    const end = { x: -0.1 * wide, y: neck - 0.45 };
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const x = sx + (end.x - sx) * t;
      const y = top - 0.06 + (end.y - top + 0.06) * t;
      points.push(new THREE.Vector3(x, y, front(worn, x, y)));
    }
    // Round the waist on the left and back up to the guitar.
    const flank = leftSide(worn, end.y);
    points.push(new THREE.Vector3(flank, end.y, -0.045), new THREE.Vector3(flank, end.y, 0.035), new THREE.Vector3(-0.07, middle - 0.1, surface(middle - 0.1) + 0.006));
    // Its width runs square to the diagonal it follows across the chest.
    shop.add(webbing, ribbon(points, 0.042, new THREE.Vector3(top - end.y, end.x - sx, 0)));
  } else {
    for (const s of [-1, 1]) {
      const x = s * sx;
      const top = shoulder(worn, x, neck);
      const high = kind === 'backpack' ? neck - 0.12 : neck - 0.1;
      const points = [new THREE.Vector3(x * 0.8, high, surface(high) + 0.012), new THREE.Vector3(x, top, 0.015)];
      for (const down of [0.05, 0.1, 0.16, 0.22, 0.27]) points.push(new THREE.Vector3(x, top - down, front(worn, x, top - down)));
      points.push(new THREE.Vector3(x * 1.3, top - 0.32, -0.03), new THREE.Vector3(x * 1.2, top - 0.34, 0.06));
      shop.add(webbing, ribbon(points, 0.036, new THREE.Vector3(1, 0, 0)));
      shop.add(steel, box(0.044, 0.018, 0.008), [x, top - 0.16, front(worn, x, top - 0.16) - 0.003]); // buckle
    }
  }
  root.add(shop.build());

  return {
    root,
    materials: shop.materials,
    dispose() {
      root.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      shop.materials.forEach((m) => m.dispose());
      shop.textures.forEach((t) => t.dispose());
    },
  };
}
