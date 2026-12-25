import { describe, it, expect } from 'vitest';
import {
  SHOVEL_ITEM, SECRET_KEY, DIG_REACH, DEPTH_TIME, RELIC_CONSOLATION_GOLD, POI_DISCOVER_RADIUS, RELIC_STAT_KEYS,
  siteById, mapById, stoneById, shrineById, poiById, boonById, mapForSite, isTreasureMap, mapSpent,
  siteMarked, siteVisible, knownSites, diggableSite, senseTargets, revealAround, effectiveSenseRadius, resolvePulse, passiveReveal,
  digDuration, resolveDig, emptyRelicStats, relicStats, readMap, readStone, shrineUsed, canTakeBoon, takeBoon,
  discoverPois, poiContents, poiProgress, poiArea, surveyBudget, type SecretCtx,
} from '../src/logic/secrets';
import { SURVEY_XP, digXp, surveyMods, gainSurveyXp, takeSurveyPerk, type SurveyMods } from '../src/logic/survey';
import { createProgress, skillXpToNext, SKILL_START } from '../src/logic/progression';
import { createRng } from '../src/logic/rng';
import { RARITIES } from '../src/logic/items';
import { ITEM_BASES } from '../src/data/items';
import { RELICS, RELIC_MAP, type RelicMods } from '../src/data/relics';
import { POIS, POI_AREAS, POI_AREA_NAMES } from '../src/data/pois';
import { DUNGEONS } from '../src/data/dungeons';
import { DIG_SITES, LORE_STONES, SHRINES, TREASURE_MAPS, type DigSite } from '../src/data/secrets';

const ctx = (o: { dug?: string[]; secrets?: string[]; dungeonsCleared?: string[] } = {}): SecretCtx =>
  ({ dug: o.dug ?? [], secrets: o.secrets ?? [], ...(o.dungeonsCleared ? { dungeonsCleared: o.dungeonsCleared } : {}) });
const site = (id: string): DigSite => { const s = siteById(id); if (!s) throw new Error('no site ' + id); return s; };
const BASE: Required<SurveyMods> = surveyMods(createProgress());
/** everything but the uid, which is a running number */
const shape = (items: { baseId: string; name: string; rarity: string; level: number; stack?: number }[]) =>
  items.map((i) => [i.baseId, i.name, i.rarity, i.level, i.stack ?? 1]);

describe('lookups', () => {
  it('finds every piece of content by id and nothing else', () => {
    for (const s of DIG_SITES) expect(siteById(s.id)).toBe(s);
    for (const m of TREASURE_MAPS) expect(mapById(m.id)).toBe(m);
    for (const s of LORE_STONES) expect(stoneById(s.id)).toBe(s);
    for (const s of SHRINES) expect(shrineById(s.id)).toBe(s);
    for (const p of POIS) expect(poiById(p.id)).toBe(p);
    for (const s of SHRINES) for (const b of s.boons) expect(boonById(b.id)).toEqual({ shrine: s, boon: b });
    for (const f of [siteById, mapById, stoneById, shrineById, poiById, boonById]) expect(f('nope')).toBeUndefined();
    expect(SHOVEL_ITEM).toBe('shovel');
    expect(ITEM_BASES[SHOVEL_ITEM]).toBeDefined();
  });

  it('a treasure map is an item with the id of its map, and leads to one site', () => {
    for (const m of TREASURE_MAPS) {
      expect(isTreasureMap(m.id)).toBe(true);
      expect(mapForSite(m.site)).toBe(m);
      expect(mapSpent(m.id, ctx())).toBe(false);
      expect(mapSpent(m.id, ctx({ dug: [m.site] }))).toBe(true);
    }
    expect(isTreasureMap('shovel')).toBe(false);
    expect(isTreasureMap('potion_hp')).toBe(false);
    expect(mapForSite('dig_jorun_grave')).toBeUndefined();
    expect(mapSpent('nope', ctx({ dug: ['dig_grave_bell'] }))).toBe(false);
  });

  it('the keys in the secrets list keep their agreed prefixes', () => {
    expect(SECRET_KEY.stone('a')).toBe('stone:a');
    expect(SECRET_KEY.shrine('a')).toBe('shrine:a');
    expect(SECRET_KEY.site('a')).toBe('site:a');
    expect(SECRET_KEY.poi('a')).toBe('poi:a');
    expect(SECRET_KEY.map('a')).toBe('map:a');
  });
});

