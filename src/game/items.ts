// The torch, the weapons and the things you pick up, modelled in code.
// Each points along +z with the hand at the origin, except the axe, whose handle runs along +y.
import * as THREE from 'three';
import { Builder } from '../world/builder';
import { extrude, rod, soft, turned } from '../world/shapes';
import type { PickupKind, WeaponId } from './combat';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const std = (color: number, roughness: number, metalness = 0, emissive = 0) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness, emissive });

const gunmetal = std(0x34363c, 0.38, 0.7, 0x07070a);
const darksteel = std(0x1b1c20, 0.5, 0.6, 0x040405);
const polymer = std(0x17171a, 0.75, 0.05, 0x040404);
const walnut = std(0x4a2a17, 0.6, 0, 0x0b0502);
const ash = std(0x8a6a45, 0.65, 0, 0x0d0905);
const edge = std(0xb9bec6, 0.25, 0.9, 0x14161a);
const red = std(0x6e1012, 0.5, 0.2, 0x140203);
const brass = std(0xa8843c, 0.3, 0.85, 0x151005);
const card = std(0x57492f, 0.9, 0, 0x100d08);
const enamel = std(0xcfc6b0, 0.45, 0.1, 0x201d16);
const lens = new THREE.MeshBasicMaterial({ color: 0xfff2cf });

/** A cylinder lying along z. */
const barrel = (radius: number, from: number, to: number, y = 0, x = 0) => rod(v(x, y, from), v(x, y, to), radius, 12);
const box = (w: number, h: number, d: number, x: number, y: number, z: number, r = 0.006) => soft(w, h, d, x, y - h / 2, z, r);
const slanted = (w: number, h: number, d: number, y: number, z: number, tilt: number) =>
  soft(w, h, d, 0, -h / 2, 0, 0.008).rotateX(tilt).translate(0, y, z);

function model(build: (b: Builder) => void): THREE.Group {
  const b = new Builder();
  build(b);
  const group = new THREE.Group();
  b.build(group);
  return group;
}

export interface Torch { root: THREE.Group; lens: THREE.Mesh; tip: THREE.Vector3 }

export function createTorch(): Torch {
  const root = model((b) => {
    b.add(gunmetal, barrel(0.021, -0.11, 0.09));
    for (const z of [-0.07, -0.045, -0.02, 0.005]) b.add(darksteel, barrel(0.0235, z, z + 0.012));
    b.add(gunmetal, turned([[0.022, 0], [0.037, 0.05], [0.037, 0.075]], 16).rotateX(Math.PI / 2).translate(0, 0, 0.085));
    b.add(darksteel, barrel(0.0235, -0.125, -0.11));
    b.add(red, box(0.012, 0.008, 0.022, 0, 0.024, 0.04));
  });
  const glass = new THREE.Mesh(new THREE.CircleGeometry(0.033, 16), lens);
  glass.position.z = 0.1605;
  root.add(glass);
  return { root, lens: glass, tip: v(0, 0, 0.19) };
}

export interface WeaponModel { root: THREE.Group; muzzle: THREE.Vector3 }

