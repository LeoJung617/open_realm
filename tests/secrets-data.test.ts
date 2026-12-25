import { describe, it, expect } from 'vitest';
import { DIG_SITES, TREASURE_MAPS, LORE_STONES, SHRINES, type DigSite } from '../src/data/secrets';
import { POI_MAP } from '../src/data/pois';
import { RELIC_MAP, type RelicMods } from '../src/data/relics';
import { ITEM_BASES, LOOT_TABLES } from '../src/data/items';
import { ENEMIES } from '../src/data/enemies';
import { DIALOGUES } from '../src/data/dialogues';
import { isWalkable, slopeAt, groundHeight, LOCATIONS, poiDistance } from '../src/logic/world';

const dist = (a: { x: number; z: number }, b: { x: number; z: number }) => Math.hypot(a.x - b.x, a.z - b.z);
const SITE: Record<string, DigSite> = Object.fromEntries(DIG_SITES.map((s) => [s.id, s]));
/** hidden sites a villager tells of instead of a stone or a paper (Tomlin's '묻힌 것들' rumour) */
const RUMOURED = ['dig_south_farm', 'dig_bog_chest'];

describe('buried things (data)', () => {
  it('has enough of everything, each with its own id', () => {
    expect(DIG_SITES.length).toBeGreaterThanOrEqual(18);
    expect(DIG_SITES.filter((s) => s.hidden).length).toBeGreaterThanOrEqual(8);
    expect(DIG_SITES.filter((s) => s.ambush).length).toBeGreaterThanOrEqual(5);
    expect(TREASURE_MAPS.length).toBeGreaterThanOrEqual(5);
    expect(LORE_STONES.length).toBeGreaterThanOrEqual(10);
    expect(LORE_STONES.filter((s) => s.revealsSite).length).toBeGreaterThanOrEqual(LORE_STONES.length / 2);
    expect(SHRINES.length).toBeGreaterThanOrEqual(3);
    const ids = [...DIG_SITES, ...TREASURE_MAPS, ...LORE_STONES, ...SHRINES, ...SHRINES.flatMap((s) => s.boons)].map((x) => x.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const s of DIG_SITES) expect(s.id).toMatch(/^dig_[a-z_]+$/);
    for (const m of TREASURE_MAPS) expect(m.id).toMatch(/^map_[a-z_]+$/);
    for (const s of LORE_STONES) expect(s.id).toMatch(/^st_[a-z_]+$/);
    for (const s of SHRINES) expect(s.id).toMatch(/^sh_[a-z_]+$/);
  });

  it('lies on ground a wanderer can stand on, inside the playable land', () => {
    for (const s of [...DIG_SITES, ...LORE_STONES, ...SHRINES]) {
      expect(isWalkable(s.x, s.z), s.id).toBe(true);
      expect(slopeAt(s.x, s.z), s.id).toBeLessThan(20);
      expect(groundHeight(s.x, s.z), s.id).toBeGreaterThan(0.6);
      expect(Math.abs(s.x), s.id).toBeLessThan(640);
      expect(Math.abs(s.z), s.id).toBeLessThan(640);
    }
  });

  it('belongs to a point of interest within 12 m, or lies alone well away from all of them', () => {
    for (const s of [...DIG_SITES, ...LORE_STONES, ...SHRINES]) {
      if (s.poi) {
        expect(POI_MAP[s.poi], s.id).toBeDefined();
        expect(dist(s, POI_MAP[s.poi]), s.id).toBeLessThanOrEqual(12);
      } else expect(poiDistance(s.x, s.z), s.id).toBeGreaterThan(45);
    }
    const lonely = DIG_SITES.filter((s) => !s.poi);
    expect(lonely.length).toBeGreaterThanOrEqual(3);
    expect(lonely.length).toBeLessThan(DIG_SITES.length / 2);
    for (const s of SHRINES) expect(s.poi, s.id).toBeDefined();
  });

  it('never stacks two things on one spot', () => {
    const all = [...DIG_SITES, ...LORE_STONES, ...SHRINES];
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) {
      expect(dist(all[i], all[j]), `${all[i].id} / ${all[j].id}`).toBeGreaterThanOrEqual(4);
    }
  });

  it('pays every dig with something that exists', () => {
    for (const s of DIG_SITES) {
      const l = s.loot;
      expect([1, 2, 3], s.id).toContain(s.depth);
      expect(!!(l.relic || l.table || l.gold || l.item || l.equip), s.id).toBe(true);
      if (l.relic) expect(RELIC_MAP[l.relic], s.id).toBeDefined();
      if (l.table) expect(LOOT_TABLES[l.table], s.id).toBeDefined();
      if (l.item) expect(ITEM_BASES[l.item], s.id).toBeDefined();
      if (l.gold) { expect(l.gold[0], s.id).toBeGreaterThan(0); expect(l.gold[1], s.id).toBeGreaterThanOrEqual(l.gold[0]); expect(l.gold[1], s.id).toBeLessThanOrEqual(400); }
      if (l.level !== undefined) { expect(l.level, s.id).toBeGreaterThanOrEqual(1); expect(l.level, s.id).toBeLessThanOrEqual(10); }
      if (l.count !== undefined) expect(l.item, s.id).toBeDefined();
      if (s.note !== undefined) expect(s.note, s.id).toMatch(/[가-힣]/);
      if (s.ambush) expect(ENEMIES[s.ambush], s.id).toBeDefined();
    }
    // the deepest holes hold the best things
    for (const s of DIG_SITES.filter((x) => x.depth === 3)) expect(!!(s.loot.relic || s.loot.equip || (s.loot.gold && s.loot.gold[1] >= 100)), s.id).toBe(true);
    // the two story flags the dialogues wait for
    expect(SITE.dig_jorun_grave.flag).toBe('jorun_buried');
    expect(SITE.dig_hunter_camp.flag).toBe('found_pip_bow');
    expect(SITE.dig_jorun_grave.hidden).toBe(false);
    expect(SITE.dig_jorun_grave.ambush).toBeUndefined();
  });

  it('gives every hidden mound a pointer: an old stone, a treasure map, or a rumour', () => {
    const byStone = new Set(LORE_STONES.map((s) => s.revealsSite).filter(Boolean));
    const byMap = new Set(TREASURE_MAPS.map((m) => m.site));
    for (const s of DIG_SITES.filter((x) => x.hidden)) {
      expect(byStone.has(s.id) || byMap.has(s.id) || RUMOURED.includes(s.id), s.id).toBe(true);
    }
    for (const id of RUMOURED) { expect(SITE[id]?.hidden, id).toBe(true); expect(byStone.has(id) || byMap.has(id), id).toBe(false); }
    // the rumour is really told
    expect(DIALOGUES.tomlin.nodes.r_buried?.text ?? '').toMatch(/방앗간/);
    expect(DIALOGUES.tomlin.nodes.r_buried?.text ?? '').toMatch(/둔덕/);
  });

  it('writes old stones as short inscriptions; no two stones give away the same mound', () => {
    const seen = new Set<string>();
    let near = 0;
    for (const s of LORE_STONES) {
      expect(s.title, s.id).toMatch(/[가-힣]/);
      expect(s.text, s.id).toMatch(/[가-힣]/);
      expect(s.text.length, s.id).toBeGreaterThan(30);
      expect(s.text.length, s.id).toBeLessThan(240);
      if (!s.revealsSite) continue;
      const site = SITE[s.revealsSite];
      expect(site, s.id).toBeDefined();
      expect(site.hidden, s.id).toBe(true);
      expect(seen.has(site.id), s.id).toBe(false);
      seen.add(site.id);
      if (dist(s, site) <= 24) near++;
    }
    // most point at their own feet; a few send the wanderer across the realm
    expect(near).toBeGreaterThanOrEqual(seen.size * 0.6);
    expect(new Set(LORE_STONES.map((s) => s.title)).size).toBe(LORE_STONES.length);
  });
});

