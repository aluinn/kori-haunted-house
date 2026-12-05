// The playable part: input, movement, third-person camera, lighting and the render loop.
import * as THREE from 'three';
import * as audio from '../audio';
import { quality, settings } from '../settings';
import { PRESETS, type Graphics, type Quality } from '../graphics';
import { createPipeline } from './render';
import { createHunt } from '../collect/hunt';
import { ITEMS, type ClothingItem } from '../config';
import { buildCollision, cameraBlockers, HOUSE, roomAt, SPAWN } from '../world/layout';
import { fall, grounded, JUMP_SPEED, move, rayFraction, RISING_GRAVITY, type Jump, type Position } from '../world/physics';
import { createWorld } from '../world/scene';
import { loadCharacter, type Character } from '../character/character';
import { loadLook } from '../character/look';
import { FOG_COLOUR } from '../world/weather';
import { inside as inTunnel } from './gauntlet';
import { createGauntlet } from './gauntletView';
import { createHazards } from './hazards';
import { createMinimap } from './minimap';
import { createAction, type Moment, type Stance } from './action';
import { CINEMATIC_SECONDS, createCinematic, REVEAL_AT } from './cinematic';

const WALK = 2;
const SPRINT = 5;
// Ground speed at which each stride looks planted, so feet do not slide.
const WALK_STRIDE = 1.5;
const RUN_STRIDE = 5.2;
const LANDING = 0.2; // seconds the knees take the weight
const CAMERA_DISTANCE = 3.4;
const AIM_DISTANCE = 1.8;
const FULL_VIEW = 400;
const TUNNEL_VIEW = 32; // just past where the indoor fog is solid (25)
const MOST_LIGHTS = Math.max(...Object.values(PRESETS).map((p) => p.lights)); // each level uses a fixed number, which keeps the frame rate steady

export interface Game {
  start(): Promise<void>; // new run: fly-through, then play from the gate in the saved look
  skipCinematic(): void;
  pause(): void;
  resume(): void;
  retry(): Promise<void>; // back to the gate after dying, without the fly-through
  redress(): Promise<void>; // wear the saved look again without leaving the run
  applyGraphics(): void; // take up the graphics level now chosen, mid-run if need be
  stop(): void;
}

export interface GameEvents {
  pauseRequested(): void;
  roomChanged(name: string): void;
  cinematicEnded(): void;
  died(): void;
  collected(item: ClothingItem, garment: THREE.Group): void; // the pick-up has played: show its card
  escaped(): void; // out of the front door with everything: you win
}

