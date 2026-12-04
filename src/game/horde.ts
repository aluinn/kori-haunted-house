// Draws the enemies: their bodies, how each one arrives, walks, strikes and falls.
import * as THREE from 'three';
import { loadCharacter, type Animator, type Character, type Corruption } from '../character/character';
import { DEFAULT_LOOK, type Look } from '../character/look';
import { ROOMS, roomAt } from '../world/layout';
import { ENTRANCE_SECONDS, KINDS, type Enemy, type Kind } from './combat';

const bare = { piercings: [], tattoos: [], makeup: [] } satisfies Partial<Look>;
const CASTING: Record<Kind, [Look, Corruption]> = {
  zombie: [
    { ...DEFAULT_LOOK, ...bare, sex: 'male', hair: 'crop', hairColour: '#2a251c', eyes: 'ice' },
    { skin: '#6f8a63', cloth: '#6a6250', eyes: 0xc9d85a, blood: 60 },
  ],
  vampire: [
    { ...DEFAULT_LOOK, ...bare, sex: 'female', hair: 'long', hairColour: '#15121a', eyes: 'ice', makeup: ['eyeliner', 'nails'] },
    { skin: '#a9aecb', cloth: '#4a0c14', eyes: 0xff1a10, blood: 12 },
  ],
  ghost: [
    { ...DEFAULT_LOOK, ...bare, sex: 'female', hair: 'long', hairColour: '#f1eef4', eyes: 'ice' },
    { skin: '#8fb6d8', cloth: '#9fb4cc', eyes: 0xbfe8ff, blood: 0, ghost: true },
  ],
};

const SINK_AFTER = 5; // seconds a body lies before the floor takes it
const GONE_AFTER = 6.5;

interface Body {
  enemy: Enemy;
  figure: Animator & { root: THREE.Group };
  offset: THREE.Vector3; // for ghosts coming out of a wall
  state: Enemy['state'] | '';
  moving: boolean;
}

export interface Horde {
  add(enemy: Enemy): void;
  /** Animates everyone; drops the bodies of the long dead. */
  update(dt: number, time: number): void;
  readonly enemies: Enemy[];
  clear(): void;
}

/** Towards the nearest wall of the room, so a ghost can pass out of it. */
function intoWall(e: Enemy): THREE.Vector3 {
  const room = ROOMS.find((r) => r.name === roomAt(e.x, e.y, e.z));
  if (!room) return new THREE.Vector3();
  const sides: [number, number, number][] = [
    [e.x - room.x0, -1, 0], [room.x1 - e.x, 1, 0], [e.z - room.z0, 0, -1], [room.z1 - e.z, 0, 1],
  ];
  const [distance, x, z] = sides.sort((a, b) => a[0] - b[0])[0];
  return new THREE.Vector3(x, 0, z).multiplyScalar(distance + 0.3);
}

export async function createHorde(scene: THREE.Scene): Promise<Horde> {
  const cast = {} as Record<Kind, Character>;
  await Promise.all(
    (Object.keys(CASTING) as Kind[]).map(async (kind) => {
      const [look, how] = CASTING[kind];
      const character = await loadCharacter(look.sex);
      await character.apply(look);
      character.corrupt(how);
      cast[kind] = character;
    }),
  );
  const bodies: Body[] = [];
  const enemies: Enemy[] = [];

  function pose(body: Body) {
    const { enemy: e, figure } = body;
    if (e.state === body.state && e.moving === body.moving) return;
    const changed = e.state !== body.state;
    body.state = e.state;
    body.moving = e.moving;
    if (e.state === 'arriving') {
      if (e.entrance === 'floor') figure.play('z_rise', figure.length('z_rise') / ENTRANCE_SECONDS.floor, true);
      else figure.play('z_idle');
    } else if (e.state === 'attacking') {
      // The clip's blow lands about 40% through; line that up with the rules' wind-up.
      figure.play('z_attack', (figure.length('z_attack') * 0.4) / KINDS[e.kind].windup, true);
    } else if (e.state === 'staggered') figure.play('hurt', 1.4, true);
    else if (e.state === 'dying') {
      if (changed) figure.play('die', 1.3, true);
    } else if (e.moving) figure.play(e.kind === 'vampire' ? 'walk' : 'z_walk', e.kind === 'vampire' ? KINDS.vampire.speed / 1.5 : KINDS[e.kind].speed / 0.85);
    else figure.play('z_idle');
  }

  return {
    enemies,
    add(enemy) {
      const figure = cast[enemy.kind].spawn();
      scene.add(figure.root);
      const offset = enemy.entrance === 'wall' ? intoWall(enemy) : new THREE.Vector3();
      bodies.push({ enemy, figure, offset, state: '', moving: false });
      enemies.push(enemy);
    },
    update(dt, time) {
      for (let i = bodies.length - 1; i >= 0; i--) {
        const body = bodies[i];
        const { enemy: e, figure } = body;
        if (e.state === 'dying') e.clock += dt;
        if (e.state === 'dying' && e.clock > (e.kind === 'ghost' ? 1.4 : GONE_AFTER)) {
          figure.stop();
          scene.remove(figure.root);
          bodies.splice(i, 1);
          enemies.splice(enemies.indexOf(e), 1);
          continue;
        }
        pose(body);
        figure.update(dt);
        figure.root.position.set(e.x, e.y, e.z);
        figure.root.rotation.y = e.facing;
        if (e.state === 'arriving') {
          const t = Math.min(1, e.clock / ENTRANCE_SECONDS[e.entrance]);
          if (e.entrance === 'ceiling') figure.root.position.y += 2.4 * Math.max(0, 1 - (t / 0.65) ** 2);
          else if (e.entrance === 'floor') figure.root.position.y -= 0.35 * Math.max(0, 1 - t * 2.5);
          else if (e.entrance === 'dark') figure.root.position.y -= 1.5 * (1 - Math.min(1, t * 1.8)) ** 2;
          else figure.root.position.addScaledVector(body.offset, 1 - t);
        }
        if (e.kind === 'ghost') {
          figure.root.position.y += 0.12 + Math.sin(time * 2.2 + e.x) * 0.07;
          // A banished ghost stretches thin and rises out of sight.
          if (e.state === 'dying') figure.root.scale.set(Math.max(0.01, 1 - e.clock / 1.4), 1 + e.clock * 0.8, Math.max(0.01, 1 - e.clock / 1.4));
        } else if (e.state === 'dying' && e.clock > SINK_AFTER) figure.root.position.y -= (e.clock - SINK_AFTER) * 0.4;
      }
    },
    clear() {
      for (const { figure } of bodies) {
        figure.stop();
        scene.remove(figure.root);
      }
      bodies.length = 0;
      enemies.length = 0;
    },
  };
}
