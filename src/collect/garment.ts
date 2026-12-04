// The zip hoodie and sweatpants as 3D garments. Like the tank top, their cut is traced from the
// product photo and given volume: each part (body, sleeve, hips, leg) is an open tube of cloth.
import * as THREE from 'three';
import { canvas, cloth, createVest, toTexture } from './vest';

export interface GarmentSource {
  shape: 'tank' | 'hoodie' | 'trousers';
  photo: string; // front photo with a transparent background
  back?: string; // back photo, if there is one (a white background is fine)
  pale?: boolean; // light fabric needs less of its own glow
}

type Point = [number, number]; // front photo pixels

/** One tube of cloth: cross-sections down its length, each from its left edge to its right edge. */
interface Part {
  stations: [Point, Point][];
  depth: [number, number][]; // [0..1 along the part, half thickness in metres]
  lift?: number; // towards or away from the viewer
}

const lerp = THREE.MathUtils.lerp;
function along(stops: [number, number][], at: number): number {
  for (let i = 1; i < stops.length; i++) {
    const [b, vb] = stops[i];
    const [a, va] = stops[i - 1];
    if (at <= b) return lerp(va, vb, (at - a) / (b - a));
  }
  return stops[stops.length - 1][1];
}

async function load(url: string): Promise<HTMLImageElement> {
  const image = new Image();
  image.src = import.meta.env.BASE_URL + encodeURI(url);
  await image.decode();
  return image;
}

/** Which pixels are garment: not transparent, and not white background reaching the border. */
function silhouette(image: HTMLImageElement, whiteIsBackground: boolean) {
  const W = image.naturalWidth;
  const H = image.naturalHeight;
  const [, pen] = canvas(W, H);
  pen.drawImage(image, 0, 0);
  const data = pen.getImageData(0, 0, W, H);
  const d = data.data;
  const empty = (i: number) => d[i * 4 + 3] < 140 || (whiteIsBackground && Math.min(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]) > 247);
  const outside = new Uint8Array(W * H);
  const queue: number[] = [];
  const reach = (i: number) => {
    if (!outside[i] && empty(i)) {
      outside[i] = 1;
      queue.push(i);
    }
  };
  for (let x = 0; x < W; x++) {
    reach(x);
    reach((H - 1) * W + x);
  }
  for (let y = 0; y < H; y++) {
    reach(y * W);
    reach(y * W + W - 1);
  }
  while (queue.length) {
    const i = queue.pop()!;
    if (i % W) reach(i - 1);
    if (i % W < W - 1) reach(i + 1);
    if (i >= W) reach(i - W);
    if (i < W * (H - 1)) reach(i + W);
  }
  const box = { x0: W, y0: H, x1: 0, y1: 0 };
  for (let i = 0; i < W * H; i++) {
    if (outside[i]) {
      d[i * 4 + 3] = 0;
      continue;
    }
    const x = i % W;
    const y = (i / W) | 0;
    box.x0 = Math.min(box.x0, x);
    box.x1 = Math.max(box.x1, x);
    box.y0 = Math.min(box.y0, y);
    box.y1 = Math.max(box.y1, y);
  }
  const [cut, out] = canvas(W, H);
  out.putImageData(data, 0, 0);
  return { W, H, solid: (x: number, y: number) => !outside[y * W + x], box, cut };
}
type Silhouette = ReturnType<typeof silhouette>;

