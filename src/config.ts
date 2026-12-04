// Everything you might want to change about the shop lives in this file.

export const SHOP_URL = 'https://koriclub.com';

export interface ClothingItem {
  id: string;
  /** Shown in the game. Descriptions taken from the brief - swap in your real product names. */
  name: string;
  image: string;
  /** Where "Shop this piece" goes. */
  url: string;
}

export const ITEMS: ClothingItem[] = [
  {
    id: 'vest',
    name: 'Distressed Sleeveless Hoodie',
    image: 'assets/vest_black.png',
    // Confirmed by Kori Club: this page is the piece in vest_black.png
    url: 'https://koriclub.com/products/kori-distressed-hooded-tank-top',
  },
  {
    id: 'zip-hoodie',
    name: 'Grey Wash Zip Hoodie',
    image: 'assets/zip_hoodie_grey_wash.png',
    url: SHOP_URL, // TODO: add the exact product page
  },
  {
    id: 'sweats-black',
    name: 'Black Flared Sweatpants',
    image: 'assets/sweatpants_black_flared.png',
    url: SHOP_URL, // TODO: add the exact product page
  },
  {
    id: 'sweats-grey',
    name: 'Grey Wash Sweatpants',
    image: 'assets/sweatpants_grey_wash.png',
    url: SHOP_URL, // TODO: add the exact product page
  },
];

/** Your products that can be worn on the Customise screen (only ones modelled from your photos). */
export const WARDROBE = [
  { id: 'black-zip-up', name: 'Black Zip Up', slot: 'top', url: 'https://koriclub.com/products/black-zip-up' },
  { id: 'leopard-print-waffle-hoodie', name: 'Leopard Print Zip Up', slot: 'top', url: 'https://koriclub.com/products/leopard-print-waffle-hoodie' },
  { id: 'kori-henley', name: 'Kori Henley', slot: 'top', url: 'https://koriclub.com/products/kori-henley' },
  { id: 'grey-wash-hoodie', name: 'Grey Wash Zip Hoodie', slot: 'top', url: SHOP_URL }, // TODO: add the exact product page
  { id: 'kori-music-jeans', name: 'Music Denim', slot: 'bottom', url: 'https://koriclub.com/products/kori-music-jeans' },
  { id: 'fleece-drawstring-straight-leg-sweatpants', name: 'Kori Joggers', slot: 'bottom', url: 'https://koriclub.com/products/fleece-drawstring-straight-leg-sweatpants' },
  { id: 'grey-wash-sweatpants', name: 'Grey Wash Sweatpants', slot: 'bottom', url: SHOP_URL }, // TODO: add the exact product page
] as const;

/** 'easy' | 'normal' | 'hard' - takes effect once enemies arrive (stage 5). */
export const DIFFICULTY: 'easy' | 'normal' | 'hard' = 'normal';
