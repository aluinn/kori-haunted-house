// The woods: pines and bare trees (pictures of the CC0 Poly Haven fir), undergrowth,
// the muddy ground and puddles. Everything sways in the wind.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { GATE, HOUSE, PROPS, YARD } from './layout';
import type { Materials } from './materials';

export interface Forest {
  group: THREE.Group;
  update(time: number): void;
  /** `density` 1 is the standard woods; trees further off than `distance` are not drawn. */
  setDetail(density: number, distance: number): void;
  readonly water: THREE.MeshStandardMaterial;
  readonly sky: THREE.Texture; // what the puddles reflect unless they reflect the scene
}

const wind = { value: 0 };
const limit = { value: 1000 }; // how far off the woods are still drawn
const MOST = 1.35; // the thickest the woods get, as a share of the standard

function swaying(material: THREE.MeshLambertMaterial): THREE.MeshLambertMaterial {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.windTime = wind;
    shader.uniforms.treeLimit = limit;
    shader.vertexShader = `uniform float windTime;\nuniform float treeLimit;\n${shader.vertexShader}`.replace(
      '#include <begin_vertex>',
      `#include <begin_vertex>
       vec4 root = instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
       float gust = sin(windTime * 1.3 + root.x * 0.21 + root.z * 0.17) + 0.5 * sin(windTime * 2.9 + root.x);
       transformed.x += gust * 0.022 * position.y * position.y;
       transformed.z += gust * 0.009 * position.y * position.y;
       if (distance(root.xz, cameraPosition.xz) > treeLimit) transformed = vec3(0.0);`,
    );
  };
  return material;
}

/** Three upright pictures crossed through the trunk. Height 1, width 0.5. */
function crossed(index: number): THREE.BufferGeometry {
  const plane = new THREE.PlaneGeometry(0.5, 1, 1, 6).translate(0, 0.5, 0).rotateY((index * Math.PI) / 3);
  // Light every picture as if it faced the sky, so no plane looks flat or black.
  const normal = plane.getAttribute('normal') as THREE.BufferAttribute;
  for (let i = 0; i < normal.count; i++) normal.setXYZ(i, 0, 1, 0);
  return plane;
}

interface Spot { x: number; z: number; height: number; turn: number; extra?: boolean; fixed?: boolean }

/** The same scattered order every time, so thinning the woods thins them evenly. */
const shuffle = (s: Spot) => Math.abs(Math.sin(s.x * 12.9898 + s.z * 78.233) * 43758.5453) % 1;
/** Trees you can walk into come first and are never removed; the extra ones of Ultra come last. */
const order = (a: Spot, b: Spot) => Number(!!b.fixed) - Number(!!a.fixed) || Number(!!a.extra) - Number(!!b.extra) || shuffle(a) - shuffle(b);

