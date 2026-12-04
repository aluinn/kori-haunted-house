// The on-screen display: health, ammo, crosshair, prompts and the red edge when hurt.
import { MAX_HEALTH, WEAPONS, type Arsenal } from './combat';

const $ = (id: string) => document.getElementById(id)!;

export function createHud() {
  const health = $('health-fill');
  const healthText = $('health-text');
  const weapon = $('weapon-name');
  const ammo = $('weapon-ammo');
  const prompt = $('prompt');
  const crosshair = $('crosshair');
  const hurt = $('hurt');
  const last = new Map<HTMLElement, string>();
  const write = (el: HTMLElement, text: string) => {
    if (last.get(el) === text) return;
    last.set(el, text);
    el.textContent = text;
  };
  let marked = 0;

  return {
    update(dt: number, hp: number, a: Arsenal, message: string, pain: number, aiming: boolean, onTarget: boolean) {
      health.style.width = `${(Math.max(0, hp) / MAX_HEALTH) * 100}%`;
      health.classList.toggle('low', hp <= 35);
      write(healthText, String(Math.max(0, Math.ceil(hp))));
      const spec = a.current ? WEAPONS[a.current] : null;
      const rounds = a.current ? a.owned[a.current]! : null;
      write(weapon, spec ? spec.name : 'Unarmed');
      write(ammo, spec?.magazine ? (a.reloading > 0 ? 'Reloading…' : `${rounds!.mag} / ${rounds!.spare}`) : '');
      write(prompt, message || (spec?.magazine && !rounds!.mag && a.reloading <= 0 ? (rounds!.spare ? 'R · Reload' : 'Out of ammo') : ''));
      crosshair.hidden = !spec?.magazine;
      marked = Math.max(0, marked - dt);
      crosshair.classList.toggle('hit', marked > 0);
      crosshair.classList.toggle('aiming', aiming);
      crosshair.classList.toggle('on', onTarget);
      hurt.style.opacity = String(Math.min(0.85, pain));
    },
    hit() {
      marked = 0.12;
    },
  };
}
