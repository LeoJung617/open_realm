// Main-goal flow check through real game systems (dialogue via key presses, stealth shard, boss kills, castle, ending).
// node scripts/flow.mjs   (dev server running)
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'], headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error' && !/404/.test(m.text())) errors.push(m.text()); });
const res = [];
const check = (n, ok, info = '') => { res.push(ok); console.log(`${ok ? 'PASS' : 'FAIL'}  ${n}${info ? '  — ' + info : ''}`); };
const ev = (fn, a) => page.evaluate(fn, a);
await page.goto('' + (process.env.BASE ?? 'http://localhost:5173/') + '');
await page.evaluate(() => localStorage.clear());
await page.reload();
await page.waitForSelector('.title-screen', { timeout: 60000 });
await page.click('#t-new');
await page.waitForTimeout(1500);
await page.keyboard.press('Space');
await page.waitForTimeout(1500);

// 1. opening wolves → opening_done
await ev(() => { const g = window.__game; for (const e of g.enemies.filter((e) => e.tag === 'opening')) g.combat.killEnemy(e, 'blade', false); });
await page.waitForTimeout(300);
check('opening wolves beaten → opening_done', await ev(() => window.__game.flag('opening_done')));
check('main quest → talk_elda', (await ev(() => window.__game.state.quests.quests.main.stage)) === 'talk_elda');

// 2. talk to Elda with number keys
await ev(() => { const g = window.__game; const n = g.npcs.find((n) => n.def.id === 'elda'); g.player.placeAt(n.pos.x + 1.2, n.pos.z); });
await page.waitForTimeout(400);
const prompt = await ev(() => window.__game.interact.promptHtml);
check('prompt near Elda', !!prompt && prompt.includes('엘다'), prompt);
await page.keyboard.press('KeyE');
await page.waitForTimeout(300);
check('dialogue opens', (await ev(() => window.__game.mode)) === 'dialogue');
await page.screenshot({ path: 'shots/flow-dialogue.png' });
for (let i = 0; i < 8 && (await ev(() => window.__game.mode)) === 'dialogue'; i++) { await page.keyboard.press('Digit1'); await page.waitForTimeout(250); }
check('Elda gives the shard quest', await ev(() => window.__game.flag('knows_shards')), await ev(() => window.__game.state.quests.quests.main.stage));

// 3. shard 1 by stealth at night while the wolf mother sleeps
await ev(() => { const g = window.__game; g.state.dayTime = 0.95; const s = g.settle.shardSpots[1]; g.player.placeAt(s.x + 2, s.z + 1); g.player.crouching = true; const w = g.enemies.find((e) => e.tag === 'boss_wolf'); if (w) { w.awareness = 0; w.setState('sleep'); } });
await page.waitForTimeout(500);
await ev(() => { const g = window.__game; const w = g.enemies.find((e) => e.tag === 'boss_wolf'); if (w) w.awareness = 0; });
await page.keyboard.press('KeyE');
await page.waitForTimeout(400);
check('stealth shard 1', await ev(() => window.__game.flag('shard1') && window.__game.flag('shard1_stealth')), await ev(() => window.__game.interact.promptHtml));

// 4. Morga: open her dialogue, then fight path via kill → shard 2
await ev(() => { const g = window.__game; const m = g.enemies.find((e) => e.tag === 'boss_witch'); g.player.placeAt(m.pos.x + 2.5, m.pos.z); });
await page.waitForTimeout(400);
await page.keyboard.press('KeyE');
await page.waitForTimeout(300);
const mText = await ev(() => document.querySelector('.dialogue .spk')?.textContent ?? '');
check('Morga talks before fighting', (await ev(() => window.__game.mode)) === 'dialogue', mText);
await page.screenshot({ path: 'shots/flow-morga.png' });
await page.keyboard.press('Escape');
await page.waitForTimeout(300);
await ev(() => { const g = window.__game; const m = g.enemies.find((e) => e.tag === 'boss_witch'); m.hostile = true; g.combat.killEnemy(m, 'blade', false); });
await page.waitForTimeout(300);
check('shard 2 after defeating Morga', await ev(() => window.__game.flag('shard2')));

// 5. Malrec → shard 3, castle opens
await ev(() => { const g = window.__game; const m = g.enemies.find((e) => e.tag === 'boss_knight'); m.hostile = true; g.combat.killEnemy(m, 'blade', false); });
await page.waitForTimeout(300);
check('shard 3 after Malrec', await ev(() => window.__game.flag('shard3')));
check('main quest → castle', (await ev(() => window.__game.state.quests.quests.main.stage)) === 'castle');
await page.waitForTimeout(4500);
const gateOpen = await ev(() => { const g = window.__game; return !g.settle.barrier || !g.settle.barrier.visible; });
check('barrier gone after 3 shards', gateOpen);
// walk through the gate: player should pass where the barrier was
await ev(() => { const g = window.__game; g.player.placeAt(0, -470); g.player.crouching = false; g.cam.yaw = 0; g.state.dayTime = 0.4; });
await ev(() => { for (const e of window.__game.enemies) if (!e.isBoss && e.pos.distanceTo(window.__game.player.pos) < 60) e.hp = 0; }); await page.keyboard.down('KeyW'); await page.waitForTimeout(9000); await page.keyboard.up('KeyW');
const pz = await ev(() => window.__game.player.pos.z);
check('player walks through the castle gate', pz < -495, `z=${pz.toFixed(1)}`);
await page.screenshot({ path: 'shots/flow-castle.png' });
await ev(() => { const g = window.__game; g.player.placeAt(0, -540); });
await page.waitForTimeout(600);
check('entered_castle → main quest king', (await ev(() => window.__game.state.quests.quests.main.stage)) === 'king');

// 6. King: dialogue opens, then defeat → ending
await ev(() => { const g = window.__game; const k = g.enemies.find((e) => e.tag === 'boss_king'); g.player.placeAt(k.pos.x, k.pos.z + 4); });
await page.waitForTimeout(400);
await page.keyboard.press('KeyE');
await page.waitForTimeout(300);
check('King speaks', (await ev(() => window.__game.mode)) === 'dialogue');
await page.screenshot({ path: 'shots/flow-king.png' });
await page.keyboard.press('Escape');
await ev(() => { const g = window.__game; const k = g.enemies.find((e) => e.tag === 'boss_king'); k.hostile = true; g.combat.killEnemy(k, 'blade', false); });
await page.waitForTimeout(3500);
check('ending screen', await ev(() => !!document.querySelector('.ending-screen')));
await page.screenshot({ path: 'shots/flow-ending.png' });
check('no console errors', errors.length === 0, errors.slice(0, 4).join(' | '));
await browser.close();
const f = res.filter((x) => !x).length;
console.log(`\n${res.length - f}/${res.length} passed`);
process.exit(f ? 1 : 0);
