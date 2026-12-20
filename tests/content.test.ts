import { describe, it, expect } from 'vitest';
import { SHOPS } from '../src/data/shops';
import { buildShopStock } from '../src/logic/shop';
import { LORE } from '../src/data/lore';
import { LOCATION_NAMES, STR, josaRo, withJosa, msg } from '../src/data/strings';
import { ITEM_BASES } from '../src/data/items';

const LOCS = ['ashford', 'ashford_square', 'elda_house', 'smithy', 'herbalist', 'inn', 'guard_post', 'wolfwood', 'wolf_den', 'mirefen', 'witch_hut', 'frosthelm', 'frost_ruins', 'bandit_camp', 'old_watchtower', 'castle_gate', 'castle_keep', 'camp_ashford', 'camp_wolfwood', 'camp_mirefen', 'camp_frost', 'camp_castle'];

describe('shops', () => {
  it('smith, herbs and inn exist with valid stock', () => {
    for (const id of ['smith', 'herbs', 'inn']) {
      expect(SHOPS[id]).toBeDefined();
      for (const s of SHOPS[id].stock) if (!s.generated) expect(ITEM_BASES[s.baseId], s.baseId).toBeDefined();
    }
    expect(SHOPS.herbs.stock.some(s => s.baseId === 'glowcap')).toBe(false);
    expect(SHOPS.herbs.stock.some(s => s.baseId.startsWith('tome_'))).toBe(true);
  });
  it('builds deterministic stock for a seed', () => {
    const a = buildShopStock(SHOPS.smith, 7).map(i => [i.name, i.damage ?? i.armor, i.rarity]);
    const b = buildShopStock(SHOPS.smith, 7).map(i => [i.name, i.damage ?? i.armor, i.rarity]);
    expect(a).toEqual(b);
    const stock = buildShopStock(SHOPS.smith, 7);
    expect(stock.filter(i => i.slot === 'weapon').length).toBeGreaterThanOrEqual(3);
    expect(buildShopStock(SHOPS.herbs, 1).some(i => i.baseId === 'potion_hp' && (i.stack ?? 1) > 1)).toBe(true);
  });
});

describe('lore', () => {
  it('6-10 Korean notes placed at known locations; the bog note teaches bog_lore', () => {
    expect(LORE.length).toBeGreaterThanOrEqual(6);
    expect(LORE.length).toBeLessThanOrEqual(10);
    expect(new Set(LORE.map(l => l.id)).size).toBe(LORE.length);
    for (const l of LORE) {
      expect(LOCATION_NAMES[l.location], l.location).toBeDefined();
      expect(l.title).toMatch(/[가-힣]/);
      expect(l.body.length).toBeGreaterThan(80);
    }
    expect(LORE.some(l => l.setsFlag === 'bog_lore')).toBe(true);
  });
});

describe('strings', () => {
  it('names every location', () => {
    for (const id of LOCS) expect(LOCATION_NAMES[id], id).toMatch(/[가-힣]/);
  });
  it('Korean particles', () => {
    expect(josaRo(12)).toBe('로');
    expect(josaRo(13)).toBe('으로');
    expect(josaRo(10)).toBe('으로');
    expect(josaRo(7)).toBe('로');
    expect(withJosa('검', '을/를')).toBe('검을');
    expect(withJosa('늑대 가죽', '을/를')).toBe('늑대 가죽을');
    expect(withJosa('사과', '이/가')).toBe('사과가');
    expect(withJosa('물약', '은/는')).toBe('물약은');
    expect(withJosa('늑대숲', '으로/로')).toBe('늑대숲으로');
    expect(withJosa('마을', '으로/로')).toBe('마을로');
  });
  it('notification builders', () => {
    expect(msg.skillUp('검술', 12)).toBe('검술 숙련이 12로 올랐다');
    expect(msg.skillUp('은신', 13)).toBe('은신 숙련이 13으로 올랐다');
    expect(msg.discovered('늑대숲')).toBe('새로운 장소 발견: 늑대숲');
    expect(STR.levelUp).toBe('레벨 업!');
    expect(msg.gotItem('늑대 가죽', 2)).toContain('늑대 가죽');
  });
});
