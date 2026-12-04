// Loads a built character and dresses it according to a Look.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { WARDROBE } from '../config';
import { createGear, type Gear, type Worn } from './gear';
import { SKINS, type Look } from './look';

const BASE = `${import.meta.env.BASE_URL}models/characters/`;
export type Clip =
  | 'idle' | 'walk' | 'run' | 'attack' | 'torch' | 'ready' | 'aim' | 'shoot' | 'reload' | 'swing' | 'hurt' | 'die'
  | 'z_idle' | 'z_walk' | 'z_attack' | 'z_rise';
/** Motions that play through once and hold their last pose. */
const ONCE = new Set<Clip>(['shoot', 'reload', 'swing', 'hurt', 'die', 'z_attack', 'z_rise']);
export type Part = 'legs' | 'body' | 'left'; // 'left' is the left arm, which carries the torch
const PARTS: Part[] = ['legs', 'body', 'left'];

function partOf(track: string): Part {
  const bone = track.slice(0, track.lastIndexOf('.'));
  if (/^(root|pelvis|thigh|calf|foot|ball)/i.test(bone)) return 'legs';
  return /^(clavicle|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky)\w*_l$/i.test(bone) ? 'left' : 'body';
}

/** Plays motions on a skeleton, with the legs, body and left arm able to differ. */
export interface Animator {
  /** The motion for the whole figure, except any part overridden by hold(). */
  play(clip: Clip, speed?: number, restart?: boolean): void;
  /** Takes one part over with another motion, or hands it back with null. */
  hold(part: Part, clip: Clip | null, speed?: number, restart?: boolean): void;
  update(dt: number): void;
  /** Seconds of the run motion until its next longest stride. */
  toStride(): number;
  /** Extra bending on top of whatever is playing (radians). */
  bend(knees: number, arms: number, spine?: number): void;
  length(clip: Clip): number;
  stop(): void;
}

export function animate(root: THREE.Object3D, model: THREE.Object3D, clips: THREE.AnimationClip[]): Animator {
  const mixer = new THREE.AnimationMixer(model);
  const actions = new Map<string, THREE.AnimationAction>();
  for (const clip of clips) {
    for (const part of PARTS) {
      const tracks = clip.tracks.filter((t) => partOf(t.name) === part);
      const action = mixer.clipAction(new THREE.AnimationClip(`${clip.name}_${part}`, clip.duration, tracks));
      if (ONCE.has(clip.name as Clip)) {
        action.setLoop(THREE.LoopOnce, 1);
        action.clampWhenFinished = true;
      }
      actions.set(`${clip.name} ${part}`, action);
    }
  }
  const current: Partial<Record<Part, THREE.AnimationAction>> = {};
  const base = { clip: 'idle' as Clip, speed: 1 };
  const held: Partial<Record<Part, { clip: Clip; speed: number }>> = {};

  function apply(part: Part, restart: boolean) {
    const { clip, speed } = held[part] ?? base;
    const next = actions.get(`${clip} ${part}`);
    if (!next) return;
    next.timeScale = speed;
    const previous = current[part];
    if (next === previous) {
      if (restart) next.reset().play();
      return;
    }
    next.reset().setEffectiveWeight(1);
    next.play();
    if (previous) next.crossFadeFrom(previous, 0.18, false);
    current[part] = next;
  }

  // Find where in the run the legs are furthest apart: a jump while running holds that stride.
  const run = actions.get('run legs');
  const feet = ['foot_l', 'foot_r'].map((n) => model.getObjectByName(n)!);
  const halfStride = run ? run.getClip().duration / 2 : 1;
  let stride = 0;
  if (run) {
    run.play();
    for (let t = 0, widest = 0; t < halfStride; t += halfStride / 24) {
      mixer.setTime(t);
      model.updateMatrixWorld(true);
      const [a, b] = feet.map((f) => model.worldToLocal(f.getWorldPosition(new THREE.Vector3())));
      if (Math.abs(a.z - b.z) > widest) {
        widest = Math.abs(a.z - b.z);
        stride = t;
      }
    }
    mixer.stopAllAction();
    mixer.setTime(0);
  }

  // Extra bending laid over the motion. The unbent pose is put back before the mixer next runs.
  const limbs = [
    ...['thigh', 'calf', 'foot', 'upperarm'].flatMap((n) => ['l', 'r'].map((side) => [n, `${n}_${side}`])),
    ['spine', 'spine_02'],
  ].map(([kind, name]) => ({ kind, bone: model.getObjectByName(name)!, saved: new THREE.Quaternion() }));
  let bent = false;
  let knees = 0;
  let arms = 0;
  let spine = 0;
  function applyBend() {
    const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(root.getWorldQuaternion(new THREE.Quaternion()));
    const turn = new THREE.Quaternion();
    const parent = new THREE.Quaternion();
    for (const limb of limbs) {
      limb.saved.copy(limb.bone.quaternion);
      const angle = limb.kind === 'thigh' ? knees : limb.kind === 'calf' ? -2 * knees : limb.kind === 'foot' ? knees
        : limb.kind === 'spine' ? spine : arms;
      if (!angle) continue;
      limb.bone.parent!.getWorldQuaternion(parent);
      turn.setFromAxisAngle(axis, angle);
      limb.bone.quaternion.premultiply(parent.clone().invert().multiply(turn).multiply(parent));
    }
    bent = true;
  }

  return {
    play(clip, speed = 1, restart = false) {
      base.clip = clip;
      base.speed = speed;
      for (const part of PARTS) if (!held[part]) apply(part, restart);
    },
    hold(part, clip, speed = 1, restart = false) {
      if (clip) held[part] = { clip, speed };
      else delete held[part];
      apply(part, restart);
    },
    update(dt) {
      if (bent) for (const limb of limbs) limb.bone.quaternion.copy(limb.saved);
      bent = false;
      mixer.update(dt);
      if (knees || arms || spine) applyBend();
    },
    toStride() {
      if (!run || current.legs !== run) return halfStride / 2;
      return (((stride - run.time) % halfStride) + halfStride) % halfStride;
    },
    bend(k, a, s = 0) {
      knees = k;
      arms = a;
      spine = s;
    },
    length: (clip) => actions.get(`${clip} body`)?.getClip().duration ?? 1,
    stop() {
      mixer.stopAllAction();
      for (const part of PARTS) {
        delete current[part];
        delete held[part];
      }
      knees = arms = spine = 0;
    },
  };
}

