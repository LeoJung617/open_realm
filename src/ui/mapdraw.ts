/**
 * Maps drawn pixel by pixel from the world's own height and region functions:
 * the HUD minimap (dark, north up, 2 m per pixel), the parchment world map with fog of war,
 * and the hand-drawn treasure sketch.
 */
import { groundHeight, regionMasks, roadDistance, WORLD_HALF, WATER_LEVEL } from '../logic/world';
import { isExplored, EXPLORE_CELL } from '../logic/explore';
import { glyphCanvas } from './icons';
import { bayer } from './art';

type Ctx = CanvasRenderingContext2D;
type RGB = [number, number, number];
const hex = (s: string): RGB => { const n = parseInt(s.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

export const enum T { Void, Water, Meadow, Forest, Bog, Snow, Rock, Road, Village, Castle }

/** What the ground is at a spot, and how it leans (for shading). */
export function terrainAt(x: number, z: number): { t: T; lean: number; y: number } {
  if (Math.abs(x) > WORLD_HALF || Math.abs(z) > WORLD_HALF) return { t: T.Void, lean: 0, y: 0 };
  const y = groundHeight(x, z);
  if (y < WATER_LEVEL) return { t: T.Water, lean: 0, y };
  const lean = y - groundHeight(Math.max(-WORLD_HALF, x - 4), Math.max(-WORLD_HALF, z - 4));
  if (roadDistance(x, z) < 2.4) return { t: T.Road, lean, y };
  const m = regionMasks(x, z);
  let t = T.Meadow;
  if (m.village > 0.3) t = T.Village;
  else if (m.castle > 0.35) t = T.Castle;
  else if (m.snow > 0.4 && y > 34) t = T.Snow;
  else if (y > 95) t = T.Rock;
  else if (m.forest > 0.4) t = T.Forest;
  else if (m.bog > 0.45) t = T.Bog;
  return { t, lean, y };
}

const hash = (x: number, y: number) => { let n = (x * 374761393 + y * 668265263) | 0; n = (n ^ (n >>> 13)) * 1274126177; return ((n ^ (n >>> 16)) >>> 0) / 4294967296; };

// ------------------------------------------------------------------ minimap
const MINI: Record<number, [RGB, RGB]> = {
  [T.Void]: [hex('#07060a'), hex('#07060a')],
  [T.Water]: [hex('#122438'), hex('#1a3350')],
  [T.Meadow]: [hex('#2b3721'), hex('#35442a')],
  [T.Forest]: [hex('#18281c'), hex('#0f1c14')],
  [T.Bog]: [hex('#2c2e1e'), hex('#1e2618')],
  [T.Snow]: [hex('#8c94a4'), hex('#a9b1bf')],
  [T.Rock]: [hex('#4a4650'), hex('#5e5a66')],
  [T.Road]: [hex('#8a7448'), hex('#8a7448')],
  [T.Village]: [hex('#40392a'), hex('#4a4230')],
  [T.Castle]: [hex('#3f3d46'), hex('#4b4954')],
};
function miniPixel(wx: number, wz: number, px: number, py: number): RGB {
  const { t, lean } = terrainAt(wx, wz);
  const [a, b] = MINI[t];
  let c = a;
  const r = hash(px, py);
  if (t === T.Forest || t === T.Bog) { if (r < 0.22) c = b; }
  else if (t === T.Water) { if (((px + py * 2) % 7) === 0) c = b; }
  else if (t === T.Meadow || t === T.Snow || t === T.Rock || t === T.Village || t === T.Castle) { if (r < 0.1) c = b; }
  if (t === T.Road || t === T.Water || t === T.Void) return c;
  const k = lean > 1.1 ? 1.22 : lean < -1.1 ? 0.76 : 1;
  return [c[0] * k, c[1] * k, c[2] * k];
}

const TILE = 32, MPP = 2; // tile size in pixels, metres per pixel
export class MiniMap {
  private tiles = new Map<string, HTMLCanvasElement>();
  private budget = 0;
  private tile(tx: number, tz: number): HTMLCanvasElement | null {
    const key = tx + ',' + tz;
    const hit = this.tiles.get(key);
    if (hit) return hit;
    if (this.budget <= 0) return null;
    this.budget--;
    const c = document.createElement('canvas'); c.width = c.height = TILE;
    const g = c.getContext('2d')!;
    const img = g.createImageData(TILE, TILE);
    for (let j = 0; j < TILE; j++) for (let i = 0; i < TILE; i++) {
      const gx = tx * TILE + i, gz = tz * TILE + j;
      const col = miniPixel(gx * MPP + 1, gz * MPP + 1, gx, gz);
      const o = (j * TILE + i) * 4;
      img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    if (this.tiles.size > 220) this.tiles.delete(this.tiles.keys().next().value as string);
    this.tiles.set(key, c);
    return c;
  }
  /** Paints the ground around (px,pz) into a size x size view. Returns the world-to-view function. */
  draw(g: Ctx, size: number, px: number, pz: number): (x: number, z: number) => [number, number] {
    this.budget = 2; // new tiles painted per frame at most
    const half = size / 2;
    const cx = Math.round(px / MPP), cz = Math.round(pz / MPP);
    g.fillStyle = '#07060a'; g.fillRect(0, 0, size, size);
    const x0 = cx - half, z0 = cz - half;
    for (let tz = Math.floor(z0 / TILE); tz <= Math.floor((z0 + size) / TILE); tz++)
      for (let tx = Math.floor(x0 / TILE); tx <= Math.floor((x0 + size) / TILE); tx++) {
        const t = this.tile(tx, tz);
        if (t) g.drawImage(t, tx * TILE - x0, tz * TILE - z0);
      }
    return (x, z) => [Math.round(x / MPP) - x0, Math.round(z / MPP) - z0];
  }
}

/** A small arrow head on the pixel grid, pointing `ang` radians clockwise from up. */
export function pixelArrow(g: Ctx, cx: number, cy: number, ang: number, size: number, col: string, edge = '#050408'): void {
  const n = size * 2 + 5, o = Math.floor(n / 2);
  const s = Math.sin(ang), c = Math.cos(ang);
  const rot = (x: number, y: number): [number, number] => [x * c - y * s, x * s + y * c];
  const tip = rot(0, -size), l = rot(-size * 0.72, size * 0.8), r = rot(size * 0.72, size * 0.8), notch = rot(0, size * 0.25);
  const side = (p: number[], a: number[], b: number[]) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
  const inTri = (p: number[], a: number[], b: number[], d: number[]) => { const s1 = side(p, a, b), s2 = side(p, b, d), s3 = side(p, d, a); return (s1 >= 0 && s2 >= 0 && s3 >= 0) || (s1 <= 0 && s2 <= 0 && s3 <= 0); };
  const grid: boolean[] = new Array(n * n).fill(false);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const p = [x - o, y - o];
    grid[y * n + x] = inTri(p, tip, l, notch) || inTri(p, tip, notch, r);
  }
  const at = (x: number, y: number) => x >= 0 && y >= 0 && x < n && y < n && grid[y * n + x];
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    if (at(x, y)) { g.fillStyle = col; g.fillRect(cx - o + x, cy - o + y, 1, 1); }
    else if (at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) { g.fillStyle = edge; g.fillRect(cx - o + x, cy - o + y, 1, 1); }
  }
}

/** A dot with a dark rim. */
export function pixelDot(g: Ctx, x: number, y: number, r: number, col: string, edge = '#050408'): void {
  g.fillStyle = edge; g.fillRect(x - r - 1, y - r, r * 2 + 3, r * 2 + 1); g.fillRect(x - r, y - r - 1, r * 2 + 1, r * 2 + 3);
  g.fillStyle = col; g.fillRect(x - r, y - r, r * 2 + 1, r * 2 + 1);
}
/** A small diamond with a dark rim. */
export function pixelDiamond(g: Ctx, x: number, y: number, r: number, col: string, edge = '#050408'): void {
  for (let pass = 0; pass < 2; pass++) {
    const rr = pass === 0 ? r + 1 : r;
    g.fillStyle = pass === 0 ? edge : col;
    for (let dy = -rr; dy <= rr; dy++) { const w = rr - Math.abs(dy); g.fillRect(x - w, y + dy, w * 2 + 1, 1); }
  }
}
export function stamp(g: Ctx, id: string, x: number, y: number, tint?: string): void { g.drawImage(glyphCanvas(id, tint), Math.round(x) - 8, Math.round(y) - 8); }

// ------------------------------------------------------------------ world map (parchment)
const PARCH: Record<number, [RGB, RGB]> = {
  [T.Void]: [hex('#b7a074'), hex('#b7a074')],
  [T.Water]: [hex('#7f9aa2'), hex('#6b8892')],
  [T.Meadow]: [hex('#cbb688'), hex('#c2ac7e')],
  [T.Forest]: [hex('#a3a872'), hex('#6f7c4a')],
  [T.Bog]: [hex('#aea272'), hex('#80784c')],
  [T.Snow]: [hex('#e7dfca'), hex('#d1c8b2')],
  [T.Rock]: [hex('#b39d74'), hex('#8f7b56')],
  [T.Road]: [hex('#6e4c2a'), hex('#cbb688')],
  [T.Village]: [hex('#c4a878'), hex('#b0946a')],
  [T.Castle]: [hex('#aca496'), hex('#8e8678')],
};
function parchPixel(wx: number, wz: number, px: number, py: number): RGB {
  const { t, lean } = terrainAt(wx, wz);
  const [a, b] = PARCH[t];
  const r = hash(px, py);
  let c = a;
  if (t === T.Forest) { if ((px % 3 === 0 && py % 3 === (Math.floor(px / 3) & 1)) || r < 0.05) c = b; }
  else if (t === T.Bog) { if ((py % 4 === 0 && (px + Math.floor(py / 4) * 3) % 5 < 2)) c = b; }
  else if (t === T.Water) { if (py % 4 === 0 && (px + Math.floor(py / 4) * 2) % 6 < 3) c = b; }
  else if (t === T.Rock) { if ((px + py) % 4 === 0) c = b; }
  else if (t === T.Road) { c = ((px + py) % 5 < 3) ? a : b; return c; }
  else if (r < 0.08) c = b;
  if (t === T.Water || t === T.Void) return c;
  const k = lean > 1.4 ? 1.07 : lean < -1.4 ? 0.86 : 1;
  return [Math.min(255, c[0] * k), Math.min(255, c[1] * k), Math.min(255, c[2] * k)];
}

export interface MapView { size: number; span: number; toMap: (x: number, z: number) => [number, number] }

const baseCache = new Map<string, { c: HTMLCanvasElement; rows: number }>();
/** The parchment ground of a square of the world. Painted a few rows per call until `done`. */
function parchBase(size: number, cx: number, cz: number, span: number, rowsNow: number): { c: HTMLCanvasElement; done: boolean } {
  const key = `${size}|${cx}|${cz}|${span}`;
  let e = baseCache.get(key);
  if (!e) { const c = document.createElement('canvas'); c.width = c.height = size; e = { c, rows: 0 }; baseCache.set(key, e); }
  if (e.rows < size) {
    const g = e.c.getContext('2d')!;
    const n = Math.min(rowsNow, size - e.rows);
    const img = g.createImageData(size, n);
    const mpp = (span * 2) / size;
    for (let j = 0; j < n; j++) for (let i = 0; i < size; i++) {
      const col = parchPixel(cx - span + (i + 0.5) * mpp, cz - span + (e.rows + j + 0.5) * mpp, i, e.rows + j);
      const o = (j * size + i) * 4;
      img.data[o] = col[0]; img.data[o + 1] = col[1]; img.data[o + 2] = col[2]; img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, e.rows);
    e.rows += n;
  }
  return { c: e.c, done: e.rows >= size };
}
/** Paints part of the world map's ground ahead of time (call when idle). True when finished. */
export function warmWorldMap(size: number, span: number, rows = 12): boolean { return parchBase(size, 0, 0, span, rows).done; }

/** The world map's ground with the unexplored parts under ink. */
export function drawWorldMap(g: Ctx, size: number, span: number, explored: readonly number[] | null): MapView {
  const { c } = parchBase(size, 0, 0, span, size);
  g.drawImage(c, 0, 0);
  const mpp = (span * 2) / size;
  if (explored) {
    const img = g.getImageData(0, 0, size, size), d = img.data;
    const ex = (x: number, z: number) => (isExplored(explored, x, z) ? 1 : 0);
    for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
      const wx = -span + (i + 0.5) * mpp, wz = -span + (j + 0.5) * mpp;
      // soften the grid: blend the four nearest cells, then break the edge with a dither
      const fx = wx / EXPLORE_CELL - 0.5, fz = wz / EXPLORE_CELL - 0.5;
      const x0 = Math.floor(fx), z0 = Math.floor(fz), tx = fx - x0, tz = fz - z0;
      const cxw = (x0 + 0.5) * EXPLORE_CELL, czw = (z0 + 0.5) * EXPLORE_CELL;
      const v = (ex(cxw, czw) * (1 - tx) + ex(cxw + EXPLORE_CELL, czw) * tx) * (1 - tz) + (ex(cxw, czw + EXPLORE_CELL) * (1 - tx) + ex(cxw + EXPLORE_CELL, czw + EXPLORE_CELL) * tx) * tz;
      const th = 0.36 + (bayer(i, j) - 0.5) * 0.3;
      if (v >= th) continue;
      const o = (j * size + i) * 4;
      const near = v > th - 0.16;
      const speck = hash(i, j) < 0.1;
      const col = near ? [70, 54, 34] : speck ? [58, 46, 32] : [43, 34, 25];
      d[o] = col[0]; d[o + 1] = col[1]; d[o + 2] = col[2];
    }
    g.putImageData(img, 0, 0);
  }
  return { size, span, toMap: (x, z) => [Math.round((x + span) / mpp), Math.round((z + span) / mpp)] };
}

