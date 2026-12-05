// The storm: overcast sky, rain, splashes, drifting fog and lightning.
import * as THREE from 'three';
import * as audio from '../audio';
import { settings } from '../settings';
import { HOUSE, LEVELS, FLOOR_HEIGHT } from './layout';

const EAVES = LEVELS.upper + FLOOR_HEIGHT;
const RAIN_DROPS = 11000; // the most any graphics level draws
const SPLASHES = 1100;
const BOX = 36; // rain is drawn in a box of this size around the camera

export const FOG_COLOUR = 0x111a24;

export interface Weather {
  group: THREE.Group;
  flash: number; // 0..1, current lightning brightness
  update(dt: number, camera: THREE.Camera, indoors: number): void;
  setDetail(rain: number, splashes: number, mist: number): void;
}

// True when a point is under the roof, so rain stops there.
const SHELTERED = `
  bool sheltered(vec3 p) {
    return p.x > ${(HOUSE.x0 - 0.3).toFixed(2)} && p.x < ${(HOUSE.x1 + 0.3).toFixed(2)} &&
      p.z > ${(HOUSE.z0 - 0.3).toFixed(2)} && p.z < ${(HOUSE.z1 + 0.3).toFixed(2)} && p.y < ${EAVES.toFixed(2)};
  }
`;

function random(seed: number) {
  return () => (seed = (seed * 16807) % 2147483647) / 2147483647;
}

function sky() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: { time: { value: 0 }, flash: { value: 0 } },
    vertexShader: `varying vec3 v;
      void main() { v = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: `varying vec3 v; uniform float time; uniform float flash;
      float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
      float noise(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
      }
      float cloud(vec2 p) {
        float sum = 0.0, amp = 0.55;
        for (int i = 0; i < 5; i++) { sum += noise(p) * amp; p *= 2.1; amp *= 0.5; }
        return sum;
      }
      void main() {
        vec2 p = v.xz / (v.y + 0.22) * 1.7;
        float c = cloud(p + vec2(time * 0.035, time * 0.012));
        c = smoothstep(0.25, 0.85, c + 0.25 * cloud(p * 2.3 - time * 0.05) - 0.12);
        vec3 col = mix(vec3(0.030, 0.043, 0.064), vec3(0.15, 0.175, 0.23), c);
        col = mix(vec3(0.067, 0.102, 0.141), col, smoothstep(0.0, 0.25, v.y));
        col += flash * vec3(0.55, 0.6, 0.8) * (0.25 + c) * smoothstep(-0.05, 0.3, v.y);
        gl_FragColor = vec4(col, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(180, 32, 16), material);
  mesh.renderOrder = -2;
  mesh.frustumCulled = false;
  return { mesh, material };
}

