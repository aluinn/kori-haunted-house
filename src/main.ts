import { REWARD } from './reward';
import './style.css';
import * as audio from './audio';
import { SHOP_URL } from './config';
import type { Studio } from './character/studio';
import type { Game } from './game/game';
import { loadImage, playIntro } from './intro/intro';
import { QUALITIES, type Quality } from './graphics';
import { quality, saveSettings, settings } from './settings';

const $ = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T;

const gate = $('gate');
const menu = $('menu');
const canvas = $<HTMLCanvasElement>('intro');
const skipButton = $<HTMLButtonElement>('skip');
const enter = $<HTMLButtonElement>('enter');
const notice = $('notice');
const startButton = $<HTMLButtonElement>('start');
const gameCanvas = $<HTMLCanvasElement>('game');
const gameUi = $('game-ui');
const pauseScreen = $('pause');

$<HTMLAnchorElement>('shop').href = SHOP_URL;
$<HTMLAnchorElement>('win-shop').href = SHOP_URL;
// Some browsers (in-app ones especially) refuse to open a new tab: then go there in this one.
for (const id of ['win-shop', 'win-use']) {
  $<HTMLAnchorElement>(id).addEventListener('click', (e) => {
    e.preventDefault();
    const { href } = e.currentTarget as HTMLAnchorElement;
    const tab = window.open(href, '_blank');
    if (tab) tab.opener = null;
    else location.assign(href);
  });
}

// Volume and flashing controls appear on two screens; keep them in step.
const volumeInputs = document.querySelectorAll<HTMLInputElement>('[data-setting="volume"]');
const reduceInputs = document.querySelectorAll<HTMLInputElement>('[data-setting="reduce"]');
function syncSettings() {
  volumeInputs.forEach((el) => (el.value = String(Math.round(settings.volume * 100))));
  reduceInputs.forEach((el) => (el.checked = settings.reduceFlashing));
  document.body.classList.toggle('calm', settings.reduceFlashing);
}
volumeInputs.forEach((el) =>
  el.addEventListener('input', () => {
    settings.volume = Number(el.value) / 100;
    audio.applyVolume();
    saveSettings();
    syncSettings();
  }),
);
reduceInputs.forEach((el) =>
  el.addEventListener('change', () => {
    settings.reduceFlashing = el.checked;
    saveSettings();
    syncSettings();
  }),
);
syncSettings();

let logo: HTMLImageElement;
let skipIntro: (() => void) | null = null;

async function runIntro() {
  audio.unlockAudio();
  gate.hidden = true;
  menu.hidden = true;
  canvas.hidden = false;
  skipButton.hidden = false;
  $('intro-text').hidden = false;
  canvas.style.opacity = '1';

  const intro = playIntro(canvas, logo);
  skipIntro = intro.skip;
  // The menu sits behind the canvas so the final fade can reveal it.
  menu.hidden = false;
  menu.inert = true;
  showControls(false);
  await intro.done;

  skipIntro = null;
  canvas.hidden = true;
  skipButton.hidden = true;
  $('intro-text').hidden = true;
  menu.inert = false;
  audio.setDroneLevel(0.09);
  $('start').focus();
}

function showControls(show: boolean) {
  $('controls').hidden = !show;
  $('menu-buttons').hidden = show;
  notice.textContent = '';
}

enter.addEventListener('click', () => void runIntro());
skipButton.addEventListener('click', () => skipIntro?.());
// Old-console style: up and down move through the menu.
window.addEventListener('keydown', (e) => {
  const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
  if (!step) return;
  const list = !$('graphics').hidden ? $('graphics') : !$('win').hidden ? $('win') : !$('dead').hidden ? $('dead') : !pauseScreen.hidden ? pauseScreen : !menu.hidden && !$('menu-buttons').hidden ? $('menu-buttons') : null;
  if (!list) return;
  const items = [...list.querySelectorAll<HTMLElement>('.big')].filter((item) => item.getClientRects().length);
  const at = items.indexOf(document.activeElement as HTMLElement);
  e.preventDefault();
  items[at < 0 ? 0 : (at + step + items.length) % items.length].focus();
});
window.addEventListener('keydown', (e) => {
  if (skipIntro && ['Escape', 'Enter', ' '].includes(e.key)) {
    e.preventDefault();
    skipIntro();
  } else if (e.key === 'Escape' && !$('studio').hidden) {
    e.preventDefault();
    leaveStudio();
  } else if (e.key === 'Escape' && !$('controls').hidden) {
    showControls(false);
  }
});

