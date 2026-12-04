import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BLADES, caught, CHECKPOINT, CRUSHERS, FINISH, FLOOR, newRun, PITS, respawn, SPIKES, START_LINE, stepRun,
} from '../src/game/gauntlet.ts';
import { fall, grounded, JUMP_SPEED, type Jump } from '../src/world/physics.ts';

const at = (z: number, x = -8) => ({ x, y: FLOOR, z });
const STEP = 1 / 60;

/** Is there a moment you can set off and get from one z to another, going straight? */
function canCross(from: number, to: number, speed: number): boolean {
  for (let start = 0; start < 12; start += 0.1) {
    let z = from;
    let t = start;
    while (z > to && !caught(at(z), 0, t)) {
      z -= speed * STEP;
      t += STEP;
    }
    if (z <= to) return true;
  }
  return false;
}

test('every timed obstacle has a gap you can get through at a run', () => {
  for (const b of BLADES) assert.ok(canCross(b.z + 1.2, b.z - 1.2, 2), `blade at ${b.z} cannot be walked`);
  for (const s of SPIKES) assert.ok(canCross(s.near + 0.6, s.far - 0.4, 5), `spikes at ${s.near}`);
  for (const c of CRUSHERS) assert.ok(canCross(c.z + 1.3, c.z - 1.3, 5), `crusher at ${c.z}`);
});

test('a running jump clears each pit; walking in or hopping short does not', () => {
  for (const pit of PITS) {
    const leap = (speed: number) => {
      let z = pit.near + 0.2;
      let j: Jump = { lift: 0, rise: JUMP_SPEED };
      let t = 0;
      do {
        j = fall(j, STEP);
        z -= speed * STEP;
        t += STEP;
        if (grounded(j)) break;
      } while (t < 2);
      return caught(at(z), 0, 0);
    };
    assert.equal(leap(5), null);
    assert.equal(leap(2), 'pit');
    assert.equal(caught(at((pit.near + pit.far) / 2), 0, 0), 'pit');
  }
});

test('being caught returns you to the last checkpoint, and the finish records your best', () => {
  const run = newRun();
  assert.equal(stepRun(run, at(START_LINE - 0.1), 0, 0, STEP)?.event, 'start');
  assert.ok(respawn(run).z > START_LINE);
  assert.equal(stepRun(run, at(-46.8), 0, 0, STEP)?.event, 'caught');
  assert.equal(stepRun(run, at(CHECKPOINT - 0.1), 0, 0, STEP)?.event, 'checkpoint');
  assert.equal(respawn(run).z, CHECKPOINT);
  assert.equal(caught(respawn(run), 0, 0), null);
  assert.equal(stepRun(run, at(FINISH - 0.5), 0, 0, 1)?.event, 'finish');
  assert.ok(run.best! > 0);
  stepRun(run, at(-28), 0, 0, STEP); // back out into the catacombs
  assert.equal(run.time, null);
  assert.equal(run.done, false);
});
