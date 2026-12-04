// The round radar in the corner and the full map on M. Both are drawn from the floor plan.
import { levelAt, LEVELS, ROOMS, STAIRS, WALLS, wallBoxes, type Level } from '../world/layout';
import type { Position } from '../world/physics';

export interface MapView {
  player: Position;
  yaw: number;
  pieces: Position[];
  enemies: readonly Position[];
}

const FLOORS: [Level, string][] = [['upper', 'Upstairs'], ['ground', 'Ground floor'], ['basement', 'Basement']];
const walls = Object.fromEntries(
  FLOORS.map(([level]) => [level, WALLS.filter((w) => w.level === level).flatMap(wallBoxes).filter((b) => b.y0 === LEVELS[level])]),
) as unknown as Record<Level, { x0: number; x1: number; z0: number; z1: number }[]>;

function plan(g: CanvasRenderingContext2D, level: Level, scale: number) {
  g.fillStyle = '#b9ae90';
  for (const b of walls[level]) g.fillRect(b.x0 * scale, b.z0 * scale, Math.max(1.5, (b.x1 - b.x0) * scale), Math.max(1.5, (b.z1 - b.z0) * scale));
  g.strokeStyle = 'rgba(185,174,144,0.55)';
  g.lineWidth = 1;
  for (const s of STAIRS) {
    const [low, high] = [Math.min(s.yAtZ0, s.yAtZ1), Math.max(s.yAtZ0, s.yAtZ1)];
    if (LEVELS[level] < low || LEVELS[level] > high) continue;
    for (let z = s.z0; z <= s.z1; z += 0.75) {
      g.beginPath();
      g.moveTo(s.x0 * scale, z * scale);
      g.lineTo(s.x1 * scale, z * scale);
      g.stroke();
    }
  }
}

/** A coat hanger: a piece waiting to be found. */
function hanger(g: CanvasRenderingContext2D, x: number, y: number, size: number, note = '') {
  g.save();
  g.translate(x, y);
  g.strokeStyle = '#ffd36a';
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(-size, size * 0.5);
  g.lineTo(0, -size * 0.2);
  g.lineTo(size, size * 0.5);
  g.closePath();
  g.moveTo(0, -size * 0.2);
  g.arc(0, -size * 0.55, size * 0.32, Math.PI / 2, -Math.PI, true);
  g.stroke();
  if (note) {
    g.fillStyle = '#ffd36a';
    g.font = '9px serif';
    g.fillText(note, size * 0.8, -size * 0.3);
  }
  g.restore();
}

function arrow(g: CanvasRenderingContext2D, size: number) {
  g.fillStyle = '#e8222a';
  g.strokeStyle = '#fff';
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(0, -size);
  g.lineTo(size * 0.7, size * 0.8);
  g.lineTo(0, size * 0.35);
  g.lineTo(-size * 0.7, size * 0.8);
  g.closePath();
  g.fill();
  g.stroke();
}

