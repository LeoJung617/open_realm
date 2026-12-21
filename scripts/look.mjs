// A/B screenshots of the running game: node scripts/look.mjs <outPrefix> "<step js>" ["<step js>" ...]
// Each step runs `g`-based JS (async allowed, `sleep(ms)` available), waits, then saves <outPrefix>-<i>.png.
// BASE (default http://localhost:4173/), W/H viewport (default 1280x720), HUD=1 keeps the HUD.
import { chromium } from 'playwright-core';
const [prefix, ...steps] = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'], headless: true });
const page = await browser.newPage({ viewport: { width: +(process.env.W ?? 1280), height: +(process.env.H ?? 720) } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(process.env.BASE ?? 'http://localhost:4173/');
await page.waitForSelector('.title-screen', { timeout: 60000 });
await page.evaluate((hud) => {
  document.querySelector('.title-screen')?.remove();
  const g = window.__game; g.newGame(); g.mode = 'play'; g.ui.showHud(hud);
  g.enemies.filter((e) => e.tag === 'opening').forEach((e) => { e.hp = 0; e.alive = false; e.root.visible = false; });
}, process.env.HUD === '1');
for (let i = 0; i < steps.length; i++) {
  const out = await page.evaluate(new Function('return (async () => { const g = window.__game; const E = window.__engine; const sleep = (ms) => new Promise(r => setTimeout(r, ms)); ' + steps[i] + ' })()'));
  await page.waitForTimeout(+(process.env.WAIT ?? 1500));
  await page.screenshot({ path: `${prefix}-${i}.png` });
  console.log(`${prefix}-${i}.png`, out === undefined ? '' : JSON.stringify(out));
}
console.log('errors:', errs.length ? errs.slice(0, 5).join(' | ') : 'none');
await browser.close();
