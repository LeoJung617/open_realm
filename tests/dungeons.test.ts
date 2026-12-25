import { describe, it, expect } from 'vitest';
import { DUNGEONS, DUNGEON_MAP, type DungeonDef } from '../src/data/dungeons';
import { ENEMIES } from '../src/data/enemies';
import { LOOT_TABLES } from '../src/data/items';
import { RELICS, RELIC_MAP } from '../src/data/relics';
import { POIS } from '../src/data/pois';
import { DIG_SITES } from '../src/data/secrets';
import {
  parseDungeon, reachable, cellCenter, cellAt, isFloorAt, isFloorCell, distances, pathLength, solidCells, validateDungeon,
  DUNGEON_CELL, PACK_MIN_FROM_ENTRANCE,
} from '../src/logic/dungeon';

const KNOWN = { enemies: Object.keys(ENEMIES), tables: Object.keys(LOOT_TABLES), relics: Object.keys(RELIC_MAP) };
const BIG = ['crypt_ashford', 'sunken_shrine', 'frost_tomb'];
const big = DUNGEONS.filter((d) => BIG.includes(d.id));
const barrows = DUNGEONS.filter((d) => d.theme === 'barrow');
const plan = (layout: string[], groups: Record<string, string[]> = {}): DungeonDef =>
  ({ id: 't', name: '시험', theme: 'barrow', level: 1, layout, groups, reward: { table: 'chest_common' } });