/** Hips above the crotch and two legs below it, read from the photo. */
function trouserParts(s: Silhouette): Part[] {
  const { box } = s;
  const height = box.y1 - box.y0;
  const rows: { y: number; l: number; r: number; gap: [number, number] | null }[] = [];
  for (let y = box.y0 + 3; y < box.y1 - 3; y += 6) {
    let l = -1;
    let r = -1;
    for (let x = box.x0; x <= box.x1; x++) {
      if (!s.solid(x, y)) continue;
      if (l < 0) l = x;
      r = x;
    }
    if (r - l < 20) continue;
    // The widest see-through run near the middle: the space between the legs.
    let gap: [number, number] | null = null;
    for (let x = Math.round(lerp(l, r, 0.3)), from = -1; x <= lerp(l, r, 0.7); x++) {
      if (!s.solid(x, y)) {
        if (from < 0) from = x;
        if (!gap || x - from > gap[1] - gap[0]) gap = [from, x];
      } else from = -1;
    }
    rows.push({ y, l: l + 2, r: r - 2, gap: gap && gap[1] - gap[0] > 3 ? gap : null });
  }
  const crotch = rows.findIndex((row) => row.gap && row.y > box.y0 + height * 0.22);
  const split = rows[crotch];
  const middle = (split.gap![0] + split.gap![1]) / 2;
  // Stop where the first leg ends: the hem is a little uneven.
  const legs = rows.slice(crotch).filter((row) => row.gap);
  const above = rows.slice(0, crotch + 2);
  const upper = rows.slice(Math.round(crotch * 0.55), crotch);
  const leg = (side: 0 | 1): Part => ({
    stations: [
      ...upper.map((row): [Point, Point] => (side ? [[middle, row.y], [row.r, row.y]] : [[row.l, row.y], [middle, row.y]])),
      ...legs.map((row): [Point, Point] => (side ? [[row.gap![1] + 2, row.y], [row.r, row.y]] : [[row.l, row.y], [row.gap![0] - 2, row.y]])),
    ],
    depth: [[0, 0.04], [0.25, 0.075], [0.6, 0.055], [1, 0.05]],
    lift: -0.004,
  });
  return [
    { stations: above.map((row) => [[row.l, row.y], [row.r, row.y]]), depth: [[0, 0.07], [0.35, 0.095], [0.8, 0.085], [1, 0.05]] },
    leg(0),
    leg(1),
  ];
}

/** Read off the grey wash zip hoodie photo (1395 x 1290). */
function hoodieParts(): Part[] {
  const body: [number, number, number][] = [
    [14, 560, 830], [55, 480, 910], [150, 442, 948], [200, 405, 985], [265, 318, 1072], [420, 345, 1043], [620, 355, 1035],
    [850, 343, 1047], [1000, 327, 1065], [1040, 338, 1050], [1096, 350, 1040],
  ];
  const sleeve: [Point, Point][] = [
    [[318, 262], [430, 255]], [[240, 455], [390, 440]], [[188, 630], [362, 610]], [[124, 845], [346, 800]], [[93, 950], [340, 935]],
    [[78, 1007], [320, 1010]], [[52, 1110], [250, 1113]], [[24, 1216], [177, 1220]], [[40, 1250], [165, 1262]],
  ];
  const mirror = ([x, y]: Point): Point => [1389 - x, y];
  const arm: Part['depth'] = [[0, 0.04], [0.2, 0.06], [0.75, 0.05], [0.9, 0.032], [1, 0.03]];
  return [
    { stations: body.map(([y, l, r]) => [[l, y], [r, y]]), depth: [[0, 0.015], [0.08, 0.1], [0.19, 0.085], [0.45, 0.115], [0.9, 0.09], [1, 0.085]] },
    { stations: sleeve, depth: arm, lift: -0.012 },
    { stations: sleeve.map(([a, b]) => [mirror(b), mirror(a)]), depth: arm, lift: -0.012 },
  ];
}

/**
 * The back photo laid into the front photo's frame, flipped so its print reads the right way
 * from behind. Without a back photo, a plain patch of the front fabric is tiled instead.
 */
function backCanvas(front: Silhouette, back: Silhouette | null, fill: string): HTMLCanvasElement {
  const { W, H, box } = front;
  const [c, pen] = canvas(W, H);
  const w = box.x1 - box.x0;
  const h = box.y1 - box.y0;
  const source = back ?? front;
  const sw = source.box.x1 - source.box.x0;
  const sh = source.box.y1 - source.box.y0;
  // Plain fabric underneath, so no gap in a photo can ever show as a black slit.
  pen.fillStyle = fill;
  pen.fillRect(0, 0, W, H);
  const patch = { x: source.box.x0 + sw * 0.18, y: source.box.y0 + sh * (back ? 0.62 : 0.5), w: sw * 0.22, h: sh * 0.2 };
  for (let i = 0; i * patch.w < W; i++) {
    for (let j = 0; j * patch.h < H; j++) {
      pen.save();
      pen.translate((i + (i % 2)) * patch.w, (j + (j % 2)) * patch.h);
      pen.scale(i % 2 ? -1 : 1, j % 2 ? -1 : 1);
      pen.drawImage(source.cut, patch.x, patch.y, patch.w, patch.h, 0, 0, patch.w, patch.h);
      pen.restore();
    }
  }
  if (back) {
    pen.save();
    pen.translate(box.x0 + w, box.y0);
    pen.scale(-1, 1);
    pen.drawImage(back.cut, back.box.x0, back.box.y0, sw, sh, 0, 0, w, h);
    pen.restore();
  }
  return c;
}

