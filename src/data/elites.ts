/** 정예 수식어: a named twist on an ordinary monster. STUB — the data owner fills ELITE_MODS. */
export interface EliteMod {
  id: string;
  /** prefix shown before the monster name, e.g. '재빠른' */
  name: string;
  desc: string;
  /** aura / name colour */
  color: number;
  hpMult: number; damageMult: number; speedMult: number; xpMult: number;
  /** added to the rarity boost of its drops */
  lootBoost: number;
  onHit?: 'burn' | 'chill' | 'leech' | 'shock';
  /** damage it shrugs off, 0..1 */
  resist?: number;
  /** splits into this many lesser ones on death */
  split?: number;
}

export const ELITE_MODS: EliteMod[] = [];