describe('treasure maps (data)', () => {
  it('each leads to its own hidden mound and is an item that cannot be sold', () => {
    expect(new Set(TREASURE_MAPS.map((m) => m.site)).size).toBe(TREASURE_MAPS.length);
    for (const m of TREASURE_MAPS) {
      expect(SITE[m.site], m.id).toBeDefined();
      expect(SITE[m.site].hidden, m.id).toBe(true);
      expect(m.name, m.id).toMatch(/[가-힣]/);
      expect(m.hint.length, m.id).toBeGreaterThan(30);
      const b = ITEM_BASES[m.id];
      expect(b, m.id).toBeDefined();
      expect(b.kind, m.id).toBe('quest');
      expect(b.value, m.id).toBe(0);
      expect(b.name, m.id).toBe(m.name);
      expect(b.desc ?? '', m.id).toContain(m.hint);
    }
  });

  it('names a landmark the wanderer can find on the map', () => {
    const names = LOCATIONS.map((l) => l.name);
    for (const m of TREASURE_MAPS) expect(names.some((n) => m.hint.includes(n)), `${m.id}: ${m.hint}`).toBe(true);
  });

  it('can each be found somewhere, and no map is buried under the mound it leads to', () => {
    const fromTable = (id: string) => Object.values(LOOT_TABLES).some((t) => t.drops.some((d) => d.baseId === id));
    const fromDig = (id: string) => DIG_SITES.filter((s) => s.loot.item === id);
    for (const m of TREASURE_MAPS) {
      expect(fromTable(m.id) || fromDig(m.id).length > 0, m.id).toBe(true);
      for (const s of fromDig(m.id)) expect(s.id, m.id).not.toBe(m.site);
    }
    // a chain of maps never bites its own tail: follow map -> site -> (map buried there) until it ends
    for (const m of TREASURE_MAPS) {
      const walked = new Set<string>([m.id]);
      let at = m;
      for (let i = 0; i < 20; i++) {
        const next = TREASURE_MAPS.find((x) => x.id === SITE[at.site].loot.item);
        if (!next) break;
        expect(walked.has(next.id), `${m.id} loops`).toBe(false);
        walked.add(next.id);
        at = next;
      }
    }
    // maps drop rarely from monsters and a little more often from chests
    for (const [id, t] of Object.entries(LOOT_TABLES)) for (const d of t.drops) {
      if (!d.baseId?.startsWith('map_')) continue;
      expect(d.chance, id).toBeLessThanOrEqual(id.startsWith('chest') ? 0.3 : 0.05);
    }
  });
});

