// Makes the sounds away from the game, so nothing stutters while they are built.
import { LOOPS, RECIPES, render, type SoundName } from './recipes';

self.onmessage = (e: MessageEvent<number>) => {
  const sr = e.data;
  const send = (key: string, samples: Float32Array) => self.postMessage({ key, samples }, { transfer: [samples.buffer] });
  send('drone', LOOPS.drone(sr));
  for (const name of Object.keys(RECIPES) as SoundName[]) {
    for (let take = 0; take < RECIPES[name].takes; take++) send(`${name} ${take}`, render(name, take, sr));
  }
  send('presence', LOOPS.presence(sr));
  self.close();
};