export async function createGame(canvas: HTMLCanvasElement, events: GameEvents): Promise<Game> {
  // Antialiasing is done by the pipeline, so that it can be changed without starting again.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
  renderer.info.autoReset = false;
  const pipeline = createPipeline(renderer);
  let graphics: Graphics = PRESETS[quality()];
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const world = await createWorld();
  const { scene, lights } = world;
  const collision = buildCollision();
  const blockers = cameraBlockers();
  const camera = new THREE.PerspectiveCamera(65, 1, 0.1, FULL_VIEW);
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
    sharpen();
  }

  const fog = new THREE.Fog(FOG_COLOUR, 8, 62);
  scene.fog = fog;
  const ambient = new THREE.HemisphereLight(0x93a9cc, 0x3a3028, 1.9);
  const moonlight = new THREE.DirectionalLight(0xaebfe0, 1.2);
  moonlight.position.set(-6, 10, 8);
  const pool = Array.from({ length: MOST_LIGHTS }, () => new THREE.PointLight(0xffffff, 0, 13, 1.6));
  const fill = new THREE.PointLight(0xc9b8ff, 1.2, 6, 1.6); // keeps the character readable
  scene.add(ambient, moonlight, fill, ...pool);
  // The torch: the main light indoors. It stays in the scene when off, so nothing recompiles.
  const torch = new THREE.SpotLight(0xfff3dc, 0, 22, 0.46, 0.42, 0.6) // gentle falloff: nothing burns out up close;
  torch.castShadow = true;
  torch.shadow.camera.near = 0.2;
  torch.shadow.camera.far = 20;
  torch.shadow.bias = -0.002;
  torch.shadow.normalBias = 0.03;
  scene.add(torch, torch.target);
  let torchOn = true;
  let nextNoise = 6;

  const outdoorFog = new THREE.Color(FOG_COLOUR);
  const indoorFog = new THREE.Color(0x0c0810);
  const outdoorSky = new THREE.Color(0x93a9cc);
  const indoorSky = new THREE.Color(0x7d88a8);
  const outdoorEarth = new THREE.Color(0x3a3028);
  const indoorEarth = new THREE.Color(0x2c2426);
  let fallen = 0; // seconds since death
  const action = await createAction(scene, collision, blockers, () => {
    fallen = 1e-3;
  });
  const hazards = createHazards(scene, collision.solids, blockers);
  const gauntlet = createGauntlet(scene, world.materials, lights, collision.solids);
  const hunt = await createHunt(scene, lights, collision.solids, blockers);
  const minimap = createMinimap();
  const $ = (id: string) => document.getElementById(id)!;
  let mapOpen = false;
  let bannerFor = 0;
  let shown = '';
  let aimed = 0;
  let stride = 0; // eased 0..1
  let reach = CAMERA_DISTANCE;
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
  let pace = 0; // current speed, eased
  let jump: Jump = { lift: 0, rise: 0 };
  let leaping = false; // jumped while running
  let stretched = false;
  let airtime = 0;
  let landing = 0;
  let heading = { x: 0, z: -1 };
  let lean = 0;

  /** Keeps floors and walls as sharp at a slant as the graphics level asks. */
  function sharpen() {
    const anisotropy = Math.min(graphics.filtering, renderer.capabilities.getMaxAnisotropy());
    scene.traverse((o) => {
      for (const material of [(o as THREE.Mesh).material ?? []].flat()) {
        for (const value of Object.values(material)) {
          const map = value as THREE.Texture | null;
          if (!map?.isTexture || map.isRenderTargetTexture || map.anisotropy === anisotropy || !map.image) continue;
          map.anisotropy = anisotropy;
          map.needsUpdate = true;
        }
      }
    });
  }

  let painted = 0;
  function paint() {
    renderer.info.reset();
    // On the lower levels the torch's shadows are redrawn less often.
    renderer.shadowMap.autoUpdate = graphics.shadowEvery === 1;
    if (!running || ++painted % graphics.shadowEvery === 0) renderer.shadowMap.needsUpdate = true;
    world.reflect(renderer, player);
    pipeline.render(scene, camera, graphics);
  }

  function resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, graphics.pixelRatio) * graphics.scale);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    if (!running) paint();
  }

  function applyGraphics(next: Graphics = PRESETS[quality()]) {
    graphics = next;
    pool.forEach((lamp, i) => (lamp.visible = i < graphics.lights));
    if (torch.shadow.mapSize.x !== graphics.shadows) {
      torch.shadow.mapSize.set(graphics.shadows, graphics.shadows);
      torch.shadow.map?.dispose();
      torch.shadow.map = null;
    }
    world.setGraphics(graphics);
    sharpen();
    lightRooms(); // so lamps just switched on are lit even while paused
    resize(); // also redraws straight away if the game is paused
  }

  /** How far the camera draws. */
  function draw(far: number) {
    // Whatever is no longer drawn is filled in with the colour of the fog that hid it.
    scene.background = far < FULL_VIEW ? fog.color : null;
    if (camera.far === far) return;
    camera.far = far;
    camera.updateProjectionMatrix();
  }

  function lockMouse() {
    // Rejects if asked again too soon after Esc; clicking the game tries again.
    Promise.resolve(canvas.requestPointerLock()).catch(() => {});
  }

  window.addEventListener('keydown', (e) => {
    if (!running) return;
    if (e.code === 'Escape' && !flight) events.pauseRequested();
    keys.add(e.code);
    if (!e.repeat && !flight && !action.dead) {
      if (e.code === 'KeyF') torchOn = !torchOn;
      else if (e.code === 'KeyE') {
        const used = hunt.interact(position);
        if (!used.used) action.interact();
        else if (used.message) action.notify(used.message);
      } else if (e.code === 'KeyM') showMap(!mapOpen);
      else if (e.code === 'KeyR') action.reload();
      else if (e.code === 'KeyQ') action.toggleAim();
      else if (/^Digit[1-4]$/.test(e.code)) action.select(Number(e.code.slice(5)) - 1);
    }
    // defaultPrevented: that press of Space was used to skip the opening flight.
    if (e.code === 'Space' && !e.repeat && !e.defaultPrevented && !flight && !action.dead && grounded(jump)) {
      e.preventDefault();
      jump = { lift: 0, rise: JUMP_SPEED };
      leaping = pace > 2.8;
      stretched = false;
      airtime = landing = 0;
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
  canvas.addEventListener('mousedown', (e) => {
    if (!running) return;
    // The first click only captures the mouse; after that clicks fight.
    if (document.pointerLockElement !== canvas) lockMouse();
    else if (!flight && !action.dead) {
      if (e.button === 0) action.attackDown();
      else if (e.button === 2) action.aim(true);
    }
  });
  window.addEventListener('mouseup', (e) => {
    if (e.button === 0) action.attackUp();
    else if (e.button === 2) action.aim(false);
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  let scrolled = 0;
  canvas.addEventListener('wheel', (e) => {
    if (!running || flight || action.dead || performance.now() - scrolled < 220 || Math.abs(e.deltaY) < 4) return;
    scrolled = performance.now();
    action.cycle(e.deltaY > 0 ? 1 : -1);
  }, { passive: true });
  window.addEventListener('mousemove', (e) => {
    // Without mouse capture, dragging still turns the camera.
    if (!running || flight || !(document.pointerLockElement === canvas || e.buttons & 1)) return;
    const fine = 1 - aimed * 0.4; // steadier while aiming
    yaw -= e.movementX * 0.0024 * fine;
    pitch = THREE.MathUtils.clamp(pitch + e.movementY * 0.002 * fine, -0.7, 1.1);
  });

  /** Where the camera sits behind a player standing at `at`. */
  function chase(at: Position) {
    const look = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const head = new THREE.Vector3(at.x, at.y + 1.7, at.z);
    // Look from just above the right shoulder, so the character does not hide what is ahead.
    const shoulder = new THREE.Vector3(at.x + Math.cos(yaw) * 0.55, at.y + 2.05, at.z - Math.sin(yaw) * 0.55);
    const target = head.clone().lerp(shoulder, rayFraction(blockers, head, shoulder, 0.18));
    const wanted = target.clone().addScaledVector(look, -reach);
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
      if (!lamp.visible) return;
      const entry = nearest[i];
      lamp.intensity = 0;
      if (!entry) return;
      const { source } = entry;
      // Judge fading by distance on the ground, so lanterns still glow from across the garden.
      const d = flight ? Math.hypot(source.position.x - centre.x, source.position.z - centre.z) : entry.d;
      lamp.position.copy(source.position);
      lamp.color.setHex(source.color);
      const flicker = source.flicker && !settings.reduceFlashing
        ? 1 + Math.sin(time * 11 + i * 7) * 0.16 + Math.sin(time * 23 + i) * 0.11 + Math.sin(time * 5.3 + i * 3) * 0.09
        : 1;
      lamp.intensity = source.intensity * flicker * THREE.MathUtils.clamp((30 - d) / 8, 0, 1);
    });
  }

  function atmosphere(dt: number) {
    const eyeInside = camera.position.x > HOUSE.x0 && camera.position.x < HOUSE.x1 &&
      camera.position.z > HOUSE.z0 && camera.position.z < HOUSE.z1 || camera.position.y < -0.2 ? 1 : 0;
    indoors += (eyeInside - indoors) * Math.min(1, dt * 4);
    audio.setShelter(indoors);
    const flash = world.weather.flash * (1 - indoors * 0.8);
    fog.color.lerpColors(outdoorFog, indoorFog, indoors);
    fog.color.r += flash * 0.12;
    fog.color.g += flash * 0.14;
    fog.color.b += flash * 0.2;
    fog.near = THREE.MathUtils.lerp(8, 4, indoors);
    fog.far = THREE.MathUtils.lerp(62, 25, indoors);
    ambient.color.lerpColors(outdoorSky, indoorSky, indoors);
    ambient.groundColor.lerpColors(outdoorEarth, indoorEarth, indoors);
    ambient.intensity = THREE.MathUtils.lerp(1.9, 0.62, indoors) + flash * 3.5;
    moonlight.intensity = THREE.MathUtils.lerp(1.2, 0, indoors) + flash * 3;
    fill.intensity = THREE.MathUtils.lerp(1.2, 0.45, indoors);
  }

  /** Now and then, indoors, the house makes itself heard. */
  function houseNoises(dt: number) {
    if (indoors < 0.8) return;
    nextNoise -= dt;
    if (nextNoise > 0) return;
    nextNoise = 12 + Math.random() * 18;
    const pick = Math.random();
    if (pick < 0.22) audio.footstepsOverhead();
    else if (pick < 0.42) audio.whisper();
    else if (pick < 0.58 && world.slamDoor(position)) audio.doorSlam();
    else if (pick < 0.68) audio.scream();
    else if (pick < 0.78) audio.scratching();
    else audio.creak();
  }

  const mapNow = () => ({ player: position, yaw, pieces: hunt.remaining, enemies: action.enemies });

  function showMap(open: boolean) {
    mapOpen = open;
    $('fullmap').hidden = !open;
    if (open) {
      keys.clear();
      action.release();
      bannerFor = 0;
      $('banner').classList.remove('show');
      minimap.drawFull(mapNow());
    }
  }

  function banner(text: string) {
    $('banner').textContent = text;
    $('banner').classList.add('show');
    bannerFor = 3.5;
  }

  /** The mission text and the counter. */
  function showMission(dt: number) {
    if (bannerFor > 0 && (bannerFor -= dt) <= 0) $('banner').classList.remove('show');
    const { title, hint } = hunt.text;
    const count = `${hunt.state.found.length}/${ITEMS.length}`;
    if (shown === title + hint + count) return;
    shown = title + hint + count;
    const box = $('objective');
    box.querySelector('strong')!.textContent = title;
    box.querySelector('span')!.textContent = hint;
    $('count').textContent = count;
  }

  /** Chooses what the arms and body are doing on top of the legs. */
  function pose(who: Character, stance: Stance) {
    if (stance.swing) {
      const clip = stance.swing === 'axe' ? 'swing' : 'attack';
      who.hold('body', clip, who.length(clip) / (stance.swing === 'axe' ? 0.75 : 0.55), true);
    } else if (!stance.swinging) {
      if (stance.reloading) who.hold('body', 'reload', who.length('reload') / stance.reloadSeconds);
      else if (stance.shot) who.hold('body', 'shoot', 2.4, true);
      else if (stance.flinch) who.hold('body', 'hurt', 1.4, true);
      else if (!stance.flinching && !stance.recoiling) who.hold('body', stance.gun ? 'aim' : null);
    }
    // The left hand keeps hold of the torch, and cups the gun when it is raised.
    who.hold('left', stance.gun ? 'ready' : torchOn ? 'torch' : null);
  }

  /** The player falls; the camera drifts up and the dead keep standing over them. */
  function lieDown(dt: number, moment: Moment, stance: Stance) {
    if (fallen === 1e-3) {
      character?.hold('body', null);
      character?.hold('left', null);
      character?.bend(0, 0);
      character?.play('die', 1, true);
      action.release();
    }
    const before = fallen;
    fallen += dt;
    character?.update(dt);
    action.animate(dt, time);
    action.hold(dt, moment, character!, stance, false, false);
    torch.intensity = torchOn ? 10 : 0;
    pitch += (0.75 - pitch) * Math.min(1, dt * 1.5);
    const view = chase(position);
    camera.position.copy(view.eye);
    camera.lookAt(view.eye.clone().add(view.look));
    character?.setOpacity(1);
    world.update(dt, camera, position, indoors);
    atmosphere(dt);
    lightRooms();
    if (before < 2.6 && fallen >= 2.6) events.died();
  }

  function update(dt: number) {
    time += dt;
    if (flight) {
      torch.intensity = 0;
      action.hideHeld();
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
    if (mapOpen) return; // the house waits while you read the map
    const moment: Moment = { position, yaw, pitch, facing, camera, indoors };
    const stance = action.update(dt, moment);
    pitch = THREE.MathUtils.clamp(pitch - stance.kick, -0.7, 1.1);
    // A gentle pull onto whatever is near the crosshair.
    if (stance.assist) {
      const pull = Math.min(1, dt * 5);
      yaw += stance.assist.yaw * pull;
      pitch = THREE.MathUtils.clamp(pitch + stance.assist.pitch * pull, -0.7, 1.1);
    }
    const knocked = hazards.update(dt, position);
    if (knocked) action.harm(knocked);
    if (fallen) {
      lieDown(dt, moment, stance);
      return;
    }
    const trial = gauntlet.update(dt, position, jump.lift);
    if (trial.message) action.notify(trial.message, 3);
    if (trial.respawn) {
      position = trial.respawn;
      yaw = facing = 0;
      pitch = 0.2;
      pace = landing = 0;
      jump = { lift: 0, rise: 0 };
      action.jolt();
    }
    const forward = Number(keys.has('KeyW')) - Number(keys.has('KeyS'));
    const strafe = Number(keys.has('KeyD')) - Number(keys.has('KeyA'));
    let wanted = 0;
    if (forward || strafe) {
      wanted = (keys.has('ShiftLeft') || keys.has('ShiftRight')) && !stance.aiming ? SPRINT : WALK;
      const length = Math.hypot(forward, strafe);
      heading = {
        x: (-Math.sin(yaw) * forward + Math.cos(yaw) * strafe) / length,
        z: (-Math.cos(yaw) * forward - Math.sin(yaw) * strafe) / length,
      };
    }
    // Ease in and out of a run instead of switching speed at once.
    pace += (wanted - pace) * Math.min(1, dt * (wanted > pace ? 7 : 11));
    if (!wanted && pace < 0.05) pace = 0;
    const before = position;
    let speed = 0;
    let turning = 0;
    if (pace) {
      const next = move(collision, position, heading.x * pace * dt, heading.z * pace * dt, jump.lift);
      speed = Math.min(pace, Math.hypot(next.x - position.x, next.z - position.z) / Math.max(dt, 1e-4)); // no jogging on the spot
      position = next;
      const turn = Math.atan2(-heading.x, -heading.z) - facing;
      turning = Math.atan2(Math.sin(turn), Math.cos(turn));
      if (!stance.gun && !stance.swinging) facing += turning * Math.min(1, dt * 10);
    }
    // Fighting, you face where you are looking and step backwards or sideways.
    if (stance.gun || stance.swinging) {
      const turn = yaw - facing;
      facing += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 18);
      turning = 0;
    }
    const backwards = (stance.gun || stance.swinging) && -Math.sin(yaw) * heading.x - Math.cos(yaw) * heading.z < -0.3 ? -1 : 1;
    // Bank into turns at speed.
    const bank = THREE.MathUtils.clamp(turning * 0.22, -0.16, 0.16) * Math.min(1, speed / SPRINT);
    lean += (bank - lean) * Math.min(1, dt * 8);
    const airborne = !grounded(jump);
    jump = fall(jump, dt);
    const surface = indoors < 0.5 ? 'Gravel' : position.y < -1 ? 'Stone' : 'Wood';
    if (airborne && grounded(jump)) {
      landing = LANDING;
      audio.footstep(surface, 1.2);
    }
    // One footfall per stride's length of ground covered.
    if (grounded(jump) && speed > 0.15) {
      stride += (speed * dt) / (speed > 2.8 ? 1.5 : 0.75);
      if (stride >= 1) {
        stride %= 1;
        audio.footstep(surface, speed > 2.8 ? 0.8 : 0.5);
      }
    } else stride = 0.8;
    landing = Math.max(0, landing - dt);

    // A running jump stretches into one long stride; a standing one is a small hop.
    let knees = 0;
    let arms = 0;
    if (!grounded(jump)) {
      airtime += dt;
      if (leaping) {
        const left = character?.toStride() ?? 0;
        stretched ||= left < 0.03;
        character?.play('run', stretched ? 0.08 : THREE.MathUtils.clamp(left / Math.max(jump.rise / RISING_GRAVITY, 0.08), 0.35, 1.5));
      } else {
        character?.play('idle');
        const arc = Math.sin(Math.min(1, airtime / 0.55) * Math.PI);
        knees = 0.34 * arc;
        arms = 0.55 * arc;
      }
    } else {
      if (speed > 2.8) character?.play('run', (backwards * speed) / RUN_STRIDE);
      else if (speed > 0.15) character?.play('walk', (backwards * speed) / WALK_STRIDE);
      else character?.play('idle');
      if (landing) knees = 0.3 * Math.sin((landing / LANDING) * Math.PI) * (speed > 2.8 ? 0.35 : 1);
    }
    if (character) pose(character, stance);
    character?.bend(knees, arms, stance.gun ? THREE.MathUtils.clamp(-pitch, -0.6, 0.6) : 0);
    // Bent knees on the ground lower the hips, so the feet stay planted.
    const dip = grounded(jump) ? 0.88 * (1 - Math.cos(knees)) : 0;
    player.position.set(position.x, position.y + jump.lift - dip, position.z);
    player.rotation.set(0, facing, lean, 'YXZ');

    character?.update(dt);
    action.animate(dt, time);

    // Aiming draws the camera in over the shoulder.
    aimed += (Number(stance.aiming) - aimed) * Math.min(1, dt * 12);
    reach = THREE.MathUtils.lerp(CAMERA_DISTANCE, AIM_DISTANCE, aimed);
    const fov = 65 - aimed * 23;
    if (Math.abs(camera.fov - fov) > 0.05) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }

    // Camera sits behind the player and pulls in when something is in the way.
    // The camera follows only part of a jump, which reads better than bobbing with it.
    const view = chase({ ...position, y: position.y + jump.lift * 0.4 });
    camera.position.copy(view.eye);
    camera.lookAt(view.eye.clone().add(view.look));
    gauntlet.clearView(position, view.eye.z);
    // Deep in the tunnel the fog hides everything far off, so do not spend time drawing the house.
    draw(inTunnel(position) && position.z < -42 ? TUNNEL_VIEW : FULL_VIEW);
    // With a wall close behind, fade the character so you can still see past them.
    const opacity = THREE.MathUtils.clamp((view.fraction * reach - 0.7) / 0.8, 0, 1);
    character?.setOpacity(opacity);
    fill.position.copy(view.target).addScaledVector(view.look, -1.2);
    // The beam starts at the torch in your hand and points where the camera looks.
    if (character) torch.position.copy(action.hold(dt, { ...moment, position, facing }, character, stance, torchOn, opacity > 0.5));
    torch.target.position.copy(view.eye).addScaledVector(view.look, 9);
    torch.intensity = torchOn && !stance.blackout ? THREE.MathUtils.lerp(15, 28, indoors) : 0;
    houseNoises(dt);

    if (world.update(dt, camera, position, indoors)) audio.creak();
    atmosphere(dt);
    lightRooms();

    const found = hunt.update(dt, before, position, camera.position);
    if (found.prompt) action.notify(found.prompt, 0.1);
    if (found.banner) banner(found.banner);
    if (found.ambush) action.surprise({ ...moment, position });
    if (found.collected) events.collected(found.collected.item, found.collected.garment);
    if (found.escaped) events.escaped();
    showMission(dt);
    minimap.update(dt, mapNow());

    const name = roomAt(position.x, position.y, position.z);
    if (name !== room) events.roomChanged((room = name));
  }

  let counted = 0;
  let since = 0;
  function countFrames(now: number) {
    const meter = $('fps');
    meter.hidden = !settings.showFps;
    counted++;
    if (now - since < 500) return;
    meter.textContent = `${Math.round((counted * 1000) / (now - since))} fps`;
    since = now;
    counted = 0;
  }

  function frame(now: number) {
    const dt = Math.min(0.05, Math.max(0, (now - last) / 1000)); // a first frame can be stamped before the start
    last = now;
    update(dt);
    paint();
    countFrames(now);
    // A pop-up opened during this frame has paused the game: do not carry on behind it.
    if (running) raf = requestAnimationFrame(frame);
  }

  function run() {
    if (running) return;
    running = true;
    keys.clear();
    last = since = performance.now();
    counted = 0;
    raf = requestAnimationFrame(frame);
    lockMouse();
  }

  function halt() {
    running = false; // set first so releasing the mouse does not re-open the pause menu
    cancelAnimationFrame(raf);
    keys.clear();
    action.release();
    hunt.silence();
    showMap(false);
    if (document.pointerLockElement) document.exitPointerLock();
  }

  applyGraphics();

  /** Everything back to the beginning of a run, standing outside the gate. */
  async function begin() {
      await dress();
      action.reset();
      hazards.reset();
      gauntlet.reset();
      hunt.reset();
      shown = '';
      bannerFor = 0;
      $('banner').classList.remove('show');
      showMission(0);
      action.hideHeld();
      fallen = aimed = 0;
      reach = CAMERA_DISTANCE;
      camera.fov = 65;
      draw(FULL_VIEW);
      character!.stop();
      character!.play('idle');
      position = { ...SPAWN };
      yaw = facing = 0;
      pitch = 0.05;
      pace = lean = landing = 0;
      jump = { lift: 0, rise: 0 };
      character!.bend(0, 0);
      player.rotation.set(0, 0, 0);
      room = '';
      indoors = 0;
      torchOn = true;
      nextNoise = 6;
      character!.setOpacity(1);
      player.position.set(position.x, position.y, position.z);
      player.rotation.y = facing;
      world.reset();
      audio.startWeather();
  }

  const game: Game = {
    async start() {
      await begin();
      const view = chase(position);
      flight = { at: 0, play: createCinematic(view.eye, view.eye.clone().addScaledVector(view.look, 8)) };
      flight.play(camera, 0);
      fill.position.copy(view.target).addScaledVector(view.look, -1.2);
      resize();
      run();
    },
    skipCinematic: endFlight,
    async retry() {
      halt();
      await begin();
      flight = null;
      events.cinematicEnded();
      run();
    },
    async redress() {
      await dress();
      character!.setOpacity(1);
    },
    pause: halt,
    resume: run,
    applyGraphics() {
      applyGraphics();
      $('fps').hidden = !settings.showFps;
    },
    stop() {
      halt();
      flight = null;
      audio.stopWeather();
    },
  };

  // Test hook, only present while developing.
  if (import.meta.env.DEV) {
    // Local-only shortcut (K, or open the page with ?deathrun): not part of the live build.
    const deathRun = () => {
      endFlight();
      hunt.skipToLast('sweats-grey');
      gauntlet.reset();
      action.reset();
      action.debug.give('pistol');
      position = { x: -8, y: -3.6, z: -28 };
      yaw = facing = 0;
      pitch = 0.2;
      pace = 0;
      jump = { lift: 0, rise: 0 };
      indoors = 1;
    };
    window.addEventListener('keydown', (e) => {
      if (running && e.code === 'KeyK') deathRun();
    });
    (window as unknown as Record<string, unknown>).__game = {
      deathRun,
      run: () => gauntlet.peek(),
      /** Freeze the picture and redraw it with some graphics settings changed, to compare them. */
      freeze: halt,
      resume: run,
      draw(level: Quality, change: Partial<Graphics> = {}) {
        settings.quality = level;
        applyGraphics({ ...PRESETS[level], ...change });
      },
      teleport(x: number, y: number, z: number, lookYaw = 0, lookPitch = 0.12) {
        endFlight();
        position = { x, y, z };
        yaw = facing = lookYaw;
        pitch = lookPitch;
        indoors = y < -0.2 || (z < 0 && z > HOUSE.z0 && Math.abs(x) < HOUSE.x1) ? 1 : 0;
      },
      fight: action.debug,
      look(lookYaw: number, lookPitch: number) {
        yaw = lookYaw;
        pitch = lookPitch;
      },
      press(code: 'attack' | 'toggle' | 'aim' | 'unaim' | 'release' | 'interact' | 'reload') {
        if (code === 'attack') action.attackDown();
        else if (code === 'release') action.attackUp();
        else if (code === 'toggle') action.toggleAim();
        else if (code === 'aim') action.aim(true);
        else if (code === 'unaim') action.aim(false);
        else if (code === 'interact') {
          if (!hunt.interact(position).used) action.interact();
        }
        else action.reload();
      },
      ambush(kind: 'zombie', entrance: 'floor', x: number, y: number, z: number) {
        action.debug.spawn(kind, entrance, { x, y, z }, { position, yaw, pitch, facing, camera, indoors });
      },
      hunt: () => ({ ...hunt.state, mission: hunt.text.title, hint: hunt.text.hint }),
      grant: () => hunt.grant(),
      state: () => ({ ...position, lift: jump.lift, pace, drawCalls: renderer.info.render.calls, triangles: renderer.info.render.triangles, flying: !!flight }),
      seek(t: number) {
        if (flight) flight.at = t;
      },
    };
  }
  return game;
}