describe('what shows and what does not', () => {
  const open = site('dig_jorun_grave'), hidden = site('dig_farm_cellar'), mapped = site('dig_grave_bell');

  it('an open mound always shows; a hidden one only once it is marked', () => {
    expect(open.hidden).toBe(false);
    expect(hidden.hidden).toBe(true);
    expect(siteVisible(open, ctx())).toBe(true);
    expect(siteVisible(hidden, ctx())).toBe(false);
    expect(siteVisible(hidden, ctx({ secrets: ['site:dig_farm_cellar'] }))).toBe(true);
    expect(siteVisible(hidden, ctx({ secrets: ['site:dig_fork_statue', 'stone:st_farm_post'] }))).toBe(false);
    expect(siteVisible(hidden, ctx({ dug: ['dig_farm_cellar'] })), 'a dug site is an open pit').toBe(true);
  });

  it('reading its treasure map marks a hidden mound', () => {
    expect(siteMarked(mapped, ctx())).toBe(false);
    expect(siteVisible(mapped, ctx())).toBe(false);
    expect(siteMarked(mapped, ctx({ secrets: ['map:map_jorun'] }))).toBe(true);
    expect(siteVisible(mapped, ctx({ secrets: ['map:map_jorun'] }))).toBe(true);
    expect(siteVisible(mapped, ctx({ secrets: ['map:map_bandit'] })), 'another map does not').toBe(false);
    expect(siteMarked(open, ctx()), 'an open mound is seen, not marked').toBe(false);
  });

  it('the map shows marked mounds until they are dug', () => {
    expect(knownSites(ctx())).toEqual([]);
    const c = ctx({ secrets: ['site:dig_jorun_grave', 'map:map_jorun', 'site:dig_farm_cellar'] });
    expect(knownSites(c).map((s) => s.id).sort()).toEqual(['dig_farm_cellar', 'dig_grave_bell', 'dig_jorun_grave']);
    expect(knownSites({ ...c, dug: ['dig_grave_bell'] }).map((s) => s.id).sort()).toEqual(['dig_farm_cellar', 'dig_jorun_grave']);
  });

  it('the spade reaches only a mound that shows, is not dug and is close', () => {
    expect(DIG_REACH).toBeGreaterThan(1.5);
    expect(DIG_REACH).toBeLessThan(4);
    expect(diggableSite(open.x, open.z, ctx())).toBe(open);
    expect(diggableSite(open.x + DIG_REACH - 0.1, open.z, ctx())).toBe(open);
    expect(diggableSite(open.x + DIG_REACH + 0.1, open.z, ctx())).toBeNull();
    expect(diggableSite(open.x + 5, open.z, ctx(), 6)).toBe(open);
    expect(diggableSite(open.x, open.z, ctx({ dug: [open.id] }))).toBeNull();
    expect(diggableSite(hidden.x, hidden.z, ctx())).toBeNull();
    expect(diggableSite(hidden.x, hidden.z, ctx({ secrets: ['site:' + hidden.id] }))).toBe(hidden);
    for (const s of DIG_SITES) expect(diggableSite(s.x, s.z, ctx({ secrets: ['site:' + s.id] })), s.id).toBe(s);
  });
});

