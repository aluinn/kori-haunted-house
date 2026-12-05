// Draws the death run and its moving parts, and runs its rules each frame.
import * as THREE from 'three';
import * as audio from '../audio';
import { Builder } from '../world/builder';
import { GAUNTLET, LEVELS, SPAWN } from '../world/layout';
import type { Materials } from '../world/materials';
import type { Box, Position } from '../world/physics';
import type { LightSource } from '../world/scene';
import { rod, soft } from '../world/shapes';
import {
  BLADE, BLADES, bladeAt, CHECKPOINT, crusherBlocks, crusherBottom, CRUSHER, crusherBox, CRUSHERS, FINISH, FLOOR, inside, logComing, LOGS, logsAt,
  newRun, PITS, respawn, spikeHeight, SPIKES, START_LINE, stepRun, type Death,
} from './gauntlet';

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const MIDDLE = (GAUNTLET.x0 + GAUNTLET.x1) / 2;
const WIDTH = GAUNTLET.x1 - GAUNTLET.x0;

const DEATHS: Record<Death, string> = {
  blade: 'Cut down by a blade', pit: 'You fell', spikes: 'Spiked', crusher: 'Crushed', log: 'Flattened',
};

export interface GauntletStep { respawn?: Position; message?: string; finished?: boolean }

