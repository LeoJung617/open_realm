/**
 * Pixel glyphs: every icon in the game is drawn here by code (no image files, no emoji).
 * A glyph is a 16x16 grid of palette letters (src/ui/glyphs.ts). They are painted once onto one sprite
 * sheet; `glyph(id)` returns the HTML of a small box that shows one cell of it.
 * This module has no top-level DOM access, so tests can import GLYPH_IDS in node.
 */
import { GLYPHS } from './glyphs';

export const GLYPH_SIZE = 16;

/** Palette letters. Each ramp runs dark -> light, darker steps lean cold, lighter steps lean warm. */
export const GLYPH_PALETTE: Record<string, string> = {
  '#': '#0b0910', // outline
  '0': '#040308', // deepest black (sockets, voids)
  Z: '#ffffff',
  // steel
  '1': '#1c2030', '2': '#39415a', '3': '#69748c', '4': '#a3aec0', '5': '#e2e9f0',
  // gold
  a: '#3a2210', b: '#73501c', c: '#ae842c', d: '#e0ba50', e: '#fceaa4',
  // wood, leather
  f: '#22140e', g: '#452d1b', h: '#6e4e2c', i: '#9a7644', j: '#c8a66e',
  // blood red
  k: '#380814', l: '#771420', m: '#b6242c', n: '#e85242', o: '#fca084',
  // cold blue
  p: '#0c1540', q: '#183880', r: '#2864c8', s: '#58a0ee', t: '#b0dcfc',
  // sickly green
  u: '#0c2210', v: '#1c4a18', w: '#3c7a20', x: '#7cb434', y: '#c8e67c',
  // void violet
  A: '#170a2e', B: '#371666', C: '#632cac', D: '#9a5ae2', E: '#d0a6fc',
  // bone, parchment
  F: '#3a3226', G: '#726652', H: '#aa9e82', I: '#d8ccac', J: '#f6eed6',
  // fire
  K: '#5a1a08', L: '#a63a0c', M: '#e46a14', N: '#fcaa32', O: '#fdea90',
  // stone
  P: '#1e1c22', Q: '#3a383e', R: '#5a585a', S: '#84807a', T: '#b2aea4',
  // skin
  U: '#4a2a22', V: '#8a563e', W: '#c0885e', X: '#e6ba92',
};

/** Ramps, dark to light: used to darken the mirrored half of symmetric glyphs (light comes from the left). */
const RAMPS = ['12345', 'abcde', 'fghij', 'klmno', 'pqrst', 'uvwxy', 'ABCDE', 'FGHIJ', 'KLMNO', 'PQRST', 'UVWX'];
const DARKER: Record<string, string> = {};
for (const r of RAMPS) for (let i = 0; i < r.length; i++) DARKER[r[i]] = r[Math.max(0, i - 1)];

type Grid = string[];
const cache = new Map<string, Grid>();

function blank(): Grid { return new Array(GLYPH_SIZE).fill('.'.repeat(GLYPH_SIZE)); }

/**
 * Source forms (see glyphs.ts):
 *  - 16 rows of 16 letters: drawn as written
 *  - 16 rows of 8 letters: the left half; mirrored to the right and darkened one step ('@flat' first line: not darkened)
 *  - '=id': same picture as another glyph; '=id kp lq': with letters swapped (k becomes p, l becomes q);
 *    a trailing '<' flips it left to right
 */
function expand(id: string, depth = 0): Grid {
  const hit = cache.get(id);
  if (hit) return hit;
  const src = (GLYPHS[id] ?? '').trim();
  let out: Grid;
  if (!src || depth > 6) out = id === 'fallback' ? blank() : expand('fallback', depth + 1);
  else if (src.startsWith('=')) {
    const parts = src.slice(1).trim().split(/\s+/);
    const base = expand(parts[0], depth + 1);
    const map: Record<string, string> = {};
    let flip = false;
    for (const p of parts.slice(1)) { if (p === '<') flip = true; else if (p.length === 2) map[p[0]] = p[1]; }
    out = base.map((row) => {
      let r = '';
      for (const ch of row) r += map[ch] ?? ch;
      return flip ? r.split('').reverse().join('') : r;
    });
  } else {
    let rows = src.split('\n').map((s) => s.trim()).filter(Boolean);
    let flat = false;
    if (rows[0] === '@flat') { flat = true; rows = rows.slice(1); }
    const half = rows.length > 0 && rows.every((r) => r.length === GLYPH_SIZE / 2);
    out = [];
    for (let y = 0; y < GLYPH_SIZE; y++) {
      let row = rows[y] ?? '';
      if (half) {
        let right = '';
        for (let x = row.length - 1; x >= 0; x--) right += flat ? row[x] : (DARKER[row[x]] ?? row[x]);
        row = row + right;
      }
      out.push((row + '.'.repeat(GLYPH_SIZE)).slice(0, GLYPH_SIZE));
    }
  }
  cache.set(id, out);
  return out;
}