function rain() {
  const next = random(5);
  const position = new Float32Array(RAIN_DROPS * 6);
  const end = new Float32Array(RAIN_DROPS * 2);
  for (let i = 0; i < RAIN_DROPS; i++) {
    const p = [next() * BOX, next() * 20, next() * BOX];
    position.set([...p, ...p], i * 6);
    end[i * 2 + 1] = 1;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('tail', new THREE.BufferAttribute(end, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: { value: 0 }, centre: { value: new THREE.Vector3() }, flash: { value: 0 } },
    vertexShader: `attribute float tail; uniform float time; uniform vec3 centre; varying float alpha;
      ${SHELTERED}
      void main() {
        vec3 p = position;
        p.y = mod(p.y - time * 15.0, 20.0);
        // Wrap the box so it always surrounds the camera.
        p.xz = centre.xz + mod(p.xz - centre.xz + time * vec2(1.6, 0.5), ${BOX.toFixed(1)}) - ${(BOX / 2).toFixed(1)};
        bool dry = sheltered(p);
        p += tail * vec3(0.06, 0.5, 0.02);
        vec4 mv = viewMatrix * vec4(p, 1.0);
        alpha = dry ? 0.0 : (0.34 - tail * 0.22) * smoothstep(0.4, 2.0, -mv.z);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `uniform float flash; varying float alpha;
      void main() { if (alpha <= 0.001) discard; gl_FragColor = vec4(vec3(0.62, 0.72, 0.88) + flash * 0.3, alpha); }`,
  });
  const lines = new THREE.LineSegments(geometry, material);
  lines.frustumCulled = false;
  return { lines, material };
}

function splashes() {
  const next = random(17);
  const position = new Float32Array(SPLASHES * 3);
  const phase = new Float32Array(SPLASHES);
  for (let i = 0; i < SPLASHES; i++) {
    position.set([next() * 24, 0.03, next() * 24], i * 3);
    phase[i] = next();
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
  geometry.setAttribute('phase', new THREE.BufferAttribute(phase, 1));
  const material = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { time: { value: 0 }, centre: { value: new THREE.Vector3() }, scale: { value: 600 } },
    vertexShader: `attribute float phase; uniform float time; uniform vec3 centre; uniform float scale; varying float life;
      ${SHELTERED}
      void main() {
        life = fract(time * 2.4 + phase);
        vec3 p = position;
        float hop = floor(time * 2.4 + phase);
        p.xz = centre.xz + mod(p.xz + hop * vec2(7.31, 3.17) - centre.xz, 24.0) - 12.0;
        vec4 mv = viewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = sheltered(p) ? 0.0 : scale * (0.04 + life * 0.1) / max(-mv.z, 1.0);
      }`,
    fragmentShader: `varying float life;
      void main() {
        vec2 c = (gl_PointCoord - 0.5) * vec2(2.0, 5.0); // flattened ring on the ground
        float ring = 1.0 - smoothstep(0.0, 0.35, abs(length(c) - 0.8));
        if (ring <= 0.01) discard;
        gl_FragColor = vec4(0.7, 0.8, 0.95, ring * (1.0 - life) * 0.55);
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  return { points, material };
}

function softDot(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  fade.addColorStop(0, 'rgba(255,255,255,0.8)');
  fade.addColorStop(0.5, 'rgba(255,255,255,0.3)');
  fade.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, 128, 128);
  return new THREE.CanvasTexture(c);
}

export function createWeather(): Weather {
  const group = new THREE.Group();
  const dome = sky();
  const drops = rain();
  const rings = splashes();
  group.add(dome.mesh, drops.lines, rings.points);

  // Banks of low fog that drift across the grounds.
  const next = random(29);
  const dot = softDot();
  const BANKS = 34;
  const banks = Array.from({ length: Math.round(BANKS * 1.3) }, () => {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: dot, color: 0x5b6b80, transparent: true, opacity: 0.13, depthWrite: false }),
    );
    let x = (next() - 0.5) * 70;
    let z = next() * 90 - 25;
    // Keep fog out of the house.
    if (Math.abs(x) < 17 && z < 4 && z > -22) z = 5 + next() * 55;
    if (Math.abs(x) < 4) x += x < 0 ? -4 : 4;
    sprite.position.set(x, 0.7 + next() * 0.8, z);
    sprite.scale.set(9 + next() * 8, 2.4 + next() * 1.6, 1);
    group.add(sprite);
    return { sprite, x, speed: 0.15 + next() * 0.35 };
  });

  let time = 0;
  let strike = -1; // seconds since the current lightning strike
  let wait = 5 + Math.random() * 5;

  const weather: Weather = {
    group,
    flash: 0,
    setDetail(drop, splash, mist) {
      drops.lines.geometry.setDrawRange(0, drop * 2);
      rings.points.geometry.setDrawRange(0, splash);
      banks.forEach(({ sprite }, i) => {
        sprite.visible = i < Math.round(BANKS * mist);
        // Fewer banks are thicker, so the night hides just as much.
        sprite.material.opacity = 0.13 / Math.min(1, mist) ** 0.9;
      });
    },
    update(dt, camera, indoors) {
      time += dt;
      wait -= dt;
      if (wait <= 0) {
        wait = 15 + Math.random() * 20;
        strike = 0;
        const near = Math.random();
        audio.rumble(0.3 + (1 - near) * 1.8, (0.45 + near * 0.55) * (1 - indoors * 0.45));
      }
      let flash = 0;
      if (strike >= 0) {
        strike += dt;
        // Reduce flashing: one slow soft glow instead of a double strike.
        if (settings.reduceFlashing) flash = strike < 1.4 ? 0.18 * Math.sin((strike / 1.4) * Math.PI) : 0;
        else if (strike < 0.14) flash = 1 - strike / 0.14;
        else if (strike > 0.28 && strike < 0.75) flash = 0.75 * (1 - (strike - 0.28) / 0.47);
        if (strike > 1.5) strike = -1;
      }
      this.flash = flash;
      dome.mesh.position.copy(camera.position);
      dome.material.uniforms.time.value = time;
      dome.material.uniforms.flash.value = flash;
      drops.material.uniforms.time.value = time;
      drops.material.uniforms.flash.value = flash;
      drops.material.uniforms.centre.value.copy(camera.position);
      rings.material.uniforms.time.value = time;
      rings.material.uniforms.centre.value.copy(camera.position);
      rings.material.uniforms.scale.value = window.innerHeight * 0.8;
      for (const bank of banks) bank.sprite.position.x = ((bank.x + time * bank.speed + 35) % 70) - 35;
    },
  };
  return weather;
}
