// The playable part: input, movement, third-person camera, lighting and the render loop.
import * as THREE from 'three';
import * as audio from '../audio';
import { settings } from '../settings';
import { buildCollision, cameraBlockers, HOUSE, roomAt, SPAWN } from '../world/layout';
import { fall, grounded, JUMP_SPEED, move, rayFraction, type Jump, type Position } from '../world/physics';
import { createWorld } from '../world/scene';
import { loadCharacter, type Character } from '../character/character';
import { loadLook } from '../character/look';
import { FOG_COLOUR } from '../world/weather';
import { CINEMATIC_SECONDS, createCinematic, REVEAL_AT } from './cinematic';

const WALK = 2;
const SPRINT = 5;
// Ground speed at which each stride looks planted, so feet do not slide.
const WALK_STRIDE = 1.5;
const RUN_STRIDE = 5.2;
const JUMP_ANIMATION = 2.1; // fits the push, tuck and drop into the time in the air
const LANDING = 0.22; // seconds the knees take the weight
const CAMERA_DISTANCE = 3.4;
const MAX_PIXEL_RATIO = 1.5; // sharp on Retina screens without halving the frame rate
const LIGHT_POOL = 10; // a fixed number keeps the frame rate steady

export interface Game {
  start(): Promise<void>; // new run: fly-through, then play from the gate in the saved look
  skipCinematic(): void;
  pause(): void;
  resume(): void;
  redress(): Promise<void>; // wear the saved look again without leaving the run
  stop(): void;
}

export interface GameEvents {
  pauseRequested(): void;
  roomChanged(name: string): void;
  cinematicEnded(): void;
}

