/**
 * Pixel art made by code for the interface: 9-slice frames, surface textures, the health and mana vials,
 * dither masks and the paper doll. Everything is painted once onto small canvases and handed to CSS as
 * data URLs (custom properties on :root), so the stylesheet stays plain and nothing is ever blurred.
 */

const C = {
  k: '#050408', bg0: '#0a080c', bg1: '#121018', bg2: '#1a1620', bg3: '#241f2c',
  i0: '#1c1a22', i1: '#2a2732', i2: '#3d3946', i3: '#58535f', i4: '#7c7684',
  g0: '#2e2110', g1: '#5c4418', g2: '#8c6a24', g3: '#b8923a', g4: '#e0c068', g5: '#f6e6a8',
  w0: '#150d08', w1: '#22150c', w2: '#2e1d11', w3: '#402a18', w4: '#573a22',
  p0: '#3a2c18', p1: '#6a5432', p2: '#9c8456', p3: '#c2aa7a', p4: '#d6c296', p5: '#e6d6ac',
} as const;

type Ctx = CanvasRenderingContext2D;
function cv(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!; g.imageSmoothingEnabled = false;
  return [c, g];
}
function dot(g: Ctx, x: number, y: number, col: string, w = 1, h = 1) { g.fillStyle = col; g.fillRect(x, y, w, h); }

/** Small repeatable random numbers (the same art on every start). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

type Ring = string | [string, string];
interface FrameOut { url: string; slice: number }

/**
 * A 9-slice frame built from one-pixel rings, outside in. A ring is one colour, or [top-left, bottom-right]
 * for a bevel. `corner` is a small stamp ('.' keeps what is under it) for the top-left corner, mirrored to the rest.
 */
function ringFrame(rings: Ring[], corner?: { rows: string[]; pal: Record<string, string> }, fill?: string): FrameOut {
  const slice = Math.max(rings.length, corner ? corner.rows.length : 0);
  const S = slice * 2 + 4;
  const [c, g] = cv(S, S);
  if (fill) dot(g, rings.length, rings.length, fill, S - rings.length * 2, S - rings.length * 2);
  rings.forEach((r, i) => {
    const tl = typeof r === 'string' ? r : r[0], br = typeof r === 'string' ? r : r[1];
    const n = S - 1 - i;
    if (br !== '.') { dot(g, i, n, br, S - i * 2, 1); dot(g, n, i, br, 1, S - i * 2); }
    if (tl !== '.') { dot(g, i, i, tl, S - i * 2, 1); dot(g, i, i, tl, 1, S - i * 2 - 1); }
    if (tl === '.' || br === '.') { /* open ring */ }
  });
  if (corner) {
    const rows = corner.rows;
    for (let y = 0; y < rows.length; y++) for (let x = 0; x < rows[y].length; x++) {
      const ch = rows[y][x]; if (ch === '.') continue;
      const col = corner.pal[ch];
      if (ch === '_') { g.clearRect(x, y, 1, 1); g.clearRect(S - 1 - x, y, 1, 1); g.clearRect(x, S - 1 - y, 1, 1); g.clearRect(S - 1 - x, S - 1 - y, 1, 1); continue; }
      dot(g, x, y, col); dot(g, S - 1 - x, y, col); dot(g, x, S - 1 - y, col); dot(g, S - 1 - x, S - 1 - y, col);
    }
  }
  return { url: c.toDataURL('image/png'), slice };
}

/** A tile of sparse specks over a base colour: worn iron, old wood, parchment. */
function speckTile(size: number, base: string, specks: [string, number][], seed: number, grain?: { col: string; every: number }): string {
  const [c, g] = cv(size, size);
  dot(g, 0, 0, base, size, size);
  const r = rng(seed);
  if (grain) {
    for (let y = 0; y < size; y++) {
      if (r() > 1 / grain.every) continue;
      let x = Math.floor(r() * size);
      const len = 6 + Math.floor(r() * (size * 0.7));
      for (let i = 0; i < len; i++) { if (r() < 0.12) continue; dot(g, (x + i) % size, y, grain.col); }
    }
  }
  for (const [col, p] of specks) for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) if (r() < p) dot(g, x, y, col);
  return c.toDataURL('image/png');
}

