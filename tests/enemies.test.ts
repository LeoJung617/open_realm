import { describe, it, expect } from 'vitest';
import { ENEMIES } from '../src/data/enemies';
import { LOOT_TABLES } from '../src/data/items';
import { makeItem } from '../src/logic/items';
import { computeDamage } from '../src/logic/combat';

const noCrit = { next: () => 0.99 };

describe('enemies', () => {
  it('defines every enemy with valid loot tables', () => {
    for (const id of ['wolf', 'hollowWolf', 'bandit', 'banditArcher', 'skeleton', 'troll', 'deer', 'boar', 'wolfMother', 'morga', 'malrec', 'hollowKing']) {
      const e = ENEMIES[id];
      expect(e, id).toBeDefined();
      expect(e.id).toBe(id);
      expect(e.name).toMatch(/[가-힣]/);
      expect(LOOT_TABLES[e.lootTable], e.lootTable).toBeDefined();
      expect(e.hp).toBeGreaterThan(0);
    }
    expect(ENEMIES.skeleton.nightOnly && ENEMIES.skeleton.undead).toBe(true);
    expect(ENEMIES.deer.passive).toBe(true);
    for (const b of ['wolfMother', 'morga', 'malrec', 'hollowKing']) expect(ENEMIES[b].boss).toBe(true);
    expect(ENEMIES.morga.ranged).toBe(true);
    expect(ENEMIES.hollowKing.phases?.length).toBe(2);
  });
  it('a level-1 wanderer with a rusty sword downs a wolf in about 4 hits', () => {
    const sword = makeItem('rusty_sword');
    const hit = computeDamage({ base: sword.damage!, skillLevel: 5, armor: ENEMIES.wolf.armor, rng: noCrit }).amount;
    const hits = Math.ceil(ENEMIES.wolf.hp / hit);
    expect(hits).toBeGreaterThanOrEqual(3);
    expect(hits).toBeLessThanOrEqual(5);
  });
  it('a wolf cannot two-shot a fresh character', () => {
    const armor = makeItem('padded_armor').armor!;
    const bite = computeDamage({ base: ENEMIES.wolf.damage, skillLevel: 0, armor, rng: noCrit }).amount;
    expect(100 / bite).toBeGreaterThan(8);
  });
  it('the hollow king is a real fight at level ~9', () => {
    const gs = makeItem('greatsword', { level: 9, rarity: 'rare' });
    const hit = computeDamage({ base: gs.damage!, skillLevel: 35, armor: ENEMIES.hollowKing.armor, rng: noCrit }).amount;
    const hits = ENEMIES.hollowKing.hp / hit;
    expect(hits).toBeGreaterThan(20);
    expect(hits).toBeLessThan(70);
  });
  it('bosses scale up through the story', () => {
    expect(ENEMIES.wolfMother.level).toBeLessThan(ENEMIES.morga.level);
    expect(ENEMIES.morga.level).toBeLessThanOrEqual(ENEMIES.malrec.level);
    expect(ENEMIES.malrec.level).toBeLessThan(ENEMIES.hollowKing.level);
  });
});