/** A treasure sketch: brown ink on parchment, a square of `span` metres each way around (cx,cz). */
export function drawSketch(g: Ctx, size: number, cx: number, cz: number, span: number): MapView {
  const mpp = (span * 2) / size;
  const img = g.createImageData(size, size), d = img.data;
  const ink: RGB = hex('#5a3c1e'), pale: RGB = hex('#9a7c4e'), paper: RGB = hex('#cfbb8e'), paper2: RGB = hex('#c6b184');
  const kind = new Uint8Array(size * size);
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) kind[j * size + i] = terrainAt(cx - span + (i + 0.5) * mpp, cz - span + (j + 0.5) * mpp).t;
  const at = (i: number, j: number) => kind[Math.max(0, Math.min(size - 1, j)) * size + Math.max(0, Math.min(size - 1, i))];
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const t = at(i, j);
    let c: RGB = hash(i, j) < 0.1 ? paper2 : paper;
    const edge = t !== at(i + 1, j) || t !== at(i, j + 1);
    if (t === T.Water) { c = (j % 3 === 0 && (i + j) % 7 < 4) ? pale : c; if (edge) c = ink; }
    else if (t === T.Road) c = ((i + j) % 4 < 2) ? ink : c;
    else if (t === T.Forest) { if (i % 5 === 2 && j % 5 === ((Math.floor(i / 5) * 2) % 5)) c = ink; else if (i % 5 === 2 && j % 5 === ((Math.floor(i / 5) * 2 + 1) % 5)) c = pale; }
    else if (t === T.Bog) { if (j % 5 === 0 && (i + Math.floor(j / 5) * 3) % 6 < 2) c = pale; }
    else if (t === T.Snow || t === T.Rock) { if ((i - j) % 6 === 0 && hash(i >> 2, j >> 2) < 0.5) c = pale; }
    else if (t === T.Village || t === T.Castle) { if ((i % 4 === 0 || j % 4 === 0) && hash(i >> 2, j >> 2) < 0.35) c = pale; }
    const o = (j * size + i) * 4;
    d[o] = c[0]; d[o + 1] = c[1]; d[o + 2] = c[2]; d[o + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return { size, span, toMap: (x, z) => [Math.round((x - cx + span) / mpp), Math.round((z - cz + span) / mpp)] };
}

/** A hand-drawn cross. */
export function inkCross(g: Ctx, x: number, y: number, r: number, col: string): void {
  g.fillStyle = col;
  for (let i = -r; i <= r; i++) { g.fillRect(x + i, y + i, 2, 1); g.fillRect(x + i, y - i, 2, 1); }
}