/** The win screen, with the discount only if a code has been set. */
function showWin(code = REWARD.code) {
  $('win').hidden = false;
  $('win-reward').hidden = !code;
  $('win-offer').textContent = REWARD.offer;
  $('win-code').textContent = code;
  $<HTMLAnchorElement>('win-use').href = `${SHOP_URL}/discount/${encodeURIComponent(code)}`;
  $('win-terms').textContent = [REWARD.discount, REWARD.expiry, REWARD.limit].filter(Boolean).join(' · ');
  $('win-again').focus();
}
$('win-copy').addEventListener('click', () => {
  void navigator.clipboard.writeText($('win-code').textContent ?? '').then(() => ($('win-copy').textContent = 'Copied'));
});
$('win-again').addEventListener('click', () => {
  $('win').hidden = true;
  void game?.then((g) => g.retry());
});
$('win-quit').addEventListener('click', () => {
  $('win').hidden = true;
  $('dead-quit').click();
});
// Developer preview only (removed from the live build): add ?win to the address,
// or ?win&code=WHATEVER to see it with a code of your own typing.
if (import.meta.env.DEV) {
  const asked = new URLSearchParams(location.search);
  if (asked.has('win')) showWin(asked.get('code') ?? REWARD.code);
  // ?deathrun: "Click to begin" goes straight to the mouth of the death run.
  if (asked.has('deathrun')) {
    enter.addEventListener('click', (e) => {
      e.stopImmediatePropagation();
      audio.unlockAudio();
      $('gate').hidden = true;
      menu.hidden = false;
      void startGame().then(() => (window as unknown as { __game: { deathRun(): void } }).__game.deathRun());
    }, { capture: true });
  }
}

// The 3D code is fetched in the background so the entry screen appears quickly.
const gameModule = import('./game/game');
let game: Promise<Game> | null = null;
let card: ReturnType<typeof import('./collect/card').createCard> | null = null;
$('card-close').addEventListener('click', () => {
  card?.hide();
  void game?.then((g) => g.resume());
});
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !$('card').hidden) {
    e.stopImmediatePropagation(); // or the game, resuming, would take the same press as "pause"
    $('card-close').click();
  }
});

// ---------- graphics ----------
const NOTES: Record<Quality, string> = {
  low: 'For basic laptops',
  medium: 'A balance of looks and speed',
  high: 'For most gaming laptops and Macs',
  ultra: 'The best the game can look · needs a strong computer',
};
const graphicsScreen = $('graphics');
const showFps = $<HTMLInputElement>('show-fps');
let graphicsFrom: HTMLElement = menu; // the screen to go back to

function markQuality() {
  const chosen = quality();
  for (const button of graphicsScreen.querySelectorAll<HTMLElement>('[data-quality]')) {
    button.setAttribute('aria-checked', String(button.dataset.quality === chosen));
  }
  $('quality-note').textContent = NOTES[chosen] + (settings.quality ? '' : ' · chosen for this device');
  showFps.checked = settings.showFps;
}

function applyGraphics() {
  saveSettings();
  markQuality();
  void game?.then((g) => g.applyGraphics()); // straight away, with the run left where it is
}

function showGraphics(open: boolean) {
  if (open) graphicsFrom = pauseScreen.hidden ? menu : pauseScreen;
  graphicsScreen.hidden = !open;
  graphicsScreen.classList.toggle('over-game', graphicsFrom === pauseScreen);
  graphicsFrom.hidden = open;
  if (open) {
    markQuality();
    graphicsScreen.querySelector<HTMLElement>('[aria-checked="true"]')!.focus();
  } else graphicsFrom.querySelector<HTMLElement>('[data-graphics]')!.focus();
}

for (const button of document.querySelectorAll('[data-graphics]')) button.addEventListener('click', () => showGraphics(true));
for (const q of QUALITIES) {
  graphicsScreen.querySelector(`[data-quality="${q}"]`)!.addEventListener('click', () => {
    settings.quality = q;
    applyGraphics();
  });
}
showFps.addEventListener('change', () => {
  settings.showFps = showFps.checked;
  applyGraphics();
});
$('graphics-back').addEventListener('click', () => showGraphics(false));
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && !graphicsScreen.hidden) showGraphics(false);
});

function showPause(show: boolean) {
  pauseScreen.hidden = !show;
  if (show) $('resume').focus();
}

