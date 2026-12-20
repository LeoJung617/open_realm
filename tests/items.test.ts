import { describe, it, expect } from 'vitest';
import { createRng } from '../src/logic/rng';
import {
  generateItem, makeItem, itemValue, buyPrice, sellPrice, aggregateStats, rollLoot,
  RARITY_COLORS, RARITY_NAMES, type Item,
} from '../src/logic/items';
import { ITEM_BASES, AFFIXES, UNIQUES, LOOT_TABLES } from '../src/data/items';

describe('item data', () => {
  it('has the required bases with Korean names', () => {
    for (const id of ['rusty_sword', 'steel_sword', 'battle_axe', 'greatsword', 'dagger', 'hunting_bow', 'oak_staff',
      'leather_hood', 'iron_helm', 'padded_armor', 'leather_armor', 'plate_armor', 'wooden_shield', 'iron_shield',
      'silver_ring', 'amber_amulet', 'potion_hp', 'potion_mp', 'potion_sp', 'wolf_pelt', 'glowcap', 'malrec_letter',
      'crown_shard_1', 'crown_shard_2', 'crown_shard_3', 'tome_frostNova', 'tome_chainLightning']) {
      expect(ITEM_BASES[id], id).toBeDefined();
      expect(ITEM_BASES[id].name).toMatch(/[가-힣]/);
    }
    expect(ITEM_BASES.rusty_sword.name).toBe('녹슨 검');
  });
  it('affixes and uniques are well formed', () => {
    expect(AFFIXES.length).toBeGreaterThanOrEqual(10);
    expect(AFFIXES.some(a => a.part === 'prefix')).toBe(true);
    expect(AFFIXES.some(a => a.part === 'suffix')).toBe(true);
    expect(UNIQUES.length).toBeGreaterThanOrEqual(4);
    for (const u of UNIQUES) { expect(ITEM_BASES[u.base], u.id).toBeDefined(); expect(u.effectText.length).toBeGreaterThan(4); }
  });
  it('loot tables reference existing bases', () => {
    for (const [id, t] of Object.entries(LOOT_TABLES)) for (const d of t.drops) {
      if (d.baseId) expect(ITEM_BASES[d.baseId] ?? UNIQUES.find(u => u.id === d.baseId), `${id}:${d.baseId}`).toBeDefined();
    }
  });
});

describe('makeItem', () => {
  it('creates fixed items with unique uids', () => {
    const a = makeItem('rusty_sword'), b = makeItem('rusty_sword');
    expect(a.kind).toBe('equip'); expect(a.slot).toBe('weapon'); expect(a.weapon).toBe('sword');
    expect(a.rarity).toBe('common'); expect(a.damage).toBeGreaterThan(0);
    expect(a.uid).not.toBe(b.uid);
    const p = makeItem('potion_hp', { count: 3 });
    expect(p.kind).toBe('consumable'); expect(p.stack).toBe(3); expect(p.potency?.hp).toBeGreaterThan(0);
  });
  it('can make a unique by id', () => {
    const u = makeItem(UNIQUES[0].id, { level: 5 });
    expect(u.rarity).toBe('legendary'); expect(u.unique).toBe(UNIQUES[0].effect);
  });
  it('throws on unknown base', () => { expect(() => makeItem('nope')).toThrow(); });
  it('items survive JSON round-trip', () => {
    const it2 = generateItem(createRng(5), { level: 6, rarityBoost: 1 });
    expect(JSON.parse(JSON.stringify(it2))).toEqual(it2);
  });
});

describe('generateItem', () => {
  it('is deterministic for a seed (apart from uid)', () => {
    const strip = (i: Item) => ({ ...i, uid: '' });
    expect(strip(generateItem(createRng(77), { level: 4 }))).toEqual(strip(generateItem(createRng(77), { level: 4 })));
  });
  it('affix counts follow rarity', () => {
    const rng = createRng(1); const seen = new Set<string>();
    for (let i = 0; i < 3000; i++) {
      const it2 = generateItem(rng, { level: 8, rarityBoost: 1 });
      seen.add(it2.rarity);
      const rolled = it2.affixes.filter(a => !a.id.startsWith('base_') && a.id !== 'unique');
      if (it2.rarity === 'common') expect(rolled).toHaveLength(0);
      if (it2.rarity === 'magic') expect(rolled).toHaveLength(1);
      if (it2.rarity === 'rare') { expect(rolled.length).toBeGreaterThanOrEqual(2); expect(rolled.length).toBeLessThanOrEqual(3); expect(new Set(rolled.map(a => a.id)).size).toBe(rolled.length); }
      if (it2.rarity === 'legendary') expect(it2.unique).toBeTruthy();
      expect(it2.kind).toBe('equip');
      for (const a of it2.affixes) expect(a.text).toMatch(/[가-힣]/);
    }
    expect(seen).toEqual(new Set(['common', 'magic', 'rare', 'legendary']));
  });
  it('better rarity at higher level / boost', () => {
    const count = (level: number, boost: number) => {
      const rng = createRng(3); let n = 0;
      for (let i = 0; i < 2000; i++) if (generateItem(rng, { level, rarityBoost: boost }).rarity !== 'common') n++;
      return n;
    };
    expect(count(10, 0.5)).toBeGreaterThan(count(1, 0) * 1.5);
  });
  it('respects slot and weapon kind', () => {
    const rng = createRng(9);
    for (let i = 0; i < 200; i++) expect(generateItem(rng, { level: 5, slot: 'head' }).slot).toBe('head');
    for (let i = 0; i < 200; i++) expect(generateItem(rng, { level: 5, kind: 'bow' }).weapon).toBe('bow');
  });
  it('names magic items naturally around the base name', () => {
    const rng = createRng(21);
    let found = false;
    for (let i = 0; i < 500 && !found; i++) {
      const it2 = generateItem(rng, { level: 3, rarityBoost: 0.5 });
      if (it2.rarity === 'magic') {
        found = true;
        const baseName = ITEM_BASES[it2.baseId].name;
        expect(it2.name.endsWith(baseName)).toBe(true);
        expect(it2.name.length).toBeGreaterThan(baseName.length);
      }
    }
    expect(found).toBe(true);
  });
  it('damage grows with item level', () => {
    const lo = makeItem('steel_sword', { level: 1 }), hi = makeItem('steel_sword', { level: 10 });
    expect(hi.damage!).toBeGreaterThan(lo.damage!);
  });
});

