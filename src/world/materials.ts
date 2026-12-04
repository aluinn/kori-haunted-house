// Surface materials made from the CC0 Poly Haven textures in public/textures.
import * as THREE from 'three';

export type Materials = Awaited<ReturnType<typeof loadMaterials>>;

export async function loadMaterials() {
  const loader = new THREE.TextureLoader();
  const base = `${import.meta.env.BASE_URL}textures/`;
  async function load(file: string, colour: boolean) {
    const t = await loader.loadAsync(base + file);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    if (colour) t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  async function pair(name: string) {
    const [map, normalMap] = await Promise.all([load(`${name}.jpg`, true), load(`${name}_n.jpg`, false)]);
    return { map, normalMap };
  }
  const [leaves, mud, planks, blocks, slates, bark, plaster, flags] = await Promise.all(
    ['forest_leaves_02', 'brown_mud_leaves_01', 'wood_floor_deck', 'medieval_blocks_02', 'roof_slates_02',
      'bark_brown_02', 'damaged_plaster', 'stone_floor'].map(pair),
  );
  type Pair = typeof leaves;
  const surface = (p: Pair, color = 0xffffff) => new THREE.MeshLambertMaterial({ ...p, color });
  const flat = (color: number) => new THREE.MeshLambertMaterial({ color });
  const glow = (color: number) => new THREE.MeshBasicMaterial({ color });

  return {
    textures: { leaves, mud, planks, bark, plaster },
    ground: surface(leaves, 0x9a948c),
    path: surface(mud, 0xa8a09a),
    floor: surface(planks, 0xa6c0c8),
    wood: surface(planks, 0x8e9294),
    darkwood: surface(planks, 0x565a5c),
    facade: surface(blocks, 0x9b9aa6),
    trimstone: surface(flags, 0xb9b6b8),
    stone: surface(flags, 0x8c8a90),
    crypt: surface(blocks, 0x8c929c),
    roof: surface(slates, 0x77737f),
    bark: surface(bark, 0x8a7f76),
    plum: surface(plaster, 0xa8849c),
    teal: surface(plaster, 0x86a8ac),
    wine: surface(plaster, 0x6a2630),
    iron: new THREE.MeshStandardMaterial({ color: 0x17151b, roughness: 0.45, metalness: 0.7 }),
    brass: new THREE.MeshStandardMaterial({ color: 0x9a7838, roughness: 0.35, metalness: 0.8, emissive: 0x1a1204 }),
    cloth: surface(plaster, 0x4c1730),
    curtain: new THREE.MeshLambertMaterial({ color: 0x4a0f1e, side: THREE.DoubleSide }),
    // Smooth aged plaster: the bumps of the plaster texture without its patchy colour.
    ceiling: new THREE.MeshLambertMaterial({ color: 0x8d857c, normalMap: plaster.normalMap }),
    linen: surface(plaster, 0xc9c1b4),
    books: [flat(0x5c1c2a), flat(0x1b454b), flat(0x6b5122), flat(0x2e2440)],
    wax: flat(0xd9cfb4),
    flame: glow(0xffc766),
    window: glow(0xe8913a),
    black: flat(0x07050a),
  };
}
