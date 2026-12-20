// User-like end-to-end check: title → new game → story → play → move → fight → save → reload → continue.
// Usage: node scripts/e2e.mjs [baseUrl]   (dev server must be running; screenshots go to shots/)
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:5173/';
mkdirSync('shots', { recursive: true });
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' && !/404|favicon/.test(m.text())) errors.push(m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
const results = [];
const check = (name, ok, info = '') => { results.push({ name, ok, info }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${info ? '  — ' + info : ''}`); };
const g = (fn, arg) => page.evaluate(fn, arg);

await page.goto(base);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('.title-screen', { timeout: 60000 });
await page.waitForTimeout(1500);
await page.screenshot({ path: 'shots/e2e-1-title.png' });
check('title screen shows', true);

await page.click('#t-new');
await page.waitForSelector('.story', { timeout: 5000 });
await page.waitForTimeout(2500);
await page.screenshot({ path: 'shots/e2e-2-story.png' });
await page.keyboard.press('Space');
await page.waitForTimeout(2500);
const mode = await g(() => window.__game.mode);
check('new game enters play mode', mode === 'play', mode);
await page.screenshot({ path: 'shots/e2e-3-play.png' });

// walk forward 2.5 s
const p0 = await g(() => ({ x: window.__game.player.pos.x, z: window.__game.player.pos.z }));
await page.keyboard.down('KeyW');
await page.waitForTimeout(2500);
await page.keyboard.up('KeyW');
const p1 = await g(() => ({ x: window.__game.player.pos.x, z: window.__game.player.pos.z }));
const moved = Math.hypot(p1.x - p0.x, p1.z - p0.z);
check('player moves with W', moved > 4, `${moved.toFixed(1)} m`);

// opening wolves exist and can be fought
const wolves = await g(() => window.__game.enemies.filter((e) => e.tag === 'opening' && e.alive).length);
check('opening wolves spawned', wolves === 3, String(wolves));
for (let i = 0; i < 6; i++) { await page.mouse.down(); await page.waitForTimeout(120); await page.mouse.up(); await page.waitForTimeout(350); }
await page.screenshot({ path: 'shots/e2e-4-fight.png' });

// fps over 5 s
await page.waitForTimeout(5000);
const fps = await g(() => window.__engine.fps);
check('fps >= 30 (desktop GPU)', fps >= 30, `${Math.round(fps)} fps`);

// cheat-free state save, reload, continue
await g(() => window.__game.save());
const saved = await g(() => !!localStorage.getItem('open_realm_save_v1'));
check('save written', saved);
const before = await g(() => ({ x: Math.round(window.__game.player.pos.x), z: Math.round(window.__game.player.pos.z), gold: window.__game.state.inventory.gold }));
await page.reload();
await page.waitForSelector('#t-continue', { timeout: 60000 });
await page.click('#t-continue');
await page.waitForTimeout(2000);
const after = await g(() => ({ mode: window.__game.mode, x: Math.round(window.__game.player.pos.x), z: Math.round(window.__game.player.pos.z), gold: window.__game.state.inventory.gold }));
check('continue restores position and gold', after.mode === 'play' && Math.abs(after.x - before.x) <= 1 && Math.abs(after.z - before.z) <= 1 && after.gold === before.gold, JSON.stringify({ before, after }));
await page.screenshot({ path: 'shots/e2e-5-continue.png' });
const resumed = await g(() => window.__game.flag('opening_done') || window.__game.enemies.some((e) => e.tag === 'opening' && e.alive));
check('saved mid-opening: the attack resumes on continue', resumed);

check('no console errors', errors.length === 0, errors.slice(0, 5).join(' | '));
await browser.close();
const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed ? 1 : 0);