describe('the survey pulse', () => {
  it('answers with what lies inside the ring, nearest first', () => {
    const hill = poiById('plague_hill')!;
    const found = senseTargets(hill.x, hill.z, 20, ctx());
    expect(found.map((t) => t.id)).toEqual(['st_plague_hill', 'dig_jorun_grave']);
    expect(found.map((t) => t.kind)).toEqual(['stone', 'dig']);
    for (const t of found) { expect(t.dist).toBeLessThanOrEqual(20); expect(t.dist).toBeCloseTo(Math.hypot(t.x - hill.x, t.z - hill.z), 6); }
    expect(senseTargets(hill.x, hill.z, 6, ctx()).map((t) => t.id)).toEqual(['st_plague_hill']);
    for (const bad of [0, -5, NaN]) expect(senseTargets(hill.x, hill.z, bad, ctx())).toEqual([]);
  });

  it('matches a plain search of all the content, wherever the wanderer stands', () => {
    const rng = createRng(77);
    const c = ctx({ dug: ['dig_wayside', 'dig_gallows'], secrets: ['stone:st_gallows', 'shrine:sh_wayside', 'site:dig_fork_statue'], dungeonsCleared: ['crypt_ashford'] });
    for (let i = 0; i < 200; i++) {
      const x = rng.range(-650, 650), z = rng.range(-650, 650), r = rng.range(5, 120);
      const got = senseTargets(x, z, r, c);
      const inR = (p: { x: number; z: number }) => Math.hypot(p.x - x, p.z - z) <= r;
      const want = [
        ...DIG_SITES.filter((s) => inR(s) && !c.dug.includes(s.id)).map((s) => 'dig:' + s.id),
        ...LORE_STONES.filter((s) => inR(s) && !c.secrets.includes('stone:' + s.id)).map((s) => 'stone:' + s.id),
        ...SHRINES.filter((s) => inR(s) && !c.secrets.includes('shrine:' + s.id)).map((s) => 'shrine:' + s.id),
        ...POIS.filter((p) => p.dungeon && inR(p) && !c.dungeonsCleared!.includes(p.dungeon)).map((p) => 'door:' + p.id),
      ];
      expect(got.map((t) => `${t.kind}:${t.id}`).sort()).toEqual(want.sort());
      for (let k = 1; k < got.length; k++) expect(got[k].dist).toBeGreaterThanOrEqual(got[k - 1].dist);
    }
  });

  it('leaves out what has been dug, read or used, and doors followed to the end', () => {
    const hill = poiById('plague_hill')!;
    expect(senseTargets(hill.x, hill.z, 20, ctx({ dug: ['dig_jorun_grave'] })).map((t) => t.id)).toEqual(['st_plague_hill']);
    expect(senseTargets(hill.x, hill.z, 20, ctx({ secrets: ['stone:st_plague_hill'] })).map((t) => t.id)).toEqual(['dig_jorun_grave']);
    const way = poiById('wayside_shrine')!;
    expect(senseTargets(way.x, way.z, 3, ctx()).map((t) => `${t.kind}:${t.id}`)).toEqual(['shrine:sh_wayside']);
    expect(senseTargets(way.x, way.z, 3, ctx({ secrets: ['shrine:sh_wayside'] }))).toEqual([]);
    const crypt = poiById('ashford_crypt')!;
    const door = senseTargets(crypt.x, crypt.z, 2, ctx());
    expect(door).toHaveLength(1);
    expect(door[0]).toMatchObject({ kind: 'door', id: 'ashford_crypt', dungeon: 'crypt_ashford', x: crypt.x, z: crypt.z });
    expect(senseTargets(crypt.x, crypt.z, 2, ctx({ dungeonsCleared: ['crypt_ashford'] }))).toEqual([]);
    expect(senseTargets(crypt.x, crypt.z, 2, ctx({ dungeonsCleared: ['frost_tomb'] }))).toHaveLength(1);
  });

  it('tells a hidden mound from an open one, a fresh one from a marked one, and marks the ones that bite', () => {
    const open = site('dig_jorun_grave'), hidden = site('dig_farm_cellar'), trap = site('dig_gallows');
    const one = (s: DigSite, c: SecretCtx) => senseTargets(s.x, s.z, 1, c).find((t) => t.id === s.id)!;
    expect(one(open, ctx())).toMatchObject({ kind: 'dig', fresh: true });
    expect(one(open, ctx()).hidden).toBeUndefined();
    expect(one(open, ctx({ secrets: ['site:' + open.id] })).fresh).toBeUndefined();
    expect(one(hidden, ctx())).toMatchObject({ fresh: true, hidden: true });
    const marked = one(hidden, ctx({ secrets: ['site:' + hidden.id] }));
    expect(marked.fresh).toBeUndefined();
    expect(marked.hidden).toBeUndefined();
    expect(one(trap, ctx()).ambush).toBe(true);
    expect(one(open, ctx()).ambush).toBeUndefined();
    for (const s of DIG_SITES) expect(!!one(s, ctx()).ambush, s.id).toBe(!!s.ambush);
  });

  it('a mound pays once: a hidden one as a secret, an open one as a small find', () => {
    const hidden = site('dig_grave_bell'), open = site('dig_jorun_grave');
    const a = revealAround(hidden.x, hidden.z, 10, ctx());
    expect(a.add).toEqual(['site:dig_grave_bell']);
    expect(a.xp).toBe(SURVEY_XP.secret + SURVEY_XP.senseFind);
    expect(a.targets.map((t) => t.id)).toEqual(['dig_grave_bell']);
    const again = revealAround(hidden.x, hidden.z, 10, ctx({ secrets: a.add }));
    expect(again.add).toEqual([]);
    expect(again.xp).toBe(0);
    expect(again.targets.map((t) => t.id), 'still shown until it is dug').toEqual(['dig_grave_bell']);
    const b = revealAround(open.x, open.z, 2, ctx());
    expect(b.add).toEqual(['site:dig_jorun_grave']);
    expect(b.xp).toBe(SURVEY_XP.senseFind);
    // a place with a stone, a shrine and a hidden mound: only the mound pays here
    const chapel = poiById('forest_chapel')!;
    const c = revealAround(chapel.x, chapel.z, 12, ctx());
    expect(c.targets.map((t) => t.kind).sort()).toEqual(['dig', 'shrine', 'stone']);
    expect(c.add).toEqual(['site:dig_forest_chapel']);
    expect(c.xp).toBe(SURVEY_XP.secret + SURVEY_XP.senseFind);
    // a mound whose map has been read is marked already
    expect(revealAround(hidden.x, hidden.z, 10, ctx({ secrets: ['map:map_jorun'] })).add).toEqual([]);
  });

  it('reaches as far as the skill, its perk, relics and boons say', () => {
    expect(effectiveSenseRadius(BASE)).toBeCloseTo(BASE.senseRadius, 9);
    expect(effectiveSenseRadius(BASE, 20)).toBeCloseTo(BASE.senseRadius * 1.2, 9);
    expect(effectiveSenseRadius(BASE, -15)).toBeCloseTo(BASE.senseRadius * 0.85, 9);
    expect(effectiveSenseRadius(BASE, NaN)).toBeCloseTo(BASE.senseRadius, 9);
    expect(effectiveSenseRadius(BASE, -500)).toBe(6);
    const hidden = site('dig_grave_bell');
    const far = BASE.senseRadius * 1.1;
    expect(resolvePulse(hidden.x + far, hidden.z, ctx(), BASE).add, 'out of reach bare').toEqual([]);
    const withBell = resolvePulse(hidden.x + far, hidden.z, ctx(), BASE, relicStats(['grave_bell']).senseRadius);
    expect(withBell.radius).toBeCloseTo(BASE.senseRadius * 1.2, 9);
    expect(withBell.add).toEqual(['site:dig_grave_bell']);
    expect(withBell.xp).toBe(SURVEY_XP.secret + SURVEY_XP.senseFind);
  });

  it('shows what waits under a mound only to those who know 무덤지기의 예법', () => {
    const trap = site('dig_gallows');
    const plain = resolvePulse(trap.x, trap.z, ctx(), BASE);
    expect(plain.targets.find((t) => t.id === trap.id)).toBeDefined();
    expect(plain.targets.some((t) => t.ambush)).toBe(false);
    const wise = resolvePulse(trap.x, trap.z, ctx(), { ...BASE, ambushSense: true });
    expect(wise.targets.find((t) => t.id === trap.id)!.ambush).toBe(true);
    expect(wise.targets.filter((t) => t.ambush).map((t) => t.id)).toEqual([trap.id]);
  });

  it('보물 감각 finds things without a pulse, and only with the perk', () => {
    const hidden = site('dig_grave_bell');
    expect(BASE.passiveSense).toBe(0);
    expect(passiveReveal(hidden.x, hidden.z, ctx(), BASE)).toEqual({ targets: [], add: [], xp: 0 });
    const p = createProgress();
    gainSurveyXp(p, 100000);
    p.perkPoints = 5;
    for (const id of ['sv_keen', 'sv_digger', 'sv_sense']) expect(takeSurveyPerk(p, id), id).toBe(true);
    const mods = surveyMods(p);
    expect(mods.passiveSense).toBeGreaterThan(0);
    const near = passiveReveal(hidden.x + mods.passiveSense - 1, hidden.z, ctx(), mods);
    expect(near.add).toEqual(['site:dig_grave_bell']);
    expect(near.xp).toBe(SURVEY_XP.secret + SURVEY_XP.senseFind);
    expect(near.targets.some((t) => t.ambush)).toBe(false);
    expect(passiveReveal(hidden.x + mods.passiveSense + 1, hidden.z, ctx(), mods).add).toEqual([]);
  });
});

