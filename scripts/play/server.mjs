// Play-test session: keeps one browser tab with the game open and plays it through real key and
// mouse input, one command at a time. Between commands the game stands still, so whoever is playing
// can look at the picture and think without being killed meanwhile. It answers with screenshot
// paths only: the player sees what a person at the screen would see, never the game's inner values.
//
// Started by `node scripts/play/play.mjs start`; talk to it only through play.mjs.
import http from 'node:http';
import { mkdirSync, appendFileSync, writeFileSync } from 'node:fs';
import { chromium } from 'playwright-core';

const PORT = Number(process.env.PLAY_PORT ?? 5199);
// set by each "start": where the game is served, where screenshots go, the screen size
let BASE = 'http://localhost:4173/', OUT = 'shots/play', W = 1280, H = 720;

const KEYS = {
  w: 'KeyW', a: 'KeyA', s: 'KeyS', d: 'KeyD', e: 'KeyE', f: 'KeyF', q: 'KeyQ', r: 'KeyR', c: 'KeyC', i: 'KeyI', k: 'KeyK', m: 'KeyM',
  j: 'KeyJ', t: 'KeyT', v: 'KeyV', g: 'KeyG', b: 'KeyB', h: 'KeyH', x: 'KeyX', z: 'KeyZ', y: 'KeyY', n: 'KeyN', l: 'KeyL', o: 'KeyO', p: 'KeyP', u: 'KeyU',
  1: 'Digit1', 2: 'Digit2', 3: 'Digit3', 4: 'Digit4', 5: 'Digit5', 6: 'Digit6', 7: 'Digit7', 8: 'Digit8', 9: 'Digit9', 0: 'Digit0',
  space: 'Space', shift: 'ShiftLeft', ctrl: 'ControlLeft', tab: 'Tab', esc: 'Escape', escape: 'Escape', enter: 'Enter',
  up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight',
};
const keyCode = (name) => {
  const c = KEYS[String(name).toLowerCase()];
  if (!c) throw new Error(`unknown key "${name}" (letters, digits, space, shift, ctrl, tab, esc, enter, arrows)`);
  return c;
};

let browser = null, page = null, shotN = 0;
let errLog = '';

async function open(fresh, o) {
  if (browser) await browser.close().catch(() => {});
  browser = null; page = null; shotN = 0;
  if (o.base) BASE = String(o.base);
  if (o.out) OUT = String(o.out);
  if (/^\d{3,4}x\d{3,4}$/.test(String(o.size ?? ''))) [W, H] = String(o.size).split('x').map(Number);
  mkdirSync(OUT, { recursive: true });
  errLog = `${OUT}/errors.log`;
  browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
    headless: true,
  });
  page = await browser.newPage({ viewport: { width: W, height: H } });
  writeFileSync(errLog, '');
  page.on('console', (m) => { if (m.type() === 'error' && !/404|favicon/.test(m.text())) appendFileSync(errLog, `console: ${m.text()}\n`); });
  page.on('pageerror', (e) => appendFileSync(errLog, `pageerror: ${e.message}\n`));
  await page.goto(BASE);
  if (fresh) { await page.evaluate(() => localStorage.clear()); await page.reload(); }
  await page.waitForSelector('.title-screen', { timeout: 90000 });
  await page.waitForTimeout(1200);
  await freeze(true);
}

const freeze = (on) => page.evaluate((v) => { if (window.__engine) window.__engine.frozen = v; }, on);
const sleep = (s) => page.waitForTimeout(Math.max(0, s) * 1000);

async function shot() {
  const file = `${OUT}/${String(++shotN).padStart(4, '0')}.png`;
  await page.screenshot({ path: file });
  return file;
}

/** Runs the game for `seconds` (real time) with whatever input is held, then stops it again. */
async function run(seconds, during) {
  await freeze(false);
  try { if (during) await during(); await sleep(seconds); } finally { await freeze(true); }
}

const num = (v, def, min, max) => {
  const n = v === undefined ? def : Number(v);
  if (!Number.isFinite(n)) throw new Error(`"${v}" is not a number`);
  return Math.min(max, Math.max(min, n));
};