/** Ordered-dither (4x4 Bayer) threshold, 0..1. */
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];
export function bayer(x: number, y: number): number { return (BAYER[(y & 3) * 4 + (x & 3)] + 0.5) / 16; }

/** Screen-edge mask: opaque at the rim, dithered away towards the middle. Stretched over the whole view. */
/**
 * A dithered darkening that hugs the edges of the screen, painted at the interface's own size so every
 * dither dot is exactly one interface pixel. `reach` = how far it comes in, as a share of the height.
 */
/** 8x8 ordered-dither threshold (64 steps): smooth enough for a fade that spans the whole screen. */
function bayer8(x: number, y: number): number {
  let v = 0;
  for (let b = 0; b < 3; b++) { const xb = (x >> b) & 1, yb = (y >> b) & 1; v = (v << 2) | ((xb ^ yb) << 1) | yb; }
  return (v + 0.5) / 64;
}
function edgeMask(w: number, h: number, rgb: [number, number, number], reach: number, power: number, strength: number): string {
  const [c, g] = cv(w, h);
  const img = g.createImageData(w, h), d = img.data;
  const span = Math.max(1, h * reach);
  for (let y = 0; y < h; y++) {
    const dy = Math.min(1, Math.min(y, h - 1 - y) / span);
    for (let x = 0; x < w; x++) {
      const dx = Math.min(1, Math.min(x, w - 1 - x) / span);
      if (dx >= 1 && dy >= 1) continue;
      // near an edge: straight bands; in the corners the two bands add up, which rounds them off
      const near = 1 - Math.min(1, Math.hypot(1 - dx, 1 - dy));
      const a = Math.pow(1 - near, power) * strength;
      if (a > bayer8(x, y)) { const i = (y * w + x) * 4; d[i] = rgb[0]; d[i + 1] = rgb[1]; d[i + 2] = rgb[2]; d[i + 3] = 255; }
    }
  }
  g.putImageData(img, 0, 0);
  return c.toDataURL('image/png');
}

/** A vertical fade from solid to nothing in dither steps (letterbox edges, list fades). */
function fadeStrip(h: number, col: string, flip = false): string {
  const [c, g] = cv(4, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < 4; x++) {
    const a = flip ? (y + 0.5) / h : 1 - (y + 0.5) / h;
    if (a > bayer(x, y)) dot(g, x, y, col);
  }
  return c.toDataURL('image/png');
}

// ------------------------------------------------------------------ vials
const VIAL_W = 36, VIAL_H = 46, VIAL_CX = 18;
const VIAL_HW = [5, 5, 5, 4, 4, 4, 4, 5, 8, 11, 13, 15, 16, 16];
function vialHalf(y: number): number {
  if (y < 0 || y >= VIAL_H) return 0;
  if (y < VIAL_HW.length) return VIAL_HW[y];
  const fromEnd = VIAL_H - 1 - y;
  const foot = [7, 10, 12, 14, 15, 16];
  return fromEnd < foot.length ? foot[fromEnd] : 16;
}
const vialIn = (x: number, y: number) => Math.abs(x + 0.5 - VIAL_CX) < vialHalf(y);
const VIAL_COL = {
  hp: { lo: '#4a0a12', mid: '#a81e26', hi: '#de4638', top: '#fca084' },
  mp: { lo: '#0e1e52', mid: '#2258b8', hi: '#4c94e6', top: '#b0dcfc' },
};
export const VIAL_SIZE = { w: VIAL_W, h: VIAL_H };

/**
 * Paints a glass vial with moving liquid. frac: how full (0..1); lag: where it was a moment ago
 * (the lost part flashes pale before it drains); t: seconds, for the surface wave and bubbles.
 */