export const GLYPH_IDS: string[] = Object.keys(GLYPHS).filter((k) => k !== 'fallback');
const INDEX = new Map<string, number>();
['fallback', ...GLYPH_IDS].forEach((id, i) => INDEX.set(id, i));
const COLS = 16;

export function hasGlyph(id: string): boolean { return INDEX.has(id) && id !== 'fallback'; }

function hexRgb(hex: string): [number, number, number] {
  const h = hex.replace('#', '');
  const n = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}
const RGB: Record<string, [number, number, number]> = {};
for (const [k, v] of Object.entries(GLYPH_PALETTE)) RGB[k] = hexRgb(v);

/** Paints one glyph into RGBA bytes. A dark outline is added around the silhouette. */
function paint(id: string, data: Uint8ClampedArray, stride: number, ox: number, oy: number, tint?: [number, number, number]) {
  const g = expand(id);
  const S = GLYPH_SIZE;
  const solid = (x: number, y: number) => x >= 0 && y >= 0 && x < S && y < S && g[y][x] !== '.' && RGB[g[y][x]] !== undefined;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
    let c: [number, number, number] | null = null;
    if (solid(x, y)) c = RGB[g[y][x]];
    else if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) c = RGB['#'];
    if (!c) continue;
    let [r, gg, b] = c;
    if (tint) {
      const l = (0.3 * r + 0.59 * gg + 0.11 * b) / 255;
      const k = l < 0.08 ? 0.12 : 0.3 + l * 0.9;
      r = Math.min(255, tint[0] * k); gg = Math.min(255, tint[1] * k); b = Math.min(255, tint[2] * k);
    }
    const o = ((oy + y) * stride + ox + x) * 4;
    data[o] = r; data[o + 1] = gg; data[o + 2] = b; data[o + 3] = 255;
  }
}

let sheetUrl = '';
const sheetW = COLS * GLYPH_SIZE;
const sheetH = Math.ceil((GLYPH_IDS.length + 1) / COLS) * GLYPH_SIZE;

/** Builds the sprite sheet and adds its style rule. Safe to call more than once; does nothing without a DOM. */
export function initGlyphs(): void {
  if (sheetUrl || typeof document === 'undefined') return;
  const c = document.createElement('canvas');
  c.width = sheetW; c.height = sheetH;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(c.width, c.height);
  for (const [id, i] of INDEX) paint(id, img.data, c.width, (i % COLS) * GLYPH_SIZE, Math.floor(i / COLS) * GLYPH_SIZE);
  ctx.putImageData(img, 0, 0);
  sheetUrl = c.toDataURL('image/png');
  const st = document.createElement('style');
  st.id = 'glyph-sheet';
  st.textContent = `.g{background-image:url("${sheetUrl}");background-size:${sheetW}px ${sheetH}px}`;
  document.head.appendChild(st);
}

const canvases = new Map<string, HTMLCanvasElement>();
/** A 16x16 canvas of one glyph (optionally tinted) for drawing onto other canvases. */
export function glyphCanvas(id: string, tint?: string): HTMLCanvasElement {
  const key = tint ? `${id}|${tint}` : id;
  let c = canvases.get(key);
  if (c) return c;
  c = document.createElement('canvas');
  c.width = c.height = GLYPH_SIZE;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(GLYPH_SIZE, GLYPH_SIZE);
  paint(INDEX.has(id) ? id : 'fallback', img.data, GLYPH_SIZE, 0, 0, tint ? hexRgb(tint) : undefined);
  ctx.putImageData(img, 0, 0);
  canvases.set(key, c);
  return c;
}
const urls = new Map<string, string>();
export function glyphUrl(id: string, tint?: string): string {
  const key = tint ? `${id}|${tint}` : id;
  let u = urls.get(key);
  if (!u) { u = glyphCanvas(id, tint).toDataURL('image/png'); urls.set(key, u); }
  return u;
}

export interface GlyphOpts { scale?: number; tint?: string; cls?: string }

/**
 * HTML for one glyph: an <i class="g"> box of 16 x scale pixels of the UI grid.
 * Unknown ids (old emoji strings in data, typos) show a neutral diamond.
 */
export function glyph(id: string, opts: GlyphOpts = {}): string {
  const s = Math.max(1, Math.round(opts.scale ?? 1));
  const known = INDEX.has(id) ? id : 'fallback';
  const cls = 'g' + (opts.cls ? ' ' + opts.cls : '');
  const size = s === 1 ? '' : `width:${GLYPH_SIZE * s}px;height:${GLYPH_SIZE * s}px;`;
  if (opts.tint && typeof document !== 'undefined') {
    return `<i class="${cls}" style="${size}background-image:url(${glyphUrl(known, opts.tint)});background-size:100% 100%"></i>`;
  }
  initGlyphs();
  const i = INDEX.get(known)!;
  const x = (i % COLS) * GLYPH_SIZE * s, y = Math.floor(i / COLS) * GLYPH_SIZE * s;
  const bs = s === 1 ? '' : `background-size:${sheetW * s}px ${sheetH * s}px;`;
  return `<i class="${cls}" style="${size}${bs}background-position:-${x}px -${y}px"></i>`;
}