describe('digging', () => {
  it('takes longer the deeper the thing lies, and half as long for a practised digger', () => {
    expect(DEPTH_TIME).toEqual([1, 1.5, 2]);
    const d1 = DIG_SITES.find((s) => s.depth === 1)!, d2 = DIG_SITES.find((s) => s.depth === 2)!, d3 = DIG_SITES.find((s) => s.depth === 3)!;
    expect(digDuration(d1, BASE)).toBeCloseTo(BASE.digTime, 9);
    expect(digDuration(d2, BASE)).toBeCloseTo(BASE.digTime * 1.5, 9);
    expect(digDuration(d3, BASE)).toBeCloseTo(BASE.digTime * 2, 9);
    expect(digDuration(d3, { digTime: 2 })).toBe(4);
    const p = createProgress();
    gainSurveyXp(p, 100000);
    p.perkPoints = 5;
    takeSurveyPerk(p, 'sv_keen'); takeSurveyPerk(p, 'sv_digger');
    for (const s of DIG_SITES) {
      const slow = digDuration(s, BASE), fast = digDuration(s, surveyMods(p));
      expect(fast).toBeLessThan(slow * 0.55);
      expect(fast, s.id).toBeGreaterThanOrEqual(0.5);
      expect(slow, `${s.id}: nobody stands still for that long`).toBeLessThanOrEqual(8);
    }
  });

  it('gives what the site holds: gold in range, the named item, the relic', () => {
    for (const s of DIG_SITES) for (const seed of [1, 2, 3, 99]) {
      const r = resolveDig(s, createRng(seed), BASE);
      const l = s.loot;
      expect(r.xp, s.id).toBe(digXp(s.depth));
      expect(r.ambush).toBe(s.ambush);
      expect(r.flag).toBe(s.flag);
      expect(r.note).toBe(s.note);
      expect(r.relic, s.id).toBe(l.relic);
      expect(Number.isInteger(r.gold) && r.gold >= 0, s.id).toBe(true);
      if (l.gold && !l.table) { expect(r.gold).toBeGreaterThanOrEqual(l.gold[0]); expect(r.gold).toBeLessThanOrEqual(l.gold[1]); }
      if (l.gold && l.table) expect(r.gold).toBeGreaterThanOrEqual(l.gold[0]);
      if (!l.gold && !l.table) expect(r.gold).toBe(0);
      if (l.item) {
        const it = r.items.find((i) => i.baseId === l.item);
        expect(it, `${s.id} ${l.item}`).toBeDefined();
        expect(it!.stack ?? 1).toBe(l.count ?? 1);
      }
      if (l.equip) {
        const eq = r.items.filter((i) => i.kind === 'equip');
        expect(eq.length, s.id).toBeGreaterThanOrEqual(1);
        const last = eq[eq.length - 1];
        if (l.equip.slot) expect(last.slot).toBe(l.equip.slot);
        if (l.equip.kind) expect(last.weapon).toBe(l.equip.kind);
        if (l.equip.minRarity) expect(RARITIES.indexOf(last.rarity)).toBeGreaterThanOrEqual(RARITIES.indexOf(l.equip.minRarity));
        expect(last.level).toBe(l.level ?? 1);
      }
      expect(r.items.every((i) => i.baseId !== 'gold'), 'gold goes to the purse, not the pack').toBe(true);
      expect(r.gold > 0 || r.items.length > 0 || !!r.relic, `${s.id} turned up nothing`).toBe(true);
    }
  });

  it('is the same dig for the same roll of the dice', () => {
    for (const s of DIG_SITES) {
      const a = resolveDig(s, createRng(1234), BASE), b = resolveDig(s, createRng(1234), BASE);
      expect(b.gold).toBe(a.gold);
      expect(shape(b.items)).toEqual(shape(a.items));
    }
    const rich = site('dig_bandit_stash');
    const golds = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((seed) => resolveDig(rich, createRng(seed), BASE).gold));
    expect(golds.size, 'different rolls, different purses').toBeGreaterThan(3);
  });

  it('a practised digger finds half as much gold again, and nothing else changes', () => {
    for (const s of DIG_SITES) {
      const plain = resolveDig(s, createRng(5), { digGoldMult: 1 }), rich = resolveDig(s, createRng(5), { digGoldMult: 1.5 });
      expect(rich.gold).toBe(Math.round(plain.gold * 1.5));
      expect(shape(rich.items)).toEqual(shape(plain.items));
      expect(rich.relic).toBe(plain.relic);
    }
    const s = site('dig_wish_well');
    for (const bad of [0, -2, NaN]) expect(resolveDig(s, createRng(5), { digGoldMult: bad }).gold).toBe(resolveDig(s, createRng(5), { digGoldMult: 1 }).gold);
  });

  it('never hands over a relic the wanderer already holds', () => {
    for (const s of DIG_SITES.filter((x) => x.loot.relic)) {
      const fresh = resolveDig(s, createRng(8), BASE, []);
      const again = resolveDig(s, createRng(8), BASE, [s.loot.relic!]);
      expect(fresh.relic).toBe(s.loot.relic);
      expect(again.relic, s.id).toBeUndefined();
      expect(again.gold).toBe(fresh.gold + RELIC_CONSOLATION_GOLD);
      expect(resolveDig(s, createRng(8), BASE, ['some_other_relic']).relic).toBe(s.loot.relic);
    }
  });

  it('lifts gear to the level of a wanderer who comes late, never below the site', () => {
    const s = site('dig_crow_field');
    expect(s.loot.level).toBe(6);
    const sword = (lv: number) => resolveDig(s, createRng(3), BASE, [], lv).items[0];
    expect(sword(0).level).toBe(6);
    expect(sword(2).level).toBe(6);
    expect(sword(12).level).toBe(12);
    expect(sword(12).damage!).toBeGreaterThan(sword(2).damage!);
    expect(sword(12).weapon).toBe('sword');
    // a fixed item keeps its own level
    const pots = resolveDig(site('dig_wayside'), createRng(3), BASE, [], 20).items;
    expect(pots[0].baseId).toBe('potion_hp');
    expect(pots[0].stack).toBe(2);
  });

  it('takes the relics held and the level either as two arguments or as one object', () => {
    const s = site('dig_fork_statue');
    const a = resolveDig(s, createRng(21), BASE, ['oath_seal'], 9);
    const b = resolveDig(s, createRng(21), BASE, { owned: ['oath_seal'], charLevel: 9 });
    expect(b.gold).toBe(a.gold);
    expect(b.relic).toBe(a.relic);
    expect(a.relic).toBeUndefined();
    const t = site('dig_crow_field');
    expect(resolveDig(t, createRng(4), BASE, { charLevel: 11 }).items[0].level).toBe(11);
    expect(resolveDig(t, createRng(4), BASE, {}).items[0].level).toBe(6);
    expect(resolveDig(s, createRng(21), BASE, {}).relic).toBe('oath_seal');
  });

  it('the first dig of the game: 요른의 묫자리 gives a tin box with his note', () => {
    const s = site('dig_jorun_grave');
    const r = resolveDig(s, createRng(1), BASE);
    expect(shape(r.items)).toEqual([['map_jorun', '요른의 쪽지', 'common', 1, 1]]);
    expect(r.gold).toBeGreaterThanOrEqual(12);
    expect(r.flag).toBe('jorun_buried');
    expect(r.ambush).toBeUndefined();
    expect(r.xp).toBe(SURVEY_XP.dig);
  });
});

