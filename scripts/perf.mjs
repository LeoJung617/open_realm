// Uncapped frame-time measurement at 1080p in several places.
// BASE=http://localhost:4173/ node scripts/perf.mjs [quality=high]
import { chromium } from 'playwright-core';
const base = process.env.BASE ?? 'http://localhost:4173/';
const quality = process.argv[2] ?? 'high';
const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-gpu-vsync', '--disable-frame-rate-limit', ...(process.env.FLAGS ? process.env.FLAGS.split(' ') : [])],
  headless: true,
});
const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('crash', () => console.log('page crashed'));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
await page.goto(base);
await page.waitForSelector('.title-screen', { timeout: 60000 });
await page.evaluate((q) => {
  document.querySelector('.title-screen')?.remove();
  const g = window.__game; g.newGame(); g.mode = 'play'; g.ui.showHud(true);
  g.settings.quality = q; g.applySettings();
}, quality);
// PRE='js' runs extra setup (with g = game, E = engine) before measuring, e.g. to toggle a feature
if (process.env.PRE) await page.evaluate((src) => { const g = window.__game, E = window.__engine; new Function('g', 'E', src)(g, E); }, process.env.PRE);
const spots = [
  ['village', 6, 360, 0.42, 0.2], ['forest', -400, 150, 0.45, 0.8], ['bog', 470, 150, 0.5, -1],
  ['frost', 400, -440, 0.45, 2.5], ['castle', 0, -470, 0.42, 0], ['village-night', 6, 360, 0.95, 0.2],
];
const out = [];
const only = process.env.SPOTS?.split(',');
for (const [name, x, z, t, yaw] of spots.filter((s) => !only || only.includes(s[0]))) {
  console.log('measuring', name);
  await page.evaluate(([x, z, t, yaw]) => { const g = window.__game; g.player.placeAt(x, z); g.state.dayTime = t; g.cam.yaw = yaw; }, [x, z, t, yaw]);
  await page.waitForTimeout(3000); // let shaders compile and grass tiles fill in first
  const r = await page.evaluate(() => new Promise((res) => {
    const ts = []; let last = performance.now();
    const f = (now) => { ts.push(now - last); last = now; if (ts.length < 300) requestAnimationFrame(f); else res(ts); };
    requestAnimationFrame(f);
  }));
  r.sort((a, b) => a - b);
  const avg = r.reduce((a, b) => a + b, 0) / r.length;
  const med = r[Math.floor(r.length * 0.5)];
  const p95 = r[Math.floor(r.length * 0.95)];
  // draw calls / triangles of the scene pass alone (the composer's later passes reset renderer.info)
  const info = await page.evaluate(() => {
    const E = window.__engine; const ri = E.renderer.info; ri.autoReset = false; ri.reset();
    E.renderer.render(E.scene, E.camera);
    const o = { calls: ri.render.calls, ktris: Math.round(ri.render.triangles / 1000) }; ri.autoReset = true; return o;
  });
  out.push({ name, fps: Math.round(1000 / avg), medMs: +med.toFixed(1), p95ms: +p95.toFixed(1), maxMs: +r[r.length - 1].toFixed(1), ...info });
}
console.table(out);
console.log('errors:', errors.length ? errors.slice(0, 3).join(' | ') : 'none');
await browser.close();
