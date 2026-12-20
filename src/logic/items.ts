/** Item generation, value, stats and loot (DESIGN R-04). Pure. */
import type { Rng } from './rng';
import { ITEM_BASES, AFFIXES, UNIQUES, LOOT_TABLES, type AffixDef, type ItemBase, type UniqueDef } from '../data/items';

export type Rarity = 'common' | 'magic' | 'rare' | 'legendary';
export type Slot = 'weapon' | 'offhand' | 'head' | 'body' | 'trinket';
export type WeaponKind = 'sword' | 'axe' | 'greatsword' | 'dagger' | 'bow' | 'staff';
export type ItemKind = 'equip' | 'consumable' | 'quest' | 'tome' | 'material';

export const SLOTS: readonly Slot[] = ['weapon', 'offhand', 'head', 'body', 'trinket'];
export const RARITIES: readonly Rarity[] = ['common', 'magic', 'rare', 'legendary'];

export type StatKey =
  | 'damage' | 'armor' | 'fireDmg' | 'frostDmg' | 'lifeSteal' | 'moveSpeed' | 'stealth'
  | 'manaRegen' | 'critChance' | 'maxHp' | 'maxMp' | 'maxSp' | 'spellPower';

export const STAT_KEYS: readonly StatKey[] = ['damage', 'armor', 'fireDmg', 'frostDmg', 'lifeSteal', 'moveSpeed', 'stealth', 'manaRegen', 'critChance', 'maxHp', 'maxMp', 'maxSp', 'spellPower'];

export interface Affix { id: string; value: number; text: string }

export interface Item {
  uid: string;
  baseId: string;
  name: string;
  slot?: Slot;
  kind: ItemKind;
  weapon?: WeaponKind;
  rarity: Rarity;
  level: number;
  damage?: number;
  armor?: number;
  affixes: Affix[];
  /** value of ONE unit in gold */
  value: number;
  stack?: number;
  desc?: string;
  /** color hex for the 3D model */
  tint?: number;
  /** legendary effect id (see UNIQUE_EFFECTS) */
  unique?: string;
  /** consumables: restored amounts */
  potency?: { hp?: number; mp?: number; sp?: number };
  /** tomes: spell id learned when read */
  spell?: string;
}

/**
 * Totals of equipped gear. Percent stats (critChance, lifeSteal, moveSpeed, spellPower) are in percent units
 * (5 = 5%). manaRegen is MP per second added to base regen.
 */
export type Stats = Record<StatKey, number> & { uniques: string[]; weapon: WeaponKind | null };

export const RARITY_COLORS: Record<Rarity, string> = { common: '#9d9d9d', magic: '#4f8cff', rare: '#ffd34f', legendary: '#ff8c1a' };
export const RARITY_NAMES: Record<Rarity, string> = { common: '일반', magic: '마법', rare: '희귀', legendary: '전설' };

/** Legendary effect ids the game reads from Stats.uniques. */
export const UNIQUE_EFFECTS = {
  igniteOnHit: '적중 시 대상에 불을 붙인다',
  sneakDouble: '은신 공격 피해가 추가로 두 배',
  spellCost30: '주문 마나 비용 30% 감소',
  blockHeal: '완벽한 막기 시 체력 15 회복',
  silentArrows: '화살이 소리 없이 날아가 맞은 적 외에는 깨지 않는다',
  killMana: '적을 쓰러뜨리면 마나 20 회복',
} as const;

export const TWO_HANDED: readonly WeaponKind[] = ['greatsword', 'bow', 'staff'];

/** Handling per weapon kind: reach (m), swing speed multiplier, which skill it trains. */
export const WEAPON_PROFILES: Record<WeaponKind, { range: number; speed: number; skill: 'blade' | 'archery' | 'destruction'; twoHanded: boolean; sneakBonus: number }> = {
  sword: { range: 2.3, speed: 1, skill: 'blade', twoHanded: false, sneakBonus: 1 },
  axe: { range: 2.3, speed: 0.85, skill: 'blade', twoHanded: false, sneakBonus: 1 },
  greatsword: { range: 2.9, speed: 0.7, skill: 'blade', twoHanded: true, sneakBonus: 1 },
  dagger: { range: 1.7, speed: 1.35, skill: 'blade', twoHanded: false, sneakBonus: 1.5 },
  bow: { range: 60, speed: 1, skill: 'archery', twoHanded: true, sneakBonus: 1 },
  staff: { range: 2.4, speed: 0.9, skill: 'destruction', twoHanded: true, sneakBonus: 1 },
};