describe('relics and boons', () => {
  it('with nothing found, nothing changes', () => {
    const z = emptyRelicStats();
    expect(relicStats([], [])).toEqual(z);
    expect(relicStats([])).toEqual(z);
    expect(z.priceMult).toBe(1);
    for (const k of RELIC_STAT_KEYS) if (k !== 'priceMult') expect(z[k], k).toBe(0);
    expect(RELIC_STAT_KEYS).toHaveLength(15);
    expect(relicStats(['no_such_relic'], ['no_such_boon'])).toEqual(z);
  });

  it('adds every relic up, and multiplies prices', () => {
    for (const r of RELICS) {
      const st = relicStats([r.id]);
      for (const k of RELIC_STAT_KEYS) {
        const want = r.mods[k] ?? (k === 'priceMult' ? 1 : 0);
        expect(st[k], `${r.id}.${k}`).toBeCloseTo(want, 6);
      }
    }
    const all = relicStats(RELICS.map((r) => r.id));
    const sum = (k: keyof RelicMods) => RELICS.reduce((a, r) => a + (r.mods[k] ?? 0), 0);
    for (const k of RELIC_STAT_KEYS) {
      if (k === 'priceMult') expect(all.priceMult).toBeCloseTo(RELICS.reduce((a, r) => a * (r.mods.priceMult ?? 1), 1), 4);
      else if (k === 'nightSight') expect(all.nightSight).toBeCloseTo(Math.min(1, sum(k)), 4);
      else expect(all[k], k).toBeCloseTo(sum(k), 4);
    }
    for (const k of RELIC_STAT_KEYS) expect(all[k], `some relic touches ${k}`).not.toBe(emptyRelicStats()[k]);
  });

  it('counts a relic or a boon once, however often it is listed', () => {
    expect(relicStats(['archive_key', 'archive_key', 'archive_key'])).toEqual(relicStats(['archive_key']));
    expect(relicStats([], ['boon_fen_well', 'boon_fen_well'])).toEqual(relicStats([], ['boon_fen_well']));
    expect(relicStats(['oath_seal', 'oath_seal']).priceMult).toBeCloseTo(0.94, 6);
  });

  it('a boon gives and takes, and stacks with relics', () => {
    const legs = relicStats([], ['boon_road_legs']);
    expect(legs.moveSpeed).toBe(6);
    expect(legs.armor).toBe(-8);
    const both = relicStats(['hound_skull', 'toy_knight'], ['boon_road_legs']);
    expect(both.moveSpeed).toBe(10);
    expect(both.armor).toBe(-2);
    const trade = relicStats(['oath_seal'], ['boon_road_tongue']);
    expect(trade.priceMult).toBeCloseTo(0.94 * 0.9, 4);
    expect(trade.stealth).toBe(-8);
    const owl = relicStats(['vigil_candle', 'grave_bell'], ['boon_hunt_owl']);
    expect(owl.nightSight).toBeCloseTo(0.7, 6);
    expect(owl.senseRadius).toBe(5);
    const mage = relicStats(['empty_urn'], ['boon_fen_wick']);
    expect(mage.manaRegen).toBeCloseTo(-0.5, 6);
    expect(mage.spellPower).toBe(15);
  });

  it('keeps its three bounded numbers in bounds for anything a wanderer can hold', () => {
    const relicIds = RELICS.map((r) => r.id);
    const rng = createRng(5);
    for (let i = 0; i < 300; i++) {
      const rs = relicIds.filter(() => rng.chance(0.5));
      const bs = SHRINES.map((s) => (rng.chance(0.8) ? rng.pick(s.boons).id : '')).filter(Boolean);
      const st = relicStats(rs, bs);
      expect(st.nightSight).toBeGreaterThanOrEqual(0);
      expect(st.nightSight).toBeLessThanOrEqual(1);
      expect(st.rollIFrames).toBeGreaterThanOrEqual(0);
      expect(st.priceMult).toBeGreaterThanOrEqual(0.5);
      expect(st.priceMult).toBeLessThanOrEqual(1);
      for (const k of RELIC_STAT_KEYS) expect(Number.isFinite(st[k]), k).toBe(true);
    }
  });
});

