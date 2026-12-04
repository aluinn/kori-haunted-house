export interface Settings {
  volume: number; // 0..1
  reduceFlashing: boolean;
}

const KEY = 'kori-settings';

function load(): Settings {
  const defaults: Settings = {
    volume: 0.7,
    reduceFlashing: window.matchMedia('(prefers-reduced-motion: reduce)').matches,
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
