// Pieces found in the house stay unlocked in the wardrobe between visits.
import { ITEMS } from '../config';

const KEY = 'kori-found';

function found(): string[] {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

export function unlock(id: string): void {
  try {
    localStorage.setItem(KEY, JSON.stringify([...new Set([...found(), id])]));
  } catch {
    // Storage can be blocked; the piece is still collected for this visit.
  }
}

/** Customise options still waiting to be found. */
export function lockedWardrobe(): Set<string> {
  const have = found();
  return new Set(ITEMS.filter((item) => !have.includes(item.id)).map((item) => item.wardrobe));
}
