/** Damage formula and action timings (DESIGN R-02). Pure. */
export interface DamageInput {
  base: number;
  skillLevel: number;
  mult?: number;
  critChance?: number;
  critMult?: number;
  armor?: number;
  blocking?: boolean;
  sneak?: boolean;
  sneakMult?: number;
  /** 0..1 resist, negative = weakness */
  resist?: number;
  rng: { next(): number };
}
export interface DamageResult { amount: number; crit: boolean; blocked: boolean }

export const BLOCK_REDUCTION = 0.7;
export const DEFAULT_SNEAK_MULT = 3;
export const DEFAULT_CRIT_MULT = 1.5;

export function computeDamage(o: DamageInput): DamageResult {
  let dmg = Math.max(0, o.base) * (1 + Math.max(0, o.skillLevel) / 100) * (o.mult ?? 1);
  let crit = false;
  if (o.critChance && o.critChance > 0 && o.rng.next() < o.critChance) {
    crit = true;
    dmg *= o.critMult ?? DEFAULT_CRIT_MULT;
  }
  if (o.sneak) dmg *= o.sneakMult ?? DEFAULT_SNEAK_MULT;
  if (o.resist) dmg *= 1 - Math.min(0.95, o.resist);
  const armor = Math.max(0, o.armor ?? 0);
  if (armor > 0) dmg *= 1 - armor / (armor + 100);
  const blocked = !!o.blocking;
  if (blocked) dmg *= 1 - BLOCK_REDUCTION;
  return { amount: Math.max(1, Math.round(dmg)), crit, blocked };
}

export type ActionId = 'attack1' | 'attack2' | 'attack3' | 'heavy' | 'roll' | 'cast' | 'bow';
export interface ActionTiming {
  /** seconds before the hit frame */
  windup: number;
  /** seconds the hitbox / i-frames are live */
  active: number;
  /** seconds before the next action can start */
  recovery: number;
  /** weapon reach multiplier or i-frame note */
  note?: string;
}

export const ACTIONS: Record<ActionId, ActionTiming> = {
  attack1: { windup: 0.12, active: 0.12, recovery: 0.22 },
  attack2: { windup: 0.12, active: 0.12, recovery: 0.24 },
  attack3: { windup: 0.2, active: 0.16, recovery: 0.42, note: '3연타 마무리: 피해 ×1.4, 넉백' },
  heavy: { windup: 0.45, active: 0.18, recovery: 0.5, note: '피해 ×2.2, 적 비틀거림' },
  roll: { windup: 0, active: 0.32, recovery: 0.18, note: 'active = 무적 시간 (구르기 달인 ×rollIFrameMult)' },
  cast: { windup: 0.25, active: 0.1, recovery: 0.3 },
  bow: { windup: 0.55, active: 0.05, recovery: 0.25, note: 'windup = 최대 당김 시간' },
};

/** Damage multipliers per action for melee. */
export const ACTION_DAMAGE_MULT: Record<ActionId, number> = {
  attack1: 1, attack2: 1.1, attack3: 1.4, heavy: 2.2, roll: 0, cast: 1, bow: 1,
};

export type StaminaAction = ActionId | 'block' | 'sprint' | 'jump';

const STAMINA: Record<StaminaAction, number> = {
  attack1: 8, attack2: 8, attack3: 12, heavy: 24, roll: 20, cast: 0, bow: 10,
  /** per blocked hit */
  block: 12,
  /** per second */
  sprint: 14,
  jump: 10,
};

/** Stamina cost per action (sprint = per second, block = per blocked hit). */
export function staminaCost(action: StaminaAction): number {
  return STAMINA[action];
}

/** Stamina regen per second (paused ~0.8s after spending). */
export const STAMINA_REGEN = 22;
export const MANA_REGEN = 3;
/** Perfect block window (seconds after raising the guard). */
export const PERFECT_BLOCK_WINDOW = 0.2;
