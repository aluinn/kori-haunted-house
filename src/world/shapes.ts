// Small geometry helpers for the architecture and furniture.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/** A pointed gothic arch outline, `width` wide, straight up to `spring`, standing on y = 0. */
export function arch(width: number, spring: number, base = 0, point = 1): THREE.Shape {
  const half = width / 2;
  const rise = width * 0.62 * point;
  const s = new THREE.Shape();
  s.moveTo(-half, base);
  s.lineTo(half, base);
  s.lineTo(half, spring);
  s.quadraticCurveTo(half * 0.96, spring + rise * 0.68, 0, spring + rise);
  s.quadraticCurveTo(-half * 0.96, spring + rise * 0.68, -half, spring);
  s.closePath();
  return s;
}

/** An extruded outline, centred front to back, with the texture repeating every `tile` metres. */
export function extrude(shape: THREE.Shape, depth: number, tile = 2, bevel = 0): THREE.BufferGeometry {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth: depth - bevel * 2, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel,
    bevelSegments: 2, curveSegments: 10,
  });
  g.translate(0, 0, -(depth - bevel * 2) / 2);
  const uv = g.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / tile, uv.getY(i) / tile);
  return g;
}

/** A turned profile: [radius, height] pairs from the bottom up. */
export function turned(profile: [number, number][], sides = 10): THREE.BufferGeometry {
  return new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), sides);
}

/** A box with softened edges, standing on (x, y, z). */
export function soft(w: number, h: number, d: number, x: number, y: number, z: number, radius = 0.06): THREE.BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, 3, Math.min(radius, w / 2.1, h / 2.1, d / 2.1)).translate(x, y + h / 2, z);
}

/** A rod between two points. */
export function rod(a: THREE.Vector3, b: THREE.Vector3, radius: number, sides = 6): THREE.BufferGeometry {
  const length = a.distanceTo(b);
  const g = new THREE.CylinderGeometry(radius, radius, length, sides, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()));
  return g.translate((a.x + b.x) / 2, (a.y + b.y) / 2, (a.z + b.z) / 2);
}