describe('treasure maps', () => {
  it('the first reading marks the place and is worth a secret', () => {
    const r = readMap('map_jorun', ctx())!;
    expect(r.map.id).toBe('map_jorun');
    expect(r.site.id).toBe('dig_grave_bell');
    expect(r.first).toBe(true);
    expect(r.spent).toBe(false);
    expect(r.add).toEqual(['map:map_jorun', 'site:dig_grave_bell']);
    expect(r.xp).toBe(SURVEY_XP.secret);
    const c = ctx({ secrets: r.add });
    expect(siteVisible(r.site, c)).toBe(true);
    const again = readMap('map_jorun', c)!;
    expect(again.first).toBe(false);
    expect(again.add).toEqual([]);
    expect(again.xp).toBe(0);
  });

  it('pays nothing for a place already found or already dug', () => {
    const pulsed = readMap('map_jorun', ctx({ secrets: ['site:dig_grave_bell'] }))!;
    expect(pulsed.first).toBe(true);
    expect(pulsed.add).toEqual(['map:map_jorun']);
    expect(pulsed.xp).toBe(0);
    const late = readMap('map_jorun', ctx({ dug: ['dig_grave_bell'] }))!;
    expect(late.spent).toBe(true);
    expect(late.add).toEqual(['map:map_jorun']);
    expect(late.xp).toBe(0);
    expect(readMap('shovel', ctx())).toBeNull();
    expect(readMap('nope', ctx())).toBeNull();
    for (const m of TREASURE_MAPS) {
      const r = readMap(m.id, ctx())!;
      expect(r.site.id).toBe(m.site);
      expect(r.add).toEqual(['map:' + m.id, 'site:' + m.site]);
    }
  });
});

