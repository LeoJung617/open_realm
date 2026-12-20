// Touch controls check (R-10) on a phone-sized touch-emulated page: stick moves, attack button swings.
// BASE=http://localhost:4173/ node scripts/touch.mjs
import { chromium } from 'playwright-core';
const base = process.env.BASE ?? 'http://localhost:5173/';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'], headless: true });
const ctx = await browser.newContext({ viewport: { width: 915, height: 412 }, hasTouch: true, isMobile: true, deviceScaleFactor: 2 });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
const res = [];
const check = (n, ok, info = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${info ? '  — ' + info : ''}`); };
const ev = (fn) => page.evaluate(fn);
await page.goto(base + '?touch=1');
await page.waitForSelector('.title-screen', { timeout: 60000 });
await page.tap('#t-new');
await page.waitForTimeout(1500);
await page.tap('.story-screen');
await page.waitForTimeout(1200);
check('touch controls visible in play', await ev(() => getComputedStyle(document.querySelector('.touch')).display !== 'none'));
await ev(() => { for (const e of window.__game.enemies) if (e.tag === 'opening') window.__game.combat.killEnemy(e, 'blade', false); });
const p0 = await ev(() => ({ x: window.__game.player.pos.x, z: window.__game.player.pos.z }));
const s = await (await page.$('.touch .stick')).boundingBox();
const cx = s.x + s.width / 2, cy = s.y + s.height / 2;
// drag the stick up with a CDP touch sequence
const cdp = await ctx.newCDPSession(page);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: cx, y: cy }] });
await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: cx, y: cy - 55 }] });
const trace = [];
for (let i = 0; i < 8; i++) { await page.waitForTimeout(250); trace.push(await ev(() => [window.__game.input.touchMove.y.toFixed(2), window.__game.player.pos.z.toFixed(1), window.__game.mode])); }
console.log('trace', JSON.stringify(trace));
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
const p1 = await ev(() => ({ x: window.__game.player.pos.x, z: window.__game.player.pos.z }));
const moved = Math.hypot(p1.x - p0.x, p1.z - p0.z);
check('stick moves the player', moved > 3, `${moved.toFixed(1)} m`);
const atk = await (await page.$('.touch .tb[data-action="attack"]')).boundingBox();
await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: atk.x + atk.width / 2, y: atk.y + atk.height / 2 }] });
await page.waitForTimeout(120);
await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
await page.waitForTimeout(80);
const action = await ev(() => window.__game.player.action);
check('attack button swings', /attack/.test(String(action)), String(action));
await page.waitForTimeout(600);
await page.screenshot({ path: 'shots/touch.png' });
check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
await browser.close();
const f = res.filter((x) => !x).length;
console.log(`\n${res.length - f}/${res.length} passed`);
process.exit(f ? 1 : 0);
