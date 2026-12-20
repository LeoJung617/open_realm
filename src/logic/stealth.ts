/** Detection rules (DESIGN R-07). Pure. */
export interface DetectionInput {
  /** enemy's base sight/hearing range in meters */
  base: number;
  crouching: boolean;
  night: boolean;
  raining: boolean;
  stealthSkill: number;
  /** 그림자 걸음: multiplier applied only while crouching (perkMods.crouchDetectMult) */
  crouchDetectMult?: number;
  /** gear stealth stat, added to the skill */
  stealthBonus?: number;
  moving: boolean;
  sprinting: boolean;
  /** any extra multiplier (fog, torch, etc.) */
  extraMult?: number;
}

export const CROUCH_MULT = 0.5;
export const NIGHT_MULT = 0.6;
export const RAIN_MULT = 0.8;
export const SPRINT_MULT = 1.5;
export const STILL_MULT = 0.7;

/** base × crouch(0.5) × night(0.6) × rain(0.8) × (1 − stealth/200) × sprint 1.5 / still 0.7 */
export function detectionRange(o: DetectionInput): number {
  let r = Math.max(0, o.base);
  if (o.crouching) r *= CROUCH_MULT * (o.crouchDetectMult ?? 1);
  if (o.night) r *= NIGHT_MULT;
  if (o.raining) r *= RAIN_MULT;
  const stealth = Math.min(160, Math.max(-100, o.stealthSkill + (o.stealthBonus ?? 0)));
  r *= 1 - stealth / 200;
  if (o.sprinting) r *= SPRINT_MULT;
  else if (!o.moving) r *= STILL_MULT;
  r *= o.extraMult ?? 1;
  return Math.max(0.5, r);
}

export const AWARENESS_DECAY = 0.3;

/**
 * Awareness meter 0..1 (1 = detected). Fills while the player is inside `range` with line of sight —
 * fast when close (~0.4 s point-blank), slow at the edge (~3 s). Decays otherwise.
 */
export function updateAwareness(awareness: number, dt: number, distance: number, range: number, hasLineOfSight: boolean): number {
  let a = Number.isFinite(awareness) ? awareness : 0;
  if (hasLineOfSight && distance < range && range > 0) {
    const closeness = 1 - Math.max(0, distance) / range;
    a += (0.35 + 2.6 * closeness * closeness) * dt;
  } else {
    a -= AWARENESS_DECAY * dt;
  }
  return Math.min(1, Math.max(0, a));
}

export function isDetected(awareness: number): boolean {
  return awareness >= 1;
}