export async function createGame(canvas: HTMLCanvasElement, events: GameEvents): Promise<Game> {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO));
  const world = await createWorld();
  const { scene, lights } = world;
  const collision = buildCollision();
  const blockers = cameraBlockers();
  const camera = new THREE.PerspectiveCamera(65, 1, 0.1, 400);
  const player = new THREE.Group();
  scene.add(player);
  let character: Character | null = null;
  let wearing = '';

  /** Loads (or re-dresses) the character chosen on the Customise screen. */
  async function dress() {
    const look = loadLook();
    if (wearing !== look.sex) {
      const next = await loadCharacter(look.sex);
      character?.dispose();
      player.clear();
      character = next;
      player.add(next.root);
      wearing = look.sex;
    }
    await character!.apply(look);
    character!.play('idle');
  }

  const fog = new THREE.Fog(FOG_COLOUR, 8, 62);
  scene.fog = fog;
  const ambient = new THREE.HemisphereLight(0x93a9cc, 0x3a3028, 1.9);
  const moonlight = new THREE.DirectionalLight(0xaebfe0, 1.2);
  moonlight.position.set(-6, 10, 8);
  const pool = Array.from({ length: LIGHT_POOL }, () => new THREE.PointLight(0xffffff, 0, 13, 1.6));
  const fill = new THREE.PointLight(0xc9b8ff, 1.2, 6, 1.6); // keeps the character readable
  scene.add(ambient, moonlight, fill, ...pool);

  const outdoorFog = new THREE.Color(FOG_COLOUR);
  const indoorFog = new THREE.Color(0x0c0810);
  const outdoorSky = new THREE.Color(0x93a9cc);
  const indoorSky = new THREE.Color(0xd6cbd6);
  const outdoorEarth = new THREE.Color(0x3a3028);
  const indoorEarth = new THREE.Color(0x66565c);
  let flight: { at: number; play: (camera: THREE.PerspectiveCamera, t: number) => void } | null = null;

  let position: Position = { ...SPAWN };
  let yaw = 0;
  let pitch = 0.12;
  let facing = 0;
  let indoors = 0; // eased 0..1
  let room = '';
  let running = false;
  let raf = 0;
  let last = 0;
  let time = 0;
  const keys = new Set<string>();
  let jump: Jump = { lift: 0, rise: 0 };
  let landing = 0;
  let pace = 0; // current speed, eased
  let heading = { x: 0, z: -1 };
  let lean = 0;

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!running) renderer.render(scene, camera);
  }

  function lockMouse() {
    // Rejects if asked again too soon after Esc; clicking the game tries again.
    Promise.resolve(canvas.requestPointerLock()).catch(() => {});
  }

  window.addEventListener('keydown', (e) => {
    if (!running) return;
    if (e.code === 'Escape' && !flight) events.pauseRequested();
    keys.add(e.code);
    // defaultPrevented: that press of Space was used to skip the opening flight.
    if (e.code === 'Space' && !e.repeat && !e.defaultPrevented && !flight && grounded(jump)) {
      e.preventDefault();
      jump = { lift: 0, rise: JUMP_SPEED };
      landing = 0;
    }
  });
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => running && events.pauseRequested());
  window.addEventListener('resize', resize);
  document.addEventListener('pointerlockchange', () => {
    if (document.pointerLockElement || !running) return;
    if (flight) endFlight();
    else events.pauseRequested();
  });
  canvas.addEventListener('click', () => {
    if (running && !document.pointerLockElement) lockMouse();
  });
  window.addEventListener('mousemove', (e) => {
    // Without mouse capture, dragging still turns the camera.
    if (!running || flight || !(document.pointerLockElement === canvas || e.buttons & 1)) return;
    yaw -= e.movementX * 0.0024;
    pitch = THREE.MathUtils.clamp(pitch + e.movementY * 0.002, -0.7, 1.1);
  });

  /** Where the camera sits behind a player standing at `at`. */
  function chase(at: Position) {
    const look = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const head = new THREE.Vector3(at.x, at.y + 1.7, at.z);
    // Look from just above the right shoulder, so the character does not hide what is ahead.
    const shoulder = new THREE.Vector3(at.x + Math.cos(yaw) * 0.55, at.y + 2.05, at.z - Math.sin(yaw) * 0.55);
    const target = head.clone().lerp(shoulder, rayFraction(blockers, head, shoulder, 0.18));
    const wanted = target.clone().addScaledVector(look, -CAMERA_DISTANCE);
    const fraction = rayFraction(blockers, target, wanted, 0.18);
    return { look, target, fraction, eye: target.clone().lerp(wanted, fraction) };
  }

  function endFlight() {
    if (!flight) return;
    flight = null;
    events.cinematicEnded();
  }

  function lightRooms() {
    // Give the pool of real lights to the nearest candles and lamps on this floor.
    const centre = flight ? camera.position : position;
    const lift = flight ? 0 : 1.5;
    const distance = (p: THREE.Vector3) => Math.hypot(p.x - centre.x, (p.y - centre.y - lift) * 4, p.z - centre.z);
    const nearest = lights.map((source) => ({ source, d: distance(source.position) })).sort((a, b) => a.d - b.d);
    pool.forEach((lamp, i) => {
      const entry = nearest[i];
      lamp.intensity = 0;
      if (!entry) return;
      const { source } = entry;
      // Judge fading by distance on the ground, so lanterns still glow from across the garden.
      const d = flight ? Math.hypot(source.position.x - centre.x, source.position.z - centre.z) : entry.d;
      lamp.position.copy(source.position);
      lamp.color.setHex(source.color);
      const flicker = source.flicker && !settings.reduceFlashing
        ? 1 + Math.sin(time * 11 + i * 7) * 0.07 + Math.sin(time * 23 + i) * 0.05
        : 1;
      lamp.intensity = source.intensity * flicker * THREE.MathUtils.clamp((30 - d) / 8, 0, 1);
    });
  }

  function atmosphere(dt: number) {
    const eyeInside = camera.position.x > HOUSE.x0 && camera.position.x < HOUSE.x1 &&
      camera.position.z > HOUSE.z0 && camera.position.z < HOUSE.z1 ? 1 : 0;
    indoors += (eyeInside - indoors) * Math.min(1, dt * 4);
    audio.setShelter(indoors);
    const flash = world.weather.flash * (1 - indoors * 0.8);
    fog.color.lerpColors(outdoorFog, indoorFog, indoors);
    fog.color.r += flash * 0.12;
    fog.color.g += flash * 0.14;
    fog.color.b += flash * 0.2;
    fog.near = THREE.MathUtils.lerp(8, 9, indoors);
    fog.far = THREE.MathUtils.lerp(62, 36, indoors);
    ambient.color.lerpColors(outdoorSky, indoorSky, indoors);
    ambient.groundColor.lerpColors(outdoorEarth, indoorEarth, indoors);
    ambient.intensity = THREE.MathUtils.lerp(1.9, 2.5, indoors) + flash * 3.5;
    moonlight.intensity = THREE.MathUtils.lerp(1.2, 0, indoors) + flash * 3;
  }

  function update(dt: number) {
    time += dt;
    if (flight) {
      flight.at += dt / CINEMATIC_SECONDS;
      flight.play(camera, flight.at);
      player.visible = flight.at >= REVEAL_AT;
      character?.play('idle');
      character?.update(dt);
      if (world.update(dt, camera, camera.position.z < 9 ? { x: 0, y: 0, z: 0 } : camera.position, indoors)) audio.creak();
      atmosphere(dt);
      fog.far = 78;
      lightRooms();
      if (flight.at >= 1) endFlight();
      return;
    }
    player.visible = true;
    const forward = Number(keys.has('KeyW')) - Number(keys.has('KeyS'));
    const strafe = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
    let wanted = 0;
    if (forward || strafe) {
      wanted = keys.has('ShiftLeft') || keys.has('ShiftRight') ? SPRINT : WALK;
      const length = Math.hypot(forward, strafe);
      heading = {
        x: (-Math.sin(yaw) * forward + Math.cos(yaw) * strafe) / length,
        z: (-Math.cos(yaw) * forward - Math.sin(yaw) * strafe) / length,
      };
    }
    // Ease in and out of a run instead of switching speed at once.
    pace += (wanted - pace) * Math.min(1, dt * (wanted > pace ? 7 : 11));
    if (!wanted && pace < 0.05) pace = 0;
    let speed = 0;
    let turning = 0;
    if (pace) {
      const next = move(collision, position, heading.x * pace * dt, heading.z * pace * dt);
      speed = Math.min(pace, Math.hypot(next.x - position.x, next.z - position.z) / Math.max(dt, 1e-4)); // no jogging on the spot
      position = next;
      const turn = Math.atan2(-heading.x, -heading.z) - facing;
      turning = Math.atan2(Math.sin(turn), Math.cos(turn));
      facing += turning * Math.min(1, dt * 10);
    }
    const airborne = !grounded(jump);
    jump = fall(jump, dt);
    if (airborne && grounded(jump)) landing = LANDING;
    landing = Math.max(0, landing - dt);

    // Bank into turns at speed.
    const bank = THREE.MathUtils.clamp(turning * 0.22, -0.16, 0.16) * Math.min(1, speed / SPRINT);
    lean += (bank - lean) * Math.min(1, dt * 8);
    player.position.set(position.x, position.y + jump.lift, position.z);
    player.rotation.set(0, facing, lean, 'YXZ');

    if (!grounded(jump)) character?.play('jump', JUMP_ANIMATION);
    else if (landing && speed < 0.5) character?.play('land', 2.6);
    else if (speed > 2.8) character?.play('run', speed / RUN_STRIDE);
    else if (speed > 0.15) character?.play('walk', speed / WALK_STRIDE);
    else character?.play('idle');
    character?.update(dt);

    // Camera sits behind the player and pulls in when something is in the way.
    // The camera follows only part of a jump, which reads better than bobbing with it.
    const view = chase({ ...position, y: position.y + jump.lift * 0.4 });
    camera.position.copy(view.eye);
    camera.lookAt(view.eye.clone().add(view.look));
    // With a wall close behind, fade the character so you can still see past them.
    character?.setOpacity(THREE.MathUtils.clamp((view.fraction * CAMERA_DISTANCE - 0.7) / 0.8, 0, 1));
    fill.position.copy(view.target).addScaledVector(view.look, -1.2);

    if (world.update(dt, camera, position, indoors)) audio.creak();
    atmosphere(dt);
    lightRooms();

    const name = roomAt(position.x, position.y, position.z);
    if (name !== room) events.roomChanged((room = name));
  }

  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }

  function run() {
    if (running) return;
    running = true;
    keys.clear();
    last = performance.now();
    raf = requestAnimationFrame(frame);
    lockMouse();
  }

  function halt() {
    running = false; // set first so releasing the mouse does not re-open the pause menu
    cancelAnimationFrame(raf);
    keys.clear();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  resize();

  const game: Game = {
    async start() {
      await dress();
      position = { ...SPAWN };
      yaw = facing = 0;
      pitch = 0.05;
      jump = { lift: 0, rise: 0 };
      landing = pace = lean = 0;
      player.rotation.set(0, 0, 0);
      room = '';
      indoors = 0;
      character!.setOpacity(1);
      player.position.set(position.x, position.y, position.z);
      player.rotation.y = facing;
      world.reset();
      audio.startWeather();
      const view = chase(position);
      flight = { at: 0, play: createCinematic(view.eye, view.eye.clone().addScaledVector(view.look, 8)) };
      flight.play(camera, 0);
      fill.position.copy(view.target).addScaledVector(view.look, -1.2);
      resize();
      run();
    },
    skipCinematic: endFlight,
    async redress() {
      await dress();
      character!.setOpacity(1);
    },
    pause: halt,
    resume: run,
    stop() {
      halt();
      flight = null;
      audio.stopWeather();
    },
  };

  // Test hook, only present while developing.
  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__game = {
      teleport(x: number, y: number, z: number, lookYaw = 0, lookPitch = 0.12) {
        endFlight();
        position = { x, y, z };
        yaw = facing = lookYaw;
        pitch = lookPitch;
        indoors = z < 0 && z > HOUSE.z0 && Math.abs(x) < HOUSE.x1 ? 1 : 0;
      },
      state: () => ({ ...position, lift: jump.lift, pace, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, flying: !!flight }),
      seek(t: number) {
        if (flight) flight.at = t;
      },
    };
  }
  return game;
}