export function drawVial(g: Ctx, kind: 'hp' | 'mp', frac: number, lag: number, t: number): void {
  const col = VIAL_COL[kind];
  g.clearRect(0, 0, VIAL_W, VIAL_H);
  const top = 8, bottom = VIAL_H - 2;
  const level = (f: number) => bottom - Math.round(Math.max(0, Math.min(1, f)) * (bottom - top));
  const yL = level(frac), yLag = level(Math.max(frac, lag));
  const moving = frac > 0.01 && frac < 0.995;
  for (let y = 0; y < VIAL_H; y++) for (let x = 0; x < VIAL_W; x++) {
    const inside = vialIn(x, y);
    if (!inside) {
      if (vialIn(x - 1, y) || vialIn(x + 1, y) || vialIn(x, y - 1) || vialIn(x, y + 1)) dot(g, x, y, C.k);
      continue;
    }
    const rim = !vialIn(x - 1, y) || !vialIn(x + 1, y) || !vialIn(x, y - 1) || !vialIn(x, y + 1);
    if (y < 3) { dot(g, x, y, y === 0 ? C.i4 : y === 1 ? C.i3 : C.i1); continue; } // iron cap
    if (rim) { dot(g, x, y, x < VIAL_CX ? '#566270' : '#2c343e'); continue; }
    const wave = moving ? Math.round(Math.sin(x * 0.55 + t * 2.6) * 0.7 + Math.sin(x * 0.23 - t * 1.9) * 0.6) : 0;
    const surf = yL + wave;
    if (y >= surf) {
      const hw = vialHalf(y), edge = hw - Math.abs(x + 0.5 - VIAL_CX);
      let cc: string = col.mid;
      if (y === surf) cc = col.top;
      else if (y === surf + 1) cc = col.hi;
      else if (edge < 2.2 || y > bottom - 2) cc = col.lo;
      else if (edge < 4 && ((x + y) & 1)) cc = col.lo;
      else if (x >= 8 && x <= 11 && ((x + y) & 1) === 0) cc = col.hi;
      dot(g, x, y, cc);
    } else if (y >= yLag) {
      dot(g, x, y, ((x + y) & 1) ? '#f4e6c0' : col.top);
    } else {
      dot(g, x, y, ((x * 3 + y * 5) % 11 === 0) ? '#1c1826' : '#0e0c14');
    }
  }
  // bubbles
  if (frac > 0.08) {
    for (let i = 0; i < 4; i++) {
      const bx = 9 + ((i * 7) % 18);
      const span = bottom - yL - 3;
      if (span < 4) break;
      const by = bottom - 2 - ((t * (5 + i * 1.7) + i * 9) % span);
      const yy = Math.round(by), xx = bx + (Math.sin(t * 2 + i) > 0.3 ? 1 : 0);
      if (vialIn(xx - 2, yy) && vialIn(xx + 2, yy) && yy > yL + 2) dot(g, xx, yy, i % 2 ? col.top : col.hi);
    }
  }
  // glass shine
  g.fillStyle = 'rgba(255,255,255,.2)';
  for (let y = 15; y < 30; y++) if (y !== 22 && y !== 23) g.fillRect(5, y, 1, 1);
  g.fillRect(6, 15, 1, 4);
  g.fillStyle = 'rgba(255,255,255,.1)';
  g.fillRect(29, 26, 1, 10);
}

// ------------------------------------------------------------------ paper doll
/** A standing figure in dark tones: the backdrop of the equipment slots. */
function dollCanvas(): string {
  const W = 60, H = 104;
  const [c, g] = cv(W, H);
  const fill = '#1d1924', rim = '#2e2937', dark = '#15121b';
  const rects: [number, number, number, number][] = [
    [24, 4, 12, 4], [22, 8, 16, 10], [24, 18, 12, 3], // head
    [26, 21, 8, 3], // neck
    [14, 24, 32, 6], [12, 30, 36, 8], [16, 38, 28, 18], [18, 56, 24, 6], // torso
    [8, 28, 6, 26], [46, 28, 6, 26], [7, 54, 6, 8], [47, 54, 6, 8], // arms
    [18, 62, 11, 30], [31, 62, 11, 30], [16, 92, 13, 6], [31, 92, 13, 6], // legs
  ];
  for (const [x, y, w, h] of rects) dot(g, x, y, fill, w, h);
  const img = g.getImageData(0, 0, W, H), d = img.data;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < W && y < H && d[(y * W + x) * 4 + 3] > 0;
  const edits: [number, number, string][] = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (!solid(x, y)) continue;
    if (!solid(x - 1, y) || !solid(x, y - 1)) edits.push([x, y, rim]);
    else if (!solid(x + 1, y) || !solid(x, y + 1)) edits.push([x, y, dark]);
    else if (((x + y * 3) % 7) === 0) edits.push([x, y, '#211d29']);
  }
  for (const [x, y, col] of edits) dot(g, x, y, col);
  return c.toDataURL('image/png');
}

