// A garment waiting to be found: hovering, turning, glowing and humming.
import * as THREE from 'three';
import * as audio from '../audio';
import { softDot } from '../world/grime';
import type { Position } from '../world/physics';
import type { LightSource } from '../world/scene';

const REACH = 1.7;
const HOVER = 1.55; // height of the garment's middle above the floor
const SIZE = 1.15;
const GLOW = 1.6;
const TAKING = 0.8; // seconds the pick-up lasts
const MOTES = 90;

export function createCollectible(scene: THREE.Scene, garment: THREE.Group, at: Position, lights: LightSource[]) {
  const root = new THREE.Group();
  root.position.set(at.x, at.y, at.z);
  scene.add(root);
  const hover = new THREE.Group();
  hover.add(garment);
  root.add(hover);

  const additive = { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending } as const;
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot('132,150,255'), opacity: 0.3, ...additive }));
  halo.scale.set(1.7, 2, 1);
  const pool = new THREE.Mesh(new THREE.PlaneGeometry(1.7, 1.7).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map: softDot('120,140,255'), opacity: 0.5, ...additive }));
  pool.position.y = 0.025;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.52, 0.55, 48).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xb9c4ff, opacity: 0.55, ...additive }));
  ring.position.y = 0.035;
  root.add(halo, pool, ring);

  const dots = new Float32Array(MOTES * 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(dots, 3));
  const motes = new THREE.Points(geometry, new THREE.PointsMaterial({ map: softDot('210,220,255'), size: 0.055, opacity: 0.85, ...additive }));
  motes.frustumCulled = false;
  root.add(motes);

  const lamp: LightSource = { position: new THREE.Vector3(at.x, at.y + HOVER + 0.2, at.z + 0.7), color: 0xaab8ff, intensity: GLOW, flicker: false };
  lights.push(lamp);

  const hum = audio.createHum();
  let time = 0;
  let taking = 0; // seconds into the pick-up
  let taken = false;

  const distance = (p: Position) => Math.hypot(p.x - at.x, p.z - at.z);

  return {
    get taken() {
      return taken || taking > 0;
    },
    within(player: Position) {
      return !this.taken && Math.abs(player.y - at.y) < 1.5 && distance(player) < REACH;
    },
    take() {
      if (this.taken) return;
      taking = 1e-4;
      audio.collected();
    },
    silence() {
      hum.set(0);
    },
    /** Gone without the pick-up playing (developer shortcut only). */
    remove() {
      taken = true;
      root.visible = false;
      lamp.intensity = 0;
      hum.set(0);
    },
    reset() {
      taken = false;
      taking = 0;
      root.visible = true;
      lamp.intensity = GLOW;
      garment.scale.setScalar(SIZE);
    },
    get at() {
      return at;
    },
    /** Returns true on the step the pick-up animation finishes. */
    update(dt: number, player: Position, eye: THREE.Vector3): boolean {
      time += dt;
      if (taken) return false;
      const t = taking / TAKING;
      hover.position.y = HOVER + Math.sin(time * 1.7) * 0.07 + t * t * 0.5;
      hover.rotation.y += dt * (0.65 + t * 14);
      garment.scale.setScalar(SIZE * Math.max(0.01, 1 - t ** 3));
      // The glow sits just behind the garment, seen from wherever you are, so it never washes it out.
      halo.position.set(at.x - eye.x, 0, at.z - eye.z).setLength(0.45).setY(hover.position.y);
      halo.material.opacity = 0.26 + Math.sin(time * 2.6) * 0.06 + t * 0.5;
      ring.scale.setScalar(1 + Math.sin(time * 2.1) * 0.06 + t * 1.4);
      for (let i = 0; i < MOTES; i++) {
        const rise = (time * (0.12 + (i % 7) * 0.018) + i / MOTES) % 1;
        const angle = i * 2.4 + time * (0.3 + (i % 5) * 0.07);
        const radius = (0.28 + (i % 11) * 0.03) * (1 - rise * 0.4) * (1 + t * 2);
        dots.set([Math.cos(angle) * radius, 0.1 + rise * 2, Math.sin(angle) * radius], i * 3);
      }
      geometry.attributes.position.needsUpdate = true;

      // Louder as you get nearer; floors muffle it.
      const away = distance(player) + Math.abs(player.y - at.y) * 3;
      hum.set(taking ? 0 : Math.max(0, 1 - away / 13) ** 2);

      if (!taking) return false;
      taking += dt;
      if (taking < TAKING) return false;
      taken = true;
      taking = 0;
      root.visible = false;
      lamp.intensity = 0;
      return true;
    },
  };
}
