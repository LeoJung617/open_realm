// Underground places are drawn as text (data/dungeons.ts). This file reads a plan into cells, wall
// rectangles and the things standing in it, and checks that a plan can be played. No three.js, no DOM.
//
// Legend, one character per 4 m cell:
//   #  wall            (space) solid rock          .  floor
//   E  entrance: where the wanderer arrives; the stairs climb through the wall beside it
//   B  the end room's reward (a solid chest in the middle of its cell)
//   c  chest (solid)   t  torch, on a floor cell beside a wall   p  free-standing pillar (solid)
//   1-9  a pack of enemies standing around that cell (ids in `groups`)
// Any other character is plain floor. Rows shorter than the widest are padded with rock.
import type { DungeonDef } from '../data/dungeons';

export const DUNGEON_CELL = 4;

export interface Cell { cx: number; cz: number }
export interface DungeonPack extends Cell { group: string; enemies: string[] }
export interface WallRect { x: number; z: number; w: number; d: number }

export interface ParsedDungeon {
  /** size in cells */
  w: number; h: number;
  /** metres per cell */
  cell: number;
  /** row-major, `floor[cz * w + cx]`: true where the wanderer can stand (pillar and chest cells included) */
  floor: boolean[];
  entrance: Cell;
  end: Cell;
  chests: Cell[];
  torches: Cell[];
  pillars: Cell[];
  packs: DungeonPack[];
  /** merged rectangles over everything solid, in local metres with the plan's top-left at (0, 0) */
  walls: WallRect[];
}

const isSolidChar = (c: string | undefined): boolean => c === undefined || c === '#' || c === ' ';

/** Reads a plan. Never throws: a plan without `E` or `B` gets (-1, -1) there, and `validateDungeon` says so. */
export function parseDungeon(def: DungeonDef): ParsedDungeon {
  const rows = def.layout;
  const h = rows.length;
  const w = rows.reduce((m, r) => Math.max(m, r.length), 0);
  const floor: boolean[] = new Array(w * h).fill(false);
  const out: ParsedDungeon = {
    w, h, cell: DUNGEON_CELL, floor,
    entrance: { cx: -1, cz: -1 }, end: { cx: -1, cz: -1 },
    chests: [], torches: [], pillars: [], packs: [], walls: [],
  };
  for (let cz = 0; cz < h; cz++) for (let cx = 0; cx < w; cx++) {
    const c = rows[cz][cx];
    if (isSolidChar(c)) continue;
    floor[cz * w + cx] = true;
    if (c === 'E') { if (out.entrance.cx < 0) out.entrance = { cx, cz }; }
    else if (c === 'B') { if (out.end.cx < 0) out.end = { cx, cz }; }
    else if (c === 'c') out.chests.push({ cx, cz });
    else if (c === 't') out.torches.push({ cx, cz });
    else if (c === 'p') out.pillars.push({ cx, cz });
    else if (c >= '1' && c <= '9') out.packs.push({ cx, cz, group: c, enemies: [...(def.groups[c] ?? [])] });
  }
  out.packs.sort((a, b) => (a.group < b.group ? -1 : a.group > b.group ? 1 : a.cz - b.cz || a.cx - b.cx));
  out.walls = mergeWalls(floor, w, h, DUNGEON_CELL);
  return out;
}

/** Solid cells as few rectangles: runs along each row, then equal runs of neighbouring rows joined. */
function mergeWalls(floor: boolean[], w: number, h: number, cell: number): WallRect[] {
  const done: WallRect[] = [];
  let open = new Map<string, { cx: number; cz: number; cw: number; ch: number }>();
  for (let cz = 0; cz < h; cz++) {
    const next = new Map<string, { cx: number; cz: number; cw: number; ch: number }>();
    let cx = 0;
    while (cx < w) {
      if (floor[cz * w + cx]) { cx++; continue; }
      let end = cx;
      while (end < w && !floor[cz * w + end]) end++;
      const key = `${cx}:${end - cx}`;
      const above = open.get(key);
      if (above) { above.ch++; next.set(key, above); open.delete(key); }
      else next.set(key, { cx, cz, cw: end - cx, ch: 1 });
      cx = end;
    }
    for (const r of open.values()) done.push({ x: r.cx * cell, z: r.cz * cell, w: r.cw * cell, d: r.ch * cell });
    open = next;
  }
  for (const r of open.values()) done.push({ x: r.cx * cell, z: r.cz * cell, w: r.cw * cell, d: r.ch * cell });
  return done.sort((a, b) => a.z - b.z || a.x - b.x);
}