describe('old stones', () => {
  it('reading one counts once', () => {
    const r = readStone('st_plague_hill', ctx())!;
    expect(r.first).toBe(true);
    expect(r.add).toEqual(['stone:st_plague_hill']);
    expect(r.xp).toBe(SURVEY_XP.lore);
    expect(r.reveals).toBeUndefined();
    const again = readStone('st_plague_hill', ctx({ secrets: r.add }))!;
    expect(again.first).toBe(false);
    expect(again.add).toEqual([]);
    expect(again.xp).toBe(0);
    expect(again.stone.text).toBe(r.stone.text);
    expect(readStone('nope', ctx())).toBeNull();
  });

  it('a stone that gives a hiding place away marks it, unless it is known or dug', () => {
    const r = readStone('st_farm_post', ctx())!;
    expect(r.add).toEqual(['stone:st_farm_post', 'site:dig_farm_cellar']);
    expect(r.xp).toBe(SURVEY_XP.lore + SURVEY_XP.secret);
    expect(r.reveals?.id).toBe('dig_farm_cellar');
    const known = readStone('st_farm_post', ctx({ secrets: ['site:dig_farm_cellar'] }))!;
    expect(known.add).toEqual(['stone:st_farm_post']);
    expect(known.xp).toBe(SURVEY_XP.lore);
    expect(known.reveals).toBeUndefined();
    const dug = readStone('st_farm_post', ctx({ dug: ['dig_farm_cellar'] }))!;
    expect(dug.add).toEqual(['stone:st_farm_post']);
    expect(dug.reveals).toBeUndefined();
    // a stone can point across the whole map
    const far = readStone('st_keeper_wall', ctx())!;
    expect(far.reveals?.id).toBe('dig_shepherd_stones');
    expect(far.stone.poi).toBe('keeper_hut');
    for (const s of LORE_STONES) {
      const x = readStone(s.id, ctx())!;
      expect(x.add[0]).toBe('stone:' + s.id);
      expect(x.reveals?.id).toBe(s.revealsSite);
      expect(x.add).toHaveLength(s.revealsSite ? 2 : 1);
    }
  });
});

describe('shrines', () => {
  it('give one boon each, once', () => {
    for (const s of SHRINES) {
      expect(shrineUsed(s.id, ctx())).toBe(false);
      for (const b of s.boons) {
        expect(canTakeBoon(s.id, b.id, ctx())).toBe(true);
        const r = takeBoon(s.id, b.id, ctx())!;
        expect(r.boon).toBe(b);
        expect(r.shrine).toBe(s);
        expect(r.add).toEqual(['shrine:' + s.id]);
        expect(r.xp).toBe(SURVEY_XP.secret);
        const used = ctx({ secrets: r.add });
        expect(shrineUsed(s.id, used)).toBe(true);
        for (const other of s.boons) { expect(canTakeBoon(s.id, other.id, used)).toBe(false); expect(takeBoon(s.id, other.id, used)).toBeNull(); }
      }
    }
  });

  it('do not hand out the boon of another shrine', () => {
    const [a, b] = SHRINES;
    expect(canTakeBoon(a.id, b.boons[0].id, ctx())).toBe(false);
    expect(takeBoon(a.id, b.boons[0].id, ctx())).toBeNull();
    expect(takeBoon('nope', a.boons[0].id, ctx())).toBeNull();
    expect(takeBoon(a.id, 'nope', ctx())).toBeNull();
    // using one shrine leaves the others open
    expect(canTakeBoon(b.id, b.boons[0].id, ctx({ secrets: ['shrine:' + a.id] }))).toBe(true);
  });
});

