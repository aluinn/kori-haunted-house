// Puts the pieces, the key and the cage into the house and runs the hunt each frame.
import * as THREE from 'three';
import * as audio from '../audio';
import { ITEMS, KEY_SPOT, type ClothingItem } from '../config';
import { softDot } from '../world/grime';
import type { Box, Position } from '../world/physics';
import type { LightSource } from '../world/scene';
import { createCollectible } from './collectible';
import { createGarment } from './garment';
import { complete, escaped, mission, newMission, spotOf } from './mission';
import { unlock } from './unlocks';

const CAGE = 0.75; // half width
const CAGE_HEIGHT = 2.5;

const iron = new THREE.MeshStandardMaterial({ color: 0x3a3a42, roughness: 0.45, metalness: 0.8, emissive: 0x0a0a0e });
const brass = new THREE.MeshStandardMaterial({ color: 0xc79a3c, roughness: 0.3, metalness: 0.85, emissive: 0x4a3408 });

function bar(from: THREE.Vector3, to: THREE.Vector3, radius: number): THREE.Mesh {
  const along = to.clone().sub(from);
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, along.length(), 6), iron);
  mesh.position.copy(from).addScaledVector(along, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize());
  return mesh;
}

function createCage(): { root: THREE.Group; bars: THREE.Group } {
  const root = new THREE.Group();
  const bars = new THREE.Group();
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  for (let o = -CAGE; o <= CAGE + 0.01; o += CAGE / 3) {
    for (const [x, z] of [[o, CAGE], [o, -CAGE], [CAGE, o], [-CAGE, o]]) bars.add(bar(v(x, 0, z), v(x, CAGE_HEIGHT, z), 0.018));
  }
  for (const y of [0.08, 1.15, CAGE_HEIGHT]) {
    for (const s of [-CAGE, CAGE]) {
      bars.add(bar(v(-CAGE, y, s), v(CAGE, y, s), 0.028), bar(v(s, y, -CAGE), v(s, y, CAGE), 0.028));
    }
  }
  const lock = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.2, 0.08), brass);
  lock.position.set(0, 1.1, CAGE + 0.04);
  const shackle = new THREE.Mesh(new THREE.TorusGeometry(0.06, 0.015, 8, 16, Math.PI), brass);
  shackle.position.set(0, 1.2, CAGE + 0.04);
  bars.add(lock, shackle);
  root.add(bars);
  return { root, bars };
}

function createKey(): THREE.Group {
  const key = new THREE.Group();
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.018, 8, 20), brass);
  ring.position.y = 0.11;
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.2, 8), brass);
  shaft.position.y = -0.05;
  key.add(ring, shaft);
  for (const y of [-0.14, -0.09]) {
    const tooth = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.025, 0.02), brass);
    tooth.position.set(0.04, y, 0);
    key.add(tooth);
  }
  const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot('255,200,90'), transparent: true, opacity: 0.3, depthWrite: false, blending: THREE.AdditiveBlending }));
  glow.scale.setScalar(0.7);
  key.add(glow);
  return key;
}

export interface HuntStep {
  prompt?: string; // shown while in reach of something
  banner?: string; // a mission pop-up
  collected?: { item: ClothingItem; garment: THREE.Group };
  ambush?: boolean;
  escaped?: boolean;
}

