import { Game } from './game/game';
import { audio } from './audio/audio';
import { hasSave } from './game/persistence';
import { STR, UIS } from './data/strings';
import { STORY_INTRO, STORY_SKIP, TITLE_FOOT } from './data/story';
import { TouchControls } from './ui/touch';
import { glyph } from './ui/icons';
import { logoCanvas } from './ui/art';

const game = new Game();
if (new URLSearchParams(location.search).has('touch')) game.input.isTouch = true;
const touch = game.input.isTouch ? new TouchControls(game.input, game.ui.root, game.ui) : null;
if (touch) document.body.classList.add('touch-mode');
if (touch) setInterval(() => touch.show(game.mode === 'play' && !game.player?.dead), 250);

/** The crown with its three broken shards, used over the logo. */
const EMBLEM = `<div class="emblem"><span class="crown">${glyph('crown', { scale: 4 })}</span><span class="sh">${glyph('shard')}</span><span class="sh">${glyph('shard')}</span><span class="sh">${glyph('shard')}</span></div>`;

/**
 * Paints the logo into `box` once the pixel font has arrived. Until then (and if the font never comes)
 * the box keeps its plain text, which the stylesheet sets in the same place and size.
 */
function paintLogo(box: HTMLElement, text: string, scale: number) {
  const fonts = (document as Document & { fonts?: FontFaceSet }).fonts;
  if (!fonts) return;
  fonts.load("700 12px 'Galmuri11'", text).then(() => {
    const c = logoCanvas(text, 'gold');
    c.style.width = `${c.width * scale}px`; c.style.height = `${c.height * scale}px`;
    box.textContent = ''; box.appendChild(c); box.classList.add('painted');
  }, () => { /* keep the text */ });
}

function loadingScreen() {
  const el = document.createElement('div');
  el.className = 'loading';
  const tip = UIS.tips[Math.floor(Math.random() * UIS.tips.length)];
  el.innerHTML = `${EMBLEM}<div class="logo small">${UIS.logo}</div><div class="ls">${STR.subtitle}</div><div class="lb"><i style="width:0"></i></div><div class="ll"></div><div class="ltip">${tip}</div>`;
  game.ui.root.appendChild(el);
  paintLogo(el.querySelector('.logo') as HTMLElement, UIS.logo, 3);
  const bar = el.querySelector('.lb i') as HTMLElement;
  const label = el.querySelector('.ll') as HTMLElement;
  return {
    async progress(f: number, text: string) {
      bar.style.width = `${Math.round(Math.max(0, Math.min(1, f)) * 240)}px`;
      label.textContent = text || UIS.loading;
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    },
    done() { el.classList.add('leaving'); setTimeout(() => el.remove(), 700); },
  };
}