export async function createForest(m: Materials): Promise<Forest> {
  const group = new THREE.Group();
  const loader = new THREE.TextureLoader();
  const picture = async (name: string) => {
    const map = await loader.loadAsync(`${import.meta.env.BASE_URL}textures/${name}.webp`);
    map.colorSpace = THREE.SRGBColorSpace;
    map.anisotropy = 4;
    return swaying(new THREE.MeshLambertMaterial({ map, alphaTest: 0.42, side: THREE.DoubleSide, color: 0x9fb0b4 }));
  };
  const kinds = ['fir_a', 'fir_b', 'fir_c', 'bare_a', 'bare_b'];
  const materials = await Promise.all(kinds.map((k) => Promise.all([0, 1, 2].map((i) => picture(k + i)))));

  let seed = 97;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const spots: Spot[][] = kinds.map(() => []);
  const plant = (kind: number, x: number, z: number, height: number, fixed = false) =>
    spots[kind].push({ x, z, height, turn: random() * Math.PI * 2, fixed });
  const pickKind = () => (random() < 0.8 ? Math.floor(random() * 3) : 3 + Math.floor(random() * 2));

  // Dense woods all round the grounds, leaving the muddy track clear.
  for (let x = -66; x <= 66; x += 4.4) {
    for (let z = -62; z <= 92; z += 4.4) {
      const px = x + (random() - 0.5) * 3.4;
      const pz = z + (random() - 0.5) * 3.4;
      const inGrounds = px > YARD.x0 - 1.5 && px < YARD.x1 + 1.5 && pz > YARD.z0 - 1.5 && pz < YARD.z1 + 1.5;
      const onTrack = pz > YARD.z1 - 2 && Math.abs(px - Math.sin(pz * 0.09) * 1.4) < 4.2;
      if (inGrounds || onTrack) continue;
      plant(pickKind(), px, pz, 8 + random() * 7);
    }
  }
  for (const p of PROPS) {
    if (p.kind === 'tree') plant(Math.floor(random() * 3), p.x, p.z, p.h * (0.85 + random() * 0.4), true);
  }

  // More woods for Ultra, planted with their own numbers so the rest stay where they were.
  let more = 1234;
  const chance = () => (more = (more * 16807) % 2147483647) / 2147483647;
  const standard = spots.flat().length;
  for (let planted = 0; planted < standard * (MOST - 1); ) {
    const x = (chance() - 0.5) * 132;
    const z = -62 + chance() * 154;
    if (x > YARD.x0 - 1.5 && x < YARD.x1 + 1.5 && z > YARD.z0 - 1.5 && z < YARD.z1 + 1.5) continue;
    if (z > YARD.z1 - 2 && Math.abs(x - Math.sin(z * 0.09) * 1.4) < 4.2) continue;
    spots[Math.floor(chance() * 3)].push({ x, z, height: 8 + chance() * 7, turn: chance() * 6, extra: true });
    planted++;
  }

  // Everything that can be thinned out: [mesh, how many at the standard level, how many must stay]
  const thinned: { mesh: THREE.InstancedMesh; standard: number; fixed: number; list: Spot[]; width: number }[] = [];
  const dummy = new THREE.Object3D();
  /** `spread` widens each plant, to fill the gaps left when there are fewer of them. */
  function place(mesh: THREE.InstancedMesh, list: Spot[], width: number, spread: number) {
    list.forEach((s, i) => {
      const wide = s.height * width * (s.fixed ? 1 : spread);
      dummy.position.set(s.x, 0, s.z);
      dummy.rotation.set(0, s.turn, 0);
      dummy.scale.set(wide, s.height, wide);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
  }
  function instance(geometry: THREE.BufferGeometry, material: THREE.Material, list: Spot[], width = 1) {
    list.sort(order);
    const mesh = new THREE.InstancedMesh(geometry, material, list.length);
    place(mesh, list, width, 1);
    mesh.computeBoundingSphere();
    thinned.push({ mesh, list, width, standard: list.filter((s) => !s.extra).length, fixed: list.filter((s) => s.fixed).length });
    group.add(mesh);
  }
  spots.forEach((list, kind) => {
    if (list.length) materials[kind].forEach((material, i) => instance(crossed(i), material, list));
  });

  // Solid bark trunks, so trees close to you are not just flat pictures.
  const trunk = new THREE.CylinderGeometry(0.006, 0.019, 0.55, 7, 1, true).translate(0, 0.275, 0);
  const uv = trunk.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i), uv.getY(i) * 3);
  const near = spots.flat().filter((s) => Math.abs(s.x) < YARD.x1 + 9 && s.z > YARD.z0 - 9);
  instance(trunk, m.bark, near);

  // Undergrowth: small firs hugging the ground.
  const bushes: Spot[][] = [[], [], []];
  for (let i = 0; i < 900 * MOST; i++) {
    const x = (random() - 0.5) * 90;
    const z = -38 + random() * 118;
    const inHouse = x > HOUSE.x0 - 4 && x < HOUSE.x1 + 4 && z > HOUSE.z0 - 4 && z < HOUSE.z1 + 2;
    const onPath = Math.abs(x - (z > YARD.z1 ? Math.sin(z * 0.09) * 1.4 : 0)) < 3.2 && z > -1;
    const inYard = x > YARD.x0 && x < YARD.x1 && z > YARD.z0 && z < YARD.z1;
    // Only along the fences inside the grounds.
    const byFence = Math.min(x - YARD.x0, YARD.x1 - x, z - YARD.z0, YARD.z1 - z) < 3 || Math.abs(z - GATE.z) < 1.2;
    if (inHouse || onPath || (inYard && !byFence)) continue;
    bushes[i % 3].push({ x, z, height: 0.45 + random() * 1.1, turn: random() * 6, extra: i >= 900 });
  }
  bushes.forEach((list, i) => instance(crossed(i), materials[2][i], list, 1.7));

  // ---------- ground ----------
  function sheet(x0: number, x1: number, z0: number, z1: number, y: number, tile: number) {
    const g = new THREE.PlaneGeometry(x1 - x0, z1 - z0).rotateX(-Math.PI / 2).translate((x0 + x1) / 2, y, (z0 + z1) / 2);
    const p = g.getAttribute('position');
    const t = g.getAttribute('uv') as THREE.BufferAttribute;
    for (let i = 0; i < p.count; i++) t.setXY(i, p.getX(i) / tile, p.getZ(i) / tile);
    return g;
  }
  const { x0, x1, z0, z1 } = HOUSE;
  // Four pieces round the house, leaving the basement open.
  const ground = mergeGeometries([
    sheet(-90, x0, -90, 110, -0.012, 3.5),
    sheet(x1, 90, -90, 110, -0.012, 3.5),
    sheet(x0, x1, -90, z0, -0.012, 3.5),
    sheet(x0, x1, z1, 110, -0.012, 3.5),
  ]);
  group.add(new THREE.Mesh(ground, m.ground));

  // The track: mud, wandering through the woods and straightening at the gate.
  const track = new THREE.PlaneGeometry(1, 1, 6, 120);
  const tp = track.getAttribute('position') as THREE.BufferAttribute;
  const tuv = track.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < tp.count; i++) {
    const side = tp.getX(i);
    const z = 0.2 + (0.5 - tp.getY(i)) * 92;
    const bend = Math.sin(z * 0.09) * 1.4 * THREE.MathUtils.smoothstep(z, YARD.z1 - 4, YARD.z1 + 10);
    const width = 3.3 + Math.sin(z * 0.7) * 0.25;
    tp.setXYZ(i, bend + side * width, 0.004, z);
    tuv.setXY(i, (side * width) / 2.6, z / 2.6);
  }
  track.computeVertexNormals();
  group.add(new THREE.Mesh(track, m.path));

  // ---------- puddles: dark mirrors that catch the sky and the lights ----------
  const sheen = document.createElement('canvas');
  sheen.width = 64;
  sheen.height = 128;
  const sg = sheen.getContext('2d')!;
  const gradient = sg.createLinearGradient(0, 0, 0, 128);
  gradient.addColorStop(0, '#46566e');
  gradient.addColorStop(0.45, '#8394ad');
  gradient.addColorStop(0.52, '#10161c');
  gradient.addColorStop(1, '#05070a');
  sg.fillStyle = gradient;
  sg.fillRect(0, 0, 64, 128);
  const env = new THREE.CanvasTexture(sheen);
  env.mapping = THREE.EquirectangularReflectionMapping;
  env.colorSpace = THREE.SRGBColorSpace;
  // Soft, ragged edges so each puddle sinks into the mud.
  const edge = document.createElement('canvas');
  edge.width = edge.height = 128;
  const eg = edge.getContext('2d')!;
  for (let i = 0; i < 26; i++) {
    const turn = (i / 26) * Math.PI * 2;
    const reach = i < 18 ? 24 : 0;
    const x = 64 + Math.cos(turn * (i < 18 ? 26 / 18 : 3)) * reach;
    const y = 64 + Math.sin(turn * (i < 18 ? 26 / 18 : 3)) * reach;
    const r = 18 + ((i * 37) % 19);
    const dab = eg.createRadialGradient(x, y, r * 0.55, x, y, r);
    dab.addColorStop(0, 'rgba(255,255,255,1)');
    dab.addColorStop(1, 'rgba(255,255,255,0)');
    eg.fillStyle = dab;
    eg.fillRect(0, 0, 128, 128);
  }
  eg.globalCompositeOperation = 'destination-over';
  eg.fillStyle = '#000';
  eg.fillRect(0, 0, 128, 128);
  const water = new THREE.MeshStandardMaterial({
    color: 0x11161d, roughness: 0.03, metalness: 0.9, envMap: env, envMapIntensity: 0.9, transparent: true,
    opacity: 0.85, alphaMap: new THREE.CanvasTexture(edge), depthWrite: false,
  });
  const blobs: THREE.BufferGeometry[] = [];
  seed = 4021;
  const puddle = (x: number, z: number, rx: number, rz: number) => {
    const g = new THREE.PlaneGeometry(2.6, 2.6).rotateZ(random() * 6);
    blobs.push(g.rotateX(-Math.PI / 2).scale(rx, 1, rz).translate(x, 0.011 + random() * 0.002, z));
  };
  puddle(0.5, 3.4, 1.2, 0.8);
  puddle(-0.8, 8.6, 0.7, 1.3);
  puddle(0.7, 19, 0.9, 1.1);
  puddle(-0.5, 25, 1.1, 0.7);
  for (let z = 30; z < 85; z += 5) puddle(Math.sin(z * 0.09) * 1.4 + (random() - 0.5) * 1.8, z, 0.5 + random(), 0.5 + random());
  for (let i = 0; i < 26; i++) {
    const x = (random() < 0.5 ? -1 : 1) * (3 + random() * 17);
    puddle(x, 1.5 + random() * 23, 0.35 + random() * 0.8, 0.3 + random() * 0.6);
  }
  group.add(new THREE.Mesh(mergeGeometries(blobs), water));

  return {
    group,
    water,
    sky: env,
    update: (time) => (wind.value = time),
    setDetail(density, distance) {
      limit.value = distance;
      for (const { mesh, list, width, standard, fixed } of thinned) {
        // Thinner woods get broader trees, so they hide as much sky and the night is no brighter.
        place(mesh, list, width, Math.max(1, density ** -0.8));
        mesh.count = Math.min(list.length, Math.max(fixed, Math.round(standard * density)));
      }
    },
  };
}