export function createGauntlet(scene: THREE.Scene, m: Materials, lights: LightSource[], solids: Box[]) {
  const iron = new THREE.MeshStandardMaterial({ color: 0x4a4a52, roughness: 0.35, metalness: 0.85, emissive: 0x08080a });
  const rust = new THREE.MeshStandardMaterial({ color: 0x5a2c1c, roughness: 0.7, metalness: 0.5 });
  const glow = new THREE.MeshBasicMaterial({ color: 0x8a1404 });
  const black = new THREE.MeshBasicMaterial({ color: 0x050202 });
  const ember = new THREE.MeshBasicMaterial({ color: 0xff5a1c });
  const timber = new THREE.MeshStandardMaterial({ color: 0x8a5a34, roughness: 0.8, emissive: 0x1c0e06 });
  // Firelight climbing the far side of a pit, so the drop can be seen from the approach.
  const shade = document.createElement('canvas');
  shade.width = 4;
  shade.height = 64;
  const pen = shade.getContext('2d')!;
  const rise = pen.createLinearGradient(0, 64, 0, 0);
  rise.addColorStop(0, '#ff7a20');
  rise.addColorStop(0.55, '#a81c06');
  rise.addColorStop(1, '#2a0402');
  pen.fillStyle = rise;
  pen.fillRect(0, 0, 4, 64);
  const heat = new THREE.CanvasTexture(shade);
  heat.colorSpace = THREE.SRGBColorSpace;
  const furnace = new THREE.MeshBasicMaterial({ map: heat });
  const b = new Builder();

  // Floor, broken by the pits.
  const edges = [GAUNTLET.z1, ...PITS.flatMap((p) => [p.near, p.far]), GAUNTLET.z0];
  for (let i = 0; i < edges.length; i += 2) {
    b.box(m.stone, { x0: GAUNTLET.x0, x1: GAUNTLET.x1, y0: FLOOR - 0.2, y1: FLOOR, z0: edges[i + 1], z1: edges[i] });
  }
  for (const p of PITS) {
    const depth = 2.4;
    const length = p.near - p.far;
    b.add(glow, new THREE.PlaneGeometry(WIDTH, length).rotateX(-Math.PI / 2).translate(MIDDLE, FLOOR - depth, (p.near + p.far) / 2));
    for (const z of [p.near + 0.05, p.far - 0.05]) b.box(black, { x0: GAUNTLET.x0, x1: GAUNTLET.x1, y0: FLOOR - depth, y1: FLOOR - 0.2, z0: z - 0.05, z1: z + 0.05 });
    for (const x of [GAUNTLET.x0, GAUNTLET.x1]) b.box(black, { x0: x - 0.05, x1: x + 0.05, y0: FLOOR - depth, y1: FLOOR - 0.2, z0: p.far, z1: p.near });
    b.add(furnace, new THREE.PlaneGeometry(WIDTH - 0.3, depth).translate(MIDDLE, FLOOR - depth / 2, p.far + 0.01));
    for (let x = GAUNTLET.x0 + 0.5; x < GAUNTLET.x1 - 0.3; x += 0.55) {
      b.add(black, new THREE.ConeGeometry(0.12, 1, 6).translate(x, FLOOR - depth + 0.5, p.far + 0.3));
    }
    for (const z of [p.near - 0.02, p.far + 0.02]) b.box(ember, { x0: GAUNTLET.x0 + 0.15, x1: GAUNTLET.x1 - 0.15, y0: FLOOR - 0.07, y1: FLOOR - 0.01, z0: z - 0.03, z1: z + 0.03 });
    for (const z of [p.near + 0.08, p.far - 0.08]) b.box(rust, { x0: GAUNTLET.x0, x1: GAUNTLET.x1, y0: FLOOR, y1: FLOOR + 0.02, z0: z - 0.07, z1: z + 0.07 });
    lights.push({ position: v(MIDDLE, FLOOR - 0.6, (p.near + p.far) / 2), color: 0xff3a10, intensity: 5, flicker: true });
  }
  b.box(m.ceiling, { x0: GAUNTLET.x0, x1: GAUNTLET.x1, y0: LEVELS.ground - 0.12, y1: LEVELS.ground - 0.02, z0: GAUNTLET.z0, z1: GAUNTLET.z1 });
  // Ribs, with a candle on alternate sides.
  for (let z = GAUNTLET.z1 - 3, i = 0; z > GAUNTLET.z0; z -= 5.5, i++) {
    for (const x of [GAUNTLET.x0 + 0.2, GAUNTLET.x1 - 0.2]) b.add(m.darkwood, soft(0.18, 3.4, 0.3, x, FLOOR, z, 0.03));
    b.add(m.darkwood, soft(WIDTH, 0.18, 0.3, MIDDLE, FLOOR + 3.3, z, 0.03));
    const x = i % 2 ? GAUNTLET.x0 + 0.38 : GAUNTLET.x1 - 0.38;
    b.add(m.iron, soft(0.2, 0.05, 0.2, x, FLOOR + 1.9, z, 0.01));
    b.add(m.wax, rod(v(x, FLOOR + 1.95, z), v(x, FLOOR + 2.15, z), 0.03, 8));
    b.add(m.flame, new THREE.SphereGeometry(0.035, 8, 6).scale(1, 2, 1).translate(x, FLOOR + 2.24, z));
    lights.push({ position: v(x, FLOOR + 2.3, z), color: 0xff8a3a, intensity: 5.5, flicker: true });
  }
  // Painted lines: where the run starts, the checkpoint and the finish.
  const line = new THREE.MeshBasicMaterial({ color: 0xb9ae90 });
  for (const z of [START_LINE, CHECKPOINT - 0.4, FINISH]) b.box(line, { x0: GAUNTLET.x0 + 0.2, x1: GAUNTLET.x1 - 0.2, y0: FLOOR, y1: FLOOR + 0.012, z0: z - 0.05, z1: z + 0.05 });
  // Iron frame round the way in.
  for (const x of [MIDDLE - 1.2, MIDDLE + 1.2]) b.add(iron, rod(v(x, FLOOR, GAUNTLET.z1 + 0.2), v(x, FLOOR + 2.8, GAUNTLET.z1 + 0.2), 0.07, 8));
  for (let x = MIDDLE - 1.1; x <= MIDDLE + 1.11; x += 0.27) b.add(iron, new THREE.ConeGeometry(0.05, 0.4, 6).rotateX(Math.PI).translate(x, FLOOR + 2.55, GAUNTLET.z1 + 0.2));
  lights.push({ position: v(MIDDLE, FLOOR + 2.4, GAUNTLET.z1 + 0.8), color: 0xff2a1a, intensity: 6, flicker: true });
  const still = new THREE.Group();
  b.build(still);
  scene.add(still);

  const moving = (build: (b: Builder) => void) => {
    const parts = new Builder();
    build(parts);
    const group = new THREE.Group();
    parts.build(group);
    group.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    scene.add(group);
    return group;
  };

  const blades = BLADES.map(({ z }) => {
    const g = moving((p) => {
      p.add(m.darkwood, rod(v(0, 0, 0), v(0, -BLADE.length, 0), 0.05, 8));
      p.add(iron, new THREE.CylinderGeometry(BLADE.radius + 0.2, BLADE.radius + 0.2, 0.06, 24, 1, false, -Math.PI / 2, Math.PI).rotateX(Math.PI / 2).translate(0, -BLADE.length + 0.1, 0));
      p.add(rust, new THREE.TorusGeometry(BLADE.radius + 0.2, 0.025, 6, 24, Math.PI).rotateZ(Math.PI).translate(0, -BLADE.length + 0.1, 0));
    });
    g.position.set(MIDDLE, FLOOR + BLADE.pivot, z);
    return g;
  });

  const spikes = SPIKES.map(({ near, far }) => {
    // The plate stays put; the spikes slide up through it.
    const plate = moving((p) => p.add(rust, soft(WIDTH - 0.2, 0.02, near - far, 0, 0, 0, 0.004)));
    plate.position.set(MIDDLE, FLOOR, (near + far) / 2);
    const g = moving((p) => {
      for (let x = -WIDTH / 2 + 0.35; x < WIDTH / 2 - 0.2; x += 0.38) {
        for (let z = -(near - far) / 2 + 0.2; z < (near - far) / 2; z += 0.38) p.add(iron, new THREE.ConeGeometry(0.06, 0.6, 6).translate(x, 0.3, z));
      }
    });
    g.position.set(MIDDLE, FLOOR - 0.65, (near + far) / 2);
    return g;
  });

  const crushers = CRUSHERS.map(({ z }) => {
    const g = moving((p) => {
      p.add(m.trimstone, soft(WIDTH - 0.3, CRUSHER.height, CRUSHER.depth, 0, 0, 0, 0.04));
      p.add(rust, soft(WIDTH - 0.25, 0.12, CRUSHER.depth + 0.05, 0, 0.12, 0, 0.02));
      for (let x = -WIDTH / 2 + 0.5; x < WIDTH / 2 - 0.4; x += 0.5) p.add(iron, new THREE.ConeGeometry(0.1, 0.18, 6).rotateX(Math.PI).translate(x, -0.08, 0));
    });
    g.position.set(MIDDLE, FLOOR + CRUSHER.raised, z);
    return g;
  });

  const logs = Array.from({ length: 3 }, () => moving((p) => {
    const length = WIDTH - 0.5;
    p.add(timber, new THREE.CylinderGeometry(LOGS.radius, LOGS.radius, length, 14).rotateZ(Math.PI / 2));
    for (const x of [-length / 2, length / 2]) p.add(iron, new THREE.TorusGeometry(LOGS.radius, 0.035, 6, 18).rotateY(Math.PI / 2).translate(x, 0, 0));
    for (let x = -length / 2 + 0.25; x < length / 2; x += 0.42) {
      for (let k = 0; k < 4; k++) {
        const a = (k / 4) * Math.PI * 2 + x * 2;
        p.add(iron, new THREE.ConeGeometry(0.04, 0.16, 5).translate(0, LOGS.radius + 0.06, 0).rotateX(a).translate(x, 0, 0));
      }
    }
  }));

  // Iron grates that come up over the pits once the run is beaten, so the way back is solid.
  const grates = PITS.map(({ near, far }) => {
    const g = moving((p) => {
      const length = near - far + 0.2;
      for (let x = -WIDTH / 2 + 0.15; x < WIDTH / 2; x += 0.32) p.add(iron, soft(0.09, 0.05, length, x, -0.04, 0, 0.008));
      for (const z of [-length / 2 + 0.1, 0, length / 2 - 0.1]) p.add(rust, soft(WIDTH - 0.1, 0.05, 0.1, 0, -0.06, z, 0.008));
    });
    g.position.set(MIDDLE, FLOOR, (near + far) / 2);
    g.visible = false;
    return g;
  });

  const clock = document.getElementById('run-clock')!;
  let run = newRun();
  let t = 0;
  let grace = 0;
  let finished = 0;
  let welcomed = false;
  let rest = 0; // 0 traps working, 1 all put away after a finished run
  const down = [false, false];
  const blocking: (Box | null)[] = [null, null];

  function block(i: number, on: boolean) {
    if (on === !!blocking[i]) return;
    if (on) solids.push((blocking[i] = crusherBox(i)));
    else {
      solids.splice(solids.indexOf(blocking[i]!), 1);
      blocking[i] = null;
    }
  }

  function pose(player: Position, dt: number) {
    // Beating the run shuts everything down: blades haul up into the roof, crushers lift,
    // spikes sink, logs stop and grates close the pits. Nothing is left in the way back.
    rest = run.done ? Math.min(1, rest + dt * 1.2) : 0;
    blades.forEach((g, i) => {
      const at = bladeAt(i, t);
      g.rotation.z = Math.atan2(at.x - MIDDLE, BLADE.pivot - at.y) * (1 - rest);
      g.position.y = FLOOR + BLADE.pivot + rest * 3.3;
    });
    spikes.forEach((g, i) => (g.position.y = FLOOR - 0.65 + spikeHeight(i, t) * 0.65 * (1 - rest)));
    crushers.forEach((g, i) => {
      const bottom = crusherBottom(i, t);
      g.position.y = FLOOR + THREE.MathUtils.lerp(bottom, CRUSHER.raised, rest);
      block(i, crusherBlocks(i, t, player.z, run.done));
      const low = !run.done && bottom < 1.6;
      if (low && !down[i] && inside(player) && Math.abs(player.z - CRUSHERS[i].z) < 9) audio.crash();
      down[i] = low;
    });
    const rolling = run.done ? [] : logsAt(t);
    logs.forEach((g, i) => {
      g.visible = i < rolling.length;
      if (!g.visible) return;
      g.position.set(MIDDLE, FLOOR + LOGS.radius, rolling[i]);
      g.rotation.x = rolling[i] / LOGS.radius;
    });
    // So that no log ever just appears in front of you, the next one drops out of the roof first.
    const coming = run.done ? null : logComing(t);
    const spare = logs[logs.length - 1]; // never rolling: there is only room for two at once
    if (coming !== null && rolling.length < logs.length) {
      spare.visible = true;
      spare.position.set(MIDDLE, FLOOR + LOGS.radius + 3.3 * (1 - coming ** 2), LOGS.from);
      spare.rotation.x = LOGS.from / LOGS.radius;
    }
    grates.forEach((g) => {
      g.visible = rest > 0;
      g.position.y = FLOOR - (1 - rest) * 0.9;
    });
  }

  /** Is this between the camera and the player, where it would only hide them? */
  const inTheWay = (z: number, player: Position, eyeZ: number) =>
    inside(player) && (z - player.z) * (eyeZ - player.z) > 0 && Math.abs(z - player.z) > 0.9 && Math.abs(z - player.z) < Math.abs(eyeZ - player.z) + 0.8;

  return {
    /** Call once the camera is placed. */
    clearView(player: Position, eyeZ: number) {
      blades.forEach((g, i) => (g.visible = !inTheWay(BLADES[i].z, player, eyeZ)));
      crushers.forEach((g, i) => (g.visible = !inTheWay(CRUSHERS[i].z, player, eyeZ)));
    },
    /** For developer tests: the trap clock and the state of the run. */
    peek: () => ({ t, ...run, walls: blocking.filter(Boolean).length }),
    reset() {
      run = newRun(run.best);
      t = grace = finished = 0;
      welcomed = false;
      clock.textContent = '';
      for (let i = 0; i < CRUSHERS.length; i++) block(i, false);
      pose(SPAWN, 0); // every trap back where a new run expects it
    },
    update(dt: number, player: Position, lift: number): GauntletStep {
      const step: GauntletStep = {};
      if (!run.done) t += dt; // the traps rest once you are through
      grace = Math.max(0, grace - dt);
      finished = Math.max(0, finished - dt);
      if (inside(player) && !welcomed) {
        welcomed = true;
        step.message = 'Death run · reach the far end · sprint and jump the pits';
      }
      if (!inside(player)) welcomed = false;
      pose(player, dt);
      const result = grace ? null : stepRun(run, player, lift, t, dt);
      if (result?.event === 'caught') {
        step.respawn = respawn(run);
        step.message = `${DEATHS[result.death!]} · back to the ${run.checkpoint ? 'checkpoint' : 'start'}`;
        grace = 1;
        audio.hurtSound();
      } else if (result?.event === 'checkpoint') step.message = 'Checkpoint';
      else if (result?.event === 'finish') {
        step.message = `You made it · ${run.time!.toFixed(1)} seconds · the traps are still · head back`;
        finished = 6;
        step.finished = true;
        audio.checkpoint();
      }
      const best = run.best === null ? '' : ` · best ${run.best.toFixed(1)}s`;
      const text = run.time !== null && (!run.done || finished) ? `${run.time.toFixed(1)}s${best}` : '';
      if (clock.textContent !== text) clock.textContent = text;
      return step;
    },
  };
}