let uidSeq = 0;
/** Globally unique id that also stays unique across save/reload sessions. */
export function nextUid(): string {
  uidSeq = (uidSeq + 1) % 1679616;
  return `i${Date.now().toString(36)}${uidSeq.toString(36).padStart(4, '0')}${Math.floor(Math.random() * 46656).toString(36)}`;
}

const RARITY_STAT_MULT: Record<Rarity, number> = { common: 1, magic: 1.08, rare: 1.18, legendary: 1.3 };
const RARITY_VALUE_MULT: Record<Rarity, number> = { common: 1, magic: 2.2, rare: 4.5, legendary: 10 };

function scaleDamage(base: number, level: number, rarity: Rarity) {
  return Math.round(base * (1 + 0.12 * (level - 1)) * RARITY_STAT_MULT[rarity]);
}
function scaleArmor(base: number, level: number, rarity: Rarity) {
  return Math.round(base * (1 + 0.1 * (level - 1)) * RARITY_STAT_MULT[rarity]);
}
function affixValue(def: AffixDef, level: number, roll: number): number {
  const raw = (def.min + (def.max - def.min) * roll) + def.perLevel * (level - 1);
  return Math.max(1, Math.round(raw));
}
function affixText(def: AffixDef, v: number) { return def.fmt.replace('{v}', String(v)); }

function inherentAffixes(base: ItemBase): Affix[] {
  if (!base.stats) return [];
  return Object.entries(base.stats).map(([stat, v]) => ({ id: `base_${stat}`, value: v as number, text: STAT_TEXT[stat as StatKey].replace('{v}', String(v)) }));
}

const STAT_TEXT: Record<StatKey, string> = {
  damage: '피해 {v}', armor: '방어도 {v}', fireDmg: '화염 피해 {v}', frostDmg: '냉기 피해 {v}', lifeSteal: '생명력 흡수 {v}%',
  moveSpeed: '이동 속도 {v}%', stealth: '은신 {v}', manaRegen: '마나 재생 {v}/초', critChance: '치명타 확률 {v}%',
  maxHp: '최대 체력 {v}', maxMp: '최대 마나 {v}', maxSp: '최대 기력 {v}', spellPower: '주문 위력 {v}%',
};

export interface MakeOpts { level?: number; rarity?: Rarity; count?: number }

/** Build a fixed item from a base id or a unique id (e.g. 'u_malrec_shield'). Throws on unknown id. */
export function makeItem(baseId: string, opts: MakeOpts = {}): Item {
  const level = Math.max(1, Math.floor(opts.level ?? 1));
  const u = UNIQUES.find(x => x.id === baseId);
  if (u) return buildUnique(u, level);
  const base = ITEM_BASES[baseId];
  if (!base) throw new Error(`unknown item base: ${baseId}`);
  const rarity: Rarity = base.kind === 'equip' ? (opts.rarity ?? 'common') : 'common';
  const item: Item = {
    uid: nextUid(), baseId, name: base.name, kind: base.kind, rarity, level, affixes: [], value: 0,
  };
  if (base.slot) item.slot = base.slot;
  if (base.weapon) item.weapon = base.weapon;
  if (base.damage !== undefined) item.damage = scaleDamage(base.damage, level, rarity);
  if (base.armor !== undefined) item.armor = scaleArmor(base.armor, level, rarity);
  if (base.desc) item.desc = base.desc;
  if (base.tint !== undefined) item.tint = base.tint;
  if (base.potency) item.potency = { ...base.potency };
  if (base.spell) item.spell = base.spell;
  if (base.kind !== 'equip') item.stack = Math.max(1, Math.floor(opts.count ?? 1));
  item.affixes = inherentAffixes(base);
  if (base.kind === 'equip' && (rarity === 'magic' || rarity === 'rare')) {
    // deterministic-enough filler affixes for fixed rare/magic items (shop rewards)
    const pseudo = { next: seededFrom(baseId + level + rarity) };
    addRandomAffixes(item, base, rarity === 'magic' ? 1 : 2, level, pseudo);
  }
  item.value = itemValue(item);
  return item;
}

function seededFrom(s: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return () => { h = Math.imul(h ^ (h >>> 15), 2246822507); h ^= h >>> 13; return ((h >>> 0) % 100000) / 100000; };
}