/** A rotting or unearthly version of a person: tints, blood, glowing eyes. */
export interface Corruption {
  skin: string; // washed over the living skin
  cloth: string; // colour of the ragged clothes
  eyes: number;
  blood: number; // splashes
  ghost?: boolean;
}

const images = new Map<string, Promise<HTMLImageElement>>();
function image(url: string): Promise<HTMLImageElement> {
  let found = images.get(url);
  if (!found) {
    const img = new Image();
    img.src = BASE + url;
    found = img.decode().then(() => img);
    images.set(url, found);
    found.catch(() => images.delete(url));
  }
  return found;
}

function canvas(size: number) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  return c;
}

function texture(source: HTMLImageElement | HTMLCanvasElement, colour = true): THREE.Texture {
  const t = source instanceof HTMLImageElement ? new THREE.Texture(source) : new THREE.CanvasTexture(source);
  t.flipY = false; // glTF texture coordinates
  if (colour) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.needsUpdate = true;
  return t;
}

/** Fine vertical streaks that give the modelled spikes the look of gelled hair. */
function strandTexture(): THREE.Texture {
  const c = canvas(512);
  const g = c.getContext('2d')!;
  let seed = 11;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.fillStyle = '#9a9a9a';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 2600; i++) {
    const shade = Math.floor(40 + random() * 215);
    g.fillStyle = `rgba(${shade},${shade},${shade},0.55)`;
    g.fillRect(random() * 512, random() * 512 - 100, 0.6 + random() * 1.6, 60 + random() * 260);
  }
  // Darker at the roots.
  const fade = g.createLinearGradient(0, 0, 0, 512);
  fade.addColorStop(0, 'rgba(0,0,0,0.5)');
  fade.addColorStop(0.45, 'rgba(0,0,0,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 512, 512);
  const t = texture(c);
  t.wrapS = THREE.RepeatWrapping;
  return t;
}