async function startGame() {
  startButton.disabled = true;
  notice.textContent = 'Opening the gate…';
  try {
    game ??= gameModule.then(({ createGame }) =>
      createGame(gameCanvas, {
        pauseRequested: () => {
          void game?.then((g) => g.pause());
          showPause(true);
        },
        roomChanged: (name) => ($('room').textContent = name),
        collected: (item, garment) => {
          void game?.then((g) => g.pause());
          void import('./collect/card').then(({ createCard }) => {
            card ??= createCard();
            card.show(item, garment);
          });
        },
        escaped: () => {
          void game?.then((g) => g.pause());
          gameUi.hidden = true;
          showWin();
        },
        died: () => {
          void game?.then((g) => g.pause());
          gameUi.hidden = true;
          $('dead').hidden = false;
          $('retry').focus();
        },
        cinematicEnded: () => {
          skipIntro = null;
          skipButton.hidden = true;
          gameUi.hidden = false;
        },
      }),
    );
    const g = await game;
    gameCanvas.hidden = false;
    await g.start();
    menu.hidden = true;
    gameUi.hidden = true;
    skipButton.hidden = false;
    skipIntro = () => g.skipCinematic();
    showPause(false);
    startButton.blur();
    notice.textContent = '';
  } catch (error) {
    console.error(error);
    game = null;
    gameCanvas.hidden = true;
    notice.textContent = 'Could not start the 3D game. Try refreshing, or use an up-to-date Chrome.';
  }
  startButton.disabled = false;
}


// The character screen opens from the menu, when a run starts, and from the pause menu.
let studio: Promise<Studio> | null = null;
let studioFor: 'menu' | 'start' | 'pause' = 'menu';

function openStudio(from: typeof studioFor) {
  studioFor = from;
  menu.hidden = true;
  pauseScreen.hidden = true;
  gameCanvas.hidden = true;
  gameUi.hidden = true;
  $('studio').hidden = false;
  $('studio-done').textContent = from === 'start' ? 'Begin' : 'Done';
  $('studio-back').hidden = from !== 'start';
  studio ??= import('./character/studio').then(({ createStudio }) =>
    createStudio($<HTMLCanvasElement>('studio-view'), $('studio-options'), $('studio-status')),
  );
  studio
    .then((s) => {
      if (!$('studio').hidden) s.open();
    })
    .catch((error) => {
      console.error(error);
      studio = null;
      $('studio-status').textContent = 'Could not open the 3D preview. Try refreshing the page.';
    });
}

function hideStudio() {
  void studio?.then((s) => s.close());
  $('studio').hidden = true;
}

/** Back out without starting a run. */
function leaveStudio() {
  hideStudio();
  if (studioFor === 'pause') {
    gameCanvas.hidden = false;
    gameUi.hidden = false;
    showPause(true);
    void game?.then((g) => g.redress()).catch((error) => console.error(error));
  } else {
    menu.hidden = false;
    (studioFor === 'start' ? startButton : $('customise')).focus();
  }
}

startButton.addEventListener('click', () => openStudio('start'));
$('customise').addEventListener('click', () => openStudio('menu'));
$('change-look').addEventListener('click', () => openStudio('pause'));
$('studio-back').addEventListener('click', leaveStudio);
$('studio-done').addEventListener('click', () => {
  if (studioFor !== 'start') return leaveStudio();
  hideStudio();
  menu.hidden = false; // shows "Opening the gate" while the house loads
  void startGame();
});
$('resume').addEventListener('click', () => {
  showPause(false);
  $('resume').blur();
  void game?.then((g) => g.resume());
});
$('retry').addEventListener('click', () => {
  $('dead').hidden = true;
  $('retry').blur();
  void game?.then((g) => g.retry()).catch((error) => console.error(error));
});
$('dead-quit').addEventListener('click', () => {
  $('dead').hidden = true;
  $('quit').click();
});
$('quit').addEventListener('click', () => {
  void game?.then((g) => g.stop());
  showPause(false);
  gameCanvas.hidden = true;
  gameUi.hidden = true;
  skipButton.hidden = true;
  skipIntro = null;
  menu.hidden = false;
  startButton.focus();
});
$('show-controls').addEventListener('click', () => {
  showControls(true);
  $('back').focus();
});
$('back').addEventListener('click', () => {
  showControls(false);
  $('show-controls').focus();
});
$('replay').addEventListener('click', () => void runIntro());

loadImage(`${import.meta.env.BASE_URL}assets/intro_logo_red_metal.png`)
  .then((img) => {
    logo = img;
    enter.disabled = false;
    enter.textContent = 'Click to begin';
  })
  .catch(() => {
    enter.textContent = 'Could not load - refresh the page';
  });
