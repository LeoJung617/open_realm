/** Buried things, treasure maps, old stones and shrines. STUB — the data owner fills these. */
import type { RelicMods } from './relics';

export interface DigLoot {
  relic?: string;
  /** LOOT_TABLES id */
  table?: string;
  gold?: [number, number];
  /** item base id */
  item?: string;
  level?: number;
}

export interface DigSite {
  id: string;
  x: number; z: number;
  /** hidden sites show no mound until a survey pulse (V) or a treasure map reveals them */
  hidden: boolean;
  /** 1..3: multiplies dig time */
  depth: 1 | 2 | 3;
  loot: DigLoot;
  /** enemy id that claws its way out when the spade strikes */
  ambush?: string;
  poi?: string;
}

export interface TreasureMapDef { id: string; name: string; hint: string; site: string }

export interface LoreStone { id: string; x: number; z: number; title: string; text: string; revealsSite?: string; poi?: string }

export interface BoonDef { id: string; name: string; desc: string; mods: RelicMods }
export interface ShrineDef { id: string; x: number; z: number; name: string; text: string; boons: BoonDef[]; poi?: string }

export const DIG_SITES: DigSite[] = [];
export const TREASURE_MAPS: TreasureMapDef[] = [];
export const LORE_STONES: LoreStone[] = [];
export const SHRINES: ShrineDef[] = [];
