/** 유물: collectible finds with a lasting effect (W2.2). STUB — the data owner fills RELICS. */

/** Additive unless noted. Applied on top of equipment stats by the game. */
export interface RelicMods {
  maxHp?: number; maxMp?: number; maxSp?: number;
  armor?: number;
  /** percent */
  moveSpeed?: number; critChance?: number; lifeSteal?: number; spellPower?: number; goldFind?: number; senseRadius?: number;
  stealth?: number;
  manaRegen?: number;
  /** multiplies shop prices (0.9 = 10% cheaper) */
  priceMult?: number;
  /** 0..1 extra visibility at night */
  nightSight?: number;
  /** seconds added to the roll's invulnerability */
  rollIFrames?: number;
}

export interface RelicDef {
  id: string;
  name: string;
  /** pixel glyph id (see ui/icons) */
  icon: string;
  /** 2-4 sentences of story */
  lore: string;
  /** one line: what it does */
  effectText: string;
  mods: RelicMods;
}

export const RELICS: RelicDef[] = [];

export const RELIC_MAP: Record<string, RelicDef> = Object.fromEntries(RELICS.map((r) => [r.id, r]));