describe('points of interest', () => {
  it('are found by walking in, once, and bring their open mounds onto the map', () => {
    expect(POI_DISCOVER_RADIUS).toBe(30);
    const hill = poiById('plague_hill')!;
    const r = discoverPois(hill.x + 10, hill.z - 10, ctx());
    expect(r.pois.map((p) => p.id)).toEqual(['plague_hill']);
    expect(r.add).toEqual(['poi:plague_hill', 'site:dig_jorun_grave']);
    expect(r.xp).toBe(SURVEY_XP.discover);
    expect(discoverPois(hill.x, hill.z, ctx({ secrets: ['poi:plague_hill'] }))).toEqual({ pois: [], add: [], xp: 0 });
    expect(discoverPois(hill.x + 29, hill.z, ctx()).pois).toHaveLength(1);
    expect(discoverPois(hill.x + 31, hill.z, ctx()).pois).toHaveLength(0);
    expect(discoverPois(hill.x - 45, hill.z, ctx(), 50).pois.map((p) => p.id)).toEqual(['plague_hill']);
    // hidden mounds stay hidden, dug ones are not marked again
    const farm = poiById('burnt_farm')!;
    expect(discoverPois(farm.x, farm.z, ctx()).add).toEqual(['poi:burnt_farm']);
    expect(discoverPois(hill.x, hill.z, ctx({ dug: ['dig_jorun_grave'] })).add).toEqual(['poi:plague_hill']);
    expect(discoverPois(hill.x, hill.z, ctx({ secrets: ['site:dig_jorun_grave'] })).add).toEqual(['poi:plague_hill']);
  });

  it('every one of them can be found from its own middle, alone', () => {
    for (const p of POIS) {
      const r = discoverPois(p.x, p.z, ctx());
      expect(r.pois.map((q) => q.id), p.id).toEqual([p.id]);
      expect(r.xp).toBe(SURVEY_XP.discover);
      expect(r.add[0]).toBe('poi:' + p.id);
    }
  });

  it('know what they hold and how much of it is done', () => {
    const hill = poiContents('plague_hill');
    expect(hill.sites.map((s) => s.id)).toEqual(['dig_jorun_grave']);
    expect(hill.stones.map((s) => s.id)).toEqual(['st_plague_hill']);
    expect(hill.shrine).toBeUndefined();
    expect(hill.dungeon).toBeUndefined();
    expect(poiContents('wayside_shrine').shrine?.id).toBe('sh_wayside');
    expect(poiContents('ashford_crypt').dungeon).toBe('crypt_ashford');
    expect(poiContents('nope')).toEqual({ sites: [], stones: [] });
    expect(poiProgress('plague_hill', ctx())).toEqual({ done: 0, total: 2 });
    expect(poiProgress('plague_hill', ctx({ dug: ['dig_jorun_grave'] }))).toEqual({ done: 1, total: 2 });
    expect(poiProgress('plague_hill', ctx({ dug: ['dig_jorun_grave'], secrets: ['stone:st_plague_hill'] }))).toEqual({ done: 2, total: 2 });
    const crypt = poiProgress('ashford_crypt', ctx());
    expect(poiProgress('ashford_crypt', ctx({ dungeonsCleared: ['crypt_ashford'] })).done).toBe(crypt.done + 1);
    const chapel = poiProgress('forest_chapel', ctx({ secrets: ['shrine:sh_hunter'] }));
    expect(chapel).toEqual({ done: 1, total: 3 });
    for (const p of POIS) expect(poiProgress(p.id, ctx()).total, `${p.id} holds nothing`).toBeGreaterThanOrEqual(1);
  });

  it('belong to one of five parts of the realm, each with a name', () => {
    expect(POI_AREAS).toHaveLength(5);
    for (const a of POI_AREAS) expect(POI_AREA_NAMES[a]).toMatch(/[가-힣]/);
    expect(poiArea(0, 320)).toBe('meadow');
    expect(poiArea(-420, 130)).toBe('forest');
    expect(poiArea(440, 170)).toBe('bog');
    expect(poiArea(380, -400)).toBe('snow');
    expect(poiArea(0, -555)).toBe('castle');
    expect(poiArea(-120, -470), 'the fields under the walls count as the castle').toBe('castle');
    const count: Record<string, number> = {};
    for (const p of POIS) { const a = poiArea(p.x, p.z); count[a] = (count[a] ?? 0) + 1; }
    for (const a of POI_AREAS) expect(count[a] ?? 0, a).toBeGreaterThanOrEqual(4);
  });
});

describe('how much there is to find', () => {
  const xpTo = (level: number): number => { let sum = 0; for (let l = SKILL_START; l < level; l++) sum += skillXpToNext(l); return sum; };

  it('adds up the whole world', () => {
    const b = surveyBudget();
    expect(b.dig).toBe(DIG_SITES.reduce((a, s) => a + digXp(s.depth), 0));
    expect(b.discover).toBe(POIS.length * SURVEY_XP.discover);
    expect(b.secret).toBe((DIG_SITES.filter((s) => s.hidden).length + SHRINES.length) * SURVEY_XP.secret);
    expect(b.lore).toBe(LORE_STONES.length * SURVEY_XP.lore);
    expect(b.relic).toBe(RELICS.length * SURVEY_XP.relic);
    expect(b.dungeon).toBe(DUNGEONS.length * SURVEY_XP.dungeon);
    expect(b.total).toBe(b.dig + b.discover + b.secret + b.lore + b.relic + b.dungeon);
  });

  it('the first dig chain reaches the first 탐사 perk', () => {
    // 역병 언덕 found, 요른's grave dug, his note read, the bluff by the lake dug, the bell lifted
    const steps = [SURVEY_XP.discover, digXp(1), readMap('map_jorun', ctx())!.xp, digXp(site('dig_grave_bell').depth), SURVEY_XP.relic];
    const p = createProgress();
    for (const xp of steps) gainSurveyXp(p, xp);
    expect(p.survey!.level).toBeGreaterThanOrEqual(8);
    expect(RELIC_MAP[site('dig_grave_bell').loot.relic!].mods.senseRadius).toBeGreaterThan(0);
  });

  it('a thorough wanderer reaches the last 탐사 perk without finding everything', () => {
    const total = surveyBudget().total;
    expect(total * 0.8).toBeGreaterThanOrEqual(xpTo(25));
    expect(total, 'and the first perk is not the whole game').toBeGreaterThan(xpTo(8) * 10);
  });
});