describe('economy', () => {
  it('rarer items are worth more', () => {
    const c = makeItem('steel_sword', { level: 4, rarity: 'common' });
    const r = makeItem('steel_sword', { level: 4, rarity: 'rare' });
    expect(itemValue(r)).toBeGreaterThan(itemValue(c));
  });
  it('sell is ~40% of value and speech improves both directions', () => {
    const it2 = makeItem('steel_sword', { level: 3 });
    const v = itemValue(it2);
    const s = sellPrice(it2, 5, 1);
    expect(s / v).toBeGreaterThan(0.35); expect(s / v).toBeLessThan(0.46);
    expect(buyPrice(it2, 5, 1)).toBeGreaterThan(v);
    expect(buyPrice(it2, 80, 1)).toBeLessThan(buyPrice(it2, 5, 1));
    expect(sellPrice(it2, 80, 1)).toBeGreaterThan(s);
    expect(buyPrice(it2, 5, 0.8)).toBeLessThan(buyPrice(it2, 5, 1));
    expect(sellPrice(it2, 5, 0.8)).toBeGreaterThan(s);
  });
  it('can never sell for more than you buy', () => {
    const it2 = makeItem('greatsword', { level: 5 });
    expect(sellPrice(it2, 100, 0.5)).toBeLessThan(buyPrice(it2, 100, 0.5));
  });
});

describe('aggregateStats', () => {
  it('sums equipped damage, armor and affixes', () => {
    const w = makeItem('steel_sword', { level: 1 });
    w.affixes = [{ id: 'fire', value: 5, text: '+5 화염 피해' }];
    const b = makeItem('leather_armor', { level: 1 });
    b.affixes = [{ id: 'bear', value: 20, text: '최대 체력 +20' }];
    const h = makeItem('leather_hood', { level: 1 });
    const s = aggregateStats({ weapon: w, body: b, head: h, offhand: null });
    expect(s.damage).toBe(w.damage);
    expect(s.armor).toBe(b.armor! + h.armor!);
    expect(s.fireDmg).toBe(5);
    expect(s.maxHp).toBe(20);
    expect(s.weapon).toBe('sword');
  });
  it('collects unique effects; empty gear gives fist damage', () => {
    const u = makeItem(UNIQUES[0].id);
    expect(aggregateStats({ [u.slot!]: u }).uniques).toContain(UNIQUES[0].effect);
    const e = aggregateStats({});
    expect(e.damage).toBeGreaterThan(0); expect(e.armor).toBe(0); expect(e.weapon).toBeNull();
  });
});

describe('rollLoot', () => {
  it('wolves drop pelts often', () => {
    const rng = createRng(4); let pelts = 0;
    for (let i = 0; i < 200; i++) pelts += rollLoot(rng, 'wolf', 1).filter(i2 => i2.baseId === 'wolf_pelt').reduce((a, b) => a + (b.stack ?? 1), 0);
    expect(pelts).toBeGreaterThan(80);
  });
  it('bosses always drop a rare-or-better item and gold', () => {
    const rng = createRng(8);
    for (let i = 0; i < 30; i++) {
      const loot = rollLoot(rng, 'wolfMother', 4);
      expect(loot.some(x => x.kind === 'equip' && (x.rarity === 'rare' || x.rarity === 'legendary'))).toBe(true);
      const gold = loot.find(x => x.baseId === 'gold');
      expect(gold && gold.stack! > 0).toBe(true);
    }
  });
  it('unknown tables yield nothing', () => { expect(rollLoot(createRng(1), 'nope', 1)).toEqual([]); });
});

describe('rarity display', () => {
  it('colors and Korean names', () => {
    expect(RARITY_COLORS).toEqual({ common: '#9d9d9d', magic: '#4f8cff', rare: '#ffd34f', legendary: '#ff8c1a' });
    expect(RARITY_NAMES.legendary).toBe('전설');
  });
});
