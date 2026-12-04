// The distressed hooded tank top as a 3D garment. Its cut is traced from the product photo
// (public/assets/vest_black.png) and given volume: a body with open armholes and hem, a hood
// with depth, raised seams and frayed edges. The photo itself is the front fabric.
import * as THREE from 'three';

const PHOTO = 'assets/vest_black.png';
const HEIGHT = 0.95; // metres, hood tip to hem
const ROWS = 200;
const COLUMNS = 90;

type Point = [number, number]; // in photo pixels (the photo is 1046 x 1400)

// Landmarks read off the photo.
const HOOD_OPENING: Point[] = [[508, 150], [590, 170], [650, 270], [690, 395], [600, 470], [505, 535], [420, 470], [335, 395], [385, 270], [430, 175]];
const ARMHOLE = { from: 455, to: 760 };
const SHOULDER_SEAMS: Point[][] = [
  [[345, 405], [290, 470], [232, 535], [175, 590], [128, 632]],
  [[690, 400], [748, 462], [808, 522], [862, 578], [912, 622]],
];
const HOOD_SEAM: Point[] = [[318, 412], [380, 462], [450, 512], [505, 548], [565, 505], [640, 455], [702, 410]];

const smooth = (a: number, b: number, v: number) => THREE.MathUtils.smoothstep(v, a, b);
/** Piecewise line through [at, value] pairs. */
function along(stops: Point[], at: number): number {
  if (at <= stops[0][0]) return stops[0][1];
  for (let i = 1; i < stops.length; i++) {
    const [b, vb] = stops[i];
    const [a, va] = stops[i - 1];
    if (at <= b) return va + ((vb - va) * (at - a)) / (b - a);
  }
  return stops[stops.length - 1][1];
}

/** Signed distance to a polygon: positive inside. */
function inside(polygon: Point[], x: number, y: number): number {
  let within = false;
  let nearest = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [ax, ay] = polygon[j];
    const [bx, by] = polygon[i];
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) within = !within;
    const t = THREE.MathUtils.clamp(((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / ((bx - ax) ** 2 + (by - ay) ** 2), 0, 1);
    nearest = Math.min(nearest, Math.hypot(x - ax - (bx - ax) * t, y - ay - (by - ay) * t));
  }
  return within ? nearest : -nearest;
}

export function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!];
}

export function toTexture(c: HTMLCanvasElement): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * Washed black cotton. It mostly shows its own colours from the photo, with only a little of the
 * room's light, because the torch would otherwise bleach black cloth to grey. No sheen, for the same reason.
 */
export function cloth(map: THREE.Texture, glow = 0.7, tint = 0.22): THREE.MeshLambertMaterial {
  const m = new THREE.MeshLambertMaterial({
    map, bumpMap: map, bumpScale: 2.2, side: THREE.DoubleSide, color: new THREE.Color().setScalar(tint),
    emissive: 0xffffff, emissiveMap: map, emissiveIntensity: glow,
  });
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <opaque_fragment>',
      `if (!gl_FrontFacing) outgoingLight *= 0.28; // the inside of the garment
       float rim = pow(1.0 - abs(dot(normalize(normal), normalize(vViewPosition))), 3.0);
       outgoingLight += vec3(0.025, 0.032, 0.075) * rim;
       #include <opaque_fragment>`,
    );
  };
  return m;
}

