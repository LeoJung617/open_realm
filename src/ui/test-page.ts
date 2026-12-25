/**
 * UI test page (ui-test.html): shows the interface with made-up state and no 3D world, so every screen can
 * be looked at and screenshotted quickly. ?s=glyphs shows the sheet of pixel glyphs.
 */
import { GLYPH_IDS, glyph, glyphCanvas, initGlyphs } from './icons';

const q = new URLSearchParams(location.search);
const screen = q.get('s') ?? 'glyphs';

function glyphSheet() {
  initGlyphs();
  document.body.style.cssText = 'margin:0;background:#15131a;color:#d8ccac;font:12px monospace;overflow:auto';
  const from = Number(q.get('from') ?? 0), count = Number(q.get('n') ?? 999);
  const zoom = Number(q.get('z') ?? 6);
  const wrap = document.createElement('div');
  wrap.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;padding:8px';
  for (const id of GLYPH_IDS.slice(from, from + count)) {
    const cell = document.createElement('div');
    cell.style.cssText = `width:${16 * zoom + 44}px;text-align:center`;
    const row = document.createElement('div');
    row.style.cssText = 'display:flex;align-items:flex-end;gap:3px;justify-content:center';
    const big = document.createElement('canvas');
    big.width = big.height = 16 * zoom;
    const g = big.getContext('2d')!;
    g.imageSmoothingEnabled = false;
    // checker of the two backgrounds the glyphs live on: dark slot and parchment
    g.fillStyle = '#1c1922'; g.fillRect(0, 0, 16 * zoom, 16 * zoom);
    g.drawImage(glyphCanvas(id), 0, 0, 16 * zoom, 16 * zoom);
    big.style.cssText = 'image-rendering:pixelated;border:1px solid #333';
    const small = document.createElement('div');
    small.style.cssText = 'display:flex;flex-direction:column;gap:3px';
    for (const [bg, s] of [['#1c1922', 2], ['#c9b78c', 2], ['#1c1922', 1]] as const) {
      const c = document.createElement('canvas');
      c.width = c.height = 16;
      c.getContext('2d')!.drawImage(glyphCanvas(id), 0, 0);
      c.style.cssText = `image-rendering:pixelated;width:${16 * s}px;height:${16 * s}px;background:${bg}`;
      small.appendChild(c);
    }
    row.append(big, small);
    const lbl = document.createElement('div');
    lbl.textContent = id;
    lbl.style.cssText = 'margin-top:2px;white-space:nowrap;overflow:hidden;font-size:11px';
    cell.append(row, lbl);
    wrap.appendChild(cell);
  }
  document.body.appendChild(wrap);
  void glyph;
}

if (screen === 'glyphs') glyphSheet();
(window as any).__ready = true;
