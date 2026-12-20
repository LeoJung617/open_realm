/** Spell cost / power rules. Spell content lives in src/data/spells.ts. */
import type { SkillId } from './progression';
import { perkMods } from './perks';
import { SPELLS } from '../data/spells';

export type SpellKind = 'projectile' | 'nova' | 'chain' | 'heal' | 'ward';
export type Element = 'fire' | 'frost' | 'shock' | 'holy';

export interface SpellDef {
  id: string;
  name: string;
  skill: Extract<SkillId, 'destruction' | 'restoration'>;
  kind: SpellKind;
  manaCost: number;
  /** seconds */
  cooldown: number;
  baseDamage?: number;
  heal?: number;
  /** AoE radius (m) — nova size, heal-aura size, explode radius with 폭발 화염구 */
  radius?: number;
  /** projectile speed m/s */
  speed?: number;
  /** max targeting range (m) */
  range?: number;
  /** effect duration (s): slow/freeze/ward */
  duration?: number;
  element?: Element;
  /** sets the ground on fire / ignites the target */
  ignites?: boolean;
  /** ward: damage absorbed per mana point */
  absorbPerMana?: number;
  /** needs this perk OR a learned tome (spell id in known list) */
  requiresPerk?: string;
  desc: string;
  icon: string;
}

/** Mana cost after perks (마나 순환) and legendary effects (별빛 지팡이). */
export function spellCost(spell: SpellDef, perks: readonly string[], stats: { uniques?: readonly string[] } = {}): number {
  let c = spell.manaCost;
  if (spell.skill === 'restoration') c *= perkMods(perks).restorationCostMult;
  if (stats.uniques?.includes('spellCost30')) c *= 0.7;
  return Math.max(1, Math.round(c));
}

/** Raw spell damage before armor/resist (feed into computeDamage with skillLevel 0, or use as base with skill). */
export function spellDamage(spell: SpellDef, skillLevel: number, stats: { spellPower?: number; fireDmg?: number; frostDmg?: number }): number {
  let d = (spell.baseDamage ?? 0) * (1 + Math.max(0, skillLevel) / 100) * (1 + (stats.spellPower ?? 0) / 100);
  if (spell.element === 'fire') d += stats.fireDmg ?? 0;
  if (spell.element === 'frost') d += stats.frostDmg ?? 0;
  return Math.round(d);
}

export function healAmount(spell: SpellDef, skillLevel: number, stats: { spellPower?: number }): number {
  return Math.round((spell.heal ?? 0) * (1 + Math.max(0, skillLevel) / 80) * (1 + (stats.spellPower ?? 0) / 200));
}

/** Spells the player can cast: learned ones (starting + tomes) plus perk-granted ones. Unknown ids dropped. */
export function availableSpells(known: readonly string[], perks: readonly string[]): string[] {
  const out = known.filter(id => SPELLS[id]);
  for (const s of Object.values(SPELLS)) if (s.requiresPerk && perks.includes(s.requiresPerk) && !out.includes(s.id)) out.push(s.id);
  return out;
}
