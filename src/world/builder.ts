// Collects boxes by material and merges them, so the whole house is a handful of draw calls.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Box } from './physics';

export class Builder {
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(material: THREE.Material, geometry: THREE.BufferGeometry): void {
    const list = this.parts.get(material) ?? [];
    list.push(geometry);
    this.parts.set(material, list);
  }

  /** A box whose texture repeats every `tile` metres. */
  /** With `floor` given, textures on the upright faces start at that height. */
  box(material: THREE.Material, b: Box, tile = 2, floor?: number): void {
    const w = b.x1 - b.x0;
    const h = b.y1 - b.y0;
    const d = b.z1 - b.z0;
    if (w <= 0 || h <= 0 || d <= 0) return;
    const geometry = new THREE.BoxGeometry(w, h, d);
    const uv = geometry.getAttribute('uv') as THREE.BufferAttribute;
    // Faces come in the order +x, -x, +y, -y, +z, -z with four corners each.
    const faces = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
    for (let i = 0; i < uv.count; i++) {
      const [u, v] = faces[Math.floor(i / 4)];
      const face = Math.floor(i / 4);
      const lift = floor !== undefined && face !== 2 && face !== 3 ? (b.y0 - floor) / tile : 0;
      uv.setXY(i, (uv.getX(i) * u) / tile, (uv.getY(i) * v) / tile + lift);
    }
    geometry.translate(b.x0 + w / 2, b.y0 + h / 2, b.z0 + d / 2);
    this.add(material, geometry);
  }

  /** Box given by its base centre and size. */
  block(material: THREE.Material, x: number, y: number, z: number, w: number, h: number, d: number): void {
    this.box(material, { x0: x - w / 2, x1: x + w / 2, y0: y, y1: y + h, z0: z - d / 2, z1: z + d / 2 });
  }

  build(parent: THREE.Object3D): void {
    for (const [material, list] of this.parts) {
      const flat = list.map((g) => (g.index ? g.toNonIndexed() : g));
      parent.add(new THREE.Mesh(mergeGeometries(flat), material));
    }
  }
}
