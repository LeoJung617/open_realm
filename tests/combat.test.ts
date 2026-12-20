import { describe, it, expect } from 'vitest';
import { computeDamage, staminaCost, ACTIONS } from '../src/logic/combat';

const noCrit = { next: () => 0.99 };

describe('combat damage', () => {
  it('base damage with no modifiers', () => {
    expect(computeDamage({ base: 10, skillLevel: 0, rng: noCrit })).toEqual({ amount: 10, crit: false, blocked: false });
  });
  it('scales with skill (1 + skill/100) and multiplier', () => {
    expect(computeDamage({ base: 10, skillLevel: 100, rng: noCrit }).amount).toBe(20);
    expect(computeDamage({ base: 10, skillLevel: 50, mult: 2, rng: noCrit }).amount).toBe(30);
  });
  it('armor reduces by armor/(armor+100)', () => {
    expect(computeDamage({ base: 100, skillLevel: 0, armor: 100, rng: noCrit }).amount).toBe(50);
    expect(computeDamage({ base: 100, skillLevel: 0, armor: 300, rng: noCrit }).amount).toBe(25);
  });
  it('blocking removes 70%', () => {
    const r = computeDamage({ base: 100, skillLevel: 0, blocking: true, rng: noCrit });
    expect(r.amount).toBe(30); expect(r.blocked).toBe(true);
  });
  it('sneak attacks multiply (default x3)', () => {
    expect(computeDamage({ base: 10, skillLevel: 0, sneak: true, rng: noCrit }).amount).toBe(30);
    expect(computeDamage({ base: 10, skillLevel: 0, sneak: true, sneakMult: 5, rng: noCrit }).amount).toBe(50);
  });
  it('crits when the roll is under critChance', () => {
    const r = computeDamage({ base: 10, skillLevel: 0, critChance: 0.5, critMult: 2, rng: { next: () => 0.1 } });
    expect(r.crit).toBe(true); expect(r.amount).toBe(20);
    expect(computeDamage({ base: 10, skillLevel: 0, critChance: 0.5, rng: { next: () => 0.9 } }).crit).toBe(false);
  });
  it('resistance reduces, weakness increases', () => {
    expect(computeDamage({ base: 100, skillLevel: 0, resist: 0.5, rng: noCrit }).amount).toBe(50);
    expect(computeDamage({ base: 100, skillLevel: 0, resist: -0.5, rng: noCrit }).amount).toBe(150);
  });
  it('never below 1 and always an integer', () => {
    expect(computeDamage({ base: 1, skillLevel: 0, armor: 1000, blocking: true, rng: noCrit }).amount).toBe(1);
    expect(Number.isInteger(computeDamage({ base: 7.3, skillLevel: 13, armor: 17, rng: noCrit }).amount)).toBe(true);
  });
});

describe('actions', () => {
  it('heavy attacks and rolls cost more stamina than a light swing', () => {
    expect(staminaCost('heavy')).toBeGreaterThan(staminaCost('attack1'));
    expect(staminaCost('roll')).toBeGreaterThan(staminaCost('attack1'));
    expect(staminaCost('cast')).toBe(0);
  });
  it('every action has positive timings', () => {
    for (const k of ['attack1', 'attack2', 'attack3', 'heavy', 'roll', 'cast', 'bow'] as const) {
      const a = ACTIONS[k];
      expect(a.windup).toBeGreaterThanOrEqual(0);
      expect(a.active).toBeGreaterThan(0);
      expect(a.recovery).toBeGreaterThan(0);
    }
    expect(ACTIONS.heavy.windup).toBeGreaterThan(ACTIONS.attack1.windup);
  });
});