async function one(cmd) {
  const [name, ...a] = cmd.trim().split(/\s+/);
  switch (name.toLowerCase()) {
    case 'wait': await run(num(a[0], 1, 0, 30)); break;
    case 'key': case 'press': { // tap one key, then let the game run a moment
      const code = keyCode(a[0]);
      await run(num(a[1], 0.5, 0.1, 30), async () => { await page.keyboard.down(code); await sleep(0.08); await page.keyboard.up(code); });
      break;
    }
    case 'hold': { // hold one or more keys (W+Shift) for some seconds
      const codes = String(a[0] ?? '').split('+').filter(Boolean).map(keyCode);
      if (!codes.length) throw new Error('hold needs keys, e.g. hold W+Shift 2');
      const secs = num(a[1], 1, 0.1, 30);
      await freeze(false);
      try { for (const c of codes) await page.keyboard.down(c); await sleep(secs); } finally { for (const c of codes) await page.keyboard.up(c).catch(() => {}); await freeze(true); }
      break;
    }
    case 'click': case 'rclick': { // click [x y] [holdSeconds]: screen pixels, default = centre
      const button = name.toLowerCase() === 'rclick' ? 'right' : 'left';
      const x = num(a[0], W / 2, 0, W - 1), y = num(a[1], H / 2, 0, H - 1), holdS = num(a[2], 0.08, 0.05, 10);
      await freeze(false);
      try { await page.mouse.move(x, y); await page.mouse.down({ button }); await sleep(holdS); await page.mouse.up({ button }); await sleep(0.6); } finally { await freeze(true); }
      break;
    }
    case 'move': await page.mouse.move(num(a[0], W / 2, 0, W - 1), num(a[1], H / 2, 0, H - 1)); await run(0.3); break; // hover (tooltips)
    case 'look': { // turn the view as a mouse would: pixels right, pixels down (300 px is about an eighth turn)
      const dx = num(a[0], 0, -4000, 4000), dy = num(a[1], 0, -2000, 2000);
      await run(0.5, async () => {
        const steps = 12;
        for (let i = 0; i < steps; i++) {
          await page.evaluate(([x, y]) => { const g = window.__game; if (g && g.mode === 'play' && !g.player.dead) g.cam.rotate(x, y); }, [dx / steps, dy / steps]);
          await sleep(0.02);
        }
      });
      break;
    }
    case 'wheel': await run(0.5, () => page.mouse.wheel(0, num(a[0], 1, -10, 10) * 100)); break;
    case 'combo': { // hold keys while clicking n times: combo W 3  (attack while moving)
      const codes = String(a[0] ?? '').split('+').filter((k) => k && k !== '-').map(keyCode);
      const n = num(a[1], 3, 1, 12);
      await freeze(false);
      try {
        for (const c of codes) await page.keyboard.down(c);
        for (let i = 0; i < n; i++) { await page.mouse.down(); await sleep(0.1); await page.mouse.up(); await sleep(0.42); }
      } finally { for (const c of codes) await page.keyboard.up(c).catch(() => {}); await freeze(true); }
      break;
    }
    case 'shot': break;
    default: throw new Error(`unknown command "${name}" (wait, key, hold, click, rclick, move, look, wheel, combo, shot)`);
  }
}

async function handle(body) {
  const { cmd = '', each = false, fresh = false } = body;
  if (cmd === 'start') {
    try { await open(fresh, body); } catch (e) { if (browser) await browser.close().catch(() => {}); browser = null; page = null; throw e; }
    return { shots: [await shot()], size: `${W}x${H}` };
  }
  if (cmd === 'stop') { if (browser) await browser.close().catch(() => {}); setTimeout(() => process.exit(0), 100); return { stopped: true }; }
  if (!page) throw new Error('no session: run "start" first');
  const shots = [];
  for (const part of String(cmd).split(';').map((s) => s.trim()).filter(Boolean)) {
    await one(part);
    if (each) shots.push(await shot());
  }
  if (!each) shots.push(await shot());
  return { shots };
}

let busy = Promise.resolve();
http.createServer((req, res) => {
  if (req.method !== 'POST') { res.writeHead(200).end('play session'); return; }
  let text = '';
  req.on('data', (c) => (text += c));
  req.on('end', () => {
    busy = busy.then(async () => {
      try { const out = await handle(JSON.parse(text || '{}')); res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(out)); }
      catch (e) { res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ error: String(e.message ?? e) })); }
    });
  });
}).listen(PORT, '127.0.0.1');
