// Runs the fight in the 3D world: what is in your hands, shooting, pickups, ambushes and damage.
import * as THREE from 'three';
import * as audio from '../audio';
import type { Character } from '../character/character';
import { settings } from '../settings';
import { rayFraction, type Box, type Collision, type Position } from '../world/physics';
import { softDot } from '../world/grime';
import {
  aimTarget, ambushPoint, damageEnemy, HEAL, KINDS, MAX_HEALTH, newArsenal, PICKUP_REACH, PICKUPS, PUNCH, reload, select, cycle,
  shoot, spawnEnemy, stepEnemy, strike, takeAmmo, takeWeapon, tickArsenal, use, WEAPON_IDS, WEAPONS,
  type Enemy, type Entrance, type Kind, type PickupKind, type WeaponId,
} from './combat';
import { inside } from './gauntlet';
import { createHorde } from './horde';
import { createHud } from './hud';
import { createPickup, createTorch, createWeapon, type WeaponModel } from './items';

export interface Moment {
  position: Position; // of the player's feet
  yaw: number;
  pitch: number;
  facing: number;
  camera: THREE.PerspectiveCamera;
  indoors: number;
}

export interface Stance {
  dead: boolean;
  aiming: boolean;
  gun: boolean; // weapon raised, facing where the camera looks
  reloading: boolean;
  shot: boolean; // fired on this step
  recoiling: boolean;
  reloadSeconds: number;
  swing: 'axe' | 'fist' | null; // started on this step
  swinging: boolean;
  flinch: boolean; // hit on this step
  flinching: boolean;
  blackout: boolean; // the torch cuts out as something arrives
  kick: number; // recoil, as camera pitch
  assist: { yaw: number; pitch: number } | null; // how far the nearest target is from the crosshair
}

const forwardOf = (yaw: number, pitch: number) =>
  new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));

