import { describe, it, expect } from 'vitest';
import { ELITE_MODS, ELITE_MAP } from '../src/data/elites';
import {
  rollElite, eliteChance, secondModChance, eligibleMods, eliteStats, eliteName, eliteEpithet, eliteLootBoost, eliteXpMult,
  eliteResist, eliteSplit, eliteOnHit, eliteColor, splitStats, elitesById,
  ELITE_MAX_CHANCE, ELITE_SECOND_LEVEL, ELITE_HP_CAP, ELITE_DAMAGE_CAP, ELITE_SPEED_CAP, ELITE_LOOT_CAP, ELITE_XP_CAP, ELITE_RESIST_CAP,
  type EliteCtx,
} from '../src/logic/elites';
import { createRng } from '../src/logic/rng';

const ctx = (o: Partial<EliteCtx> = {}): EliteCtx => ({ level: 1, night: false, dungeon: false, boss: false, ...o });
const M = ELITE_MAP;
const share = (c: EliteCtx, n = 6000, seed = 11) => {
  const rng = createRng(seed);
  let one = 0, two = 0;
  for (let i = 0; i < n; i++) { const r = rollElite(rng, c); if (r.length === 1) one++; else if (r.length === 2) two++; }
  return { elite: (one + two) / n, two: two / n, twoOfElite: one + two ? two / (one + two) : 0 };
};

describe('elite modifiers (data)', () => {
  it('has at least seven, each with a Korean prefix, a line of text and a colour', () => {
    expect(ELITE_MODS.length).toBeGreaterThanOrEqual(7);
    expect(new Set(ELITE_MODS.map((m) => m.id)).size).toBe(ELITE_MODS.length);
    expect(new Set(ELITE_MODS.map((m) => m.name)).size).toBe(ELITE_MODS.length);
    expect(new Set(ELITE_MODS.map((m) => m.color)).size).toBe(ELITE_MODS.length);
    for (const m of ELITE_MODS) {
      expect(m.name, m.id).toMatch(/^[가-힣 ]+$/);
      expect(m.desc, m.id).toMatch(/[가-힣]/);
      expect(m.desc.length, m.id).toBeGreaterThan(12);
      expect(m.color, m.id).toBeGreaterThan(0);
      expect(m.color, m.id).toBeLessThanOrEqual(0xffffff);
      expect(ELITE_MAP[m.id]).toBe(m);
    }
    for (const n of ['재빠른', '강인한', '불타는', '얼어붙은', '흡혈하는', '분열하는', '공허에 물든']) expect(ELITE_MODS.some((m) => m.name === n), n).toBe(true);
  });

  it('keeps every modifier a fair twist: stronger, worth more, never a wall', () => {
    for (const m of ELITE_MODS) {
      expect(m.hpMult, m.id).toBeGreaterThanOrEqual(1);
      expect(m.hpMult, m.id).toBeLessThanOrEqual(2);
      expect(m.damageMult, m.id).toBeGreaterThanOrEqual(1);
      expect(m.damageMult, m.id).toBeLessThanOrEqual(1.3);
      expect(m.speedMult, m.id).toBeGreaterThanOrEqual(0.9);
      expect(m.speedMult, m.id).toBeLessThanOrEqual(1.35);
      expect(m.xpMult, m.id).toBeGreaterThanOrEqual(1.5);
      expect(m.xpMult, m.id).toBeLessThanOrEqual(2);
      expect(m.lootBoost, m.id).toBeGreaterThan(0);
      expect(m.lootBoost, m.id).toBeLessThanOrEqual(0.4);
      expect(m.resist ?? 0, m.id).toBeLessThanOrEqual(0.3);
      // it changes the fight in some way a player can see: a touch, a split, a resistance, or a real change of pace
      const twist = !!m.onHit || !!m.split || (m.resist ?? 0) > 0 || m.speedMult >= 1.25 || m.hpMult >= 1.8;
      expect(twist, m.id).toBe(true);
      // the reward keeps up with the trouble
      expect(m.xpMult, m.id).toBeGreaterThanOrEqual(Math.sqrt(m.hpMult * m.damageMult));
    }
    // every touch the game knows is used by exactly one name
    for (const t of ['burn', 'chill', 'leech', 'shock']) expect(ELITE_MODS.filter((m) => m.onHit === t).length, t).toBe(1);
    expect(ELITE_MODS.filter((m) => m.split).length).toBe(1);
    expect(M.burning.excludes).toContain('frozen');
    expect(M.frozen.excludes).toContain('burning');
  });
});

