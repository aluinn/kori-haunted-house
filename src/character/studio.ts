// The Customise screen: a rotating, zoomable preview beside the options.
import * as THREE from 'three';
import { WARDROBE } from '../config';
import { lockedWardrobe } from '../collect/unlocks';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { loadCharacter, type Character, type Clip } from './character';
import {
  BACKS, EYES, FACES, HAIR, HAIR_COLOURS, loadLook, MAKEUP, PIERCINGS, randomLook, saveLook, SEXES, SKINS, switchSex, TATTOOS,
  BOTTOMS, TOPS, type Look,
} from './look';

export interface Studio {
  open(): void;
  close(): void;
}

type View = 'body' | 'face' | 'upper' | 'back';
/** Where to look and from how far, given the height of the head joint. */
const VIEWS: Record<View, (head: number) => [height: number, distance: number]> = {
  body: (head) => [head * 0.57, head * 2.75],
  back: (head) => [head - 0.4, 2.7],
  upper: (head) => [head - 0.17, 1.9],
  face: (head) => [head + 0.085, 1.2],
};

export function createStudio(canvas: HTMLCanvasElement, panel: HTMLElement, status: HTMLElement): Studio {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 30);
  const controls = new OrbitControls(camera, canvas);
  controls.enableDamping = true;
  controls.enablePan = false;
  controls.minDistance = 0.4;
  controls.maxDistance = 4.5;
  controls.minPolarAngle = 0.5;
  controls.maxPolarAngle = 2.2;
  controls.autoRotateSpeed = 1.6;

  const key = new THREE.DirectionalLight(0xfff0e2, 2.4);
  key.position.set(1.5, 2.5, -2.5);
  const pink = new THREE.DirectionalLight(0xff3d9a, 1.3);
  pink.position.set(-2.5, 1.5, 1.5);
  const teal = new THREE.DirectionalLight(0x2ee6d6, 1.6);
  teal.position.set(2.5, 1, 1.8);
  const fill = new THREE.DirectionalLight(0xe8ecff, 0.9); // soft front light, so black fabric keeps its detail
  fill.position.set(-1.2, 1.2, -2.8);
  scene.add(new THREE.HemisphereLight(0xcfd2ff, 0x2a1c26, 1.3), key, pink, teal, fill);

  // Follows the camera round the back, where the other lights do not reach.
  const behind = new THREE.DirectionalLight(0xfff2e6, 0);
  scene.add(behind);

  const floor = new THREE.Mesh(
    new THREE.CircleGeometry(0.75, 48),
    new THREE.MeshBasicMaterial({ color: 0x0d050a }), // flat, so it never glares
  );
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.002;
  scene.add(floor);

  let look: Look = loadLook();
  let character: Character | null = null;
  let loadedSex = '';
  let bare = false;
  let clip: Clip = 'idle';
  let raf = 0;
  let last = 0;
  let open = false;
  const cache = new Map<string, Promise<Character>>();

  /** Swaps anything not yet found for the plain version. */
  function wearable(value: Look): Look {
    const locked = lockedWardrobe();
    return {
      ...value,
      top: locked.has(value.top) ? 'basic' : value.top,
      bottom: locked.has(value.bottom) ? 'basic' : value.bottom,
    };
  }

  async function refresh() {
    status.textContent = loadedSex === look.sex ? '' : 'Loading…';
    const wanted = look.sex;
    try {
      let pending = cache.get(wanted);
      if (!pending) cache.set(wanted, (pending = loadCharacter(wanted)));
      const next = await pending;
      await next.apply(look, bare);
      if (wanted !== look.sex) return;
      if (character !== next) {
        if (character) scene.remove(character.root);
        character = next;
        scene.add(next.root);
        next.play(clip);
        view(current);
      }
      loadedSex = wanted;
      document.querySelector<HTMLElement>('[data-toggle="bare"]')!.hidden = wanted !== 'male';
      status.textContent = '';
    } catch (error) {
      console.error(error);
      cache.delete(wanted);
      status.textContent = 'Could not load the character. Check your connection and try again.';
    }
  }

  let current: View = 'body';
  function view(name: View) {
    current = name;
    const [height, distance] = VIEWS[name](character?.headHeight ?? 1.55);
    controls.target.set(0, height, 0);
    camera.position.set(0, height + (name === 'body' ? 0.12 : 0), name === 'back' ? distance : -distance); // characters face -z
    controls.update();
  }

  function changed() {
    saveLook(look);
    draw();
    void refresh();
  }

  function draw() {
    const scroll = panel.scrollTop;
    panel.replaceChildren();
    const section = (title: string, kind: string) => {
      const box = document.createElement('fieldset');
      const legend = document.createElement('legend');
      legend.textContent = title;
      const row = document.createElement('div');
      row.className = kind;
      box.append(legend, row);
      panel.append(box);
      return row;
    };
    const button = (row: HTMLElement, label: string, pressed: boolean, onClick: () => void, colour?: string) => {
      const b = document.createElement('button');
      b.type = 'button';
      if (colour) {
        b.className = 'swatch';
        b.style.background = colour;
        b.title = label;
        b.setAttribute('aria-label', label);
      } else b.textContent = label;
      b.setAttribute('aria-pressed', String(pressed));
      b.dataset.key = `${row.parentElement!.firstElementChild!.textContent}:${label}`;
      b.addEventListener('click', () => {
        const key = b.dataset.key!;
        onClick();
        changed();
        panel.querySelector<HTMLButtonElement>(`[data-key="${CSS.escape(key)}"]`)?.focus({ preventScroll: true });
      });
      row.append(b);
    };
    const choose = <K extends keyof Look>(title: string, field: K, options: readonly (readonly [string, string])[]) => {
      const row = section(title, 'chips');
      const locked = field === 'top' || field === 'bottom' ? lockedWardrobe() : new Set<string>();
      for (const [id, label] of options) {
        button(row, locked.has(id) ? `🔒 ${label}` : label, look[field] === id, () => (look = field === 'sex' ? switchSex(look, id as Look['sex']) : { ...look, [field]: id }));
        if (locked.has(id)) {
          const chip = row.lastElementChild as HTMLButtonElement;
          chip.disabled = true;
          chip.title = 'Find this piece in the house to unlock it';
        }
      }
    };
    const toggle = <K extends 'piercings' | 'tattoos' | 'makeup'>(title: string, field: K, options: readonly (readonly [string, string])[]) => {
      const row = section(title, 'chips');
      const current = look[field] as string[];
      for (const [id, label] of options) {
        button(row, label, current.includes(id), () => {
          const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
          look = { ...look, [field]: next };
        });
      }
    };

    choose('Character', 'sex', SEXES);
    for (const [title, slot, options] of [['Top', 'top', TOPS], ['Bottom', 'bottom', BOTTOMS]] as const) {
      choose(title, slot, options);
      const product = WARDROBE.find((p) => p.id === look[slot]);
      if (!product?.url) continue;
      const shop = document.createElement('a');
      shop.className = 'shop-piece';
      shop.textContent = 'Shop this piece ↗';
      shop.href = product.url;
      shop.target = '_blank';
      shop.rel = 'noopener noreferrer';
      panel.lastElementChild!.append(shop);
    }
    choose('Back', 'back', BACKS);
    // Picking something for your back turns the figure round to show it.
    for (const chip of panel.lastElementChild!.querySelectorAll('button')) {
      chip.addEventListener('click', () => view(chip.textContent === 'None' ? 'body' : 'back'));
    }
    const skins = section('Skin tone', 'chips');
    for (const s of SKINS) button(skins, s.id, look.skin === s.id, () => (look = { ...look, skin: s.id }), s.swatch);
    choose('Face', 'face', FACES);
    const eyes = section('Eye colour', 'chips');
    for (const [id, colour] of EYES) button(eyes, id, look.eyes === id, () => (look = { ...look, eyes: id }), colour);
    choose('Hair', 'hair', HAIR);
    const dyes = section('Hair colour', 'chips');
    for (const colour of HAIR_COLOURS) button(dyes, colour, look.hairColour === colour, () => (look = { ...look, hairColour: colour }), colour);
    const custom = document.createElement('input');
    custom.type = 'color';
    custom.value = look.hairColour;
    custom.title = 'Any colour';
    custom.setAttribute('aria-label', 'Any hair colour');
    custom.addEventListener('input', () => {
      look = { ...look, hairColour: custom.value };
      saveLook(look);
      void refresh();
    });
    custom.addEventListener('change', draw);
    dyes.append(custom);
    toggle('Piercings', 'piercings', PIERCINGS);
    toggle('Tattoos', 'tattoos', TATTOOS);
    toggle('Makeup', 'makeup', MAKEUP);
    panel.scrollTop = scroll;
  }

  // Preview-only controls (not part of the saved look).
  const tools = document.getElementById('studio-tools')!;
  tools.addEventListener('click', (e) => {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    if (b.dataset.view) view(b.dataset.view as View);
    if (b.dataset.clip) {
      clip = b.dataset.clip as Clip;
      character?.play(clip);
      tools.querySelectorAll('[data-clip]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    }
    if (b.dataset.toggle === 'spin') {
      controls.autoRotate = !controls.autoRotate;
      b.setAttribute('aria-pressed', String(controls.autoRotate));
    }
    if (b.dataset.toggle === 'bare') {
      bare = !bare;
      b.setAttribute('aria-pressed', String(bare));
      void refresh();
    }
  });
  document.getElementById('randomise')!.addEventListener('click', () => {
    look = wearable(randomLook(look.sex));
    changed();
  });

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas);

  function frame(now: number) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    character?.update(dt);
    controls.update();
    behind.position.copy(camera.position);
    behind.intensity = 2 * Math.max(0, camera.position.z / camera.position.length());
    renderer.render(scene, camera);
    raf = requestAnimationFrame(frame);
  }

  // Test hook, only present while developing.
  if (import.meta.env.DEV) {
    (window as unknown as Record<string, unknown>).__studio = {
      set(next: Partial<Look>) {
        look = { ...look, ...next };
        draw();
        return refresh();
      },
      view,
      orbit(angle: number) {
        const offset = camera.position.clone().sub(controls.target);
        offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), angle);
        camera.position.copy(controls.target).add(offset);
        controls.update();
      },
    };
  }

  return {
    open() {
      look = wearable(loadLook());
      saveLook(look);
      current = 'body';
      draw();
      view('body');
      resize();
      void refresh();
      if (!open) {
        open = true;
        last = performance.now();
        raf = requestAnimationFrame(frame);
      }
    },
    close() {
      open = false;
      cancelAnimationFrame(raf);
    },
  };
}
