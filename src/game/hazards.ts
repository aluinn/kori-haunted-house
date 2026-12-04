// The falling beams, chandeliers and cabinets themselves.
import * as THREE from 'three';
import * as audio from '../audio';
import { Builder } from '../world/builder';
import { softDot } from '../world/grime';
import { LEVELS } from '../world/layout';
import type { Box, Position } from '../world/physics';
import { rod, soft, turned } from '../world/shapes';
import { debris, FALL_SECONDS, standing, stepTrap, TRAP_DAMAGE, TRAPS, type Trap, type TrapState } from './traps';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

const wood = new THREE.MeshStandardMaterial({ color: 0x2c1c12, roughness: 0.85 });
const panel = new THREE.MeshStandardMaterial({ color: 0x3d2718, roughness: 0.75 });
const brass = new THREE.MeshStandardMaterial({ color: 0x8a6a30, roughness: 0.4, metalness: 0.8, emissive: 0x140e04 });
const iron = new THREE.MeshStandardMaterial({ color: 0x1c1a1e, roughness: 0.5, metalness: 0.7 });

/** The model, placed so that `part` can be moved to make it fall. */
function build(t: Trap): { root: THREE.Group; part: THREE.Group } {
  const root = new THREE.Group();
  const part = new THREE.Group();
  const b = new Builder();
  root.position.set(t.x, LEVELS[t.level], t.z);
  if (t.kind === 'beam') {
    b.add(wood, soft(t.span, 0.32, 0.3, 0, 0, 0, 0.03));
    // Splintered ends and a couple of snapped boards.
    for (const s of [-1, 1]) {
      for (let i = 0; i < 4; i++) b.add(panel, rod(v(s * t.span / 2, 0.06 + i * 0.07, -0.1 + i * 0.06), v(s * (t.span / 2 + 0.2 + (i % 2) * 0.15), 0.05 + i * 0.09, -0.08 + i * 0.05), 0.022, 4));
      b.add(iron, soft(0.09, 0.36, 0.34, s * t.span * 0.28, -0.02, 0, 0.008));
    }
  } else if (t.kind === 'chandelier') {
    b.add(brass, new THREE.TorusGeometry(0.5, 0.035, 8, 32).rotateX(Math.PI / 2).translate(0, 0.18, 0));
    b.add(brass, turned([[0, 0], [0.09, 0.08], [0.05, 0.2], [0.1, 0.3], [0.03, 0.45]], 10));
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const at = v(Math.cos(a) * 0.5, 0.18, Math.sin(a) * 0.5);
      b.add(brass, rod(v(0, 0.22, 0), at, 0.016));
      b.add(iron, rod(at, at.clone().add(v(0, 0.2, 0)), 0.022, 6));
    }
    b.add(iron, rod(v(0, 0.4, 0), v(0.06, 0.95, 0), 0.015));
  } else {
    // A tall cabinet, built from its hinge edge so it can tip over it.
    const away = -t.toward * 0.55 / 2;
    b.add(panel, soft(0.55, 2.2, t.span, away, 0, 0, 0.03));
    for (const z of [-t.span / 4, t.span / 4]) {
      for (const y of [0.18, 1.2]) b.add(wood, soft(0.05, 0.85, t.span / 2 - 0.14, away + t.toward * 0.29, y, z, 0.015));
      b.add(brass, new THREE.SphereGeometry(0.03, 8, 6).translate(away + t.toward * 0.33, 1.1, z * 0.25));
    }
    b.add(wood, soft(0.66, 0.1, t.span + 0.1, away, 2.16, 0, 0.02));
    part.position.x = t.toward * 0.55 / 2;
  }
  b.build(part);
  part.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = o.receiveShadow = true;
  });
  root.add(part);
  return { root, part };
}

export interface Hazards {
  reset(): void;
  /** Returns the damage done to the player on this step. */
  update(dt: number, player: Position): number;
}

export function createHazards(scene: THREE.Scene, solids: Box[], blockers: Box[]): Hazards {
  const dust = new THREE.SpriteMaterial({ map: softDot('140,128,108'), transparent: true, depthWrite: false });
  const items = TRAPS.map((trap) => {
    const model = build(trap);
    scene.add(model.root);
    const motes = Array.from({ length: 10 }, () => {
      const sprite = new THREE.Sprite(dust.clone());
      sprite.visible = false;
      scene.add(sprite);
      return sprite;
    });
    return { state: { trap, state: 'idle', clock: 0 } as TrapState, ...model, motes, puff: 0, added: [] as Box[] };
  });

  function solid(item: (typeof items)[number], b: Box | null) {
    for (const old of item.added) {
      for (const list of [solids, blockers]) {
        const at = list.indexOf(old);
        if (at >= 0) list.splice(at, 1);
      }
    }
    item.added = [];
    if (!b) return;
    solids.push(b);
    if (!b.low) blockers.push(b);
    item.added = [b];
  }

  /** Dust shaken loose, or thrown up. */
  function scatter(item: (typeof items)[number], height: number) {
    const area = debris(item.state.trap);
    item.puff = 1;
    item.motes.forEach((m, i) => {
      m.visible = true;
      m.position.set(area.x0 + ((i * 0.37) % 1) * (area.x1 - area.x0), LEVELS[item.state.trap.level] + height + (i % 3) * 0.08, area.z0 + ((i * 0.61) % 1) * (area.z1 - area.z0));
    });
  }

  function pose(item: (typeof items)[number]) {
    const { trap, state, clock } = item.state;
    const fallen = state === 'down' ? 1 : state === 'falling' ? Math.min(1, clock / FALL_SECONDS) ** 2 : 0;
    const shake = state === 'warning' ? Math.sin(clock * 55) * 0.012 : 0;
    if (trap.kind === 'cabinet') item.part.rotation.z = -trap.toward * (fallen * Math.PI / 2 + shake * 2);
    else {
      const high = trap.kind === 'beam' ? 3.0 : 2.35;
      item.part.position.set(shake, high * (1 - fallen), 0);
      item.part.rotation.z = trap.kind === 'beam' ? fallen * 0.02 + shake * 0.4 : fallen * 0.22 + shake * 2;
      item.part.rotation.y = trap.kind === 'beam' ? fallen * 0.015 : 0;
    }
  }

  function reset() {
    for (const item of items) {
      item.state.state = 'idle';
      item.state.clock = item.puff = 0;
      for (const m of item.motes) m.visible = false;
      solid(item, standing(item.state.trap));
      pose(item);
    }
  }
  reset();

  return {
    reset,
    update(dt, player) {
      let damage = 0;
      for (const item of items) {
        for (const event of stepTrap(item.state, player, dt)) {
          if (event === 'warn') {
            audio.creak();
            scatter(item, 2.9);
          } else if (event === 'crash') {
            audio.crash();
            solid(item, debris(item.state.trap));
            scatter(item, 0.2);
          } else damage += TRAP_DAMAGE;
        }
        if (item.state.state !== 'idle') pose(item);
        if (item.puff > 0) {
          item.puff -= dt * 0.8;
          for (const m of item.motes) {
            m.position.y -= dt * (item.state.state === 'down' ? -0.3 : 1.4);
            m.scale.setScalar(0.25 + (1 - item.puff) * 0.7);
            m.material.opacity = Math.max(0, item.puff * 0.7);
            m.visible = item.puff > 0;
          }
        }
      }
      return damage;
    },
  };
}