// ------------------------------------------------------------------ install
let done = false;
/** Paints every frame and texture and publishes them as CSS variables. Safe to call again. */
export function initArt(): void {
  if (done || typeof document === 'undefined') return;
  done = true;
  const gp = { 0: C.k, a: C.g1, b: C.g2, c: C.g3, d: C.g4, e: C.g5, i: C.i2, j: C.i3 } as Record<string, string>;
  const frames: Record<string, FrameOut> = {
    // the big window: black, gold line, two iron bands, black, with gold gussets in the corners
    panel: ringFrame([C.k, [C.g3, C.g1], [C.i3, C.i1], [C.i2, C.i0], C.k, [C.bg0, C.bg3]], {
      pal: gp, rows: ['0000000', '0eddddc', '0ddccb.', '0dcbb..', '0dcb...', '0db....', '0c.....'],
    }),
    // smaller boxes on the HUD
    hud: ringFrame([C.k, [C.i3, C.i1], [C.g2, C.g0], C.k], { pal: gp, rows: ['0000', '0dc.', '0c..', '0...'] }),
    inset: ringFrame([[C.k, C.i2], [C.bg0, C.bg2]]),
    plate: ringFrame([C.k, [C.g4, C.g1], [C.w4, C.w0]], { pal: gp, rows: ['000', '0e.', '0..'] }),
    btn: ringFrame([C.k, [C.g3, C.g1], [C.w4, C.w0]]),
    'btn-hi': ringFrame([C.k, [C.g5, C.g2], [C.w4, C.w1]]),
    'btn-dn': ringFrame([C.k, [C.g1, C.g3], [C.w0, C.w3]]),
    'btn-dim': ringFrame([C.k, [C.i3, C.i1], [C.i2, C.i0]]),
    tip: ringFrame([C.k, [C.g3, C.g1], C.k]),
    bar: ringFrame([C.k, [C.i3, C.i1]]),
    slot: ringFrame([C.k, [C.i0, C.i3], [C.bg0, C.bg2]]),
    'slot-sel': ringFrame([C.k, [C.g5, C.g3], [C.g1, C.g1]]),
    'slot-common': ringFrame([C.k, ['#6e6e6e', '#4a4a4a'], [C.bg0, C.bg2]]),
    'slot-magic': ringFrame([C.k, ['#4f8cff', '#2a52a8'], ['#0c1a3c', '#0c1a3c']]),
    'slot-rare': ringFrame([C.k, ['#ffd34f', '#a8842a'], ['#3a2c08', '#3a2c08']]),
    'slot-legendary': ringFrame([C.k, ['#ff8c1a', '#a8500c'], ['#3c1c04', '#3c1c04']]),
    'slot-void': ringFrame([C.k, ['#9a5ae2', '#4a2488'], ['#1a0c30', '#1a0c30']]),
    parch: ringFrame([C.p0, [C.p2, C.p1], [C.p5, C.p3]], { pal: { _: '', p: C.p0, q: C.p1 }, rows: ['__p', '_pq', 'pq.'] }),
  };
  const tex: Record<string, string> = {
    iron: speckTile(48, C.bg1, [['#16131d', 0.1], ['#0e0c13', 0.08], ['#1c1824', 0.02]], 11),
    wood: speckTile(48, C.w2, [['#33211300', 0], [C.w1, 0.03]], 23, { col: C.w1, every: 2.2 }),
    parch: speckTile(64, '#cdb88a', [['#c6b082', 0.1], ['#d5c194', 0.06], ['#b9a172', 0.012]], 37),
    dark: speckTile(48, '#0b090e', [['#0e0c12', 0.12], ['#08070a', 0.08]], 5),
    'fade-d': fadeStrip(24, '#040306'),
    'fade-u': fadeStrip(24, '#040306', true),
    doll: dollCanvas(),
  };
  // a 2x2 checker for dimming what lies under a window
  { const [c, g] = cv(2, 2); dot(g, 0, 0, '#050408'); dot(g, 1, 1, '#050408'); tex.check = c.toDataURL('image/png'); }
  let css = ':root{';
  for (const [k, f] of Object.entries(frames)) css += `--f-${k}:url("${f.url}");`;
  for (const [k, u] of Object.entries(tex)) css += `--t-${k}:url("${u}");`;
  css += '}';
  const st = document.createElement('style'); st.id = 'ui-art'; st.textContent = css;
  document.head.appendChild(st);
}