function titleScreen() {
  game.mode = 'title';
  audio.setMusic('title');
  const save = hasSave();
  const el = game.ui.screen('title-screen', `
    <div class="tbox">
      ${EMBLEM}
      <div class="logo">${UIS.logo}</div>
      <div class="sub"><i></i><span>${STR.subtitle}</span><i></i></div>
      <div class="title-menu">
        ${save ? `<div class="tm interactive" id="t-continue">${STR.continueGame}</div>` : ''}
        <div class="tm interactive" id="t-new">${STR.newGame}</div>
        <div class="tm interactive" id="t-settings">${STR.settings}</div>
      </div>
    </div>
    <div class="title-foot">${TITLE_FOOT}</div>`);
  paintLogo(el.querySelector('.logo') as HTMLElement, UIS.logo, game.ui.root.classList.contains('short') ? 3 : 4);
  const unlock = () => { void audio.unlock(); };
  el.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });

  const items = Array.from(el.querySelectorAll<HTMLElement>('.tm'));
  let sel = 0;
  const mark = (i: number) => { sel = (i + items.length) % items.length; items.forEach((it, k) => it.classList.toggle('sel', k === sel)); };
  mark(0);
  items.forEach((it, k) => it.addEventListener('pointerenter', () => mark(k)));
  // arrows and W/S move the choice, Enter takes it (only while the title itself is in front)
  const onKey = (e: KeyboardEvent) => {
    if (!el.isConnected) { window.removeEventListener('keydown', onKey); return; }
    if (game.mode !== 'title' || document.querySelector('.modal')) return;
    if (e.code === 'ArrowDown' || e.code === 'KeyS') { mark(sel + 1); audio.play('uiClick'); }
    else if (e.code === 'ArrowUp' || e.code === 'KeyW') { mark(sel - 1); audio.play('uiClick'); }
    else if (e.code === 'Enter' || e.code === 'NumpadEnter') items[sel].click();
  };
  window.addEventListener('keydown', onKey);

  const cont = el.querySelector('#t-continue') as HTMLElement | null;
  if (cont) cont.onclick = () => { unlock(); audio.play('uiClick'); if (game.continueGame()) { el.remove(); enterPlay(false); } else { game.ui.notify(STR.loadFailed, 'warn', 4); } };
  (el.querySelector('#t-new') as HTMLElement).onclick = () => {
    unlock(); audio.play('uiClick');
    const begin = () => { el.remove(); story(); };
    if (save) game.ui.confirm(UIS.confirmNew, UIS.confirmYes, UIS.confirmNo, () => { audio.play('uiClick'); begin(); }, () => audio.play('uiClick'));
    else begin();
  };
  (el.querySelector('#t-settings') as HTMLElement).onclick = () => {
    unlock(); audio.play('uiClick');
    game.mode = 'menu';
    game.ui.openMenu('settings');
    const back = setInterval(() => { if (!document.querySelector('.menu')) { clearInterval(back); game.mode = 'title'; } }, 200);
  };
}

function story() {
  game.mode = 'story';
  const el = game.ui.screen('story-screen', `<div class="story">${STORY_INTRO.map((p, i) => `<p style="animation-delay:${i * 2.2}s">${p}</p>`).join('')}</div><div class="click-hint">${STORY_SKIP}</div>`);
  el.classList.add('interactive'); // the interface root lets clicks through by default; the story must take clicks and taps
  let done = false;
  const minT = performance.now() + 1200;
  const go = () => {
    if (done || performance.now() < minT) return;
    done = true;
    window.removeEventListener('keydown', go);
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 1200);
    game.newGame();
    enterPlay(true);
  };
  el.addEventListener('click', go);
  window.addEventListener('keydown', go);
}

function enterPlay(fresh: boolean) {
  game.mode = 'play';
  game.ui.showHud(true);
  game.input.requestLock();
  if (fresh) {
    setTimeout(() => game.ui.banner(UIS.introBanner[0], UIS.introBanner[1]), 600);
    if (game.input.isTouch) {
      setTimeout(() => game.ui.notify(UIS.touchHint, 'quest', 8), 1800);
    } else {
      setTimeout(() => game.ui.notify(UIS.hintFight, 'quest', 8), 1800);
      setTimeout(() => game.ui.notify(UIS.hintMove, '', 9), 4000);
    }
  } else {
    game.ui.banner(UIS.backBanner[0], UIS.backBanner[1]);
  }
}

(async () => {
  const ld = loadingScreen();
  try {
    await game.init((f, t) => ld.progress(f, t));
    game.start();
    await ld.progress(1, '');
    ld.done();
    titleScreen();
  } catch (err) {
    console.error(err);
    const box = document.createElement('div');
    box.className = 'fatal';
    const msg = document.createElement('small');
    msg.textContent = String((err as Error)?.message ?? err);
    box.innerHTML = `<div class="ft">${UIS.fatal}</div><div class="fh">${UIS.fatalHint}</div>`;
    box.insertBefore(msg, box.lastChild);
    document.body.appendChild(box);
  }
})();