/** Washed black cotton fleece. */
function fleeceTexture(): THREE.Texture {
  const c = canvas(512);
  const g = c.getContext('2d')!;
  let seed = 23;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  g.fillStyle = '#29282c';
  g.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 22000; i++) {
    const shade = Math.floor(20 + random() * 44);
    g.fillStyle = `rgba(${shade},${shade},${shade + 2},0.6)`;
    g.fillRect(random() * 512, random() * 512, 2, 2);
  }
  const t = texture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(6, 6);
  return t;
}

/** Edging colour for each product. */
const TRIM: Record<string, number> = {
  'black-zip-up': 0x302e34,
  'leopard-print-waffle-hoodie': 0x26211f,
  'kori-henley': 0x6f6f70,
  'grey-wash-hoodie': 0xc4c3c3,
  'kori-music-jeans': 0x2f3c40,
  'fleece-drawstring-straight-leg-sweatpants': 0x1d1c1f,
  'grey-wash-sweatpants': 0xc4c3c3,
  'kori-distressed-tank': 0x2a282c,
  'kori-flared-sweatpants': 0x101118,
};

/** A solid colour, visible only where the grey mask is white. */
function inked(mask: HTMLImageElement, size: number, colour: string, strength: number): HTMLCanvasElement {
  const c = canvas(size);
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(mask, 0, 0, size, size);
  const data = g.getImageData(0, 0, size, size);
  const rgb = new THREE.Color(colour).getHex(); // sRGB, as the canvas expects
  for (let i = 0; i < data.data.length; i += 4) {
    data.data[i + 3] = data.data[i] * strength;
    data.data[i] = (rgb >> 16) & 255;
    data.data[i + 1] = (rgb >> 8) & 255;
    data.data[i + 2] = rgb & 255;
  }
  g.putImageData(data, 0, 0);
  return c;
}

export interface Character extends Animator {
  root: THREE.Group; // faces -z, feet at the origin
  headHeight: number; // of the head joint, for framing the camera
  apply(look: Look, bare?: boolean): Promise<void>;
  corrupt(how: Corruption): void;
  /** Another body sharing this one's look, with its own motion. */
  spawn(): Animator & { root: THREE.Group };
  /** A named joint, for putting things in hands. */
  bone(name: string): THREE.Object3D;
  setOpacity(opacity: number): void;
  dispose(): void;
}