describe('shrines (data)', () => {
  const gain = (k: string, v: number) => (k === 'priceMult' ? v < 1 : v > 0);
  it('offer two or three boons that are real trades: one gain, one cost, both said in the text', () => {
    for (const s of SHRINES) {
      expect(s.name, s.id).toMatch(/[가-힣]/);
      expect(s.text, s.id).toMatch(/[가-힣]/);
      expect(s.boons.length, s.id).toBeGreaterThanOrEqual(2);
      expect(s.boons.length, s.id).toBeLessThanOrEqual(3);
      for (const b of s.boons) {
        const entries = Object.entries(b.mods) as [keyof RelicMods, number][];
        expect(entries.length, b.id).toBe(2);
        expect(entries.filter(([k, v]) => gain(k, v)).length, b.id).toBe(1);
        expect(b.name, b.id).toMatch(/[가-힣]/);
        expect(b.desc, b.id).toContain('대신');
        for (const [k, v] of entries) {
          if (k === 'nightSight') continue; // said in words, not as a number
          const shown = k === 'priceMult' ? String(Math.round(Math.abs(1 - v) * 100)) : String(Math.abs(v));
          expect(b.desc, `${b.id}: ${shown}`).toContain(shown);
        }
      }
      // the boons of one shrine pull different ways
      expect(new Set(s.boons.map((b) => Object.entries(b.mods).find(([k, v]) => gain(k, v as number))![0])).size, s.id).toBe(s.boons.length);
    }
  });
  it('stand in four different parts of the realm', () => {
    expect(new Set(SHRINES.map((s) => s.poi)).size).toBe(SHRINES.length);
    for (let i = 0; i < SHRINES.length; i++) for (let j = i + 1; j < SHRINES.length; j++) expect(dist(SHRINES[i], SHRINES[j])).toBeGreaterThan(200);
  });
});
