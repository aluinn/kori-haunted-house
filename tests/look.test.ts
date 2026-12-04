import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_LOOK, randomLook, sanitise, switchSex, upgrade } from '../src/character/look.ts';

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

test('the female character starts with long hair, without undoing choices already made', () => {
  assert.equal(DEFAULT_LOOK.hair, 'long');
  assert.equal(switchSex(DEFAULT_LOOK, 'male').hair, 'liberty');
  assert.equal(switchSex(switchSex(DEFAULT_LOOK, 'male'), 'female').hair, 'long');
  assert.equal(switchSex({ ...DEFAULT_LOOK, hair: 'mohawk' }, 'male').hair, 'mohawk');
  assert.equal(upgrade({ ...DEFAULT_LOOK, hair: 'liberty' }).hair, 'long');
  assert.equal(upgrade({ ...DEFAULT_LOOK, hair: 'liberty', eyes: 'blue' }).hair, 'liberty');
});

test('the back accessory is saved with the look, and older saves start with none', () => {
  assert.equal(DEFAULT_LOOK.back, 'none');
  for (const back of ['backpack', 'guitar', 'skateboard'] as const) {
    assert.equal(sanitise(JSON.parse(JSON.stringify({ ...DEFAULT_LOOK, back }))).back, back);
  }
  const { back: _, ...older } = DEFAULT_LOOK;
  assert.equal(sanitise(older).back, 'none');
  assert.equal(sanitise({ ...DEFAULT_LOOK, back: 'jetpack' }).back, 'none');
});
