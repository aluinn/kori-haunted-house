import test from 'node:test';
import assert from 'node:assert/strict';
import { LOOPS, RECIPES, render, type SoundName } from '../src/sound/recipes.ts';

const SR = 22050; // half rate keeps the test quick

test('every sound renders: audible, never over full volume, and not endless', () => {
  for (const name of Object.keys(RECIPES) as SoundName[]) {
    const samples = render(name, 0, SR);
    let peak = 0;
    for (const v of samples) {
      assert.ok(Number.isFinite(v), `${name} has a broken sample`);
      peak = Math.max(peak, Math.abs(v));
    }
    assert.ok(peak > 0.5 && peak <= 0.951, `${name} peak ${peak}`);
    assert.ok(samples.length > SR * 0.05 && samples.length <= SR * (name === 'eerie' ? 8.1 : 5.1), `${name} lasts ${samples.length / SR}s`);
  }
});

test('the looping beds join up without a click', () => {
  for (const [name, make] of Object.entries(LOOPS)) {
    const loop = make(SR);
    assert.ok(loop.every(Number.isFinite), name);
    let steepest = 0;
    for (let i = 1; i < loop.length; i++) steepest = Math.max(steepest, Math.abs(loop[i] - loop[i - 1]));
    assert.ok(Math.abs(loop[0] - loop[loop.length - 1]) <= steepest, `${name} jumps at the join`);
  }
});
