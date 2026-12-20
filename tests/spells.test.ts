import { describe, it, expect } from 'vitest';
import { SPELLS, startingSpells } from '../src/data/spells';
import { spellCost, spellDamage, healAmount, availableSpells } from '../src/logic/spells';

describe('spells', () => {
  it('defines the five spells with Korean names', () => {
    for (const id of ['firebolt', 'frostNova', 'chainLightning', 'heal', 'ward']) {
      expect(SPELLS[id], id).toBeDefined();
      expect(SPELLS[id].name).toMatch(/[가-힣]/);
    }
    expect(SPELLS.firebolt.name).toBe('화염구');
    expect(startingSpells).toEqual(['firebolt', 'heal']);
  });
  it('cost: base, mana flow cheapens restoration only, starlight staff -30%', () => {
    expect(spellCost(SPELLS.firebolt, [], { uniques: [] })).toBe(SPELLS.firebolt.manaCost);
    expect(spellCost(SPELLS.heal, ['rest_manaFlow'], { uniques: [] })).toBeLessThan(SPELLS.heal.manaCost);
    expect(spellCost(SPELLS.firebolt, ['rest_manaFlow'], { uniques: [] })).toBe(SPELLS.firebolt.manaCost);
    expect(spellCost(SPELLS.firebolt, [], { uniques: ['spellCost30'] })).toBe(Math.round(SPELLS.firebolt.manaCost * 0.7));
  });
  it('damage and healing scale with skill and spell power', () => {
    expect(spellDamage(SPELLS.firebolt, 50, {})).toBeGreaterThan(spellDamage(SPELLS.firebolt, 5, {}));
    expect(spellDamage(SPELLS.firebolt, 5, { spellPower: 30 })).toBeGreaterThan(spellDamage(SPELLS.firebolt, 5, {}));
    expect(spellDamage(SPELLS.firebolt, 5, { fireDmg: 10 })).toBeGreaterThan(spellDamage(SPELLS.firebolt, 5, {}));
    expect(healAmount(SPELLS.heal, 40, {})).toBeGreaterThan(healAmount(SPELLS.heal, 5, {}));
  });
  it('ward needs the perk or a learned tome', () => {
    expect(availableSpells(['firebolt', 'heal'], [])).not.toContain('ward');
    expect(availableSpells(['firebolt', 'heal'], ['rest_ward'])).toContain('ward');
    expect(availableSpells(['firebolt', 'heal', 'ward'], [])).toContain('ward');
    expect(availableSpells(['firebolt', 'bogus'], [])).toEqual(['firebolt']);
  });
});
