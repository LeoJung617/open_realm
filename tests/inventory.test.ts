import { describe, it, expect } from 'vitest';
import { createInventory, addItem, removeItem, countOf, equip, unequip, equippedItems, findItem } from '../src/logic/inventory';
import { makeItem, aggregateStats } from '../src/logic/items';

describe('inventory', () => {
  it('stacks consumables and materials by baseId, not equipment', () => {
    const inv = createInventory();
    addItem(inv, makeItem('potion_hp', { count: 2 }));
    addItem(inv, makeItem('potion_hp'));
    addItem(inv, makeItem('wolf_pelt'));
    addItem(inv, makeItem('wolf_pelt', { count: 2 }));
    addItem(inv, makeItem('rusty_sword'));
    addItem(inv, makeItem('rusty_sword'));
    expect(countOf(inv, 'potion_hp')).toBe(3);
    expect(inv.items.filter(i => i.baseId === 'potion_hp')).toHaveLength(1);
    expect(countOf(inv, 'wolf_pelt')).toBe(3);
    expect(inv.items.filter(i => i.baseId === 'rusty_sword')).toHaveLength(2);
    expect(countOf(inv, 'rusty_sword')).toBe(2);
  });
  it('gold items go to the purse', () => {
    const inv = createInventory();
    const g0 = inv.gold;
    addItem(inv, makeItem('gold', { count: 25 }));
    expect(inv.gold).toBe(g0 + 25);
    expect(inv.items.some(i => i.baseId === 'gold')).toBe(false);
  });
  it('removes partial stacks and whole items', () => {
    const inv = createInventory();
    const p = addItem(inv, makeItem('potion_hp', { count: 3 }));
    expect(removeItem(inv, p.uid, 2)).toBe(true);
    expect(countOf(inv, 'potion_hp')).toBe(1);
    expect(removeItem(inv, p.uid)).toBe(true);
    expect(countOf(inv, 'potion_hp')).toBe(0);
    expect(removeItem(inv, 'missing')).toBe(false);
  });
  it('equips into the item slot and unequips when removed', () => {
    const inv = createInventory();
    const s = addItem(inv, makeItem('steel_sword'));
    expect(equip(inv, s.uid)).toBe(true);
    expect(inv.equipped.weapon).toBe(s.uid);
    expect(equippedItems(inv).weapon?.uid).toBe(s.uid);
    removeItem(inv, s.uid);
    expect(inv.equipped.weapon).toBeNull();
  });
  it('two-handed weapons clear the offhand and shields drop a two-hander', () => {
    const inv = createInventory();
    const sh = addItem(inv, makeItem('wooden_shield'));
    const gs = addItem(inv, makeItem('greatsword'));
    equip(inv, sh.uid);
    expect(inv.equipped.offhand).toBe(sh.uid);
    equip(inv, gs.uid);
    expect(inv.equipped.weapon).toBe(gs.uid);
    expect(inv.equipped.offhand).toBeNull();
    equip(inv, sh.uid);
    expect(inv.equipped.offhand).toBe(sh.uid);
    expect(inv.equipped.weapon).toBeNull();
  });
  it('cannot equip consumables; unequip works', () => {
    const inv = createInventory();
    const p = addItem(inv, makeItem('potion_hp'));
    expect(equip(inv, p.uid)).toBe(false);
    const h = addItem(inv, makeItem('leather_hood'));
    equip(inv, h.uid);
    expect(unequip(inv, 'head')).toBe(true);
    expect(inv.equipped.head).toBeNull();
    expect(unequip(inv, 'head')).toBe(false);
    expect(findItem(inv, h.uid)?.baseId).toBe('leather_hood');
  });
  it('equipped items feed aggregateStats', () => {
    const inv = createInventory();
    const b = addItem(inv, makeItem('plate_armor'));
    equip(inv, b.uid);
    expect(aggregateStats(equippedItems(inv)).armor).toBe(b.armor);
  });
  it('is JSON-serializable', () => {
    const inv = createInventory();
    equip(inv, addItem(inv, makeItem('dagger')).uid);
    expect(JSON.parse(JSON.stringify(inv))).toEqual(inv);
  });
});
