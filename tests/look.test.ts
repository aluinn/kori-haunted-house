import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LOOK, randomLook, sanitise } from '../src/character/look.ts';

test('missing or broken saved data falls back to a valid look', () => {
  for (const bad of [null, 'x', 42, {}, { sex: 'robot', hair: 7, hairColour: 'red', piercings: 'all' }]) {
    assert.deepEqual(sanitise(bad), DEFAULT_LOOK);
  }
});

test('saved choices survive a round trip and unknown entries are dropped', () => {
  const look = sanitise({ ...DEFAULT_LOOK, sex: 'male', piercings: ['lip', 'nonsense'], tattoos: [] });
  assert.equal(look.sex, 'male');
  assert.deepEqual(look.piercings, ['lip']);
  assert.deepEqual(look.tattoos, []);
  assert.deepEqual(sanitise(JSON.parse(JSON.stringify(look))), look);
});

test('looks saved before the Build option was removed still load', () => {
  for (const build of ['slim', 'average', 'muscle', 'heavy']) {
    const look = sanitise({ ...DEFAULT_LOOK, sex: 'male', hair: 'mohawk', build });
    assert.equal(look.sex, 'male');
    assert.equal(look.hair, 'mohawk');
    assert.ok(!('build' in look));
  }
});

test('randomise keeps the chosen body and always gives a valid look', () => {
  for (let i = 0; i < 200; i++) {
    const look = randomLook('male');
    assert.equal(look.sex, 'male');
    assert.deepEqual(sanitise(look), look);
  }
});
