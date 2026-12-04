// Shows the current objective on screen and a soft shaft of light where it leads.
import * as THREE from 'three';
import * as audio from '../audio';
import type { Position } from '../world/physics';
import { newProgress, OBJECTIVES, stepObjectives } from './objectives';

export function createObjectives(scene: THREE.Scene) {
  const box = document.getElementById('objective')!;
  const [count, title, hint] = ['b', 'strong', 'span'].map((tag) => box.querySelector(tag)!);

  const marker = new THREE.Group();
  const glow = (opacity: number) => new THREE.MeshBasicMaterial({
    color: 0xffd58a, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.45, 2.6, 20, 1, true), glow(0.055));
  shaft.position.y = 1.3;
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 32).rotateX(-Math.PI / 2), glow(0.5));
  ring.position.y = 0.03;
  marker.add(shaft, ring);
  scene.add(marker);

  let progress = newProgress();
  let time = 0;

  function show() {
    const current = OBJECTIVES[progress.step];
    count.textContent = current ? `Objective ${progress.step + 1} of ${OBJECTIVES.length}` : 'All objectives done';
    title.textContent = current?.title ?? 'You survived the house';
    hint.textContent = current?.hint ?? '';
    marker.visible = !!current;
    if (current) marker.position.set(current.spot.x, current.spot.y, current.spot.z);
  }

  return {
    reset() {
      progress = newProgress();
      show();
    },
    /** Returns a message when something has just been completed. */
    update(dt: number, player: Position, armed: boolean, finishedRun: boolean): string | null {
      time += dt;
      ring.scale.setScalar(1 + Math.sin(time * 2.4) * 0.08);
      const done = stepObjectives(progress, player, armed, finishedRun);
      if (!done) return null;
      audio.pickupSound();
      show();
      return progress.step === OBJECTIVES.length ? 'All objectives done · you survived' : `Done · ${done.title}`;
    },
    get step() {
      return progress.step;
    },
  };
}
