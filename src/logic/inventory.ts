/** Bag + purse + equipment slots. Plain JSON state. */
import { SLOTS, TWO_HANDED, type Item, type Slot } from './items';

export interface Inventory {
  items: Item[];
  gold: number;
  /** uid of the equipped item per slot */
  equipped: Record<Slot, string | null>;
}

export const STARTING_GOLD = 30;

export function createInventory(): Inventory {
  return { items: [], gold: STARTING_GOLD, equipped: { weapon: null, offhand: null, head: null, body: null, trinket: null } };
}

export function findItem(inv: Inventory, uid: string): Item | undefined {
  return inv.items.find(i => i.uid === uid);
}

/** Adds an item; non-equipment stacks by baseId. Gold goes to the purse. Returns the stored item. */
export function addItem(inv: Inventory, item: Item): Item {
  if (item.baseId === 'gold') { inv.gold += Math.max(0, item.stack ?? 1); return item; }
  if (item.kind !== 'equip') {
    const existing = inv.items.find(i => i.baseId === item.baseId && i.kind === item.kind);
    if (existing) { existing.stack = (existing.stack ?? 1) + (item.stack ?? 1); return existing; }
    if (item.stack === undefined) item.stack = 1;
  }
  inv.items.push(item);
  return item;
}

/** Removes `count` units (default: the whole item/stack). Unequips it if needed. */
export function removeItem(inv: Inventory, uid: string, count?: number): boolean {
  const idx = inv.items.findIndex(i => i.uid === uid);
  if (idx < 0) return false;
  const it = inv.items[idx];
  const have = it.stack ?? 1;
  if (count !== undefined && count < have) { it.stack = have - Math.max(1, Math.floor(count)); return true; }
  inv.items.splice(idx, 1);
  for (const s of SLOTS) if (inv.equipped[s] === uid) inv.equipped[s] = null;
  return true;
}

/** Removes `count` units by baseId across stacks. Returns false (and changes nothing) if not enough. */
export function removeByBase(inv: Inventory, baseId: string, count = 1): boolean {
  if (countOf(inv, baseId) < count) return false;
  let left = count;
  for (const it of [...inv.items]) {
    if (left <= 0) break;
    if (it.baseId !== baseId) continue;
    const n = Math.min(left, it.stack ?? 1);
    removeItem(inv, it.uid, n);
    left -= n;
  }
  return true;
}

export function countOf(inv: Inventory, baseId: string): number {
  if (baseId === 'gold') return inv.gold;
  return inv.items.reduce((n, i) => n + (i.baseId === baseId ? i.stack ?? 1 : 0), 0);
}

export function equip(inv: Inventory, uid: string): boolean {
  const it = findItem(inv, uid);
  if (!it || it.kind !== 'equip' || !it.slot) return false;
  inv.equipped[it.slot] = uid;
  if (it.slot === 'weapon' && it.weapon && TWO_HANDED.includes(it.weapon)) inv.equipped.offhand = null;
  if (it.slot === 'offhand') {
    const w = inv.equipped.weapon ? findItem(inv, inv.equipped.weapon) : undefined;
    if (w?.weapon && TWO_HANDED.includes(w.weapon)) inv.equipped.weapon = null;
  }
  return true;
}

export function unequip(inv: Inventory, slot: Slot): boolean {
  if (!inv.equipped[slot]) return false;
  inv.equipped[slot] = null;
  return true;
}

export function isEquipped(inv: Inventory, uid: string): boolean {
  return SLOTS.some(s => inv.equipped[s] === uid);
}

export function equippedItems(inv: Inventory): Partial<Record<Slot, Item | null>> {
  const out: Partial<Record<Slot, Item | null>> = {};
  for (const s of SLOTS) { const uid = inv.equipped[s]; out[s] = uid ? findItem(inv, uid) ?? null : null; }
  return out;
}