function buildUnique(u: UniqueDef, level: number): Item {
  const base = ITEM_BASES[u.base];
  const item: Item = {
    uid: nextUid(), baseId: u.id, name: u.name, kind: 'equip', slot: base.slot, rarity: 'legendary', level,
    affixes: [...inherentAffixes(base)], value: 0, unique: u.effect, desc: u.desc, tint: u.tint,
  };
  if (base.weapon) item.weapon = base.weapon;
  if (base.damage !== undefined) item.damage = scaleDamage(base.damage, level, 'legendary');
  if (base.armor !== undefined) item.armor = scaleArmor(base.armor, level, 'legendary');
  for (const a of u.affixes) {
    const def = AFFIXES.find(d => d.id === a.id);
    const v = Math.round(a.value * (1 + 0.08 * (level - 1)));
    item.affixes.push({ id: a.id, value: v, text: def ? affixText(def, v) : `${a.id} ${v}` });
  }
  item.affixes.push({ id: 'unique', value: 0, text: u.effectText });
  item.value = itemValue(item);
  return item;
}

function affixFits(def: AffixDef, base: ItemBase): boolean {
  if (!base.slot || !def.slots.includes(base.slot)) return false;
  if (base.slot === 'weapon' && def.weaponKinds && (!base.weapon || !def.weaponKinds.includes(base.weapon))) return false;
  return true;
}

function addRandomAffixes(item: Item, base: ItemBase, n: number, level: number, rng: { next(): number }) {
  const pool = AFFIXES.filter(d => affixFits(d, base));
  const usedStats = new Set<StatKey>();
  const chosen: AffixDef[] = [];
  let guard = 0;
  while (chosen.length < n && guard++ < 50 && pool.length) {
    const d = pool[Math.floor(rng.next() * pool.length)];
    if (usedStats.has(d.stat)) continue;
    // keep at most one prefix and one suffix name part, others are stat-only
    usedStats.add(d.stat);
    chosen.push(d);
  }
  for (const d of chosen) {
    const v = affixValue(d, level, rng.next());
    item.affixes.push({ id: d.id, value: v, text: affixText(d, v) });
  }
  const prefix = chosen.find(d => d.part === 'prefix');
  const suffix = chosen.find(d => d.part === 'suffix');
  item.name = [suffix?.label, prefix?.label, ITEM_BASES[item.baseId].name].filter(Boolean).join(' ');
}

/** Chance thresholds for rarities at an item level with a boost (0 = trash mob, ~0.6 boss, 1 = guaranteed-feel). */
export function rarityOdds(level: number, boost = 0): Record<Rarity, number> {
  const L = Math.max(1, level);
  let legendary = Math.min(0.25, 0.003 + 0.002 * L + 0.04 * boost);
  let rare = Math.min(0.4, 0.04 + 0.008 * L + 0.18 * boost);
  let magic = Math.min(0.6, 0.2 + 0.015 * L + 0.25 * boost);
  const total = legendary + rare + magic;
  if (total > 0.95) { const k = 0.95 / total; legendary *= k; rare *= k; magic *= k; }
  return { legendary, rare, magic, common: 1 - legendary - rare - magic };
}

export function rollRarity(rng: { next(): number }, level: number, boost = 0): Rarity {
  const o = rarityOdds(level, boost);
  const r = rng.next();
  if (r < o.legendary) return 'legendary';
  if (r < o.legendary + o.rare) return 'rare';
  if (r < o.legendary + o.rare + o.magic) return 'magic';
  return 'common';
}

export interface GenOpts { level: number; rarityBoost?: number; slot?: Slot; kind?: WeaponKind; minRarity?: Rarity }

/** Random equipment. Deterministic for a given rng state (uid aside). */
export function generateItem(rng: Rng | { next(): number }, opts: GenOpts): Item {
  const level = Math.max(1, Math.floor(opts.level));
  const matches = (b: ItemBase) => b.kind === 'equip' && !b.noDrop
    && (!opts.slot || b.slot === opts.slot) && (!opts.kind || b.weapon === opts.kind);
  let bases = Object.values(ITEM_BASES).filter(b => matches(b) && (b.minLevel ?? 1) <= level + 1);
  if (!bases.length) bases = Object.values(ITEM_BASES).filter(matches);
  if (!bases.length) bases = [ITEM_BASES.rusty_sword];
  let rarity = rollRarity(rng, level, opts.rarityBoost ?? 0);
  if (opts.minRarity && RARITIES.indexOf(rarity) < RARITIES.indexOf(opts.minRarity)) rarity = opts.minRarity;
  if (rarity === 'legendary') {
    const us = UNIQUES.filter(u => matches(ITEM_BASES[u.base]));
    if (us.length) return buildUnique(us[Math.floor(rng.next() * us.length)], level);
    rarity = 'rare';
  }
  const base = bases[Math.floor(rng.next() * bases.length)];
  const item: Item = {
    uid: nextUid(), baseId: base.id, name: base.name, kind: 'equip', rarity, level,
    affixes: inherentAffixes(base), value: 0,
  };
  if (base.slot) item.slot = base.slot;
  if (base.weapon) item.weapon = base.weapon;
  if (base.damage !== undefined) item.damage = scaleDamage(base.damage, level, rarity);
  if (base.armor !== undefined) item.armor = scaleArmor(base.armor, level, rarity);
  if (base.tint !== undefined) item.tint = base.tint;
  if (base.desc) item.desc = base.desc;
  if (rarity === 'magic') addRandomAffixes(item, base, 1, level, rng);
  else if (rarity === 'rare') addRandomAffixes(item, base, rng.next() < 0.5 ? 2 : 3, level, rng);
  item.value = itemValue(item);
  return item;
}

