// Screenshot several in-game scenes: node scripts/scene.mjs name:x:z:dayTime:yaw[:pitch:dist] ...
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';
mkdirSync('shots', { recursive: true });
const specs = process.argv.slice(2);
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'], headless: true });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errs.push(m.text()); });
await page.goto(process.env.BASE ?? 'http://localhost:5173/');
await page.waitForSelector('.title-screen', { timeout: 60000 });
await page.evaluate(() => { document.querySelector('.title-screen')?.remove(); const g = window.__game; g.newGame(); g.mode = 'play'; g.ui.showHud(true); g.enemies.filter(e => e.tag === 'opening').forEach(e => { e.hp = 0; e.alive = false; e.root.visible = false; }); });
for (const s of specs) {
  const [name, x, z, t, yaw, pitch = '0.22', dist = '7'] = s.split(':');
  await page.evaluate(([x, z, t, yaw, pitch, dist]) => { const g = window.__game; g.player.placeAt(x, z); g.state.dayTime = t; g.cam.yaw = yaw; g.cam.pitch = pitch; g.cam.targetDistance = dist; g.cam.distance = dist; g.player.facing = -yaw + Math.PI; }, [+x, +z, +t, +yaw, +pitch, +dist]);
  await page.waitForTimeout(2500);
  await page.screenshot({ path: `shots/scene-${name}.png` });
  const fps = await page.evaluate(() => Math.round(window.__engine.fps));
  console.log(name, 'fps', fps);
}
console.log('errors:', errs.length ? errs.slice(0, 5).join(' | ') : 'none');
await browser.close();
