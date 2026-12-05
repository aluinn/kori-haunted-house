// The four graphics levels. Only how the game is drawn changes: never what is in it, how far you
// can see through the dark (fog, torch and ambient light are the same on every level) or how it plays.
// Pure data (no Three.js) so it can be tested.

export const QUALITIES = ['low', 'medium', 'high', 'ultra'] as const;
export type Quality = (typeof QUALITIES)[number];

export interface Graphics {
  pixelRatio: number; // the sharpest the screen is drawn at...
  scale: number; // ...times this
  shadows: number; // size of the torch's shadow picture
  shadowEvery: number; // redraw it every so many frames
  samples: number; // multisample antialiasing
  fxaa: boolean; // the cheaper antialiasing
  filtering: number; // anisotropy: how sharp floors stay at a slant
  treeDistance: number; // metres beyond which the woods are not drawn
  foliage: number; // 1 is the standard woods
  rain: number; // drops
  splashes: number;
  mist: number; // share of the fog banks and floor mist; fewer ones are made thicker to match
  motes: number; // dust in the air
  reflections: 'off' | 'sky' | 'scene';
  // Candles and lamps lit for real at once. Kept close together, as this changes how bright rooms are.
  lights: number;
  glow: number; // post-processing: bloom round bright things
}

export const PRESETS: Record<Quality, Graphics> = {
  low: {
    pixelRatio: 1, scale: 0.7, shadows: 512, shadowEvery: 3, samples: 0, fxaa: false, filtering: 1,
    treeDistance: 64, foliage: 0.55, rain: 2000, splashes: 150, mist: 0.5, motes: 100, reflections: 'off', lights: 10, glow: 0,
  },
  medium: {
    pixelRatio: 1, scale: 1, shadows: 1024, shadowEvery: 2, samples: 0, fxaa: true, filtering: 4,
    treeDistance: 80, foliage: 0.7, rain: 4500, splashes: 420, mist: 0.75, motes: 250, reflections: 'sky', lights: 11, glow: 0,
  },
  high: {
    pixelRatio: 1.5, scale: 1, shadows: 1024, shadowEvery: 1, samples: 4, fxaa: false, filtering: 8,
    treeDistance: 1000, foliage: 1, rain: 7000, splashes: 700, mist: 1, motes: 420, reflections: 'sky', lights: 12, glow: 0,
  },
  ultra: {
    pixelRatio: 2, scale: 1, shadows: 2048, shadowEvery: 1, samples: 4, fxaa: false, filtering: 16,
    treeDistance: 1000, foliage: 1.35, rain: 11000, splashes: 1100, mist: 1.3, motes: 700, reflections: 'scene', lights: 12, glow: 0.55,
  },
};

export interface Device {
  gpu: string; // the graphics chip's name, if the browser gives it
  cores: number;
  memory: number; // GB, or 0 when unknown
  touch: boolean; // a phone or tablet
}

/** The level to start on when the player has not chosen. Never Ultra: that is theirs to ask for. */
export function pickQuality(d: Device): Quality {
  const gpu = d.gpu.toLowerCase();
  if (/swiftshader|llvmpipe|software|basic render/.test(gpu) || d.touch) return 'low';
  if ((d.cores && d.cores <= 2) || (d.memory && d.memory <= 4)) return 'low';
  if (/apple (m\d|gpu)|nvidia|geforce|rtx|radeon (rx|pro)/.test(gpu)) return 'high';
  if (/intel.*(uhd|hd graphics)/.test(gpu)) return 'low';
  return 'medium';
}