const inside = (p: ParsedDungeon, cx: number, cz: number): boolean => cx >= 0 && cz >= 0 && cx < p.w && cz < p.h;

/** Is this cell floor? Outside the plan is rock. */
export function isFloorCell(p: ParsedDungeon, cx: number, cz: number): boolean {
  return inside(p, cx, cz) && p.floor[cz * p.w + cx];
}

/** Middle of a cell in local metres. */
export function cellCenter(p: ParsedDungeon, cx: number, cz: number): { x: number; z: number } {
  return { x: (cx + 0.5) * p.cell, z: (cz + 0.5) * p.cell };
}

/** The cell a local point lies in. */
export function cellAt(p: ParsedDungeon, x: number, z: number): Cell {
  return { cx: Math.floor(x / p.cell), cz: Math.floor(z / p.cell) };
}

/** Is there floor under this local point? */
export function isFloorAt(p: ParsedDungeon, x: number, z: number): boolean {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return false;
  return isFloorCell(p, Math.floor(x / p.cell), Math.floor(z / p.cell));
}

const STEP: readonly [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];

/** Cells with something solid in the middle: pillars, chests and the reward. */
export function solidCells(p: ParsedDungeon): Cell[] {
  const out = [...p.pillars, ...p.chests];
  if (p.end.cx >= 0) out.push(p.end);
  return out;
}

/**
 * Steps (4-way, cell to cell) from `from` to every floor cell it can reach; -1 where it cannot.
 * `strict`: pillar, chest and reward cells are not stepped through, so a plan that only works by
 * squeezing past one fails.
 */
export function distances(p: ParsedDungeon, from: Cell, strict = false): number[] {
  const dist: number[] = new Array(p.w * p.h).fill(-1);
  if (!isFloorCell(p, from.cx, from.cz)) return dist;
  const blocked = new Set<number>();
  if (strict) for (const c of solidCells(p)) blocked.add(c.cz * p.w + c.cx);
  const queue: number[] = [from.cz * p.w + from.cx];
  dist[queue[0]] = 0;
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i], cx = at % p.w, cz = (at - cx) / p.w;
    for (const [dx, dz] of STEP) {
      const nx = cx + dx, nz = cz + dz;
      if (!isFloorCell(p, nx, nz)) continue;
      const n = nz * p.w + nx;
      if (dist[n] >= 0 || blocked.has(n)) continue;
      dist[n] = dist[at] + 1;
      queue.push(n);
    }
  }
  return dist;
}

/**
 * Can the wanderer walk from one cell to another? With `strict`, without stepping through a pillar,
 * chest or reward cell; a solid target then counts as reached when a cell beside it is.
 */
export function reachable(p: ParsedDungeon, from: Cell, to: Cell, strict = false): boolean {
  if (!isFloorCell(p, from.cx, from.cz) || !isFloorCell(p, to.cx, to.cz)) return false;
  const dist = distances(p, from, strict);
  if (dist[to.cz * p.w + to.cx] >= 0) return true;
  if (!strict) return false;
  return STEP.some(([dx, dz]) => isFloorCell(p, to.cx + dx, to.cz + dz) && dist[(to.cz + dz) * p.w + to.cx + dx] >= 0);
}

/** Cells walked from the entrance to the reward (-1 when it cannot be reached). */
export function pathLength(p: ParsedDungeon): number {
  if (p.entrance.cx < 0 || p.end.cx < 0) return -1;
  const dist = distances(p, p.entrance, true);
  let best = -1;
  for (const [dx, dz] of STEP) {
    const nx = p.end.cx + dx, nz = p.end.cz + dz;
    if (!isFloorCell(p, nx, nz)) continue;
    const d = dist[nz * p.w + nx];
    if (d >= 0 && (best < 0 || d + 1 < best)) best = d + 1;
  }
  return best;
}

/** A pack stands this far from the entrance at least, in cells (the game's rule: 16 m). */
export const PACK_MIN_FROM_ENTRANCE = 4;

/**
 * Everything wrong with a plan, as plain sentences; empty when it can be played. The rules the game's
 * builder relies on: one way in and one reward; a solid border; stairs and torches against a wall;
 * no passage narrower than two cells; chests and pillars never close a way; packs with room around them.
 */