export async function createAction(scene: THREE.Scene, world: Collision, blockers: Box[], died: () => void) {
  const horde = await createHorde(scene);
  const hud = createHud();

  // ---------------------------------------------------------------- things in hands
  const torch = createTorch();
  const weapons = Object.fromEntries(WEAPON_IDS.map((id) => [id, createWeapon(id)])) as Record<WeaponId, WeaponModel>;
  scene.add(torch.root, ...WEAPON_IDS.map((id) => weapons[id].root));

  // ---------------------------------------------------------------- pickups
  const glow = softDot('255,214,150');
  const pickups = PICKUPS.map(([kind, x, y, z], i) => {
    const group = createPickup(kind);
    group.position.set(x, y + 0.02, z);
    group.rotation.y = i * 2.3;
    const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
    halo.position.y = 0.12;
    halo.scale.setScalar(0.7);
    group.add(halo);
    scene.add(group);
    return { kind, group, halo, taken: false };
  });

  // ---------------------------------------------------------------- flashes and puffs
  const flashSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: softDot('255,205,120'), transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  const flashLight = new THREE.PointLight(0xffc070, 0, 9, 1.5);
  flashSprite.visible = false;
  scene.add(flashSprite, flashLight);
  const puffMaps = { blood: softDot('105,6,8'), dust: softDot('150,138,118'), mist: softDot('150,200,235') };
  const puffs = Array.from({ length: 40 }, () => {
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ transparent: true, depthWrite: false }));
    sprite.visible = false;
    scene.add(sprite);
    return { sprite, velocity: new THREE.Vector3(), life: 0, size: 0.1, falls: false };
  });
  let nextPuff = 0;
  function burst(at: THREE.Vector3, kind: keyof typeof puffMaps, count: number, size: number, speed = 1.2) {
    for (let i = 0; i < count; i++) {
      const p = puffs[nextPuff++ % puffs.length];
      p.sprite.material.map = puffMaps[kind];
      p.sprite.position.copy(at);
      p.velocity.set(Math.random() - 0.5, Math.random() * 0.8, Math.random() - 0.5).multiplyScalar(speed);
      p.life = 0.3 + Math.random() * 0.35;
      p.size = size * (0.6 + Math.random() * 0.8);
      p.falls = kind === 'blood';
      p.sprite.visible = true;
    }
  }

  // ---------------------------------------------------------------- state
  let arsenal = newArsenal();
  let health = MAX_HEALTH;
  let trigger = false;
  let pulled = false; // the trigger was pressed since the last step
  let aimHeld = false;
  let aimLocked = false; // Q: stays aimed without holding anything
  let raised = 0; // seconds the gun stays up after firing
  let flash = 0;
  let swinging = 0;
  let blow = 0; // seconds until a swing lands
  let flinching = 0;
  let flinch = false;
  let pain = 0;
  let blackout = 0;
  let message = '';
  let messageTime = 0;
  let nearby: (typeof pickups)[number] | null = null;
  let quiet = 5; // seconds until the next ambush may begin
  let ambushes = 0;
  let kills = 0;
  let beat = 0;
  let voice = 2;
  let lastShot = false;
  let swingKind: Stance['swing'] = null;
  let kick = 0;
  const trail: Position[] = [];

  const say = (text: string, seconds = 2.2) => {
    message = text;
    messageTime = seconds;
  };

  function reset() {
    arsenal = newArsenal();
    health = MAX_HEALTH;
    trigger = pulled = aimHeld = aimLocked = flinch = false;
    raised = flash = swinging = blow = flinching = pain = blackout = messageTime = beat = kick = 0;
    quiet = 5;
    ambushes = kills = 0;
    voice = 2;
    trail.length = 0;
    horde.clear();
    for (const p of pickups) {
      p.taken = false;
      p.group.visible = true;
    }
  }

  function hurt(amount: number) {
    health -= amount;
    pain = settings.reduceFlashing ? 0.35 : 0.8;
    flinch = true;
    flinching = 0.4;
    audio.hurtSound();
    if (health <= 0) {
      health = 0;
      trigger = aimHeld = aimLocked = false;
      died();
    }
  }

  function wound(enemy: Enemy, amount: number, at: THREE.Vector3) {
    const result = damageEnemy(enemy, amount);
    if (result === 'ignored') return;
    hud.hit();
    burst(at, enemy.kind === 'ghost' ? 'mist' : 'blood', 5, 0.12);
    if (result === 'killed') {
      kills += 1;
      audio.deathCry(enemy.kind);
    }
  }

  function fire(m: Moment) {
    const id = arsenal.current as 'pistol' | 'shotgun' | 'smg';
    const spec = WEAPONS[id];
    audio.gunshot(id);
    raised = 1.8;
    lastShot = true;
    flash = 0.06;
    kick += id === 'shotgun' ? 0.05 : id === 'pistol' ? 0.022 : 0.008;
    const from = m.camera.position;
    const centre = forwardOf(m.yaw, m.pitch);
    const skip = Math.max(0, from.distanceTo(new THREE.Vector3(m.position.x, m.position.y + 1.4, m.position.z)) - 0.4);
    const spread = spec.spread * (aimHeld || aimLocked ? 0.35 : 1);
    for (let i = 0; i < spec.pellets; i++) {
      const dir = centre.clone().add(new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(spread * 2)).normalize();
      const hit = shoot(blockers, horde.enemies, from, dir, spec.range + skip, skip);
      if (hit) {
        const near = id === 'shotgun' ? THREE.MathUtils.clamp(1.4 - (hit.distance - skip) / 10, 0.35, 1) : 1;
        wound(hit.enemy, spec.damage * near * (hit.head ? 2 : 1), from.clone().addScaledVector(dir, hit.distance));
      } else {
        const end = from.clone().addScaledVector(dir, spec.range);
        const t = rayFraction(blockers, from, end, 0);
        if (t < 1) burst(from.clone().lerp(end, t).addScaledVector(dir, -0.05), 'dust', 2, 0.09, 0.6);
      }
    }
  }

  function land(m: Moment) {
    const axe = swingKind === 'axe';
    const range = axe ? WEAPONS.axe.range : PUNCH.range;
    const damage = axe ? WEAPONS.axe.damage : PUNCH.damage;
    const hit = strike(blockers, horde.enemies, m.position, m.yaw, range);
    if (hit.length) audio.thud();
    for (const enemy of axe ? hit : hit.slice(0, 1)) wound(enemy, damage, new THREE.Vector3(enemy.x, enemy.y + 1.2, enemy.z));
  }

  function attack(m: Moment) {
    const result = use(arsenal);
    if (result === 'fired') fire(m);
    else if (result === 'empty') {
      audio.dryClick();
      if (reload(arsenal)) audio.reloadSound(arsenal.current as 'pistol' | 'shotgun' | 'smg', WEAPONS[arsenal.current!].reload);
    } else if (result === 'swung' || result === 'punched') {
      swingKind = result === 'swung' ? 'axe' : 'fist';
      swinging = result === 'swung' ? WEAPONS.axe.interval : PUNCH.interval;
      blow = swinging * 0.38;
      audio.swish();
    }
  }

  // ---------------------------------------------------------------- ambushes
  function arrive(kind: Kind, entrance: Entrance, at: Position, m: Moment) {
    const enemy = spawnEnemy(kind, entrance, at, Math.atan2(at.x - m.position.x, at.z - m.position.z));
    horde.add(enemy);
    ambushes += 1;
    audio.sting();
    if (entrance === 'dark' && !settings.reduceFlashing) blackout = 0.45;
    const feet = new THREE.Vector3(at.x, at.y + 0.2, at.z);
    if (entrance === 'floor') burst(feet, 'dust', 10, 0.45, 1.6);
    if (entrance === 'ceiling') burst(feet.setY(at.y + 3.1), 'dust', 10, 0.4, 1);
    if (kind === 'ghost') burst(feet.setY(at.y + 1.2), 'mist', 8, 0.5, 0.8);
  }

  /** Short quiet stretches, then something comes. Only indoors, and only once you can defend yourself. */
  function director(dt: number, m: Moment) {
    const alive = horde.enemies.filter((e) => e.state !== 'dying').length;
    const crowd = kills >= 4 ? 5 : kills >= 1 ? 3 : 2; // builds up as you fight back
    if (m.indoors < 0.8 || !arsenal.current || alive >= crowd) return;
    quiet -= dt;
    if (quiet > 0) return;
    quiet = 5 + Math.random() * 6;
    // Once you have found your feet they sometimes come in twos.
    const pack = kills >= 2 && Math.random() < 0.4 ? Math.min(2, crowd - alive) : 1;
    for (let i = 0; i < pack; i++) {
      const roll = Math.random();
      const kind: Kind = ambushes === 0 || roll < 0.65 ? 'zombie' : roll < 0.84 ? 'ghost' : 'vampire';
      const entrances = KINDS[kind].entrances;
      const at = ambushPoint(world, m.position, m.yaw, Math.random, horde.enemies);
      if (at) arrive(kind, entrances[Math.floor(Math.random() * entrances.length)], at, m);
      else quiet = 2;
    }
  }

  function atmosphere(dt: number, m: Moment) {
    let nearest = Infinity;
    let speaker: Enemy | null = null;
    for (const e of horde.enemies) {
      if (e.state === 'dying') continue;
      const d = Math.hypot(e.x - m.position.x, e.z - m.position.z) + Math.abs(e.y - m.position.y) * 3;
      if (d < nearest) {
        nearest = d;
        speaker = e;
      }
    }
    beat -= dt;
    if (nearest < 7 && beat <= 0) {
      const close = 1 - nearest / 7;
      audio.heartbeat(0.35 + close * 0.65);
      beat = 1.15 - close * 0.7;
    }
    voice -= dt;
    if (speaker && voice <= 0) {
      const side = ((speaker.x - m.position.x) * Math.cos(m.yaw) - (speaker.z - m.position.z) * Math.sin(m.yaw)) / (nearest || 1);
      audio.groan(speaker.kind, THREE.MathUtils.clamp(side, -1, 1), THREE.MathUtils.clamp(1 - nearest / 14, 0.2, 1));
      voice = 3 + Math.random() * 3.5;
    }
  }

  const grip = (character: Character, side: 'l' | 'r') => {
    const hand = character.bone(`hand_${side}`).getWorldPosition(new THREE.Vector3());
    return hand.lerp(character.bone(`middle_01_${side}`).getWorldPosition(new THREE.Vector3()), 0.7);
  };

  return {
    reset,
    /** Several at once, springing a trap. Fewer if you only have your fists. */
    surprise(m: Moment) {
      const cast: [Kind, Entrance][] = [['zombie', 'floor'], ['ghost', 'wall'], ['vampire', 'ceiling']];
      for (const [kind, entrance] of cast.slice(0, arsenal.current ? 3 : 1)) {
        const at = ambushPoint(world, m.position, m.yaw, Math.random, horde.enemies);
        if (at) arrive(kind, entrance, at, m);
      }
      quiet = 12;
    },
    get enemies(): readonly Enemy[] {
      return horde.enemies.filter((e) => e.state !== 'dying');
    },
    /** Holding any weapon yet? */
    get armed() {
      return !!arsenal.current;
    },
    get dead() {
      return health <= 0;
    },
    attackDown() {
      trigger = pulled = true;
    },
    attackUp() {
      trigger = false;
    },
    aim(on: boolean) {
      aimHeld = on;
    },
    toggleAim() {
      if (arsenal.current && WEAPONS[arsenal.current].magazine) aimLocked = !aimLocked;
      else say('Aiming needs a gun');
    },
    release() {
      trigger = pulled = aimHeld = aimLocked = false;
    },
    /** Knocked by something that is not an enemy. */
    harm(amount: number) {
      if (health > 0) hurt(amount);
    },
    notify: say,
    /** The red edge of a hit, without losing health. */
    jolt() {
      pain = settings.reduceFlashing ? 0.35 : 0.8;
    },
    reload() {
      if (reload(arsenal)) audio.reloadSound(arsenal.current as 'pistol' | 'shotgun' | 'smg', WEAPONS[arsenal.current!].reload);
    },
    select(slot: number) {
      if (WEAPON_IDS[slot] && select(arsenal, WEAPON_IDS[slot])) audio.pickupSound();
    },
    cycle(direction: 1 | -1) {
      if (cycle(arsenal, direction)) audio.pickupSound();
    },
    interact() {
      if (!nearby) return;
      const { kind } = nearby;
      if (kind === 'health') {
        if (health >= MAX_HEALTH) return say('Health is full');
        health = Math.min(MAX_HEALTH, health + HEAL);
        say('Patched up');
      } else if (kind === 'ammo') {
        if (!takeAmmo(arsenal)) return say('Find a gun first');
        say('Ammo');
      } else {
        const first = !Object.keys(arsenal.owned).length;
        takeWeapon(arsenal, kind);
        say(first ? `${WEAPONS[kind].name} · Left click to attack` : WEAPONS[kind].name, 3);
      }
      audio.pickupSound();
      nearby.taken = true;
      nearby.group.visible = false;
      nearby = null;
    },

    /** Advances the fight by one frame and says how the player should be posed. */
    update(dt: number, m: Moment): Stance {
      const alive = health > 0;
      tickArsenal(arsenal, dt);
      raised = Math.max(0, raised - dt);
      swinging = Math.max(0, swinging - dt);
      flinching = Math.max(0, flinching - dt);
      blackout = Math.max(0, blackout - dt);
      messageTime -= dt;
      pain = Math.max(0, pain - dt * 0.9);
      lastShot = false;
      kick = 0;
      const startedBefore = swinging;
      const automatic = arsenal.current ? WEAPONS[arsenal.current].automatic : false;
      if (alive && (pulled || (trigger && automatic))) attack(m);
      pulled = false;
      const started = swinging > startedBefore ? swingKind : null;
      if (blow > 0 && (blow -= dt) <= 0) land(m);

      if (alive) {
        const last = trail[trail.length - 1];
        if (!last || Math.hypot(last.x - m.position.x, last.y - m.position.y, last.z - m.position.z) > 0.6) {
          trail.push({ ...m.position });
          if (trail.length > 60) trail.shift();
        }
        for (const e of horde.enemies) {
          const damage = stepEnemy(e, m.position, dt, world, trail);
          if (damage && health > 0) hurt(damage);
          // Whoever has been left far behind gives up.
          if (e.state === 'chasing' && Math.hypot(e.x - m.position.x, e.y - m.position.y, e.z - m.position.z) > 24) damageEnemy(e, e.health);
        }
        // The dead keep out of the death run: it is dangerous enough.
        if (inside(m.position)) {
          for (const e of horde.enemies) damageEnemy(e, e.health);
          quiet = Math.max(quiet, 6); // a breather when you come back out
        } else director(dt, m);
        atmosphere(dt, m);
      }

      nearby = null;
      let best = PICKUP_REACH;
      for (const p of pickups) {
        if (p.taken) continue;
        p.halo.material.opacity = 0.17 + Math.sin(performance.now() / 500) * 0.06;
        const d = Math.hypot(p.group.position.x - m.position.x, p.group.position.z - m.position.z);
        if (d < best && Math.abs(p.group.position.y - m.position.y) < 1.5) {
          best = d;
          nearby = p;
        }
      }

      for (const p of puffs) {
        if (!p.sprite.visible) continue;
        p.life -= dt;
        if (p.falls) p.velocity.y -= dt * 4;
        p.sprite.position.addScaledVector(p.velocity, dt);
        p.sprite.scale.setScalar(p.size * (1.8 - p.life));
        p.sprite.material.opacity = Math.max(0, Math.min(0.9, p.life * 2.4));
        if (p.life <= 0) p.sprite.visible = false;
      }

      const label: Record<PickupKind, string> = { pistol: 'pistol', shotgun: 'shotgun', smg: 'SMG', axe: 'fire axe', ammo: 'ammo', health: 'first aid' };
      const prompt = messageTime > 0 ? message : nearby ? `E · Pick up ${label[nearby.kind]}` : '';
      const gunInHand = !!arsenal.current && !!WEAPONS[arsenal.current].magazine;
      if (!gunInHand) aimLocked = false;
      const aiming = gunInHand && (aimHeld || aimLocked) && health > 0;
      const eye = m.camera.position;
      const skip = Math.max(0, eye.distanceTo(new THREE.Vector3(m.position.x, m.position.y + 1.4, m.position.z)) - 0.4);
      const onTarget = gunInHand && !!shoot(blockers, horde.enemies, eye, forwardOf(m.yaw, m.pitch), 40, skip);
      hud.update(dt, health, arsenal, prompt, pain + (health > 0 && health <= 25 ? 0.18 : 0), aiming, onTarget);

      const flinchNow = flinch;
      flinch = false;
      const gunHeld = !!arsenal.current && !!WEAPONS[arsenal.current].magazine;
      return {
        dead: health <= 0,
        aiming,
        gun: gunHeld && (aiming || trigger || raised > 0 || arsenal.reloading > 0),
        assist: aiming ? aimTarget(blockers, horde.enemies, eye, m.yaw, m.pitch) : null,
        reloading: arsenal.reloading > 0,
        shot: lastShot,
        recoiling: raised > 1.65,
        reloadSeconds: arsenal.current ? WEAPONS[arsenal.current].reload : 0,
        swing: started,
        swinging: swinging > 0,
        flinch: flinchNow,
        flinching: flinching > 0,
        blackout: blackout > 0,
        kick,
      };
    },

    /** Moves the bodies even after you fall. */
    animate(dt: number, time: number) {
      horde.update(dt, time);
    },

    /**
     * Puts the torch and weapon in the character's hands, once they have been posed.
     * Returns where the beam should start.
     */
    hold(dt: number, m: Moment, character: Character, stance: Stance, torchOn: boolean, visible: boolean): THREE.Vector3 {
      character.root.parent!.updateMatrixWorld(true);
      const look = forwardOf(m.yaw, m.pitch);
      const lowered = new THREE.Vector3(-Math.sin(m.facing) * 0.55, -0.85, -Math.cos(m.facing) * 0.55).normalize();

      torch.root.visible = visible && !stance.dead;
      torch.root.position.copy(grip(character, 'l'));
      torch.root.lookAt(torch.root.position.clone().add(torchOn && !stance.dead ? look : lowered));
      torch.lens.visible = torchOn && !stance.blackout;
      torch.root.updateMatrixWorld(true);

      for (const id of WEAPON_IDS) weapons[id].root.visible = false;
      const id = arsenal.current;
      if (id && visible && !stance.dead) {
        const { root, muzzle } = weapons[id];
        root.visible = true;
        root.position.copy(grip(character, 'r'));
        if (id === 'axe') {
          // The handle runs through the fist, from the little finger to the first.
          const up = character.bone('index_01_r').getWorldPosition(new THREE.Vector3())
            .sub(character.bone('pinky_01_r').getWorldPosition(new THREE.Vector3())).normalize();
          const out = character.bone('middle_01_r').getWorldPosition(new THREE.Vector3())
            .sub(character.bone('hand_r').getWorldPosition(new THREE.Vector3()));
          out.addScaledVector(up, -out.dot(up)).normalize();
          root.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3().crossVectors(up, out), up, out));
        } else {
          root.lookAt(root.position.clone().add(stance.gun && !stance.reloading ? look : lowered));
        }
        root.updateMatrixWorld(true);
        flash -= dt;
        if (flash > 0) {
          root.localToWorld(flashSprite.position.copy(muzzle));
          flashLight.position.copy(flashSprite.position);
        }
      }
      flashSprite.visible = flash > 0;
      flashSprite.scale.setScalar(settings.reduceFlashing ? 0.16 : 0.42 + Math.random() * 0.2);
      flashSprite.material.opacity = settings.reduceFlashing ? 0.5 : 1;
      flashLight.intensity = flash > 0 && !settings.reduceFlashing ? 22 : 0;

      const beam = torch.root.localToWorld(torch.tip.clone());
      // Against a wall the end of the torch can poke through, so light from the chest instead.
      const chest = new THREE.Vector3(m.position.x, m.position.y + 1.35, m.position.z);
      return rayFraction(blockers, chest, beam, 0.02) < 1 ? chest : beam;
    },

    hideHeld() {
      torch.root.visible = false;
      for (const id of WEAPON_IDS) weapons[id].root.visible = false;
      flashSprite.visible = false;
      flashLight.intensity = 0;
    },

    // For the developer test hooks only.
    debug: {
      give(id: WeaponId) {
        takeWeapon(arsenal, id);
        select(arsenal, id);
      },
      spawn(kind: Kind, entrance: Entrance, at: Position, m: Moment) {
        arrive(kind, entrance, at, m);
      },
      calm() {
        quiet = 1e9;
      },
      state: () => ({
        health, kills, current: arsenal.current, rounds: arsenal.current ? { ...arsenal.owned[arsenal.current]! } : null,
        enemies: horde.enemies.map((e) => ({ kind: e.kind, state: e.state, health: e.health, x: e.x, y: e.y, z: e.z })),
      }),
    },
  };
}
