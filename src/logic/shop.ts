/** Shop stock building. Pure; shop content in src/data/shops.ts. */
import { createRng } from './rng';
import { generateItem, makeItem, type Item, type Rarity, type Slot, type WeaponKind } from './items';

export interface ShopStockEntry {
  baseId: string;
  count?: number;
  generated?: { slot?: Slot; kind?: WeaponKind; level: number; rarityBoost?: number; minRarity?: Rarity };
}
export interface ShopDef { id: string; name: string; keeper: string; greeting: string; stock: ShopStockEntry[]; buysKinds?: Item['kind'][] }

/** Items on sale for a seed (use e.g. day number so stock refreshes daily but is stable within a day). */
export function buildShopStock(def: ShopDef, seed: number): Item[] {
  const out: Item[] = [];
  def.stock.forEach((s, i) => {
    if (s.generated) {
      const rng = createRng((seed * 7919 + i * 104729 + def.id.length * 31) >>> 0);
      out.push(generateItem(rng, s.generated));
    } else {
      const it = makeItem(s.baseId, { count: s.count ?? 1 });
      if (it.kind === 'equip') { out.push(it); for (let k = 1; k < (s.count ?? 1); k++) out.push(makeItem(s.baseId)); }
      else out.push(it);
    }
  });
  return out;
}