describe('rollElite', () => {
  it('never names a boss or a harmless animal, and draws nothing for them', () => {
    const rng = createRng(5);
    const before = rng.state();
    for (let i = 0; i < 200; i++) {
      expect(rollElite(rng, ctx({ level: 10, night: true, dungeon: true, boss: true }))).toEqual([]);
      expect(rollElite(rng, ctx({ level: 10, night: true, dungeon: true, passive: true }))).toEqual([]);
    }
    expect(rng.state()).toBe(before);
    expect(eliteChance(ctx({ boss: true, level: 9 }))).toBe(0);
    expect(eliteChance(ctx({ passive: true, level: 9 }))).toBe(0);
  });

  it('is rare by day in the open and grows with level, night and depth, up to a cap', () => {
    expect(eliteChance(ctx())).toBeCloseTo(0.04, 5);
    expect(eliteChance(ctx({ level: 5 }))).toBeGreaterThan(eliteChance(ctx({ level: 1 })));
    expect(eliteChance(ctx({ level: 5, night: true }))).toBeGreaterThan(eliteChance(ctx({ level: 5 })));
    expect(eliteChance(ctx({ level: 5, dungeon: true }))).toBeGreaterThan(eliteChance(ctx({ level: 5, night: true })));
    expect(eliteChance(ctx({ level: 5, night: true, dungeon: true }))).toBeGreaterThan(eliteChance(ctx({ level: 5, dungeon: true })));
    expect(eliteChance(ctx({ level: 99, night: true, dungeon: true }))).toBe(ELITE_MAX_CHANCE);
    expect(eliteChance(ctx({ level: NaN }))).toBeCloseTo(0.04, 5);
    expect(eliteChance(ctx({ level: -3 }))).toBeCloseTo(0.04, 5);
    // most monsters stay ordinary everywhere
    expect(ELITE_MAX_CHANCE).toBeLessThan(0.5);
    expect(eliteChance(ctx({ level: 7, night: true, dungeon: true }))).toBeLessThan(0.3);
  });

  it('matches its stated odds over many rolls', () => {
    for (const c of [ctx(), ctx({ level: 4, night: true }), ctx({ level: 7, dungeon: true }), ctx({ level: 10, night: true, dungeon: true })]) {
      const s = share(c);
      expect(Math.abs(s.elite - eliteChance(c)), JSON.stringify(c)).toBeLessThan(0.02);
    }
  });

  it('gives a second name only from level 5, and rarely', () => {
    expect(secondModChance(ctx({ level: ELITE_SECOND_LEVEL - 1, night: true, dungeon: true }))).toBe(0);
    expect(secondModChance(ctx({ level: ELITE_SECOND_LEVEL }))).toBeGreaterThan(0);
    expect(secondModChance(ctx({ level: 99, night: true, dungeon: true }))).toBeLessThan(0.5);
    expect(share(ctx({ level: 4, night: true, dungeon: true })).two).toBe(0);
    const high = share(ctx({ level: 8, night: true, dungeon: true }), 12000);
    expect(high.two).toBeGreaterThan(0);
    expect(high.two).toBeLessThan(0.12);            // of all monsters
    expect(high.twoOfElite).toBeLessThan(0.5);      // and of elites: one name is the rule
    const rng = createRng(3);
    for (let i = 0; i < 4000; i++) {
      const r = rollElite(rng, ctx({ level: 10, night: true, dungeon: true }));
      expect(r.length).toBeLessThanOrEqual(2);
      if (r.length === 2) {
        expect(r[0].id).not.toBe(r[1].id);
        expect(r[0].excludes ?? []).not.toContain(r[1].id);
        expect(r[1].excludes ?? []).not.toContain(r[0].id);
      }
    }
  });

  it('respects each name\'s lowest level, and can roll every name', () => {
    const low = new Set<string>(), high = new Set<string>();
    const rng = createRng(77);
    for (let i = 0; i < 6000; i++) {
      for (const m of rollElite(rng, ctx({ level: 1, night: true, dungeon: true }))) low.add(m.id);
      for (const m of rollElite(rng, ctx({ level: 9, night: true, dungeon: true }))) high.add(m.id);
    }
    for (const id of low) expect(M[id].minLevel ?? 1, id).toBe(1);
    expect(low.size).toBeGreaterThanOrEqual(3);
    expect([...high].sort()).toEqual(ELITE_MODS.map((m) => m.id).sort());
    expect(eligibleMods(1).every((m) => (m.minLevel ?? 1) <= 1)).toBe(true);
    expect(eligibleMods(4).some((m) => m.id === 'hollow')).toBe(false);
    expect(eligibleMods(5).some((m) => m.id === 'hollow')).toBe(true);
    expect(eligibleMods(9, [M.burning]).map((m) => m.id)).not.toContain('frozen');
    expect(eligibleMods(9, [M.burning]).map((m) => m.id)).not.toContain('burning');
  });

  it('is deterministic for a seed', () => {
    const run = (seed: number) => { const rng = createRng(seed); return Array.from({ length: 300 }, () => rollElite(rng, ctx({ level: 8, night: true, dungeon: true })).map((m) => m.id).join('+')); };
    expect(run(42)).toEqual(run(42));
    expect(run(42)).not.toEqual(run(43));
  });
});

