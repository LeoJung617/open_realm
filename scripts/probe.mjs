// Ad-hoc: evaluate JS in the running game. node scripts/probe.mjs "<body using g>"
import { chromium } from 'playwright-core';
const browser = await chromium.launch({ executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe', args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'], headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
await page.goto(process.env.BASE ?? 'http://localhost:4173/');
await page.waitForSelector('.title-screen', { timeout: 60000 });
await page.evaluate(() => { document.querySelector('.title-screen')?.remove(); const g = window.__game; g.newGame(); g.mode = 'play'; g.ui.showHud(true); });
const out = await page.evaluate(new Function('return (async () => { const g = window.__game; const sleep = (ms) => new Promise(r => setTimeout(r, ms)); ' + process.argv[2] + ' })()'));
console.log(JSON.stringify(out, null, 1));
await browser.close();
