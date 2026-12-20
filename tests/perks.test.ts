import { describe, it, expect } from 'vitest';
import { PERKS, canTakePerk, takePerk, perkMods, getPerk } from '../src/logic/perks';
import { createProgress, SKILL_IDS } from '../src/logic/progression';
import { computeDamage } from '../src/logic/combat';

describe('perks', () => {
  it('has at least 3 perks per skill with unique ids and valid prerequisites', () => {
    expect(PERKS.length).toBeGreaterThanOrEqual(21);
    const ids = new Set(PERKS.map(p => p.id));
    expect(ids.size).toBe(PERKS.length);
    for (const s of SKILL_IDS) expect(PERKS.filter(p => p.skill === s).length).toBeGreaterThanOrEqual(3);
    for (const p of PERKS) {
      expect(p.name.length).toBeGreaterThan(0);
      expect(p.desc.length).toBeGreaterThan(5);
      expect(p.icon.length).toBeGreaterThan(0);
      if (p.reqPerk) { expect(ids.has(p.reqPerk)).toBe(true); expect(getPerk(p.reqPerk)!.skill).toBe(p.skill); }
    }
  });

  it('needs a perk point and enough skill', () => {
    const p = createProgress();
    const first = PERKS.find(x => !x.reqPerk && x.reqSkill <= 10)!;
    p.skills[first.skill].level = first.reqSkill;
    expect(canTakePerk(p, first.id)).toBe(false);
    p.perkPoints = 1;
    expect(canTakePerk(p, first.id)).toBe(true);
    expect(takePerk(p, first.id)).toBe(true);
    expect(p.perkPoints).toBe(0);
    expect(p.perks).toContain(first.id);
    p.perkPoints = 1;
    expect(takePerk(p, first.id)).toBe(false);
    expect(takePerk(p, 'no_such_perk')).toBe(false);
  });

  it('respects skill level and prerequisite perk', () => {
    const p = createProgress(); p.perkPoints = 5;
    const chained = PERKS.find(x => x.reqPerk)!;
    p.skills[chained.skill].level = chained.reqSkill - 1;
    expect(canTakePerk(p, chained.id)).toBe(false);
    p.skills[chained.skill].level = 100;
    expect(canTakePerk(p, chained.id)).toBe(false);
    p.perks.push(chained.reqPerk!);
    expect(canTakePerk(p, chained.id)).toBe(true);
  });

  it('default mods are neutral', () => {
    const m = perkMods([]);
    expect(m.whirlwind).toBe(false);
    expect(m.sneakMult).toBe(3);
    expect(m.crouchDetectMult).toBe(1);
    expect(m.priceMult).toBe(1);
    expect(m.sprintCostMult).toBe(1);
    expect(m.chainCount).toBe(1);
  });

  it('assassin perk changes a sneak attack from x3 to x5', () => {
    const rng = { next: () => 0.99 };
    const before = computeDamage({ base: 10, skillLevel: 0, sneak: true, sneakMult: perkMods([]).sneakMult, rng });
    const after = computeDamage({ base: 10, skillLevel: 0, sneak: true, sneakMult: perkMods(['st_assassin']).sneakMult, rng });
    expect(before.amount).toBe(30);
    expect(after.amount).toBe(50);
  });

  it('play-changing perks toggle behaviour flags', () => {
    const m = perkMods(['blade_whirlwind', 'dest_chain', 'ath_gale', 'sp_haggle', 'st_shadowstep', 'sp_beast', 'st_silent']);
    expect(m.whirlwind).toBe(true);
    expect(m.chainLightning).toBe(true);
    expect(m.chainCount).toBe(3);
    expect(m.sprintCostMult).toBe(0.5);
    expect(m.priceMult).toBeCloseTo(0.8);
    expect(m.crouchDetectMult).toBe(0.5);
    expect(m.beastSpeech).toBe(true);
    expect(m.silentLoot).toBe(true);
  });

  it('iron body perk raises max hp when taken', () => {
    const p = createProgress(); p.perkPoints = 10; p.skills.athletics.level = 100;
    const chain: string[] = [];
    let id: string | undefined = 'ath_iron';
    while (id) { chain.unshift(id); id = getPerk(id)!.reqPerk; }
    for (const c of chain) expect(takePerk(p, c)).toBe(true);
    expect(p.maxHp).toBe(100 + perkMods(p.perks).hpBonus);
    expect(perkMods(p.perks).hpBonus).toBeGreaterThan(0);
  });
});