describe('what a name does', () => {
  const base = { hp: 40, damage: 8, speed: 6.4 };
  it('leaves an ordinary monster as it was', () => {
    expect(eliteStats(base, [])).toEqual(base);
    expect(eliteName('걸귀', [])).toBe('걸귀');
    expect(eliteEpithet([])).toBe('');
    expect(eliteLootBoost([])).toBe(0);
    expect(eliteXpMult([])).toBe(1);
    expect(eliteResist([])).toBe(0);
    expect(eliteSplit([])).toBe(0);
    expect(eliteOnHit([])).toEqual([]);
    expect(eliteColor([])).toBeNull();
  });
  it('multiplies health, damage and speed', () => {
    expect(eliteStats(base, [M.swift])).toEqual({ hp: 46, damage: 8.8, speed: 8.64 });
    expect(eliteStats(base, [M.tough])).toEqual({ hp: 76, damage: 8.8, speed: 6.08 });
    const both = eliteStats(base, [M.swift, M.tough]);
    expect(both.hp).toBe(Math.round(40 * 1.15 * 1.9));
    expect(both.damage).toBeCloseTo(8 * 1.1 * 1.1, 1);
    for (const m of ELITE_MODS) {
      const s = eliteStats(base, [m]);
      expect(s.hp, m.id).toBeGreaterThanOrEqual(base.hp);
      expect(s.damage, m.id).toBeGreaterThanOrEqual(base.damage);
      expect(Number.isInteger(s.hp), m.id).toBe(true);
    }
  });
  it('caps what two names do together', () => {
    for (const a of ELITE_MODS) for (const b of ELITE_MODS) {
      const s = eliteStats({ hp: 100, damage: 10, speed: 5 }, [a, b]);
      expect(s.hp, `${a.id}+${b.id}`).toBeLessThanOrEqual(100 * ELITE_HP_CAP);
      expect(s.damage, `${a.id}+${b.id}`).toBeLessThanOrEqual(10 * ELITE_DAMAGE_CAP);
      expect(s.speed, `${a.id}+${b.id}`).toBeLessThanOrEqual(5 * ELITE_SPEED_CAP + 1e-9);
      expect(eliteLootBoost([a, b])).toBeLessThanOrEqual(ELITE_LOOT_CAP);
      expect(eliteXpMult([a, b])).toBeLessThanOrEqual(ELITE_XP_CAP);
      expect(eliteResist([a, b])).toBeLessThanOrEqual(ELITE_RESIST_CAP);
    }
    expect(eliteStats({ hp: 100, damage: 10, speed: 5 }, [M.tough, M.hollow]).hp).toBe(260);
    expect(eliteStats({ hp: NaN, damage: -1, speed: 5 }, [M.swift]).hp).toBe(1);
  });
  it('names it: prefix before the name, two prefixes in the order rolled', () => {
    expect(eliteName('걸귀', [M.swift])).toBe('재빠른 걸귀');
    expect(eliteName('해골 병사', [M.burning, M.swift])).toBe('불타는 재빠른 해골 병사');
    expect(eliteName('늑대', [M.hollow])).toBe('공허에 물든 늑대');
    expect(eliteEpithet([M.burning, M.swift])).toBe('불타는 · 재빠른');
  });
  it('pays for the trouble: better drops and more to learn', () => {
    expect(eliteLootBoost([M.swift])).toBe(0.15);
    expect(eliteLootBoost([M.swift, M.tough])).toBe(0.35);
    expect(eliteLootBoost([M.hollow, M.leeching])).toBe(0.6);
    expect(eliteXpMult([M.swift])).toBe(1.5);
    expect(eliteXpMult([M.swift, M.tough])).toBe(2.4);
    expect(eliteXpMult([M.hollow, M.splitting])).toBe(3);
    for (const m of ELITE_MODS) expect(eliteLootBoost([m]), m.id).toBe(m.lootBoost);
  });
  it('reports resist, split, touches and colour', () => {
    expect(eliteResist([M.tough])).toBe(0.15);
    expect(eliteResist([M.tough, M.hollow])).toBe(0.36);
    expect(eliteResist([M.swift])).toBe(0);
    expect(eliteSplit([M.splitting])).toBe(2);
    expect(eliteSplit([M.swift, M.splitting])).toBe(2);
    expect(eliteOnHit([M.burning, M.leeching])).toEqual(['burn', 'leech']);
    expect(eliteOnHit([M.swift])).toEqual([]);
    expect(eliteColor([M.frozen, M.swift])).toBe(M.frozen.color);
  });
  it('makes the lesser ones of a split small: together less than the one that fell', () => {
    const s = splitStats({ hp: 100, damage: 10, speed: 5 });
    expect(s).toEqual({ hp: 35, damage: 6, speed: 5.5 });
    expect(s.hp * M.splitting.split!).toBeLessThan(100);
    expect(splitStats({ hp: 1, damage: 1, speed: 1 }).hp).toBe(1);
  });
  it('finds names by id and drops unknown ones', () => {
    expect(elitesById(['swift', 'nope', 'tough', 'swift']).map((m) => m.id)).toEqual(['swift', 'tough']);
    expect(elitesById([])).toEqual([]);
  });
});