export function createMinimap() {
  const radar = document.getElementById('minimap') as HTMLCanvasElement;
  const full = document.getElementById('fullmap') as HTMLCanvasElement;
  const SIZE = 190;
  const SCALE = 8; // pixels per metre on the radar
  radar.width = radar.height = SIZE * 2;
  let since = 0;

  const floorNote = (spot: Position, player: Position) =>
    levelAt(spot.y) === levelAt(player.y) ? '' : spot.y > player.y ? '▲' : '▼';

  return {
    update(dt: number, view: MapView) {
      since += dt;
      if (since < 1 / 30) return;
      since = 0;
      const g = radar.getContext('2d')!;
      const half = SIZE / 2;
      const { player, yaw } = view;
      const level = levelAt(player.y);
      g.setTransform(2, 0, 0, 2, 0, 0);
      g.clearRect(0, 0, SIZE, SIZE);
      g.save();
      g.beginPath();
      g.arc(half, half, half - 2, 0, Math.PI * 2);
      g.fillStyle = 'rgba(8,6,8,0.72)';
      g.fill();
      g.clip();
      g.translate(half, half);
      g.rotate(yaw); // what you face is at the top
      g.save();
      g.translate(-player.x * SCALE, -player.z * SCALE);
      plan(g, level, SCALE);
      for (const e of view.enemies) {
        if (levelAt(e.y) !== level) continue;
        g.fillStyle = '#ff2a2a';
        g.beginPath();
        g.arc(e.x * SCALE, e.z * SCALE, 3.5, 0, Math.PI * 2);
        g.fill();
      }
      g.restore();
      g.restore();
      // Pieces stay upright, and sit on the rim when they are further off.
      for (const spot of view.pieces) {
        let x = (spot.x - player.x) * SCALE;
        let y = (spot.z - player.z) * SCALE;
        [x, y] = [x * Math.cos(yaw) - y * Math.sin(yaw), x * Math.sin(yaw) + y * Math.cos(yaw)];
        const far = Math.hypot(x, y) / (half - 14);
        if (far > 1) [x, y] = [x / far, y / far];
        hanger(g, half + x, half + y, 7, floorNote(spot, player));
      }
      g.save();
      g.translate(half, half);
      arrow(g, 8);
      g.restore();
      g.strokeStyle = '#8d8268';
      g.lineWidth = 2;
      g.beginPath();
      g.arc(half, half, half - 2, 0, Math.PI * 2);
      g.stroke();
      g.fillStyle = '#e8dfc8';
      g.font = 'bold 13px serif';
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('N', half + Math.sin(yaw) * (half - 11), half - Math.cos(yaw) * (half - 11));
      g.textAlign = 'start';
      g.textBaseline = 'alphabetic';
    },
    /** All three floors side by side, north at the top, each as large as it will fit. */
    drawFull(view: MapView) {
      const height = 600;
      const top = 40;
      const south = 2; // metres: just beyond the front door
      const panels = FLOORS.map(([level, name]) => {
        const rooms = ROOMS.filter((r) => r.level === level);
        const north = Math.min(...rooms.map((r) => r.z0)) - 1;
        const scale = Math.min(11, (height - top) / (south - north));
        return { level, name, rooms, scale, width: 24 * scale + 24 };
      });
      const width = panels.reduce((sum, p) => sum + p.width, 0);
      full.width = width * 2;
      full.height = height * 2;
      const g = full.getContext('2d')!;
      g.setTransform(2, 0, 0, 2, 0, 0);
      g.fillStyle = 'rgba(8,6,8,0.94)';
      g.fillRect(0, 0, width, height);
      let left = 0;
      for (const { level, name, rooms, scale, width: panel } of panels) {
        const here = levelAt(view.player.y) === level;
        g.fillStyle = here ? '#e8dfc8' : '#8d8268';
        g.font = '16px serif';
        g.textAlign = 'center';
        g.fillText(name, left + panel / 2, 24);
        g.save();
        g.translate(left + panel / 2, height - south * scale - 6);
        plan(g, level, scale);
        g.font = '10px serif';
        g.fillStyle = '#a89d82';
        for (const room of rooms) {
          // Long names go onto two lines so neighbours do not run together.
          const words = room.name.split(' ');
          const lines = room.name.length > 11 && words.length > 1 ? [words[0], words.slice(1).join(' ')] : [room.name];
          lines.forEach((line, i) => g.fillText(line, ((room.x0 + room.x1) / 2) * scale, ((room.z0 + room.z1) / 2) * scale + i * 11));
        }
        for (const spot of view.pieces) if (levelAt(spot.y) === level) hanger(g, spot.x * scale, spot.z * scale - 12, 8);
        if (here) {
          g.translate(view.player.x * scale, Math.min(view.player.z, south - 0.5) * scale);
          g.rotate(-view.yaw);
          arrow(g, 8);
        }
        g.restore();
        left += panel;
      }
    },
  };
}