export async function createHunt(scene: THREE.Scene, lights: LightSource[], solids: Box[], blockers: Box[]) {
  const pieces = await Promise.all(
    ITEMS.map(async (item) => {
      const garment = await createGarment(item);
      return { item, garment, thing: createCollectible(scene, garment, spotOf(item.hide), lights), sprung: false };
    }),
  );
  const caged = pieces.find((p) => p.item.hide.guard === 'cage');
  const cage = createCage();
  const cageBox: Box = { x0: 0, x1: 0, y0: 0, y1: 0, z0: 0, z1: 0 };
  if (caged) {
    const at = spotOf(caged.item.hide);
    cage.root.position.set(at.x, at.y, at.z);
    Object.assign(cageBox, { x0: at.x - CAGE, x1: at.x + CAGE, y0: at.y, y1: at.y + CAGE_HEIGHT, z0: at.z - CAGE, z1: at.z + CAGE });
    scene.add(cage.root);
  }
  const key = createKey();
  const keyAt = spotOf(KEY_SPOT);
  scene.add(key);
  lights.push({ position: new THREE.Vector3(keyAt.x, keyAt.y + 1.2, keyAt.z + 0.3), color: 0xffc060, intensity: 1.4, flicker: false });

  let state = newMission();
  let sinking = 0; // how far the cage has dropped, 0..1
  let time = 0;

  const flat = (a: Position, b: Position) => (Math.abs(a.y - b.y) < 1.5 ? Math.hypot(a.x - b.x, a.z - b.z) : Infinity);
  const keyInReach = (p: Position) => !!caged && !state.hasKey && flat(p, keyAt) < 1.7;
  const cageInReach = (p: Position) => !!caged && !state.cageOpen && flat(p, spotOf(caged.item.hide)) < CAGE + 1;
  const sealed = (piece: (typeof pieces)[number]) => piece === caged && !state.cageOpen;
  const pieceInReach = (p: Position) => pieces.find((piece) => !sealed(piece) && piece.thing.within(p));

  function reset() {
    state = newMission();
    sinking = 0;
    for (const piece of pieces) {
      piece.thing.reset();
      piece.sprung = false;
    }
    for (const list of [solids, blockers]) {
      const at = list.indexOf(cageBox);
      if (at >= 0) list.splice(at, 1);
      if (caged) list.push(cageBox);
    }
    cage.bars.position.y = 0;
    cage.root.visible = !!caged;
    key.visible = !!caged;
  }
  reset();

  return {
    reset,
    get state() {
      return state;
    },
    get text() {
      return mission(state);
    },
    /** Pieces still to find, for the maps. */
    get remaining() {
      return pieces.filter((p) => !state.found.includes(p.item.id)).map((p) => spotOf(p.item.hide));
    },
    silence() {
      for (const piece of pieces) piece.thing.silence();
    },
    /** E pressed. True if the hunt used it. */
    interact(player: Position): { used: boolean; message?: string } {
      const piece = pieceInReach(player);
      if (piece) {
        piece.thing.take();
        return { used: true };
      }
      if (keyInReach(player)) {
        state.hasKey = true;
        key.visible = false;
        audio.keySound();
        return { used: true, message: 'A brass key · it opens the cage in the music room' };
      }
      if (cageInReach(player)) {
        if (!state.hasKey) {
          audio.dryClick();
          return { used: true, message: 'Locked · find the key' };
        }
        state.cageOpen = true;
        for (const list of [solids, blockers]) {
          const at = list.indexOf(cageBox);
          if (at >= 0) list.splice(at, 1);
        }
        audio.cage();
        return { used: true, message: 'The cage opens' };
      }
      return { used: false };
    },
    update(dt: number, from: Position, player: Position, eye: THREE.Vector3): HuntStep {
      const step: HuntStep = {};
      time += dt;
      if (!state.entered && player.y > -1 && player.z < -0.5 && Math.abs(player.x) < 4) {
        state.entered = true;
        step.banner = 'Find the lost collection';
      }
      key.position.set(keyAt.x, keyAt.y + 1.1 + Math.sin(time * 2) * 0.06, keyAt.z);
      key.rotation.y = time * 1.4;
      if (state.cageOpen && sinking < 1) {
        sinking = Math.min(1, sinking + dt * 0.7);
        cage.bars.position.y = -(CAGE_HEIGHT + 0.1) * sinking * sinking;
        if (sinking === 1) cage.root.visible = false;
      }
      for (const piece of pieces) {
        if (piece.thing.update(dt, player, eye)) {
          state.found.push(piece.item.id);
          unlock(piece.item.id);
          step.collected = { item: piece.item, garment: piece.garment };
          step.banner = complete(state) ? 'Escape through the front door' : `${state.found.length} of ${ITEMS.length} found`;
        }
        if (piece.item.hide.guard === 'ambush' && !piece.sprung && !piece.thing.taken && flat(player, spotOf(piece.item.hide)) < 3.2) {
          piece.sprung = step.ambush = true;
        }
      }
      const near = pieceInReach(player);
      if (near) step.prompt = `E · Collect the ${near.item.name}`;
      else if (keyInReach(player)) step.prompt = 'E · Take the key';
      else if (cageInReach(player)) step.prompt = state.hasKey ? 'E · Unlock the cage' : 'Locked · find the key';
      step.escaped = escaped(state, from, player);
      return step;
    },
    /** Developer tests only: jump straight to having everything. */
    grant() {
      state.found = ITEMS.map((item) => item.id);
    },
    /** Developer tests only: everything done except the piece at the end of the death run. */
    skipToLast(last: string) {
      reset();
      for (const piece of pieces) {
        if (piece.item.id === last) continue;
        state.found.push(piece.item.id);
        piece.sprung = true;
        piece.thing.remove();
      }
      state.entered = state.hasKey = state.cageOpen = true;
      key.visible = cage.root.visible = false;
      for (const list of [solids, blockers]) {
        const at = list.indexOf(cageBox);
        if (at >= 0) list.splice(at, 1);
      }
    },
  };
}
