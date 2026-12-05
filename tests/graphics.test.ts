import test from 'node:test';
import assert from 'node:assert/strict';
import { pickQuality, PRESETS, QUALITIES, type Device } from '../src/graphics.ts';

const device = (gpu: string, more: Partial<Device> = {}): Device => ({ gpu, cores: 8, memory: 8, touch: false, ...more });

test('each level asks at least as much of the computer as the one below', () => {
  const climbing = ['shadows', 'filtering', 'treeDistance', 'foliage', 'rain', 'splashes', 'mist', 'motes', 'lights', 'glow'] as const;
  for (let i = 1; i < QUALITIES.length; i++) {
    for (const key of climbing) assert.ok(PRESETS[QUALITIES[i]][key] >= PRESETS[QUALITIES[i - 1]][key], `${QUALITIES[i]} ${key}`);
  }
});

test('the starting level suits the device, and Ultra is never forced on anyone', () => {
  assert.equal(pickQuality(device('ANGLE (Apple, ANGLE Metal Renderer: Apple M2)')), 'high');
  assert.equal(pickQuality(device('ANGLE (NVIDIA GeForce RTX 4090)')), 'high');
  assert.equal(pickQuality(device('ANGLE (Intel, Intel(R) UHD Graphics 620)')), 'low');
  assert.equal(pickQuality(device('ANGLE (Intel, Intel(R) Iris(R) Xe Graphics)')), 'medium');
  assert.equal(pickQuality(device('Google SwiftShader')), 'low');
  assert.equal(pickQuality(device('Apple GPU', { touch: true })), 'low');
  assert.equal(pickQuality(device('', { memory: 4 })), 'low');
  assert.equal(pickQuality(device('')), 'medium');
});