async function traced(source: GarmentSource): Promise<THREE.Group> {
  const image = await load(source.photo);
  const front = silhouette(image, false);
  const back = source.back ? silhouette(await load(source.back), true) : null;
  const { W, H, box } = front;
  const hoodie = source.shape === 'hoodie';
  const parts = hoodie ? hoodieParts() : trouserParts(front);
  const scale = (hoodie ? 0.8 : 1.05) / (box.y1 - box.y0);
  const cx = (box.x0 + box.x1) / 2;
  const cy = (box.y0 + box.y1) / 2;

  const [face, pen] = canvas(W, H);
  // The fabric's own colour, taken from a plain spot low on the garment.
  const sample = front.cut.getContext('2d')!.getImageData(Math.round(cx - (box.x1 - box.x0) * 0.2), Math.round(box.y0 + (box.y1 - box.y0) * 0.75), 1, 1).data;
  const fill = `rgb(${sample[0]},${sample[1]},${sample[2]})`;
  pen.fillStyle = fill;
  pen.fillRect(0, 0, W, H);
  pen.drawImage(image, 0, 0);

  const glow = source.pale ? 0.56 : 0.75;
  const tint = source.pale ? 0.2 : 0.3;
  const frontCloth = cloth(toTexture(face), glow, tint);
  const backCloth = cloth(toTexture(backCanvas(front, back, fill)), glow, tint);
  const group = new THREE.Group();

  /** A point on one part: v 0..1 along it, s -1..1 across, side 1 front or -1 back. */
  function point(part: Part, v: number, s: number, side: 1 | -1, extra = 0) {
    const at = v * (part.stations.length - 1);
    const i = Math.min(Math.floor(at), part.stations.length - 2);
    const [a, b] = part.stations[i];
    const [c, d] = part.stations[i + 1];
    const f = at - i;
    const t = (s + 1) / 2;
    const px = lerp(lerp(a[0], c[0], f), lerp(b[0], d[0], f), t);
    const py = lerp(lerp(a[1], c[1], f), lerp(b[1], d[1], f), t);
    const round = Math.pow(Math.max(0, 1 - s * s), 0.42);
    // Soft hanging folds, and ridges in the ribbed bands at waist, cuffs and hem.
    const folds = 0.007 * Math.sin(s * 7 + v * 5 + (side > 0 ? 0 : 2)) + 0.004 * Math.sin(px / 31 + py / 47) * Math.sin(py / 37);
    const ribbed = hoodie ? (part.lift ? v > 0.84 : v > 0.89) : part === parts[0] && v < 0.14;
    const rib = ribbed ? 0.0028 * Math.sin(px / 3.2) : 0;
    let z = side * (along(part.depth, v) + folds + rib) * round + (part.lift ?? 0);
    // The hood is hollow: its opening sinks back towards the lining.
    if (hoodie && part === parts[0] && side > 0) {
      const dx = (px - 694) / 165;
      const dy = (py - 190) / 62;
      z = lerp(z, -0.05, THREE.MathUtils.smoothstep(1 - dx * dx - dy * dy, -0.05, 0.45));
    }
    return { position: new THREE.Vector3((px - cx) * scale, (cy - py) * scale, z + side * extra), uv: [px / W, 1 - py / H] };
  }

  for (const part of parts) {
    const rows = 150;
    const columns = 44;
    for (const side of [1, -1] as const) {
      const position: number[] = [];
      const uv: number[] = [];
      const index: number[] = [];
      for (let row = 0; row <= rows; row++) {
        for (let col = 0; col <= columns; col++) {
          const p = point(part, row / rows, -Math.cos((col / columns) * Math.PI), side);
          position.push(...p.position.toArray());
          uv.push(...p.uv);
        }
      }
      for (let row = 0; row < rows; row++) {
        for (let col = 0; col < columns; col++) {
          const a = row * (columns + 1) + col;
          const b = a + columns + 1;
          if (side > 0) index.push(a, b, a + 1, a + 1, b, b + 1);
          else index.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
      g.setIndex(index);
      g.computeVertexNormals();
      group.add(new THREE.Mesh(g, side > 0 ? frontCloth : backCloth));
    }
  }

  // Details that stand proud of the cloth.
  const tube = (points: THREE.Vector3[], radius: number, material: THREE.Material, closed = false) => {
    const curve = new THREE.CatmullRomCurve3(points, closed);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, points.length * 5, radius, 6, closed), material));
  };
  const flat = (color: number, emissive: number) => new THREE.MeshLambertMaterial({ color, emissive });
  const hem = source.pale ? flat(0x3a3a3c, 0x5c5c5e) : flat(0x0c0c10, 0x08080c);
  const edge = (part: Part, v: number) => {
    const across = Array.from({ length: 17 }, (_, i) => -Math.cos((i / 16) * Math.PI));
    tube([...across.map((s) => point(part, v, s, 1).position), ...across.slice(1, -1).reverse().map((s) => point(part, v, s, -1).position)], 0.004, hem, true);
  };

  /** A point on the front for a photo position. */
  const onFront = (px: number, py: number, extra: number) => {
    const part = parts[0];
    let best = 0;
    for (let i = 0; i < part.stations.length; i++) if (Math.abs(part.stations[i][0][1] - py) < Math.abs(part.stations[best][0][1] - py)) best = i;
    const [a, b] = part.stations[best];
    const s = THREE.MathUtils.clamp(((px - a[0]) / (b[0] - a[0])) * 2 - 1, -1, 1);
    const found = point(part, best / (part.stations.length - 1), s, 1, extra).position;
    return found.set((px - cx) * scale, (cy - py) * scale, found.z);
  };

  if (hoodie) {
    const metal = flat(0x9a9ca4, 0x30323a);
    const zip = Array.from({ length: 24 }, (_, i) => onFront(694, 285 + i * 35, 0.004));
    for (const o of [-0.004, 0.004]) tube(zip.map((p) => p.clone().setX(p.x + o)), 0.0022, metal);
    tube([zip[0].clone().add(new THREE.Vector3(0, 0, 0.006)), zip[0].clone().add(new THREE.Vector3(0, -0.04, 0.012))], 0.005, metal);
    edge(parts[0], 1);
    edge(parts[1], 1);
    edge(parts[2], 1);
  } else {
    // The waistband, hems and drawstrings.
    edge(parts[0], 0);
    edge(parts[1], 1);
    edge(parts[2], 1);
    const cord = source.pale ? flat(0x777776, 0x8a8a88) : flat(0x66645e, 0x6a685f);
    // Drawstring paths as fractions of the photo's garment box.
    const strings: Point[][] = source.pale
      ? [[[0.435, 0.035], [0.428, 0.12], [0.418, 0.22], [0.416, 0.34]], [[0.556, 0.04], [0.55, 0.13], [0.546, 0.24], [0.548, 0.355]]]
      : [[[0.487, 0.025], [0.474, 0.15], [0.46, 0.27], [0.432, 0.36]], [[0.56, 0.025], [0.552, 0.12], [0.54, 0.2], [0.53, 0.28]]];
    for (const path of strings) {
      tube(path.map(([x, y]) => onFront(box.x0 + x * (box.x1 - box.x0), box.y0 + y * (box.y1 - box.y0), 0.008)), 0.0062, cord);
    }
  }
  return group;
}

export function createGarment(source: GarmentSource): Promise<THREE.Group> {
  return source.shape === 'tank' ? createVest(source.photo) : traced(source);
}