export function createWeapon(id: WeaponId): WeaponModel {
  if (id === 'pistol') {
    return {
      muzzle: v(0, 0.055, 0.2),
      root: model((b) => {
        b.add(gunmetal, box(0.032, 0.04, 0.21, 0, 0.055, 0.075));
        b.add(darksteel, box(0.03, 0.022, 0.16, 0, 0.026, 0.07));
        b.add(polymer, slanted(0.031, 0.105, 0.045, -0.025, -0.004, 0.22));
        b.add(darksteel, barrel(0.009, 0.17, 0.188, 0.055));
        b.add(darksteel, new THREE.TorusGeometry(0.022, 0.004, 6, 14, Math.PI).rotateY(Math.PI / 2).rotateX(Math.PI).translate(0, 0.016, 0.045));
        for (const z of [-0.02, 0.17]) b.add(darksteel, box(0.008, 0.01, 0.01, 0, 0.08, z, 0.002));
        for (let z = -0.02; z < 0.01; z += 0.008) b.add(darksteel, box(0.034, 0.032, 0.003, 0, 0.056, z, 0.001));
      }),
    };
  }
  if (id === 'shotgun') {
    return {
      muzzle: v(0, 0.065, 0.66),
      root: model((b) => {
        b.add(gunmetal, barrel(0.016, 0.08, 0.65, 0.065));
        b.add(darksteel, barrel(0.014, 0.08, 0.52, 0.032));
        b.add(gunmetal, box(0.042, 0.075, 0.2, 0, 0.048, 0.02, 0.012));
        b.add(walnut, box(0.05, 0.048, 0.15, 0, 0.032, 0.32, 0.018));
        for (let z = 0.27; z < 0.38; z += 0.025) b.add(darksteel, box(0.052, 0.049, 0.006, 0, 0.032, z, 0.002));
        b.add(walnut, slanted(0.036, 0.11, 0.045, -0.02, -0.055, 0.6));
        b.add(walnut, slanted(0.036, 0.28, 0.075, -0.02, -0.21, 1.4));
        b.add(darksteel, slanted(0.038, 0.012, 0.11, -0.045, -0.35, -0.17));
        b.add(brass, box(0.006, 0.008, 0.008, 0, 0.086, 0.63, 0.002));
      }),
    };
  }
  if (id === 'smg') {
    return {
      muzzle: v(0, 0.05, 0.34),
      root: model((b) => {
        b.add(polymer, box(0.046, 0.075, 0.3, 0, 0.04, 0.06, 0.014));
        b.add(darksteel, barrel(0.012, 0.2, 0.33, 0.05));
        b.add(gunmetal, barrel(0.019, 0.21, 0.28, 0.05));
        b.add(polymer, slanted(0.033, 0.1, 0.045, -0.045, -0.012, 0.25));
        b.add(gunmetal, slanted(0.026, 0.17, 0.04, -0.075, 0.095, -0.14));
        b.add(polymer, slanted(0.03, 0.08, 0.032, -0.03, 0.175, -0.05));
        for (const x of [-0.016, 0.016]) b.add(darksteel, rod(v(x, 0.055, -0.09), v(x, 0.03, -0.27), 0.006, 6));
        b.add(darksteel, box(0.045, 0.09, 0.014, 0, 0.015, -0.27));
        b.add(darksteel, box(0.016, 0.018, 0.18, 0, 0.088, 0.05, 0.003));
      }),
    };
  }
  // Fire axe: grip at the origin, head at the top, blade facing +z.
  return {
    muzzle: v(0, 0.5, 0.1),
    root: model((b) => {
      b.add(ash, rod(v(0, -0.14, 0), v(0, 0.56, 0), 0.019, 8));
      b.add(darksteel, rod(v(0, -0.12, 0), v(0, 0.05, 0), 0.022, 8));
      const head = new THREE.Shape();
      head.moveTo(-0.05, 0.45);
      head.lineTo(0.05, 0.47);
      head.quadraticCurveTo(0.11, 0.45, 0.17, 0.39);
      head.quadraticCurveTo(0.2, 0.5, 0.17, 0.6);
      head.quadraticCurveTo(0.1, 0.56, 0.05, 0.55);
      head.lineTo(-0.05, 0.55);
      head.lineTo(-0.1, 0.5);
      head.closePath();
      b.add(red, extrude(head, 0.032).rotateY(-Math.PI / 2));
      b.add(edge, new THREE.TorusGeometry(0.15, 0.006, 5, 18, 1.2).rotateZ(-0.6).rotateY(-Math.PI / 2).translate(0, 0.495, 0.036));
    }),
  };
}

/** What lies on the floor waiting to be taken. */
export function createPickup(kind: PickupKind): THREE.Group {
  if (kind === 'ammo') {
    return model((b) => {
      b.add(card, soft(0.22, 0.12, 0.15, 0, 0, 0, 0.012));
      b.add(red, box(0.225, 0.035, 0.152, 0, 0.07, 0, 0.004));
      for (let i = 0; i < 5; i++) {
        const x = -0.08 + i * 0.04;
        b.add(brass, rod(v(x, 0.12, 0), v(x, 0.17, 0), 0.012, 8));
        b.add(darksteel, rod(v(x, 0.17, 0), v(x, 0.19, 0), 0.008, 8));
      }
    });
  }
  if (kind === 'health') {
    // A first aid tin. A plain red bar and bandage, not the protected red cross.
    return model((b) => {
      b.add(enamel, soft(0.3, 0.14, 0.2, 0, 0, 0, 0.025));
      b.add(red, box(0.305, 0.034, 0.205, 0, 0.075, 0, 0.004));
      b.add(darksteel, new THREE.TorusGeometry(0.055, 0.008, 6, 14, Math.PI).translate(0, 0.14, 0));
      b.add(brass, box(0.04, 0.03, 0.012, 0, 0.11, 0.104, 0.004));
    });
  }
  const weapon = createWeapon(kind).root;
  const laid = new THREE.Group();
  laid.add(weapon);
  if (kind === 'axe') weapon.rotation.set(0, 0, Math.PI / 2);
  else weapon.rotation.set(0, 0, Math.PI / 2); // on its side
  weapon.position.y = 0.04;
  return laid;
}
