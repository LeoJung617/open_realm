import { describe, it, expect } from 'vitest';
import { RELICS, RELIC_MAP, type RelicMods } from '../src/data/relics';
import { DIG_SITES, SHRINES } from '../src/data/secrets';
import { DUNGEONS } from '../src/data/dungeons';
import { relicStats, RELIC_STAT_KEYS, emptyRelicStats } from '../src/logic/secrets';
import { isGlyph } from './glyphs';

const KEYS: (keyof RelicMods)[] = ['maxHp', 'maxMp', 'maxSp', 'armor', 'moveSpeed', 'critChance', 'lifeSteal', 'spellPower', 'goldFind', 'senseRadius', 'stealth', 'manaRegen', 'priceMult', 'nightSight', 'rollIFrames'];
const sentences = (s: string) => s.split(/[.!?]["”’']?(?:\s|$)/).filter((x) => x.trim().length > 0).length;

describe('relics', () => {
  it('has at least twelve, each with its own id, name and drawn glyph', () => {
    expect(RELICS.length).toBeGreaterThanOrEqual(12);
    expect(new Set(RELICS.map((r) => r.id)).size).toBe(RELICS.length);
    expect(new Set(RELICS.map((r) => r.name)).size).toBe(RELICS.length);
    for (const r of RELICS) {
      expect(r.id, r.id).toMatch(/^[a-z][a-z_]*$/);
      expect(r.name, r.id).toMatch(/[가-힣]/);
      expect(isGlyph(r.icon), `${r.id}: ${r.icon}`).toBe(true);
      expect(RELIC_MAP[r.id]).toBe(r);
    }
    // the collection does not look like one glyph repeated
    expect(new Set(RELICS.map((r) => r.icon)).size).toBeGreaterThanOrEqual(10);
  });

  it('tells its story briefly in Korean (a few terse sentences, under 140 characters), and hints where it lies', () => {
    for (const r of RELICS) {
      expect(r.lore, r.id).toMatch(/[가-힣]/);
      const n = sentences(r.lore);
      expect(n, `${r.id}: ${n} sentences`).toBeGreaterThanOrEqual(2);
      expect(n, `${r.id}: ${n} sentences`).toBeLessThanOrEqual(7);
      expect(r.lore.length, r.id).toBeGreaterThan(50);
      expect(r.lore.length, r.id).toBeLessThan(140);
      expect(r.hint ?? '', r.id).toMatch(/[가-힣]/);
    }
    // together they tell of the king, the prince, the queen, the crown and the plague year
    const all = RELICS.map((r) => r.lore).join(' ');
    for (const word of ['왕', '왕자', '왕비', '왕관', '역병']) expect(all, word).toContain(word);
  });

  it('has one clear, modest effect each, and the text says the number', () => {
    for (const r of RELICS) {
      const keys = Object.keys(r.mods) as (keyof RelicMods)[];
      expect(keys.length, r.id).toBe(1);
      const k = keys[0], v = r.mods[k]!;
      expect(KEYS, r.id).toContain(k);
      expect(r.effectText, r.id).toMatch(/[가-힣]/);
      const shown = k === 'priceMult' ? String(Math.round((1 - v) * 100)) : k === 'nightSight' ? String(Math.round(v * 100)) : String(Math.abs(v));
      expect(r.effectText, `${r.id}: ${shown}`).toContain(shown);
      // a relic only helps
      if (k === 'priceMult') { expect(v, r.id).toBeLessThan(1); expect(v, r.id).toBeGreaterThanOrEqual(0.9); }
      else expect(v, r.id).toBeGreaterThan(0);
    }
    const cap: Partial<Record<keyof RelicMods, number>> = { maxHp: 25, maxMp: 25, maxSp: 25, armor: 10, moveSpeed: 5, critChance: 5, lifeSteal: 3, spellPower: 10, goldFind: 20, senseRadius: 25, stealth: 10, manaRegen: 1, nightSight: 0.4, rollIFrames: 0.1 };
    for (const r of RELICS) for (const [k, v] of Object.entries(r.mods)) if (k !== 'priceMult') expect(v, `${r.id}.${k}`).toBeLessThanOrEqual(cap[k as keyof RelicMods]!);
  });

  it('nudges fifteen different things: no two relics do the same', () => {
    const used = RELICS.map((r) => Object.keys(r.mods)[0]);
    expect(new Set(used).size).toBe(RELICS.length);
    expect([...RELIC_STAT_KEYS].sort()).toEqual([...KEYS].sort());
    for (const k of KEYS) expect(used, k).toContain(k);
  });

  it('with every relic held, the wanderer is better at everything a little and at nothing a lot', () => {
    const all = relicStats(RELICS.map((r) => r.id));
    const none = emptyRelicStats();
    for (const k of KEYS) {
      if (k === 'priceMult') { expect(all.priceMult).toBeLessThan(none.priceMult); expect(all.priceMult).toBeGreaterThanOrEqual(0.9); }
      else expect(all[k], k).toBeGreaterThan(none[k]);
    }
    expect(all.maxHp).toBeLessThanOrEqual(25);
    expect(all.lifeSteal).toBeLessThanOrEqual(3);
    // shrine boons use the same fields, so the two stack through one function
    for (const s of SHRINES) for (const b of s.boons) for (const k of Object.keys(b.mods)) expect(KEYS, b.id).toContain(k as keyof RelicMods);
  });

  it('lies in exactly one place each: under a mound or at the end of a dungeon', () => {
    const where = new Map<string, string[]>();
    const add = (id: string | undefined, at: string) => { if (id) where.set(id, [...(where.get(id) ?? []), at]); };
    for (const s of DIG_SITES) add(s.loot.relic, s.id);
    for (const d of DUNGEONS) add(d.reward?.relic, d.id);
    for (const r of RELICS) expect(where.get(r.id)?.length ?? 0, r.id).toBe(1);
    for (const id of where.keys()) expect(RELIC_MAP[id], id).toBeDefined();
    // most are dug up (relics reward exploring with the spade), a few are won underground
    expect(DIG_SITES.filter((s) => s.loot.relic).length).toBeGreaterThanOrEqual(8);
    expect(DUNGEONS.filter((d) => d.reward?.relic).length).toBeGreaterThanOrEqual(3);
  });
});
