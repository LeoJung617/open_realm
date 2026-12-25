// Screenshots of the dev model gallery (gallery.html) via playwright-core + system Chrome.
// Usage: node scripts/gallery-shot.mjs [baseUrl] [view1,view2,...] [waitMs]
// Env: W/H viewport (default 1920x1080), PX internal lines of the pixel-art preview (default 360, 0 = smooth), PREFIX of the file names (default gallery)
// Requires a running vite dev server (e.g. `npx vite --port 5180`).
import { chromium } from 'playwright-core';
import { mkdirSync } from 'node:fs';

const base = process.argv[2] ?? 'http://localhost:5180';
const views = (process.argv[3] ?? 'overview,chars,poses,buildings,castle,props,creatures,nature').split(',');
const waitMs = Number(process.argv[4] ?? 1500);
mkdirSync('shots', { recursive: true });

const browser = await chromium.launch({
  executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
  headless: true,
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'],
});
const page = await browser.newPage({ viewport: { width: +(process.env.W ?? 1920), height: +(process.env.H ?? 1080) } });
const errors = [];
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
  if (m.text().startsWith('[gallery]')) console.log(m.text());
});
page.on('pageerror', (e) => errors.push(String(e)));
for (const v of views) {
  await page.goto(`${base}/gallery.html?view=${v}&px=${process.env.PX ?? 360}`, { waitUntil: 'load' });
  await page.waitForFunction(() => window.__galleryReady === true, null, { timeout: 60000 });
  await page.waitForTimeout(waitMs);
  const file = `shots/${process.env.PREFIX ?? 'gallery'}-${v}.png`;
  await page.screenshot({ path: file });
  console.log('saved', file);
}
if (errors.length) console.log('ERRORS:\n' + errors.join('\n'));
await browser.close();