describe('dungeon plans', () => {
  it('has the three big ones and at least four barrows, each named in Korean with a reward', () => {
    expect(new Set(DUNGEONS.map((d) => d.id)).size).toBe(DUNGEONS.length);
    expect(big.map((d) => [d.id, d.theme, d.level])).toEqual([['crypt_ashford', 'crypt', 3], ['sunken_shrine', 'sunken', 5], ['frost_tomb', 'frost', 7]]);
    expect(barrows.length).toBeGreaterThanOrEqual(4);
    expect(big.length + barrows.length).toBe(DUNGEONS.length);
    for (const d of DUNGEONS) {
      expect(d.name, d.id).toMatch(/[가-힣]/);
      expect(d.desc ?? '', d.id).toMatch(/[가-힣]/);
      expect(d.level, d.id).toBeGreaterThanOrEqual(1);
      expect(d.reward, d.id).toBeDefined();
      expect(d.reward!.table !== undefined || d.reward!.relic !== undefined, d.id).toBe(true);
      expect(DUNGEON_MAP[d.id]).toBe(d);
    }
  });

  it('draws every plan as rows of equal length inside a solid border', () => {
    for (const d of DUNGEONS) {
      const w = d.layout[0].length;
      for (const row of d.layout) expect(row.length, d.id).toBe(w);
      expect(d.layout[0], d.id).toMatch(/^[# ]+$/);
      expect(d.layout[d.layout.length - 1], d.id).toMatch(/^[# ]+$/);
      for (const row of d.layout) { expect('# ', d.id).toContain(row[0]); expect('# ', d.id).toContain(row[w - 1]); }
    }
  });

  it('keeps the sizes the brief asks for', () => {
    for (const d of big) {
      const p = parseDungeon(d);
      expect(p.w, d.id).toBeGreaterThanOrEqual(12); expect(p.w, d.id).toBeLessThanOrEqual(18);
      expect(p.h, d.id).toBeGreaterThanOrEqual(12); expect(p.h, d.id).toBeLessThanOrEqual(14);
      expect(p.packs.length, d.id).toBeGreaterThanOrEqual(3);
      expect(p.chests.length, d.id).toBeGreaterThanOrEqual(2);
    }
    // a pack must stand 4 cells from the stairs with room around it, so a barrow cannot be smaller than 7x7
    for (const d of barrows) {
      const p = parseDungeon(d);
      expect(p.w, d.id).toBeGreaterThanOrEqual(7); expect(p.w, d.id).toBeLessThanOrEqual(9);
      expect(p.h, d.id).toBeGreaterThanOrEqual(7); expect(p.h, d.id).toBeLessThanOrEqual(9);
      expect(p.packs.length, d.id).toBe(1);
    }
  });

  it('has exactly one entrance and one reward, and the reward, every chest and every pack can be reached', () => {
    for (const d of DUNGEONS) {
      const all = d.layout.join('');
      expect(all.split('E').length - 1, d.id).toBe(1);
      expect(all.split('B').length - 1, d.id).toBe(1);
      const p = parseDungeon(d);
      expect(reachable(p, p.entrance, p.end), d.id).toBe(true);
      expect(reachable(p, p.entrance, p.end, true), d.id).toBe(true);
      for (const c of p.chests) { expect(reachable(p, p.entrance, c), d.id).toBe(true); expect(reachable(p, p.entrance, c, true), d.id).toBe(true); }
      for (const k of p.packs) expect(reachable(p, p.entrance, k, true), `${d.id} pack ${k.group}`).toBe(true);
      // nothing is walled off: every floor cell is part of the place
      const dist = distances(p, p.entrance);
      for (let i = 0; i < p.floor.length; i++) if (p.floor[i]) expect(dist[i], `${d.id} cell ${i}`).toBeGreaterThanOrEqual(0);
    }
  });

  it('fills every pack with enemies that exist, and uses every group', () => {
    for (const d of DUNGEONS) {
      const p = parseDungeon(d);
      expect(p.packs.map((k) => k.group).sort(), d.id).toEqual(Object.keys(d.groups).sort());
      for (const k of p.packs) {
        expect(k.enemies.length, `${d.id} pack ${k.group}`).toBeGreaterThanOrEqual(1);
        expect(k.enemies.length, `${d.id} pack ${k.group}`).toBeLessThanOrEqual(4);
        for (const id of k.enemies) {
          expect(ENEMIES[id], `${d.id}: ${id}`).toBeDefined();
          expect(ENEMIES[id].passive, id).toBeFalsy();
          // nothing far above the place's level (those below are raised to it by the game)
          expect(ENEMIES[id].level, `${d.id}: ${id}`).toBeLessThanOrEqual(d.level + 1);
        }
      }
    }
  });

  it('passes every rule the builder relies on', () => {
    for (const d of DUNGEONS) expect(validateDungeon(d, KNOWN), d.id).toEqual([]);
  });

  it('follows the three rules of the runtime: stairs and torches against a wall, chests never in the way, packs with room', () => {
    for (const d of DUNGEONS) {
      const p = parseDungeon(d);
      const wallBeside = (cx: number, cz: number) => [[0, -1], [1, 0], [0, 1], [-1, 0]].some(([dx, dz]) => !isFloorCell(p, cx + dx, cz + dz));
      expect(wallBeside(p.entrance.cx, p.entrance.cz), d.id).toBe(true);
      for (const t of p.torches) expect(wallBeside(t.cx, t.cz), `${d.id} torch ${t.cx},${t.cz}`).toBe(true);
      const strict = distances(p, p.entrance, true);
      const solid = new Set(solidCells(p).map((c) => c.cz * p.w + c.cx));
      for (let i = 0; i < p.floor.length; i++) if (p.floor[i] && !solid.has(i)) expect(strict[i], `${d.id} cell ${i}`).toBeGreaterThanOrEqual(0);
      for (const k of p.packs) {
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) expect(isFloorCell(p, k.cx + dx, k.cz + dz), `${d.id} pack ${k.group}`).toBe(true);
        expect(Math.hypot(k.cx - p.entrance.cx, k.cz - p.entrance.cz), `${d.id} pack ${k.group}`).toBeGreaterThanOrEqual(PACK_MIN_FROM_ENTRANCE);
      }
    }
  });

  it('puts the reward deep: at least 60% of the way to the farthest corner, and lights the way', () => {
    for (const d of DUNGEONS) {
      const p = parseDungeon(d);
      const far = Math.max(...distances(p, p.entrance));
      expect(pathLength(p), d.id).toBeGreaterThanOrEqual(0.6 * far);
      expect(p.torches.length, d.id).toBeGreaterThanOrEqual(2);
    }
    for (const d of big) expect(pathLength(parseDungeon(d)), d.id).toBeGreaterThanOrEqual(15);
  });

  it('ends each big one with a keeper beside the reward, who calls nothing up; barrows have none', () => {
    for (const d of big) {
      const p = parseDungeon(d);
      const withBoss = p.packs.filter((k) => k.enemies.some((id) => ENEMIES[id].boss));
      expect(withBoss.length, d.id).toBe(1);
      const nearest = [...p.packs].sort((a, b) => Math.hypot(a.cx - p.end.cx, a.cz - p.end.cz) - Math.hypot(b.cx - p.end.cx, b.cz - p.end.cz))[0];
      expect(withBoss[0].group, d.id).toBe(nearest.group);
      const boss = ENEMIES[withBoss[0].enemies.find((id) => ENEMIES[id].boss)!];
      expect(boss.title, boss.id).toMatch(/[가-힣]/);
      for (const ph of boss.phases ?? []) expect(ph.summon, boss.id).toBeUndefined();
      expect(RELIC_MAP[d.reward!.relic!], d.id).toBeDefined();
    }
    expect(new Set(big.map((d) => parseDungeon(d).packs.flatMap((k) => k.enemies).find((id) => ENEMIES[id].boss))).size).toBe(3);
    for (const d of barrows) for (const ids of Object.values(d.groups)) for (const id of ids) expect(ENEMIES[id].boss, `${d.id}: ${id}`).toBeFalsy();
  });

  it('rewards from tables and relics that exist', () => {
    for (const d of DUNGEONS) {
      if (d.reward!.table) expect(LOOT_TABLES[d.reward!.table], d.id).toBeDefined();
      if (d.reward!.relic) expect(RELIC_MAP[d.reward!.relic], d.id).toBeDefined();
      if (d.reward!.gold) expect(d.reward!.gold[1], d.id).toBeGreaterThanOrEqual(d.reward!.gold[0]);
    }
    // deeper places pay more
    const gold = (id: string) => DUNGEON_MAP[id].reward!.gold![1];
    expect(gold('crypt_ashford')).toBeLessThan(gold('sunken_shrine'));
    expect(gold('sunken_shrine')).toBeLessThan(gold('frost_tomb'));
  });

  it('is entered from exactly one point of interest each, and every door leads somewhere', () => {
    const doors = POIS.filter((p) => p.dungeon);
    for (const p of doors) expect(DUNGEON_MAP[p.dungeon!], p.id).toBeDefined();
    for (const d of DUNGEONS) expect(doors.filter((p) => p.dungeon === d.id).length, d.id).toBe(1);
    for (const d of big) expect(doors.find((p) => p.dungeon === d.id)!.type, d.id).toBe('crypt');
    for (const d of barrows) expect(doors.find((p) => p.dungeon === d.id)!.type, d.id).toBe('barrow');
    for (const p of doors) expect(DUNGEON_MAP[p.dungeon!].name, p.id).toBe(p.name);
  });

  it('gives every relic exactly one place to be found: a dig site or a dungeon reward', () => {
    const sources = new Map<string, number>();
    const add = (id: string | undefined) => { if (id) sources.set(id, (sources.get(id) ?? 0) + 1); };
    for (const s of DIG_SITES) add(s.loot.relic);
    for (const d of DUNGEONS) add(d.reward?.relic);
    for (const r of RELICS) expect(sources.get(r.id) ?? 0, r.id).toBe(1);
    expect(sources.size).toBe(RELICS.length);
  });
});

describe('parseDungeon', () => {
  const d = plan([
    '#######',
    '#t...B#',
    '#...1.#',
    '#..p..#',
    '#c....#',
    '#E...t#',
    '#######',
  ], { 1: ['wolf', 'wolf'] });
  const p = parseDungeon(d);

  it('reads sizes, the entrance, the reward and what stands where', () => {
    expect([p.w, p.h, p.cell]).toEqual([7, 7, 4]);
    expect(DUNGEON_CELL).toBe(4);
    expect(p.entrance).toEqual({ cx: 1, cz: 5 });
    expect(p.end).toEqual({ cx: 5, cz: 1 });
    expect(p.chests).toEqual([{ cx: 1, cz: 4 }]);
    expect(p.pillars).toEqual([{ cx: 3, cz: 3 }]);
    expect(p.torches).toEqual([{ cx: 1, cz: 1 }, { cx: 5, cz: 5 }]);
    expect(p.packs).toEqual([{ cx: 4, cz: 2, group: '1', enemies: ['wolf', 'wolf'] }]);
    expect(p.floor.length).toBe(49);
    expect(p.floor.filter(Boolean).length).toBe(25);
  });

  it('answers in local metres with the top-left at (0, 0)', () => {
    expect(cellCenter(p, 0, 0)).toEqual({ x: 2, z: 2 });
    expect(cellCenter(p, 4, 2)).toEqual({ x: 18, z: 10 });
    expect(cellAt(p, 18, 10)).toEqual({ cx: 4, cz: 2 });
    expect(isFloorAt(p, 2, 2)).toBe(false);
    expect(isFloorAt(p, 4.01, 4.01)).toBe(true);
    expect(isFloorAt(p, 23.99, 23.99)).toBe(true);
    expect(isFloorAt(p, 24.01, 12)).toBe(false);
    expect(isFloorAt(p, -1, 12)).toBe(false);
    expect(isFloorAt(p, 12, 99)).toBe(false);
    expect(isFloorAt(p, NaN, 3)).toBe(false);
  });

  it('merges the rock into rectangles that cover every solid cell and no floor', () => {
    for (const def of [d, ...DUNGEONS]) {
      const q = parseDungeon(def);
      const covered = new Array(q.w * q.h).fill(0);
      for (const r of q.walls) {
        expect(r.w > 0 && r.d > 0 && r.x % 4 === 0 && r.z % 4 === 0 && r.w % 4 === 0 && r.d % 4 === 0, def.id).toBe(true);
        for (let cz = r.z / 4; cz < (r.z + r.d) / 4; cz++) for (let cx = r.x / 4; cx < (r.x + r.w) / 4; cx++) covered[cz * q.w + cx]++;
      }
      for (let i = 0; i < covered.length; i++) expect(covered[i], `${def.id} cell ${i}`).toBe(q.floor[i] ? 0 : 1);
      // merged: far fewer rectangles than solid cells
      expect(q.walls.length, def.id).toBeLessThan(q.floor.filter((f) => !f).length / 2);
    }
    expect(p.walls).toContainEqual({ x: 0, z: 0, w: 28, d: 4 });
    expect(p.walls).toContainEqual({ x: 0, z: 4, w: 4, d: 20 });
  });

  it('pads short rows with rock, treats unknown letters as floor and spaces as rock', () => {
    const q = parseDungeon(plan(['#####', '#Ed.#', '#..B', '# ###', '#####']));
    expect([q.w, q.h]).toEqual([5, 5]);
    expect(isFloorCell(q, 2, 1)).toBe(true);
    expect(isFloorCell(q, 4, 2)).toBe(false);
    expect(isFloorCell(q, 1, 3)).toBe(false);
    expect(isFloorCell(q, 9, 9)).toBe(false);
    expect(q.chests.length + q.torches.length + q.pillars.length + q.packs.length).toBe(0);
  });

  it('never throws on a plan without an entrance or reward', () => {
    const q = parseDungeon(plan(['###', '#.#', '###']));
    expect(q.entrance).toEqual({ cx: -1, cz: -1 });
    expect(q.end).toEqual({ cx: -1, cz: -1 });
    expect(pathLength(q)).toBe(-1);
    expect(reachable(q, q.entrance, q.end)).toBe(false);
    expect(parseDungeon(plan([])).floor).toEqual([]);
  });

  it('reachable: walls stop the way, and strict also refuses to squeeze past chests and pillars', () => {
    const q = parseDungeon(plan([
      '#########',
      '#E.#...B#',
      '#..#....#',
      '#########',
    ]));
    expect(reachable(q, q.entrance, q.end)).toBe(false);
    expect(reachable(q, { cx: 4, cz: 1 }, q.end)).toBe(true);
    expect(reachable(q, { cx: 0, cz: 0 }, q.end)).toBe(false);
    const r = parseDungeon(plan([
      '#######',
      '#E.p..#',
      '#..c.B#',
      '#######',
    ]));
    expect(reachable(r, r.entrance, r.end)).toBe(true);
    expect(reachable(r, r.entrance, r.end, true)).toBe(false);
    expect(reachable(r, r.entrance, { cx: 3, cz: 2 }, true)).toBe(true); // the chest itself: stood beside
    expect(pathLength(r)).toBe(-1);
    expect(pathLength(p)).toBe(8);
  });
});

describe('validateDungeon', () => {
  const ok = [
    '#######',
    '#t...B#',
    '#...1.#',
    '#.....#',
    '#.....#',
    '#E...t#',
    '#######',
  ];
  const withRow = (i: number, row: string) => ok.map((r, k) => (k === i ? row : r));
  const says = (layout: string[], re: RegExp, groups: Record<string, string[]> = { 1: ['wolf'] }) =>
    expect(validateDungeon(plan(layout, groups), KNOWN).join(' | ')).toMatch(re);

  it('accepts a sound plan', () => {
    expect(validateDungeon(plan(ok, { 1: ['wolf'] }), KNOWN)).toEqual([]);
  });
  it('names what is wrong with a broken one', () => {
    says(withRow(3, '#....#'), /rows differ/);
    says(withRow(3, '#..E..#'), /exactly one E/);
    says(withRow(1, '#t....#'), /exactly one B/);
    says(withRow(0, '###.###'), /border open/);
    says(withRow(3, '......#'), /border open/);
    says(['#######', '#....B#', '#...1.#', '#.....#', '#.E...#', '#.....#', '#######'], /E has no wall/);
    says(withRow(3, '#..t..#'), /torch at 3,3/);
    says(['########', '#E.#...#', '#..#.1.#', '#......#', '#..#..B#', '########'], /one cell wide/);
    says(['#########', '#E.##..B#', '#..pp...#', '#..##.1.#', '#..##...#', '#########'], /one cell wide|cut off/);
    says(withRow(2, '#..1..#'), /too close to E/);
    says(withRow(2, '#....1#'), /against a wall/);
    says(withRow(2, '#..p1.#'), /against a chest or pillar/);
    says(ok, /unknown enemy dragon/, { 1: ['dragon'] });
    says(ok, /no enemies/, {});
    says(ok, /group 2 is not drawn/, { 1: ['wolf'], 2: ['wolf'] });
    says(withRow(3, '#..1..#'), /drawn twice/);
    expect(validateDungeon({ ...plan(ok, { 1: ['wolf'] }), reward: { table: 'nope' } }, KNOWN)).toContain('unknown reward table nope');
    expect(validateDungeon({ ...plan(ok, { 1: ['wolf'] }), reward: { relic: 'nope' } }, KNOWN)).toContain('unknown relic nope');
    expect(validateDungeon({ ...plan(ok, { 1: ['wolf'] }), reward: undefined }, KNOWN)).toContain('no reward');
    expect(validateDungeon(plan([]))).toEqual(['no rows']);
  });
  it('notices a chest that closes the only way through', () => {
    // a 2-wide passage with both cells taken
    says(['#########', '#E.##..B#', '#..cc...#', '#..##.1.#', '#########'], /cut off|one cell wide/);
  });
});
