// Everything you might want to change about the shop lives in this file.

export const SHOP_URL = 'https://koriclub.com';

export interface ClothingItem {
  id: string;
  /** Shown in the game. */
  name: string;
  /** Where "Shop this piece" goes. */
  url: string;
  /** The photo the 3D piece is made from (transparent background), and a back photo if there is one. */
  photo: string;
  back?: string;
  shape: 'tank' | 'hoodie' | 'trousers';
  pale?: boolean;
  /** The Customise option this unlocks (an id from WARDROBE below). */
  wardrobe: string;
  /** Where it hides. Guarded by a locked cage (find the key) or by an ambush. */
  hide: { level: 'ground' | 'upper' | 'basement'; x: number; z: number; hint: string; guard?: 'cage' | 'ambush' };
}

const BACKS = 'assets/products/washed tracksuit/';

/** The pieces to collect. Add another here and it joins the hunt, the counter and the map. */
export const ITEMS: ClothingItem[] = [
  {
    id: 'vest',
    name: 'Distressed Hooded Tank Top',
    // Confirmed by Kori Club: this page is the piece in vest_black.png
    url: 'https://koriclub.com/products/kori-distressed-hooded-tank-top',
    photo: 'assets/vest_black.png',
    shape: 'tank',
    wardrobe: 'kori-distressed-tank',
    hide: { level: 'upper', x: -6.8, z: -3.5, hint: 'Upstairs · the bedroom, up the left stairs' },
  },
  {
    id: 'zip-hoodie',
    name: 'Grey Wash Zip Hoodie',
    url: SHOP_URL, // TODO: add the exact product page
    photo: 'assets/zip_hoodie_grey_wash.png',
    back: `${BACKS}f2adbcd67dce4a5a8821b264c91155d6.png.avif`,
    shape: 'hoodie',
    pale: true,
    wardrobe: 'grey-wash-hoodie',
    hide: { level: 'ground', x: 6.2, z: -27.5, hint: 'Caged in the music room · the key is in the kitchen', guard: 'cage' },
  },
  {
    id: 'sweats-black',
    name: 'Black Flared Sweatpants',
    url: SHOP_URL, // TODO: add the exact product page
    photo: 'assets/sweatpants_black_flared.png',
    shape: 'trousers',
    wardrobe: 'kori-flared-sweatpants',
    hide: { level: 'upper', x: 7.5, z: -13, hint: 'Something guards the attic, upstairs on the right', guard: 'ambush' },
  },
  {
    id: 'sweats-grey',
    name: 'Grey Wash Sweatpants',
    url: SHOP_URL, // TODO: add the exact product page
    photo: 'assets/sweatpants_grey_wash.png',
    back: `${BACKS}a88046e740a048449c4770d2e811db3a.png.avif`,
    shape: 'trousers',
    pale: true,
    wardrobe: 'grey-wash-sweatpants',
    hide: { level: 'basement', x: -8, z: -76, hint: 'At the far end of the death run, beyond the catacombs' },
  },
];

/** The key to the cage. */
export const KEY_SPOT = { level: 'ground', x: -9.4, z: -11.2 } as const;

/** Your products that can be worn on the Customise screen (only ones modelled from your photos). */
export const WARDROBE = [
  { id: 'black-zip-up', name: 'Black Zip Up', slot: 'top', url: 'https://koriclub.com/products/black-zip-up' },
  { id: 'leopard-print-waffle-hoodie', name: 'Leopard Print Zip Up', slot: 'top', url: 'https://koriclub.com/products/leopard-print-waffle-hoodie' },
  { id: 'kori-henley', name: 'Kori Henley', slot: 'top', url: 'https://koriclub.com/products/kori-henley' },
  { id: 'grey-wash-hoodie', name: 'Grey Wash Zip Hoodie', slot: 'top', url: SHOP_URL }, // TODO: add the exact product page
  { id: 'kori-distressed-tank', name: 'Distressed Hooded Tank Top', slot: 'top', url: 'https://koriclub.com/products/kori-distressed-hooded-tank-top' },
  { id: 'kori-music-jeans', name: 'Music Denim', slot: 'bottom', url: 'https://koriclub.com/products/kori-music-jeans' },
  { id: 'fleece-drawstring-straight-leg-sweatpants', name: 'Kori Joggers', slot: 'bottom', url: 'https://koriclub.com/products/fleece-drawstring-straight-leg-sweatpants' },
  { id: 'grey-wash-sweatpants', name: 'Grey Wash Sweatpants', slot: 'bottom', url: SHOP_URL }, // TODO: add the exact product page
  { id: 'kori-flared-sweatpants', name: 'Black Flared Sweatpants', slot: 'bottom', url: SHOP_URL }, // TODO: add the exact product page
] as const;

/** 'easy' | 'normal' | 'hard' - takes effect once enemies arrive (stage 5). */
export const DIFFICULTY: 'easy' | 'normal' | 'hard' = 'normal';
