import { Game } from './game/game';
import { audio } from './audio/audio';
import { hasSave } from './game/persistence';
import { STR } from './data/strings';
import { STORY_INTRO, STORY_SKIP, TITLE_FOOT } from './data/story';
import { TouchControls } from './ui/touch';

const game = new Game();
if (new URLSearchParams(location.search).has('touch')) game.input.isTouch = true;
const touch = game.input.isTouch ? new TouchControls(game.input) : null;
if (touch) document.body.classList.add('touch-mode');
if (touch) setInterval(() => touch.show(game.mode === 'play' && !game.player?.dead), 250);

function loadingScreen() {
  const el = document.createElement('div');
  el.className = 'loading';
  el.innerHTML = `<div class="lt">OPEN REALM</div><div class="lb"><i style="width:0%"></i></div><div class="ll" style="margin-top:12px;font-size:13px;color:#8a7d66;letter-spacing:.2em"></div>`;
  document.body.appendChild(el);
  const bar = el.querySelector('i') as HTMLElement;
  const label = el.querySelector('.ll') as HTMLElement;
  return {
    async progress(f: number, text: string) {
      bar.style.width = `${Math.round(f * 100)}%`;
      label.textContent = text;
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
    },
    done() { el.style.opacity = '0'; setTimeout(() => el.remove(), 1000); },
  };
}

function titleScreen() {
  game.mode = 'title';
  audio.setMusic('title');
  const save = hasSave();
  const el = game.ui.screen('title-screen', `
    <div class="logo">OPEN REALM</div>
    <div class="sub">${STR.subtitle}</div>
    <div class="orn"></div>
    <div class="title-menu">
      ${save ? `<div class="tm interactive" id="t-continue">${STR.continueGame}</div>` : ''}
      <div class="tm interactive" id="t-new">${STR.newGame}</div>
      <div class="tm interactive" id="t-settings">${STR.settings}</div>
    </div>
    <div class="title-foot">${TITLE_FOOT}</div>`);
  const unlock = () => { void audio.unlock(); };
  el.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });
  const cont = el.querySelector('#t-continue') as HTMLElement | null;
  if (cont) cont.onclick = () => { unlock(); audio.play('uiClick'); if (game.continueGame()) { el.remove(); enterPlay(false); } else { game.ui.notify(STR.loadFailed, 'warn', 4); } };
  (el.querySelector('#t-new') as HTMLElement).onclick = () => {
    unlock(); audio.play('uiClick');
    if (save && !confirm('저장된 여정이 지워집니다. 새로 시작할까요?')) return;
    el.remove(); story();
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
  el.style.background = 'rgba(0,0,0,.78)';
  el.classList.add('interactive'); // #ui is pointer-events:none by default; the story must take clicks/taps
  let done = false;
  const minT = performance.now() + 1200;
  const go = () => {
    if (done || performance.now() < minT) return;
    done = true;
    window.removeEventListener('keydown', go);
    el.style.transition = 'opacity 1.2s'; el.style.opacity = '0';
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
    setTimeout(() => game.ui.banner('애쉬포드', '해 질 녘'), 600);
    if (game.input.isTouch) {
      setTimeout(() => game.ui.notify('늑대 울음소리 — 마을이 습격당하고 있다! <b>⚔</b> 공격 · <b>🛡</b> 막기 · <b>⤾</b> 구르기', 'quest', 8), 1800);
    } else {
      setTimeout(() => game.ui.notify('늑대 울음소리 — 마을이 습격당하고 있다! <b>좌클릭</b> 공격 · <b>우클릭</b> 막기 · <b>Space</b> 구르기', 'quest', 8), 1800);
      setTimeout(() => game.ui.notify('<b>WASD</b> 이동 · <b>Shift</b> 달리기 · <b>Ctrl</b> 웅크리기 · <b>E</b> 상호작용 · <b>Tab</b> 소지품 · <b>K</b> 숙련', '', 9), 4000);
    }
  } else {
    game.ui.banner('돌아왔다', '잿빛 왕관');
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
    document.body.insertAdjacentHTML('beforeend', `<div style="position:fixed;inset:0;display:flex;align-items:center;justify-content:center;color:#d9c9a3;background:#000;font-size:18px;text-align:center;padding:40px">세계를 불러오지 못했다.<br><small style="opacity:.6">${String((err as Error)?.message ?? err)}</small><br><small style="opacity:.6">WebGL을 지원하는 최신 브라우저가 필요합니다.</small></div>`);
  }
})();