export function validateDungeon(def: DungeonDef, known: { enemies?: readonly string[]; tables?: readonly string[]; relics?: readonly string[] } = {}): string[] {
  const errs: string[] = [];
  const rows = def.layout;
  if (!rows.length) return ['no rows'];
  const w = rows[0].length;
  if (rows.some((r) => r.length !== w)) errs.push('rows differ in length');
  const p = parseDungeon(def);
  const count = (ch: string) => rows.reduce((n, r) => n + r.split(ch).length - 1, 0);
  if (count('E') !== 1) errs.push(`needs exactly one E, has ${count('E')}`);
  if (count('B') !== 1) errs.push(`needs exactly one B, has ${count('B')}`);
  for (let cx = 0; cx < p.w; cx++) if (isFloorCell(p, cx, 0) || isFloorCell(p, cx, p.h - 1)) errs.push(`border open at column ${cx}`);
  for (let cz = 0; cz < p.h; cz++) if (isFloorCell(p, 0, cz) || isFloorCell(p, p.w - 1, cz)) errs.push(`border open at row ${cz}`);
  if (errs.length) return errs;

  const wallBeside = (c: Cell) => STEP.some(([dx, dz]) => !isFloorCell(p, c.cx + dx, c.cz + dz));
  if (!wallBeside(p.entrance)) errs.push('E has no wall beside it for the stairs');
  for (const t of p.torches) if (!wallBeside(t)) errs.push(`torch at ${t.cx},${t.cz} has no wall beside it`);

  // no passage one cell wide: every floor cell is part of some 2x2 block of floor
  for (let cz = 0; cz < p.h; cz++) for (let cx = 0; cx < p.w; cx++) {
    if (!isFloorCell(p, cx, cz)) continue;
    let wide = false;
    for (const ox of [-1, 0]) for (const oz of [-1, 0]) {
      if (isFloorCell(p, cx + ox, cz + oz) && isFloorCell(p, cx + ox + 1, cz + oz) && isFloorCell(p, cx + ox, cz + oz + 1) && isFloorCell(p, cx + ox + 1, cz + oz + 1)) wide = true;
    }
    if (!wide) errs.push(`cell ${cx},${cz} is in a passage one cell wide`);
  }

  const solids = new Set(solidCells(p).map((c) => c.cz * p.w + c.cx));
  const open = distances(p, p.entrance, false), strict = distances(p, p.entrance, true);
  for (let cz = 0; cz < p.h; cz++) for (let cx = 0; cx < p.w; cx++) {
    if (!isFloorCell(p, cx, cz)) continue;
    const i = cz * p.w + cx;
    if (open[i] < 0) errs.push(`cell ${cx},${cz} cannot be reached from E`);
    else if (!solids.has(i) && strict[i] < 0) errs.push(`cell ${cx},${cz} is cut off by a chest or pillar`);
  }
  for (const c of [...p.chests, p.end]) if (!reachable(p, p.entrance, c, true)) errs.push(`chest at ${c.cx},${c.cz} cannot be stood beside`);

  const digits = new Set<string>();
  for (const k of p.packs) {
    if (digits.has(k.group)) errs.push(`pack ${k.group} is drawn twice`);
    digits.add(k.group);
    if (!k.enemies.length) errs.push(`pack ${k.group} has no enemies in groups`);
    if (known.enemies) for (const id of k.enemies) if (!known.enemies.includes(id)) errs.push(`pack ${k.group}: unknown enemy ${id}`);
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (!dx && !dz) continue;
      const nx = k.cx + dx, nz = k.cz + dz;
      if (!isFloorCell(p, nx, nz)) errs.push(`pack ${k.group} stands against a wall`);
      else if ((dx === 0 || dz === 0) && solids.has(nz * p.w + nx)) errs.push(`pack ${k.group} stands against a chest or pillar`);
    }
    if (Math.hypot(k.cx - p.entrance.cx, k.cz - p.entrance.cz) < PACK_MIN_FROM_ENTRANCE) errs.push(`pack ${k.group} is too close to E`);
  }
  for (const g of Object.keys(def.groups)) if (!digits.has(g)) errs.push(`group ${g} is not drawn in the plan`);

  if (!def.reward) errs.push('no reward');
  else {
    if (def.reward.table !== undefined && known.tables && !known.tables.includes(def.reward.table)) errs.push(`unknown reward table ${def.reward.table}`);
    if (def.reward.relic !== undefined && known.relics && !known.relics.includes(def.reward.relic)) errs.push(`unknown relic ${def.reward.relic}`);
    if (def.reward.gold && !(def.reward.gold[0] >= 0 && def.reward.gold[1] >= def.reward.gold[0])) errs.push('reward gold range is upside down');
  }
  return [...new Set(errs)];
}