export async function createVest(photo = PHOTO): Promise<THREE.Group> {
  const image = new Image();
  image.src = `${import.meta.env.BASE_URL}${photo}`;
  await image.decode();
  const W = image.naturalWidth;
  const H = image.naturalHeight;

  // Trace the outline: the first and last solid pixel on every row.
  const [, probe] = canvas(W, H);
  probe.drawImage(image, 0, 0);
  const pixels = probe.getImageData(0, 0, W, H).data;
  const spans: ([number, number] | null)[] = [];
  for (let y = 0; y < H; y++) {
    let left = -1;
    let right = -1;
    for (let x = 0; x < W; x++) {
      if (pixels[(y * W + x) * 4 + 3] < 140) continue;
      if (left < 0) left = x;
      right = x;
    }
    spans.push(right - left > 8 ? [left, right] : null);
  }
  const top = spans.findIndex(Boolean) + 2;
  let bottom = H - 1; // the lowest row that is still the full width of the hem
  while (bottom > top && !(spans[bottom] && spans[bottom]![1] - spans[bottom]![0] > W * 0.8)) bottom--;
  bottom -= 2;
  const span = (y: number): [number, number] => {
    // Averaged over a few rows so ragged pixels do not make a ragged mesh.
    let l = 0;
    let r = 0;
    let n = 0;
    for (let d = -5; d <= 5; d++) {
      const s = spans[THREE.MathUtils.clamp(Math.round(y) + d, top, bottom)];
      if (!s) continue;
      l += s[0];
      r += s[1];
      n++;
    }
    return [l / n + 2, r / n - 2];
  };

  // Front fabric is the photo (over dark cloth, so no pale fringe). The back is a plain patch of it.
  const [front, pen] = canvas(W, H);
  pen.fillStyle = '#1b1a1c';
  pen.fillRect(0, 0, W, H);
  pen.drawImage(image, 0, 0);
  const [back, rear] = canvas(W, H);
  const patch = { x: 170, y: 850, w: 280, h: 380 };
  for (let i = 0; i * patch.w < W; i++) {
    for (let j = 0; j * patch.h < H; j++) {
      rear.save();
      rear.translate((i + (i % 2)) * patch.w, (j + (j % 2)) * patch.h);
      rear.scale(i % 2 ? -1 : 1, j % 2 ? -1 : 1);
      rear.drawImage(image, patch.x, patch.y, patch.w, patch.h, 0, 0, patch.w, patch.h);
      rear.restore();
    }
  }

  const scale = HEIGHT / (bottom - top);
  const middle = W / 2;
  const centre = (top + bottom) / 2;

  /** Half the thickness of the garment down its length, in metres. */
  const depth = (y: number) => along([[top, 0.012], [90, 0.085], [220, 0.115], [320, 0.09], [420, 0.072], [560, 0.105], [800, 0.1], [1100, 0.086], [bottom, 0.082]], y);
  /** How far apart front and back stay at the side edges: the armholes. */
  const gape = (y: number) => 0.052 * Math.sin(THREE.MathUtils.clamp((y - ARMHOLE.from) / (ARMHOLE.to - ARMHOLE.from), 0, 1) * Math.PI);

  /** A point on the cloth for photo position (x, y). face: 1 front, -1 back. */
  function surface(x: number, y: number, face: 1 | -1, lift = 0): THREE.Vector3 {
    const [l, r] = span(y);
    const s = THREE.MathUtils.clamp(((x - l) / (r - l)) * 2 - 1, -1, 1); // -1..1 across
    const round = Math.pow(Math.max(0, 1 - s * s), 0.42);
    const edge = gape(y);
    // Drape: soft vertical folds low down, creases running from the armpits.
    const hang = smooth(700, 1150, y);
    const folds = 0.011 * hang * Math.sin(s * 8.5 + Math.sin(y / 190) * 1.6 + (face > 0 ? 0 : 2))
      + 0.006 * Math.sin((y - Math.abs(s) * 320) / 46) * Math.exp(-(((y - 800) / 150) ** 2)) * Math.abs(s)
      + 0.003 * Math.sin(x / 23 + y / 41) * Math.sin(y / 29);
    let z = face * (edge + (depth(y) - edge) * round + folds * round);
    if (face > 0) {
      // The hood is hollow: its opening sinks back towards the lining.
      const sunk = smooth(-6, 70, inside(HOOD_OPENING, x, y));
      z = THREE.MathUtils.lerp(z, -depth(y) * 0.55 * round, sunk);
    }
    return new THREE.Vector3((x - middle) * scale, (centre - y) * scale, z + face * lift);
  }

  function sheet(face: 1 | -1, material: THREE.Material): THREE.Mesh {
    const position: number[] = [];
    const uv: number[] = [];
    const index: number[] = [];
    for (let row = 0; row <= ROWS; row++) {
      const y = top + ((bottom - top) * row) / ROWS;
      const [l, r] = span(y);
      for (let col = 0; col <= COLUMNS; col++) {
        const x = l + ((r - l) * (1 - Math.cos((col / COLUMNS) * Math.PI))) / 2; // more columns at the sides
        position.push(...surface(x, y, face).toArray());
        uv.push(x / W, 1 - y / H);
      }
    }
    for (let row = 0; row < ROWS; row++) {
      for (let col = 0; col < COLUMNS; col++) {
        const a = row * (COLUMNS + 1) + col;
        const b = a + COLUMNS + 1;
        if (face > 0) index.push(a, b, a + 1, a + 1, b, b + 1);
        else index.push(a, a + 1, b, a + 1, b + 1, b);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(index);
    g.computeVertexNormals();
    return new THREE.Mesh(g, material);
  }

  const group = new THREE.Group();
  group.add(sheet(1, cloth(toTexture(front))), sheet(-1, cloth(toTexture(back))));

  // Raised seams and rolled edges.
  const thread = new THREE.MeshStandardMaterial({ color: 0x3a383c, roughness: 0.9, emissive: 0x121115 });
  const seam = (points: THREE.Vector3[], radius: number, closed = false) => {
    const curve = new THREE.CatmullRomCurve3(points, closed);
    group.add(new THREE.Mesh(new THREE.TubeGeometry(curve, points.length * 6, radius, 6, closed), thread));
  };
  const trace = (path: Point[], face: 1 | -1, lift: number) => {
    const out: THREE.Vector3[] = [];
    for (let i = 0; i < path.length - 1; i++) {
      for (let t = 0; t < 1; t += 0.2) {
        out.push(surface(path[i][0] + (path[i + 1][0] - path[i][0]) * t, path[i][1] + (path[i + 1][1] - path[i][1]) * t, face, lift));
      }
    }
    return out;
  };
  for (const path of SHOULDER_SEAMS) {
    seam(trace(path, 1, 0.002), 0.0032);
    seam(trace(path, -1, 0.002), 0.0032);
  }
  seam(trace(HOOD_SEAM, 1, 0.004), 0.0045);
  seam(HOOD_OPENING.map(([x, y]) => surface(x, y, 1, 0.008)), 0.0036, true);
  seam(Array.from({ length: 22 }, (_, i) => surface(middle, top + i * 20, -1, 0.002)), 0.003); // hood's back seam
  const around = (y: number) => {
    const [l, r] = span(y);
    const xs = Array.from({ length: 25 }, (_, i) => l + ((r - l) * (1 - Math.cos((i / 24) * Math.PI))) / 2);
    return [...xs.map((x) => surface(x, y, 1, 0.001)), ...xs.reverse().slice(1, -1).map((x) => surface(x, y, -1, 0.001))];
  };
  seam(around(bottom - 2), 0.0036, true);
  seam(around(bottom - 34), 0.0016, true);

  // Raw, frayed armholes.
  const fray: number[] = [];
  let n = 0;
  const random = () => ((n = (n * 16807 + 12345) % 2147483647) / 2147483647);
  const strand = (from: THREE.Vector3, dx: number, dy: number) => {
    fray.push(...from.toArray(), from.x + dx + (random() - 0.5) * 0.008, from.y + dy - random() * 0.01, from.z + (random() - 0.5) * 0.008);
  };
  for (let y = ARMHOLE.from; y < ARMHOLE.to; y += 2.5) {
    const [l, r] = span(y);
    for (const face of [1, -1] as const) {
      strand(surface(l, y, face), -random() * 0.011, 0);
      strand(surface(r, y, face), random() * 0.011, 0);
    }
  }
  const threads = new THREE.BufferGeometry();
  threads.setAttribute('position', new THREE.Float32BufferAttribute(fray, 3));
  group.add(new THREE.LineSegments(threads, new THREE.LineBasicMaterial({ color: 0x57545a })));

  return group;
}