/** Gold value of one unit. */
export function itemValue(item: Item): number {
  const u = UNIQUES.find(x => x.id === item.baseId);
  const base = u ? ITEM_BASES[u.base] : ITEM_BASES[item.baseId];
  const baseValue = base ? base.value : Math.max(1, item.value);
  if (item.kind !== 'equip') return baseValue;
  const lvl = 1 + 0.15 * (Math.max(1, item.level) - 1);
  const affixBonus = item.affixes.filter(a => !a.id.startsWith('base_') && a.id !== 'unique').length * 6;
  return Math.max(1, Math.round(baseValue * lvl * RARITY_VALUE_MULT[item.rarity] + affixBonus * lvl));
}

/** Merchant sells to the player. priceMult < 1 is in the player's favor (달변가 0.8). */
export function buyPrice(item: Item, speechLevel: number, priceMult = 1): number {
  const v = itemValue(item);
  const s = Math.min(100, Math.max(0, speechLevel));
  return Math.max(1, Math.round(v * (1.25 - s / 400) * priceMult));
}

/** Merchant buys from the player: ~40% of value, improved by speech and priceMult. */
export function sellPrice(item: Item, speechLevel: number, priceMult = 1): number {
  if (item.kind === 'quest') return 0;
  const v = itemValue(item);
  const s = Math.min(100, Math.max(0, speechLevel));
  const raw = Math.round((v * (0.4 + s / 500)) / Math.max(0.1, priceMult));
  return Math.max(item.value > 0 ? 1 : 0, Math.min(raw, Math.floor(buyPrice(item, speechLevel, priceMult) * 0.9)));
}

export const FIST_DAMAGE = 3;

export function emptyStats(): Stats {
  const s = { uniques: [] as string[], weapon: null as WeaponKind | null } as Stats;
  for (const k of STAT_KEYS) s[k] = 0;
  return s;
}

function affixStat(id: string): StatKey | undefined {
  if (id.startsWith('base_')) return id.slice(5) as StatKey;
  return AFFIXES.find(a => a.id === id)?.stat;
}

export function aggregateStats(equipped: Partial<Record<Slot, Item | null>>): Stats {
  const s = emptyStats();
  for (const slot of SLOTS) {
    const it = equipped[slot];
    if (!it) continue;
    if (slot === 'weapon') { s.damage += it.damage ?? 0; s.weapon = it.weapon ?? null; }
    s.armor += it.armor ?? 0;
    for (const a of it.affixes) {
      const k = affixStat(a.id);
      if (k && STAT_KEYS.includes(k)) s[k] += a.value;
    }
    if (it.unique && !s.uniques.includes(it.unique)) s.uniques.push(it.unique);
  }
  if (!equipped.weapon) s.damage += FIST_DAMAGE;
  return s;
}

/** Roll a loot table. Gold is returned as an item with baseId 'gold' (stack = amount); addItem puts it in the purse. */
export function rollLoot(rng: Rng | { next(): number }, tableId: string, level: number): Item[] {
  const t = LOOT_TABLES[tableId];
  if (!t) return [];
  const out: Item[] = [];
  const ri = (a: number, b: number) => a + Math.floor(rng.next() * (b - a + 1));
  if (t.gold) {
    const g = Math.round(ri(t.gold[0], t.gold[1]) * (1 + 0.1 * (Math.max(1, level) - 1)));
    if (g > 0) out.push(makeItem('gold', { count: g }));
  }
  for (const d of t.drops) {
    if (rng.next() >= d.chance) continue;
    if (d.equip) out.push(generateItem(rng, { level, ...d.equip }));
    else if (d.baseId) {
      const count = d.count ? ri(d.count[0], d.count[1]) : 1;
      out.push(makeItem(d.baseId, { level, count }));
    }
  }
  return out;
}
