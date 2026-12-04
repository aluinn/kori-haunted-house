// Finds where blood can hang from: the undersides of the actual letter strokes.

export interface DripPoint {
  x: number;
  y: number;
}

const SOLID = 128;

/**
 * @param rgba   pixel data of the logo
 * @param count  how many drip points to pick
 * @param spacing minimum horizontal gap between points at a similar height
 */
export function findDripPoints(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  count: number,
  spacing: number,
  random: () => number = Math.random,
): DripPoint[] {
  const solid = (x: number, y: number) => y < height && rgba[(y * width + x) * 4 + 3] >= SOLID;

  const outline: DripPoint[] = []; // lowest solid pixel in each column
  const inner: DripPoint[] = []; // every other underside
  for (let x = 0; x < width; x++) {
    let lowest = true;
    for (let y = height - 1; y >= 0; y--) {
      // A solid pixel with clear space below it is the underside of a stroke.
      if (!solid(x, y) || solid(x, y + 1) || solid(x, y + 2)) continue;
      (lowest ? outline : inner).push({ x, y });
      lowest = false;
    }
  }

  const chosen: DripPoint[] = [];
  const take = (pool: DripPoint[], limit: number) => {
    const candidates = [...pool];
    while (chosen.length < limit && candidates.length) {
      const i = Math.floor(random() * candidates.length);
      const p = candidates[i];
      candidates[i] = candidates[candidates.length - 1];
      candidates.pop();
      if (chosen.every((c) => Math.abs(c.x - p.x) >= spacing || Math.abs(c.y - p.y) >= spacing * 4)) {
        chosen.push(p);
      }
    }
  };
  take(outline, Math.ceil(count * 0.65));
  take(inner, count);
  return chosen;
}