export async function loadCharacter(sex: Look['sex']): Promise<Character> {
  const gltf = await new GLTFLoader().loadAsync(`${BASE}${sex}.glb`);
  const model = gltf.scene;
  model.rotation.y = Math.PI;
  const root = new THREE.Group();
  root.add(model);

  const [topMap, topNormal, shoeMap, shoeNormal, longMap, browMap, lashMap] = await Promise.all(
    ['top.jpg', 'top_normal.jpg', 'shoes.jpg', 'shoes_normal.jpg', 'hair_long.png', 'brows.png', 'lashes.png'].map((f) =>
      image(`${sex}/${f}`).catch(() => null),
    ),
  );
  const standard = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
  const maybe = (img: HTMLImageElement | null, colour = true) => (img ? texture(img, colour) : null);
  const strands = strandTexture();
  const fabric = fleeceTexture();
  const logo = await image('../../assets/kori_logo_white.png');
  const neckline = sex === 'female' ? await image(`${sex}/top_alpha.png`) : null;
  const skinCanvas = canvas(2048);
  const skinTexture = texture(skinCanvas);
  const cards = (img: HTMLImageElement | null) =>
    standard({ map: maybe(img), transparent: true, alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.7 });

  const materials = {
    skin: standard({ map: skinTexture, roughness: 0.62 }),
    top: standard({ map: maybe(topMap), normalMap: maybe(topNormal, false), roughness: 0.9, side: THREE.DoubleSide, alphaMap: maybe(neckline, false), alphaTest: neckline ? 0.5 : 0 }),
    shoes: standard({ map: maybe(shoeMap), normalMap: maybe(shoeNormal, false), roughness: 0.55 }),
    eyes: standard({ roughness: 0.15, alphaTest: 0.5 }),
    brows: cards(browMap),
    lashes: cards(lashMap),
    hairlong: cards(longMap),
    hair: standard({ map: strands, roughness: 0.42, metalness: 0.05, side: THREE.DoubleSide }),
    steel: standard({ color: 0xd7d9e2, roughness: 0.22, metalness: 0.9 }),
    // Your logo file, exactly as supplied.
    logo: standard({
      map: maybe(logo), emissive: 0x555555, emissiveMap: maybe(logo), // keeps the print reading as white
      transparent: true, alphaTest: 0.35, roughness: 0.85, side: THREE.DoubleSide,
    }),
  };

  // One cloth and one edging material per product.
  const wardrobe: Record<string, THREE.MeshStandardMaterial> = {};
  await Promise.all(
    WARDROBE.map(async ({ id }) => {
      const cloth = standard({ roughness: 0.94, side: THREE.DoubleSide });
      if (id === 'black-zip-up') {
        cloth.map = cloth.bumpMap = fabric;
        cloth.bumpScale = 1.2;
      } else {
        const map = texture(await image(`wear/${id}.jpg`));
        if (id === 'leopard-print-waffle-hoodie') {
          map.wrapS = map.wrapT = THREE.MirroredRepeatWrapping;
          cloth.bumpMap = fabric;
          cloth.bumpScale = 1;
          cloth.color.setScalar(0.95);
        }
        cloth.map = map;
        // Pale washes burn out under the lights unless they are held back a little.
        if (id.startsWith('grey-wash')) cloth.color.setScalar(0.82);
      }
      wardrobe[`wear_${id}`] = cloth;
      wardrobe[`trim_${id}`] = standard({ color: TRIM[id], roughness: 0.9 });
    }),
  );

  // A tiny environment so metal has something to reflect, even in the dark house.
  const sheen = canvas(64);
  const sg = sheen.getContext('2d')!;
  const sky = sg.createLinearGradient(0, 0, 0, 64);
  sky.addColorStop(0, '#d8d8f0');
  sky.addColorStop(0.5, '#4a3858');
  sky.addColorStop(1, '#161018');
  sg.fillStyle = sky;
  sg.fillRect(0, 0, 64, 64);
  const env = new THREE.CanvasTexture(sheen);
  env.mapping = THREE.EquirectangularReflectionMapping;
  env.colorSpace = THREE.SRGBColorSpace;
  materials.steel.envMap = env;

  const meshes: THREE.SkinnedMesh[] = [];
  model.traverse((o) => {
    const mesh = o as THREE.SkinnedMesh;
    if (!mesh.isMesh) return;
    meshes.push(mesh);
    mesh.frustumCulled = false; // animated bounds are not tracked
    const name = (mesh.material as THREE.Material).name as keyof typeof materials;
    mesh.material = materials[name] ?? wardrobe[name] ?? materials.skin;
  });
  // A mesh with several parts loads as a group, so match on the parent's name too.
  const named = (mesh: THREE.Object3D) => (mesh.name || mesh.parent?.name || '').replace(/_\d+$/, '');

  // Back accessories hang from the upper spine. Both things below are measured while still standing,
  // before any motion plays: the holder's place on the bone, and the shape of everything wearable.
  root.updateMatrixWorld(true);
  const holder = new THREE.Group();
  model.getObjectByName('spine_03')!.attach(holder);
  const neck = model.getObjectByName('neck_01')!.getWorldPosition(new THREE.Vector3()).y;
  const wide = Math.abs(model.getObjectByName('upperarm_l')!.getWorldPosition(new THREE.Vector3()).x) / 0.16;
  const surfaces = new Map<THREE.SkinnedMesh, Float32Array>();
  const point = new THREE.Vector3();
  for (const mesh of meshes) {
    if (/^(eyes|brows|lashes|shoes|pierce_)/.test(named(mesh))) continue;
    const kept: number[] = [];
    for (let i = 0; i < mesh.geometry.getAttribute('position').count; i++) {
      mesh.getVertexPosition(i, point).applyMatrix4(mesh.matrixWorld);
      if (Math.abs(point.x) < 0.24 && point.y > neck - 0.85 && point.y < neck + 0.35) kept.push(point.x, point.y, point.z);
    }
    surfaces.set(mesh, new Float32Array(kept));
  }
  let gear: Gear | null = null;
  const everything = () => [...Object.values(materials), ...Object.values(wardrobe), ...(gear?.materials ?? [])];

  /** Rebuilds what is on the back around the outfit and hair now showing. */
  function carry(look: Look) {
    if (gear) {
      holder.remove(gear.root);
      gear.dispose();
      gear = null;
    }
    if (look.back === 'none') return;
    const worn: Worn = { cloth: [], hair: [] };
    for (const [mesh, points] of surfaces) if (mesh.visible) (named(mesh).startsWith('hair_') ? worn.hair : worn.cloth).push(points);
    gear = createGear(look.back, worn, neck, wide, logo, materials.steel);
    holder.add(gear.root);
  }

  const motion = animate(root, model, gltf.animations);

  let version = 0;
  async function apply(look: Look, bare = false) {
    const mine = ++version;
    const skin = SKINS.find((s) => s.id === look.skin)!;
    const overlays: [string, string, number][] = [];
    const stubble = look.hair === 'crop' ? 0.75 : look.hair === 'long' ? 0.25 : 0.45;
    overlays.push(['scalp', new THREE.Color(look.hairColour).lerp(new THREE.Color('#191416'), 0.9).getStyle(), stubble]);
    for (const area of look.tattoos) overlays.push([area, '#16232f', 0.84]);
    if (look.makeup.includes('eyeliner')) overlays.push(['eyeliner', '#08060a', 0.9]);
    if (look.makeup.includes('nails')) overlays.push(['nails', '#0a080c', 0.97]);

    const [base, eye, ...masks] = await Promise.all([
      image(`${sex}/skin_${skin.base}.jpg`),
      image(`eyes/${look.eyes}.png`),
      ...overlays.map(([name]) => image(`${sex}/mask_${name}.png`)),
    ]);
    if (mine !== version) return; // a newer choice arrived while loading

    const g = skinCanvas.getContext('2d')!;
    g.globalCompositeOperation = 'source-over';
    g.drawImage(base, 0, 0, 2048, 2048);
    g.globalCompositeOperation = 'multiply';
    g.fillStyle = skin.tint;
    g.fillRect(0, 0, 2048, 2048);
    g.globalCompositeOperation = 'source-over';
    overlays.forEach(([name, colour, strength], i) => {
      const size = name === 'scalp' ? 1024 : 2048;
      g.drawImage(inked(masks[i], size, colour, strength), 0, 0, 2048, 2048);
    });
    skinTexture.needsUpdate = true;

    materials.eyes.map?.dispose();
    materials.eyes.map = texture(eye);
    materials.eyes.needsUpdate = true;
    materials.hair.color.set(look.hairColour);
    materials.hairlong.color.set(look.hairColour);
    materials.brows.color.set(look.hairColour).lerp(new THREE.Color('#0e0a0a'), 0.75);
    materials.lashes.color.set('#0a0708');

    const weights: Record<string, number> = {};
    if (look.face !== 'natural') weights[look.face] = 1;
    for (const mesh of meshes) {
      const dictionary = mesh.morphTargetDictionary;
      if (dictionary && mesh.morphTargetInfluences) {
        for (const [key, index] of Object.entries(dictionary)) mesh.morphTargetInfluences[index] = weights[key] ?? 0;
      }
      const name = named(mesh);
      if (name.startsWith('hair_')) mesh.visible = name === `hair_${look.hair}`;
      else if (name.startsWith('pierce_')) mesh.visible = (look.piercings as string[]).includes(name.slice(7));
      // Only the male body has a bare-chest view (there is no skin under the female top).
      else if (name.startsWith('wear_')) {
        const worn = (id: string) => name.startsWith(`wear_${id}_`);
        mesh.visible = worn(look.bottom) || (worn(look.top) && !bare);
      } else if (name === 'bottom') mesh.visible = look.bottom === 'basic';
      else if (name === 'top') mesh.visible = look.top === 'basic' && !(bare && look.sex === 'male');
      // Skin under the plain tee shows when something else is worn over that area.
      else if (name === 'body_under') mesh.visible = look.sex === 'male' && (bare || look.top !== 'basic');
      else if (name === 'body_arms') mesh.visible = look.top === 'kori-distressed-tank';
      else if (name === 'body_collar') mesh.visible = look.top !== 'basic';
    }
    carry(look);
  }

  root.updateMatrixWorld(true);
  const headHeight = model.getObjectByName('head')?.getWorldPosition(new THREE.Vector3()).y ?? 1.55;

  function corrupt(how: Corruption) {
    let seed = how.blood * 71 + 13;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const splash = (g: CanvasRenderingContext2D, size: number, count: number) => {
      for (let i = 0; i < count; i++) {
        const x = random() * size;
        const y = random() * size;
        const r = size * (0.008 + random() ** 2 * 0.07);
        const spot = g.createRadialGradient(x, y, 0, x, y, r);
        const dried = random() < 0.65 ? '62,3,3' : '22,24,12';
        spot.addColorStop(0, `rgba(${dried},0.95)`);
        spot.addColorStop(0.6, `rgba(${dried},0.6)`);
        spot.addColorStop(1, `rgba(${dried},0)`);
        g.fillStyle = spot;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
    };

    // Dead skin: the living colour is replaced, keeping its light and shade.
    const g = skinCanvas.getContext('2d')!;
    g.globalCompositeOperation = 'color';
    g.fillStyle = how.skin;
    g.fillRect(0, 0, 2048, 2048);
    g.globalCompositeOperation = 'source-over';
    splash(g, 2048, how.blood * 2);
    skinTexture.needsUpdate = true;

    const rags = canvas(512);
    const r = rags.getContext('2d')!;
    r.fillStyle = how.cloth;
    r.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 9000; i++) {
      r.fillStyle = random() < 0.5 ? 'rgba(0,0,0,0.3)' : 'rgba(255,240,210,0.09)';
      r.fillRect(random() * 512, random() * 512, 2, 2 + random() * 6);
    }
    splash(r, 512, how.blood);
    const cloth = texture(rags);
    cloth.wrapS = cloth.wrapT = THREE.RepeatWrapping;
    materials.top.map = materials.shoes.map = cloth;
    materials.eyes.emissive.setHex(how.eyes);

    // Two points of light for eyes, fixed to the head so they follow it.
    root.updateMatrixWorld(true);
    const head = model.getObjectByName('head')!;
    const dot = canvas(64);
    const d = dot.getContext('2d')!;
    const shine = d.createRadialGradient(32, 32, 0, 32, 32, 32);
    shine.addColorStop(0, '#ffffff');
    shine.addColorStop(0.25, 'rgba(255,255,255,0.8)');
    shine.addColorStop(1, 'rgba(255,255,255,0)');
    d.fillStyle = shine;
    d.fillRect(0, 0, 64, 64);
    const glint = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(dot), color: how.eyes, blending: THREE.AdditiveBlending, depthWrite: false });
    for (const side of [-0.032, 0.032]) {
      const eye = new THREE.Sprite(glint);
      const at = head.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(side, 0.068, -0.125));
      eye.position.copy(head.worldToLocal(at));
      eye.scale.setScalar(0.045);
      head.add(eye);
    }

    for (const m of [...Object.values(materials), ...Object.values(wardrobe)]) {
      m.needsUpdate = true;
      if (!how.ghost) continue;
      if (m !== materials.eyes) m.emissive.setHex(0x30587a);
      m.emissiveMap = null;
      m.transparent = true;
      m.opacity = 0.45;
      m.depthWrite = false;
    }
  }

  return {
    root,
    headHeight,
    apply,
    corrupt,
    ...motion,
    spawn() {
      const body = new THREE.Group();
      const copy = clone(model);
      // Hair and outfits that are not worn are left out altogether.
      const hidden: THREE.Object3D[] = [];
      copy.traverse((o) => {
        if (!o.visible) hidden.push(o);
        else if ((o as THREE.Mesh).isMesh) o.frustumCulled = false;
      });
      for (const o of hidden) o.removeFromParent();
      body.add(copy);
      return { root: body, ...animate(body, copy, gltf.animations) };
    },
    bone: (name) => model.getObjectByName(name)!,
    setOpacity(opacity) {
      root.visible = opacity > 0.05;
      for (const material of everything() as THREE.MeshStandardMaterial[]) {
        const cutout = material.alphaTest > 0 && material !== materials.eyes && material !== materials.top;
        material.depthWrite = opacity >= 0.99 || cutout;
        const faded = opacity < 1;
        if (material.transparent !== (faded || cutout)) {
          material.transparent = faded || cutout;
          material.needsUpdate = true;
        }
        material.opacity = opacity;
      }
    },
    dispose() {
      motion.stop();
      for (const mesh of meshes) mesh.geometry.dispose();
      gear?.dispose();
      for (const m of [...Object.values(materials), ...Object.values(wardrobe)]) {
        m.map?.dispose();
        m.normalMap?.dispose();
        m.dispose();
      }
      env.dispose();
    },
  };
}
