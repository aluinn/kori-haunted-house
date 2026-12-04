// Things inside the house that move or soften the rooms: inner doors, chandeliers,
// the foyer clock, fireplace embers, curtains, rugs and cobwebs.
import * as THREE from 'three';
import { Builder } from './builder';
import { LEVELS, PROPS, WALLS } from './layout';
import type { Materials } from './materials';
import type { Position } from './physics';
import { rod, soft, turned } from './shapes';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
type Add = (material: THREE.Material, g: THREE.BufferGeometry, x?: number, y?: number, z?: number, turn?: number) => void;

/** A velvet curtain either side of a window, gathered by a tie. Local z points into the room. */
export function curtains(m: Materials, add: Add, x: number, y: number, z: number, turn: number): void {
  for (const side of [-1, 1]) {
    const g = new THREE.PlaneGeometry(1, 2.55, 20, 18);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) {
      const across = p.getX(i) + 0.5; // 0 at the window side
      const height = p.getY(i) / 2.55 + 0.5;
      const waist = Math.exp(-(((height - 0.38) / 0.16) ** 2));
      const width = 0.44 - waist * 0.26;
      // The bottom edge hangs in rags.
      const torn = height < 0.04 ? Math.abs(Math.sin(across * 23 + x * 5 + side)) * 0.55 : 0;
      p.setXYZ(i, side * (0.84 - width * (1 - across)), height * 2.55 + torn,
        0.11 + Math.sin(across * Math.PI * 7) * 0.035 * (1 - waist * 0.5));
    }
    // Mirroring turns the faces round, so swap the winding back.
    if (side < 0) g.index!.array.reverse();
    g.computeVertexNormals();
    add(m.curtain, g.translate(0, -0.82, 0), x, y, z, turn);
    add(m.brass, new THREE.TorusGeometry(0.1, 0.016, 6, 14).rotateX(Math.PI / 2).scale(1, 1, 0.6)
      .translate(side * 0.75, 0.15, 0.11), x, y, z, turn);
  }
  add(m.brass, rod(v(-0.98, 1.76, 0.12), v(0.98, 1.76, 0.12), 0.022, 8), x, y, z, turn);
  for (const side of [-1, 1]) add(m.brass, new THREE.SphereGeometry(0.045, 10, 8).translate(side * 0.99, 1.76, 0.12), x, y, z, turn);
}

/** A rug with a double brass border. */
export function rug(m: Materials, add: Add, x: number, y: number, z: number, w: number, d: number): void {
  add(m.cloth, soft(w, 0.02, d, x, y, z, 0.008));
  for (const [inset, line] of [[0, 0.09], [0.28, 0.04]]) {
    const [iw, id] = [w - inset * 2, d - inset * 2];
    for (const s of [-1, 1]) {
      add(m.brass, soft(iw + line, 0.024, line, x, y, z + (s * id) / 2, 0.006));
      add(m.brass, soft(line, 0.024, id, x + (s * iw) / 2, y, z, 0.006));
    }
  }
}

export function cobwebTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  c.strokeStyle = 'rgba(225, 230, 240, 0.95)';
  c.lineWidth = 2.4; // thinner threads vanish at a distance
  const spokes = Array.from({ length: 7 }, (_, i) => (i / 6) * (Math.PI / 2));
  const at = (angle: number, r: number) => [Math.cos(angle) * r, Math.sin(angle) * r] as const;
  c.beginPath();
  for (const a of spokes) {
    c.moveTo(0, 0);
    c.lineTo(...at(a, size * (0.82 + Math.sin(a * 9) * 0.14)));
  }
  for (let r = 24; r < size * 0.8; r += 17 + (r % 7)) {
    c.moveTo(...at(spokes[0], r));
    for (let i = 1; i < spokes.length; i++) {
      const mid = (spokes[i - 1] + spokes[i]) / 2;
      c.quadraticCurveTo(...at(mid, r * 0.84), ...at(spokes[i], r));
    }
  }
  c.stroke();
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  return texture;
}

