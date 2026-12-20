// Systems check in the real build: AI chase, death/respawn, shop buy/sell, settings, night undead, compass target, fire+rain.
// BASE=http://localhost:4173/ node scripts/systems.mjs
import { chromium } from 'playwright-core';
const base = process.env.BASE ?? 'http://localhost:5173/';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'], headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()); });
const res = [];
const check = (n, ok, info = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${info ? '  — ' + info : ''}`); };
const ev = (fn, a) => page.evaluate(fn, a);
const burningCount = () => ev(() => { const f = window.__game.fire; return f.grid ? Array.from(f.grid.burn).filter((x) => x > 0).length : 0; });

await page.goto(base);
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('.title-screen', { timeout: 60000 });
await page.click('#t-new');
await page.waitForTimeout(1500);
await page.keyboard.press('Space');
await page.waitForTimeout(800);

// AI: opening wolves close in on the player and attack
const d0 = await ev(() => { const g = window.__game; const w = g.enemies.filter((e) => e.tag === 'opening'); return Math.min(...w.map((e) => e.pos.distanceTo(g.player.pos))); });
await page.waitForTimeout(2500);
const d1 = await ev(() => { const g = window.__game; const w = g.enemies.filter((e) => e.tag === 'opening' && e.alive); return Math.min(...w.map((e) => e.pos.distanceTo(g.player.pos))); });
check('enemies detect and chase', d1 < d0 - 3 || d1 < 3, `${d0.toFixed(1)} m -> ${d1.toFixed(1)} m`);
await page.waitForTimeout(7000);
check('enemies attack the player', await ev(() => window.__game.state.hp < window.__game.maxHp), String(await ev(() => Math.round(window.__game.state.hp))));

// compass: main quest tracked and a target location exists
const tracked = await ev(() => window.__game.state.quests.tracked);
check('main quest tracked for the compass', tracked === 'main', String(tracked));

// death -> respawn at the last campfire
await ev(() => { const g = window.__game; g.state.hp = 0; g.onPlayerDeath(); });
await page.waitForSelector('#respawn', { timeout: 5000 });
await page.screenshot({ path: 'shots/sys-death.png' });
await page.click('#respawn');
await page.waitForTimeout(500);
const after = await ev(() => { const g = window.__game; return { mode: g.mode, hp: g.state.hp, max: g.maxHp, d: Math.hypot(g.player.pos.x - 6, g.player.pos.z - 312) }; });
check('respawn at campfire with full health', after.mode === 'play' && after.hp === after.max && after.d < 6, JSON.stringify(after));

// shop: buy and sell at the smith
await ev(() => { const g = window.__game; for (const e of g.enemies.filter((e) => e.tag === 'opening')) g.combat.killEnemy(e, 'blade', false); g.state.inventory.gold = 500; g.interact.openShop('smith'); });
await page.waitForTimeout(400);
await page.screenshot({ path: 'shots/sys-shop.png' });
const before = await ev(() => ({ gold: window.__game.state.inventory.gold, n: window.__game.state.inventory.items.length }));
const cols = await page.$$('.menu .shop-cols .col');
const buyItems = cols.length ? await cols[0].$$('.item-row') : [];
if (buyItems.length) await buyItems[0].click();
await page.waitForTimeout(300);
const mid = await ev(() => ({ gold: window.__game.state.inventory.gold, n: window.__game.state.inventory.items.length }));
check('buy an item at the smith', mid.gold < before.gold, JSON.stringify({ before, mid, cols: cols.length, buy: buyItems.length }));
const cols2 = await page.$$('.menu .shop-cols .col');
const sellItems = cols2.length > 1 ? await cols2[1].$$('.item-row') : [];
if (sellItems.length) await sellItems[sellItems.length - 1].click();
await page.waitForTimeout(300);
const endGold = await ev(() => window.__game.state.inventory.gold);
check('sell an item', endGold > mid.gold, JSON.stringify({ mid: mid.gold, end: endGold, sell: sellItems.length }));
await ev(() => window.__game.interact.closeShop());

// settings: change graphics quality from the menu
await ev(() => window.__game.openMenu('settings'));
await page.waitForTimeout(300);
await page.click('.seg span:first-child');
await page.waitForTimeout(300);
const q = await ev(() => window.__game.settings.quality);
check('settings change graphics quality', q === 'low', q);
await page.screenshot({ path: 'shots/sys-settings.png' });
await page.click('.seg span:nth-child(3)');
await ev(() => window.__game.closeMenu());

// night undead near Wolfwood
await ev(() => { const g = window.__game; g.state.dayTime = 0.97; g.player.placeAt(-380, 245); });
await page.waitForTimeout(2500);
const sk = await ev(() => window.__game.enemies.filter((e) => e.alive && e.def.id.includes('skeleton')).length);
check('undead rise at night', sk > 0, `${sk} skeletons`);

// fire spreads on dry grass, rain puts it out
await ev(() => { const g = window.__game; g.state.dayTime = 0.45; g.state.weather = 'clear'; g.weatherFx.rain = 0; g.player.placeAt(80, 200); });
await page.waitForTimeout(500);
const lit = await ev(() => window.__game.fire.igniteAt(90, 200));
await page.waitForTimeout(4000);
const burning = await burningCount();
check('fire ignites and spreads on grass', lit && burning > 1, `${burning} cells`);
await page.screenshot({ path: 'shots/sys-fire.png' });
await ev(() => { const g = window.__game; g.state.weather = 'rain'; g.weatherFx.rain = 1; });
await page.waitForTimeout(9000);
const left = await burningCount();
check('rain puts the fire out', left < burning, `${burning} -> ${left}`);

check('no console errors', errors.length === 0, errors.slice(0, 4).join(' | '));
await browser.close();
const f = res.filter((x) => !x).length;
console.log(`\n${res.length - f}/${res.length} passed`);
process.exit(f ? 1 : 0);
