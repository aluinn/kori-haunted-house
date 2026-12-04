// The ~8 second flight from the woods to the mansion, ending behind the player.
import * as THREE from 'three';

export const CINEMATIC_SECONDS = 8.5;
/** From this fraction onwards the camera is pulling back, and the character may appear. */
export const REVEAL_AT = 0.8;

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

export function createCinematic(endPosition: THREE.Vector3, endTarget: THREE.Vector3) {
  const eye = new THREE.CatmullRomCurve3(
    [v(-0.6, 3.6, 74), v(1.2, 2.5, 55), v(-0.9, 2.2, 37), v(0, 2.2, 21), v(0, 2.2, 14), v(-2.6, 2.1, 10), v(-0.8, 2.3, 8.2), v(0.9, 2.8, 14), endPosition],
    false, 'centripetal',
  );
  const aim = new THREE.CatmullRomCurve3(
    [v(0, 3, 55), v(0, 2.6, 36), v(0, 2.8, 16), v(0, 3, 4), v(-3, 2.4, 2), v(-7, 0.8, 5), v(0, 5.4, 0), v(0, 4, 0), endTarget],
    false, 'centripetal',
  );
  return (camera: THREE.PerspectiveCamera, progress: number) => {
    const t = Math.min(1, Math.max(0, progress));
    // Ease in and out gently, keeping the middle of the flight steady.
    const u = t * 0.35 + (t * t * (3 - 2 * t)) * 0.65;
    camera.position.copy(eye.getPoint(u));
    camera.lookAt(aim.getPoint(u));
  };
}
