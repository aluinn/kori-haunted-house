import { pickQuality, QUALITIES, type Quality } from './graphics.ts';

export interface Settings {
  volume: number; // 0..1
  reduceFlashing: boolean;
  quality: Quality | null; // null: not chosen yet, so pick one to suit the device
  showFps: boolean;
}

const KEY = 'kori-settings';

function load(): Settings {
  const defaults: Settings = {
    volume: 0.7,
    reduceFlashing: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
    quality: null,
    showFps: false,
  };
  try {
    return { ...defaults, ...JSON.parse(localStorage.getItem(KEY) ?? '{}') };
  } catch {
    return defaults;
  }
}

export const settings: Settings = load();

export function saveSettings(): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    // Private browsing can block storage; the setting still applies for this visit.
  }
}

let suggested: Quality | null = null;

/** Asks the browser what it is running on. */
function suggest(): Quality {
  const gl = document.createElement('canvas').getContext('webgl2');
  const info = gl?.getExtension('WEBGL_debug_renderer_info');
  const gpu = String(gl?.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
  gl?.getExtension('WEBGL_lose_context')?.loseContext();
  const { hardwareConcurrency: cores = 0, deviceMemory: memory = 0 } = navigator as Navigator & { deviceMemory?: number };
  return pickQuality({ gpu, cores, memory, touch: window.matchMedia('(pointer: coarse)').matches });
}

/** The graphics level in use: the player's choice, or the one suggested for this device. */
export const quality = (): Quality =>
  settings.quality && QUALITIES.includes(settings.quality) ? settings.quality : (suggested ??= suggest());