let edgeKey = '';
/** The two screen-edge masks (title shade, low-health red). Repainted when the interface changes size. */
export function initEdgeArt(w: number, h: number): void {
  if (typeof document === 'undefined') return;
  const key = w + 'x' + h;
  if (key === edgeKey) return;
  edgeKey = key;
  let st = document.getElementById('ui-art-edge') as HTMLStyleElement | null;
  if (!st) { st = document.createElement('style'); st.id = 'ui-art-edge'; document.head.appendChild(st); }
  st.textContent = `:root{--t-vign:url("${edgeMask(w, h, [112, 10, 18], 0.24, 1.6, 0.72)}");--t-shade:url("${edgeMask(w, h, [4, 3, 6], 0.3, 2.2, 0.85)}");}`;
}

// ------------------------------------------------------------------ logo
const LOGO_RAMPS: Record<string, string[]> = {
  // lit edge, three body bands from top to bottom, dark lower edge, the side that shows the depth
  gold: [C.g5, C.g4, C.g3, C.g2, C.g1, '#3a2408'],
  bone: ['#ffffff', '#f2ead4', '#d8cdb0', '#b0a488', '#7a705c', '#2a2620'],
  blood: ['#ff9a84', '#e85242', '#c8282e', '#9a1a24', '#5a0e16', '#2a060c'],
};
/**
 * A title made from the pixel font: the words are drawn once at the font's own size, then every font pixel
 * is shaded like cut metal (lit upper edge, banded body, dark lower edge), given one pixel of depth below
 * and a black outline. The result is a small canvas meant to be shown enlarged by a whole factor.
 * The font must already be loaded (document.fonts.load) or the fallback face is drawn instead.
 */
export function logoCanvas(text: string, ramp: 'gold' | 'bone' | 'blood' = 'gold', font = "700 12px 'Galmuri11'", spacing = 1): HTMLCanvasElement {
  const pad = 4;
  const [mc, mg] = cv(8, 8);
  mg.font = font;
  let w = pad * 2;
  const adv: number[] = [];
  for (const ch of text) { const a = Math.round(mg.measureText(ch).width) + spacing; adv.push(a); w += a; }
  const hh = 24;
  mc.width = w; mc.height = hh;
  mg.font = font; mg.textBaseline = 'alphabetic'; mg.fillStyle = '#fff';
  let x = pad, k = 0;
  for (const ch of text) { mg.fillText(ch, x, 16); x += adv[k++]; }
  const src = mg.getImageData(0, 0, w, hh).data;
  const on = (px: number, py: number) => px >= 0 && py >= 0 && px < w && py < hh && src[(py * w + px) * 4 + 3] > 127;
  let x0 = w, x1 = 0, y0 = hh, y1 = 0;
  for (let py = 0; py < hh; py++) for (let px = 0; px < w; px++) if (on(px, py)) { x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py); }
  if (x1 < x0) { x0 = 0; x1 = 1; y0 = 0; y1 = 1; }
  const gw = x1 - x0 + 1, gh = y1 - y0 + 1;
  const [c, g] = cv(gw + 2, gh + 3);
  const r = LOGO_RAMPS[ramp];
  const m = (px: number, py: number) => on(px + x0, py + y0);
  const solid = (px: number, py: number) => m(px, py) || m(px, py - 1); // the letter or its one pixel of depth
  for (let py = -1; py <= gh + 1; py++) for (let px = -1; px <= gw; px++) {
    let col = '';
    if (m(px, py)) {
      const t = gh > 1 ? py / (gh - 1) : 0;
      col = !m(px, py - 1) ? r[0] : !m(px, py + 1) ? r[4] : t < 0.34 ? r[1] : t < 0.68 ? r[2] : r[3];
      if (col !== r[0] && col !== r[4] && !m(px - 1, py)) col = r[1];
    } else if (m(px, py - 1)) col = r[5];
    else {
      let near = false;
      for (let dy = -1; dy <= 1 && !near; dy++) for (let dx = -1; dx <= 1; dx++) if (solid(px + dx, py + dy)) { near = true; break; }
      if (near) col = C.k;
    }
    if (col) dot(g, px + 1, py + 1, col);
  }
  return c;
}