export interface Interior {
  group: THREE.Group;
  /** Slams one open door well away from the viewer. Returns false if there is none. */
  slam(viewer: Position): boolean;
  /** Returns true on the frame a door starts to open, so it can creak. */
  update(dt: number, time: number, viewer: Position, eye?: { x: number; y: number; z: number }): boolean;
  reset(): void;
}

export function createInterior(
  m: Materials,
  light: (x: number, y: number, z: number, color: number, intensity: number, flicker?: boolean) => void,
): Interior {
  const group = new THREE.Group();

  // ---------- inner double doors: they swing away from whoever walks up ----------
  const doorways = WALLS.filter((w) => !w.exterior && w.level !== 'basement').flatMap((wall) => wall.doors.map((d) => {
    const y = LEVELS[wall.level];
    const frame = new THREE.Group();
    const alongX = wall.axis === 'x';
    frame.position.set(alongX ? d.at : wall.at, y, alongX ? wall.at : d.at);
    frame.rotation.y = alongX ? 0 : Math.PI / 2;
    const width = d.width / 2 - 0.045;
    const leaves = [-1, 1].map((side) => {
      const hinge = new THREE.Group();
      hinge.position.x = side * (d.width / 2 - 0.035);
      const centre = (-side * width) / 2;
      const parts = new Builder();
      parts.add(m.darkwood, soft(width, 2.52, 0.06, centre, 0.015, 0, 0.012));
      for (const [py, h] of [[0.2, 0.62], [0.98, 0.56], [1.7, 0.68]]) parts.add(m.wood, soft(width - 0.28, h, 0.095, centre, py, 0, 0.025));
      for (const face of [-1, 1]) parts.add(m.brass, new THREE.SphereGeometry(0.038, 10, 8).translate(-side * (width - 0.09), 1.1, face * 0.075));
      parts.build(hinge);
      frame.add(hinge);
      return { hinge, side };
    });
    group.add(frame);
    return { alongX, at: frame.position.clone(), leaves, open: 0, direction: 0, closing: false };
  }));

  // ---------- chandeliers (they sway) ----------
  const chandeliers = ([
    [0, 2.7, -3.4, 6], [0, 6.3, -9, 4], [-8, 2.65, -4.5, 3], [-7.5, 2.65, -13, 0], [8, 2.65, -3, 4],
    [-8, 6.25, -4.5, 3], [-9.2, 6.25, -13.5, 0], [8, 6.25, -9, 0],
    [-8.8, 2.65, -24, 5], [0, 2.7, -23.5, 0], [8, 2.65, -23, 3], [0, 6.3, -24, 3], [-7.5, 6.25, -23, 0],
  ] as const).map(([x, y, z, power]) => {
    const hung = new THREE.Group();
    hung.position.set(x, y + 0.72, z);
    const parts = new Builder();
    parts.add(m.iron, rod(v(0, 0, 0), v(0, -0.45, 0), 0.018));
    parts.add(m.brass, turned([[0, -0.82], [0.06, -0.76], [0.03, -0.68], [0.1, -0.6], [0.04, -0.52], [0.025, -0.4]], 10));
    parts.add(m.brass, new THREE.TorusGeometry(0.55, 0.025, 8, 40).rotateX(Math.PI / 2).translate(0, -0.62, 0));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const at = v(Math.cos(a) * 0.55, -0.62, Math.sin(a) * 0.55);
      parts.add(m.brass, rod(v(0, -0.66, 0), at, 0.012));
      parts.add(m.wax, new THREE.CylinderGeometry(0.018, 0.022, 0.13, 6).translate(at.x, at.y + 0.08, at.z));
      parts.add(m.flame, new THREE.SphereGeometry(0.02, 6, 5).scale(1, 2, 1).translate(at.x, at.y + 0.19, at.z));
      parts.add(m.brass, new THREE.SphereGeometry(0.022, 6, 5).translate(at.x, at.y - 0.12, at.z));
    }
    parts.build(hung);
    group.add(hung);
    if (power) light(x, y - 0.2, z, 0xffc88a, power, true);
    else hung.rotation.set(0.12, 0, -0.2); // burnt out and hanging crooked
    hung.userData.crooked = hung.rotation.z;
    return hung;
  });

  // ---------- grandfather clock ----------
  const pendulum = new THREE.Group();
  const hands: THREE.Mesh[] = [];
  for (const p of PROPS.filter((prop) => prop.kind === 'clock')) {
    const y = LEVELS[p.level];
    const parts = new Builder();
    parts.add(m.darkwood, soft(p.w, 0.45, p.d, 0, 0, 0, 0.03));
    for (const s of [-1, 1]) parts.add(m.darkwood, soft(0.08, 1.25, p.d - 0.08, s * 0.19, 0.45, 0, 0.015));
    parts.add(m.black, soft(0.38, 1.25, 0.04, 0, 0.45, -p.d / 2 + 0.08, 0.01));
    parts.add(m.darkwood, soft(p.w, 0.6, p.d, 0, 1.7, 0, 0.03));
    parts.add(m.wood, soft(p.w + 0.08, 0.07, p.d + 0.06, 0, 2.3, 0, 0.02));
    parts.add(m.wood, soft(p.w + 0.06, 0.06, p.d + 0.04, 0, 0.45, 0, 0.02));
    parts.add(m.linen, new THREE.CircleGeometry(0.19, 28).translate(0, 2.0, p.d / 2 + 0.004));
    parts.add(m.brass, new THREE.TorusGeometry(0.2, 0.018, 8, 32).translate(0, 2.0, p.d / 2 + 0.006));
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      parts.add(m.black, new THREE.CircleGeometry(0.009, 6).translate(Math.sin(a) * 0.16, 2.0 + Math.cos(a) * 0.16, p.d / 2 + 0.008));
    }
    const body = new THREE.Group();
    body.position.set(p.x, y, p.z);
    parts.build(body);
    for (const [length, thick] of [[0.1, 0.016], [0.15, 0.009]]) {
      const hand = new THREE.Mesh(new THREE.BoxGeometry(thick, length, 0.004).translate(0, length / 2 - 0.015, 0), m.black);
      hand.position.set(0, 2.0, p.d / 2 + 0.012 + hands.length * 0.004);
      body.add(hand);
      hands.push(hand);
    }
    const swinging = new Builder();
    swinging.add(m.brass, rod(v(0, 0, 0), v(0, -0.82, 0), 0.008, 6));
    swinging.add(m.brass, new THREE.CylinderGeometry(0.09, 0.09, 0.025, 24).rotateX(Math.PI / 2).translate(0, -0.86, 0));
    swinging.build(pendulum);
    pendulum.position.set(0, 1.66, 0.04);
    body.add(pendulum);
    group.add(body);
  }

  // ---------- embers rising from the fire ----------
  const EMBERS = 36;
  const fire = PROPS.find((p) => p.kind === 'fireplace')!;
  const emberPositions = new Float32Array(EMBERS * 3);
  const emberGeometry = new THREE.BufferGeometry();
  emberGeometry.setAttribute('position', new THREE.BufferAttribute(emberPositions, 3));
  const embers = new THREE.Points(emberGeometry, new THREE.PointsMaterial({
    color: 0xff8a30, size: 0.022, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
  }));
  embers.frustumCulled = false;
  group.add(embers);

  // ---------- cobwebs in the neglected corners ----------
  const web = new THREE.MeshBasicMaterial({
    map: cobwebTexture(), transparent: true, opacity: 0.75, side: THREE.DoubleSide, depthWrite: false,
  });
  /** `x`/`z` is the corner; dx/dz point along the wall away from it. */
  const cobweb = (x: number, ceiling: number, z: number, dx: 1 | -1, dz: 1 | -1) => {
    for (const alongX of [true, false]) {
      const size = 1.1;
      const g = new THREE.PlaneGeometry(size, size);
      // The web's centre (canvas top left) sits in the corner, up at the ceiling.
      g.translate(size / 2, -size / 2, 0);
      const mesh = new THREE.Mesh(g, web);
      mesh.position.set(x, ceiling, z);
      mesh.rotation.y = alongX ? (dx > 0 ? 0 : Math.PI) : (dz > 0 ? -Math.PI / 2 : Math.PI / 2);
      if (alongX) mesh.position.z += dz * 0.1;
      else mesh.position.x += dx * 0.1;
      group.add(mesh);
    }
  };
  // Attic
  cobweb(11.8, 7.15, -17.8, -1, 1);
  cobweb(11.8, 7.15, -0.2, -1, -1);
  cobweb(4.2, 7.15, -17.8, 1, 1);
  // Crypt
  cobweb(11.8, -0.25, -17.8, -1, 1);
  cobweb(-11.8, -0.25, -17.8, 1, 1);
  cobweb(-11.8, -0.25, -0.2, 1, -1);
  cobweb(11.8, -0.25, -0.2, -1, -1);

  return {
    group,
    reset() {
      for (const d of doorways) {
        d.direction = d.open = 0;
        d.closing = false;
      }
    },
    slam(viewer) {
      const far = doorways.filter((d) => d.open === 1 && Math.hypot(viewer.x - d.at.x, viewer.z - d.at.z) > 6);
      if (!far.length) return false;
      far[Math.floor(Math.random() * far.length)].closing = true;
      return true;
    },
    update(dt, time, viewer, eye) {
      let creaked = false;
      for (const d of doorways) {
        const sameFloor = Math.abs(viewer.y - d.at.y) < 1.5;
        if (!d.direction && sameFloor && Math.hypot(viewer.x - d.at.x, viewer.z - d.at.z) < 3) {
          const through = d.alongX ? viewer.z - d.at.z : viewer.x - d.at.x;
          d.direction = through > 0 ? -1 : 1;
          creaked = true;
        }
        // Once opened they stay open, so they never shut between you and the camera.
        if (d.closing) {
          d.open = Math.max(0, d.open - dt / 0.22);
          if (d.open === 0) {
            d.closing = false;
            d.direction = 0;
          }
        } else if (d.direction) d.open = Math.min(1, d.open + dt / 0.9);
        const eased = d.open * d.open * (3 - 2 * d.open);
        for (const { hinge, side } of d.leaves) hinge.rotation.y = side * d.direction * eased * 1.6;
      }
      chandeliers.forEach((c, i) => {
        c.rotation.z = c.userData.crooked + Math.sin(time * 0.9 + i) * 0.022;
        c.rotation.x = Math.sin(time * 0.7 + i * 2) * 0.016;
        // Out of the way when the camera would be inside it.
        c.visible = !eye || Math.hypot(eye.x - c.position.x, eye.z - c.position.z) > 1.7 || Math.abs(eye.y - (c.position.y - 0.62)) > 1.1;
      });
      pendulum.rotation.z = Math.sin(time * Math.PI) * 0.12;
      hands.forEach((hand, i) => (hand.rotation.z = -(time * (i % 2 ? 0.105 : 0.0087) + (i % 2 ? 1 : 5.3))));
      for (let i = 0; i < EMBERS; i++) {
        const life = (time * (0.25 + (i % 7) * 0.05) + i * 0.137) % 1;
        emberPositions[i * 3] = fire.x + 0.1 + Math.sin(i * 12.9 + time * 2) * 0.06 * life;
        emberPositions[i * 3 + 1] = LEVELS[fire.level] + 0.25 + life * life * 0.7;
        emberPositions[i * 3 + 2] = fire.z + Math.sin(i * 78.2) * 0.35 * (1 - life * 0.5) + Math.sin(time * 3 + i) * 0.03;
      }
      emberGeometry.getAttribute('position').needsUpdate = true;
      return creaked;
    },
  };
}
