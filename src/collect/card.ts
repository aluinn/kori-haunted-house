// The card shown when you collect a piece: a turning 3D preview, its name and the shop button.
import * as THREE from 'three';
import type { ClothingItem } from '../config';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

export function createCard() {
  const card = $('card');
  let renderer: THREE.WebGLRenderer | null = null;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 10);
  camera.position.set(0, 0.01, 1.9);
  const turntable = new THREE.Group();
  const key = new THREE.DirectionalLight(0xfff2e4, 1.5);
  key.position.set(1, 1.2, 2);
  const back = new THREE.DirectionalLight(0xaab4e8, 1.5);
  back.position.set(-1.5, 0.5, -1.5);
  const sky = new THREE.HemisphereLight(0xb8c4e0, 0x2a2224, 1.1);
  scene.add(turntable, key, back, sky);
  let raf = 0;
  let last = 0;
  let angle = 0;

  function frame(now: number) {
    angle += Math.min(0.05, (now - last) / 1000) * 0.7;
    last = now;
    turntable.rotation.y = Math.sin(angle * 0.5) * 0.35 + (angle % (Math.PI * 2));
    renderer!.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }

  return {
    show(item: ClothingItem, garment: THREE.Group) {
      if (!renderer) {
        renderer = new THREE.WebGLRenderer({ canvas: $<HTMLCanvasElement>('card-view'), antialias: true, alpha: true });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
        renderer.setSize(360, 400, false);
        camera.aspect = 0.9;
        camera.updateProjectionMatrix();
      }
      const copy = garment.clone();
      // Fit the whole piece in the card, long legs included.
      copy.scale.setScalar(1);
      copy.position.set(0, 0, 0);
      const height = new THREE.Box3().setFromObject(copy).getSize(new THREE.Vector3()).y;
      copy.scale.setScalar(Math.min(1, 0.9 / height));
      // Pale cloth needs far less light, or the wash and prints bleach out.
      key.intensity = back.intensity = item.pale ? 0.55 : 1.5;
      sky.intensity = item.pale ? 0.45 : 1.1;
      turntable.clear();
      turntable.add(copy);
      $('card-name').textContent = item.name;
      $<HTMLAnchorElement>('card-shop').href = item.url;
      $('card-shop').hidden = !item.url;
      card.hidden = false;
      $('card-close').focus();
      angle = 0;
      last = performance.now();
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(frame);
    },
    hide() {
      card.hidden = true;
      cancelAnimationFrame(raf);
    },
  };
}
