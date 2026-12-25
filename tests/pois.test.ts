import { describe, it, expect } from 'vitest';
import { POIS, POI_MAP, POI_AREAS, POI_AREA_NAMES, type PoiType } from '../src/data/pois';
import { DUNGEON_MAP } from '../src/data/dungeons';
import { DIG_SITES, LORE_STONES, SHRINES } from '../src/data/secrets';
import { poiArea, poiContents } from '../src/logic/secrets';
import { isWalkable, slopeAt, groundHeight, roadDistance, LOCATIONS, LOC, POI_PAD } from '../src/logic/world';

const TYPES: PoiType[] = ['barrow', 'crypt', 'stones', 'shrine', 'farm_ruin', 'gallows', 'camp', 'wreck', 'grave', 'statue', 'tower_ruin', 'cave', 'chapel', 'battlefield', 'hermit', 'well'];
const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);

describe('points of interest', () => {
  it('has at least 24, each with its own id, a Korean name and a line of text', () => {
    expect(POIS.length).toBeGreaterThanOrEqual(24);
    expect(new Set(POIS.map((p) => p.id)).size).toBe(POIS.length);
    expect(new Set(POIS.map((p) => p.name)).size).toBe(POIS.length);
    for (const p of POIS) {
      expect(p.id, p.id).toMatch(/^[a-z][a-z_]*$/);
      expect(p.name, p.id).toMatch(/^[가-힣 ]+$/);
      expect(p.desc ?? '', p.id).toMatch(/[가-힣]/);
      expect((p.desc ?? '').length, p.id).toBeGreaterThan(12);
      expect(Number.isFinite(p.rot ?? 0), p.id).toBe(true);
      expect(POI_MAP[p.id]).toBe(p);
    }
    // no name repeats a big named place of the map
    for (const p of POIS) expect(LOCATIONS.some((l) => l.name === p.name), p.id).toBe(false);
  });

  it('uses every kind of place at least once', () => {
    for (const t of TYPES) expect(POIS.some((p) => p.type === t), t).toBe(true);
    for (const p of POIS) expect(TYPES, p.id).toContain(p.type);
  });

  it('spreads over every part of the realm: at least three in each', () => {
    const count: Record<string, number> = {};
    for (const p of POIS) count[poiArea(p.x, p.z)] = (count[poiArea(p.x, p.z)] ?? 0) + 1;
    for (const a of POI_AREAS) {
      expect(count[a] ?? 0, a).toBeGreaterThanOrEqual(3);
      expect(POI_AREA_NAMES[a], a).toMatch(/[가-힣]/);
    }
    expect(Object.values(count).reduce((s, n) => s + n, 0)).toBe(POIS.length);
  });

  it('stands on ground a wanderer can reach: walkable, gentle, dry, inside the playable land', () => {
    for (const p of POIS) {
      expect(isWalkable(p.x, p.z), p.id).toBe(true);
      expect(slopeAt(p.x, p.z), p.id).toBeLessThan(20);
      expect(groundHeight(p.x, p.z), p.id).toBeGreaterThan(0.6);
      expect(Math.abs(p.x), p.id).toBeLessThan(640);
      expect(Math.abs(p.z), p.id).toBeLessThan(640);
      // the levelled pad around it can be walked too
      for (let a = 0; a < 8; a++) {
        const x = p.x + Math.cos(a * Math.PI / 4) * (POI_PAD - 1), z = p.z + Math.sin(a * Math.PI / 4) * (POI_PAD - 1);
        expect(isWalkable(x, z), `${p.id} pad ${a}`).toBe(true);
      }
    }
  });

  it('keeps apart: 45 m from each other, off the roads, outside the named places, away from the village', () => {
    for (let i = 0; i < POIS.length; i++) for (let j = i + 1; j < POIS.length; j++) {
      expect(dist(POIS[i], POIS[j]), `${POIS[i].id} / ${POIS[j].id}`).toBeGreaterThanOrEqual(45);
    }
    for (const p of POIS) {
      expect(roadDistance(p.x, p.z), p.id).toBeGreaterThanOrEqual(12);
      for (const l of LOCATIONS) if (l.radius <= 34) expect(dist(p, l), `${p.id} / ${l.id}`).toBeGreaterThan(l.radius + POI_PAD);
      expect(dist(p, LOC.ashford), p.id).toBeGreaterThanOrEqual(80);
    }
  });

  it('holds something every time: a mound, an old stone, a shrine or a way underground', () => {
    for (const p of POIS) {
      const c = poiContents(p.id);
      const holds = c.sites.length + c.stones.length + (c.shrine ? 1 : 0) + (p.dungeon ? 1 : 0);
      expect(holds, p.id).toBeGreaterThanOrEqual(1);
    }
    for (const s of [...DIG_SITES, ...LORE_STONES, ...SHRINES]) if (s.poi) expect(POI_MAP[s.poi], s.id).toBeDefined();
  });

  it('has three crypt doors to the big dungeons and at least four barrows with small tombs', () => {
    const crypts = POIS.filter((p) => p.type === 'crypt');
    expect(crypts.map((p) => p.dungeon).sort()).toEqual(['crypt_ashford', 'frost_tomb', 'sunken_shrine']);
    const barrows = POIS.filter((p) => p.type === 'barrow');
    expect(barrows.length).toBeGreaterThanOrEqual(4);
    for (const p of barrows) { expect(p.dungeon, p.id).toBeDefined(); expect(DUNGEON_MAP[p.dungeon!].theme, p.id).toBe('barrow'); }
    for (const p of POIS) if (p.dungeon) { expect(DUNGEON_MAP[p.dungeon], p.id).toBeDefined(); expect(['crypt', 'barrow'], p.id).toContain(p.type); }
    // the three big ones are in three different parts of the realm, and get harder the farther from home
    const at = (id: string) => crypts.find((p) => p.dungeon === id)!;
    expect(new Set(crypts.map((p) => poiArea(p.x, p.z))).size).toBe(3);
    expect(dist(at('crypt_ashford'), LOC.ashford)).toBeLessThan(dist(at('sunken_shrine'), LOC.ashford));
    expect(dist(at('sunken_shrine'), LOC.ashford)).toBeLessThan(dist(at('frost_tomb'), LOC.ashford));
  });

  it('gives the first hour something close to home: three places within 200 m of the village', () => {
    expect(POIS.filter((p) => dist(p, LOC.ashford) < 200).length).toBeGreaterThanOrEqual(3);
  });
});
