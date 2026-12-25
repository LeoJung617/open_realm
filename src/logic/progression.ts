/** Use-based growth: skills rise by doing, skill-ups feed character level (Skyrim-like). */
export type SkillId = 'blade' | 'archery' | 'destruction' | 'restoration' | 'stealth' | 'speech' | 'athletics';

export const SKILL_IDS: readonly SkillId[] = ['blade', 'archery', 'destruction', 'restoration', 'stealth', 'speech', 'athletics'];

export const SKILL_NAMES: Record<SkillId, string> = {
  blade: '검술',
  archery: '궁술',
  destruction: '파괴 마법',
  restoration: '회복 마법',
  stealth: '은신',
  speech: '말솜씨',
  athletics: '체력 단련',
};

export const SKILL_MAX = 100;
export const SKILL_START = 5;

export interface SkillState { level: number; xp: number }

export interface ProgressState {
  skills: Record<SkillId, SkillState>;
  charLevel: number;
  charXp: number;
  perkPoints: number;
  attrPoints: number;
  perks: string[];
  maxHp: number;
  maxMp: number;
  maxSp: number;
  /** 탐사: the eighth use-based skill, kept outside SKILL_IDS (see logic/survey.ts). Absent in old saves. */
  survey?: SkillState;
}

/**
 * Skill XP granted per action. The game calls gainSkillXp(state, skill, XP_REWARDS.x).
 * "perSec" amounts are multiplied by dt by the caller.
 */
export const XP_REWARDS = {
  /** blade/archery: one landed weapon hit */
  hit: 5,
  /** extra on a kill (weapon or spell skill that dealt the blow) */
  killBonus: 8,
  /** alias of killBonus */
  kill: 8,
  /** destruction: a spell that damages at least one enemy */
  spellHit: 6,
  /** restoration: per point of HP actually healed (overheal gives nothing) */
  healPerHp: 0.12,
  /** same rate per 10 HP healed */
  healPer10: 1.2,
  /** restoration: ward absorbs a hit */
  wardBlock: 4,
  /** stealth: per second crouched & undetected within 25 m of a hostile */
  sneakPerSec: 1.2,
  /** stealth: landing a sneak attack */
  sneakAttack: 12,
  /** stealth: taking loot/shard from a guarded place undetected */
  silentLoot: 10,
  /** speech: each buy/sell transaction (scaled down for tiny trades by caller if wanted) */
  trade: 3,
  /** speech: successful persuade / intimidate / bribe check */
  persuade: 25,
  /** athletics: per second of sprinting */
  sprintPerSec: 0.9,
  /** athletics: a roll that avoids damage (i-frames used) */
  dodge: 3,
  /** blade: perfect block / riposte */
  block: 3,
} as const;

/** XP needed to go from `level` to `level+1`. ~6 hits at level 5, grows ~level^1.6. */
export function skillXpToNext(level: number): number {
  return Math.round(8 + 1.5 * Math.pow(Math.max(1, level), 1.6));
}

/** Character XP needed to go from `level` to `level+1`. 1→2 after ~3 early skill-ups. */
export function charXpToNext(level: number): number {
  return Math.round(16 + 7 * Math.pow(Math.max(0, level - 1), 1.35));
}

export function createProgress(): ProgressState {
  const skills = {} as Record<SkillId, SkillState>;
  for (const id of SKILL_IDS) skills[id] = { level: SKILL_START, xp: 0 };
  return { skills, charLevel: 1, charXp: 0, perkPoints: 0, attrPoints: 0, perks: [], maxHp: 100, maxMp: 60, maxSp: 100 };
}

export interface GainResult { skillUps: { skill: SkillId; level: number }[]; levelUps: number }

export function gainSkillXp(state: ProgressState, skill: SkillId, amount: number): GainResult {
  const result: GainResult = { skillUps: [], levelUps: 0 };
  const s = state.skills[skill];
  if (!s || !Number.isFinite(amount) || amount <= 0 || s.level >= SKILL_MAX) return result;
  s.xp += amount;
  while (s.level < SKILL_MAX && s.xp >= skillXpToNext(s.level)) {
    s.xp -= skillXpToNext(s.level);
    s.level += 1;
    result.skillUps.push({ skill, level: s.level });
    state.charXp += s.level;
    while (state.charXp >= charXpToNext(state.charLevel)) {
      state.charXp -= charXpToNext(state.charLevel);
      state.charLevel += 1;
      state.perkPoints += 1;
      state.attrPoints += 1;
      result.levelUps += 1;
    }
  }
  if (s.level >= SKILL_MAX) s.xp = 0;
  return result;
}

/** Spend one attribute point: +10 to max HP / MP / SP. */
export function spendAttr(state: ProgressState, which: 'hp' | 'mp' | 'sp'): boolean {
  if (state.attrPoints <= 0) return false;
  state.attrPoints -= 1;
  if (which === 'hp') state.maxHp += 10;
  else if (which === 'mp') state.maxMp += 10;
  else state.maxSp += 10;
  return true;
}

/** Progress fraction (0..1) toward the next skill level, for UI bars. */
export function skillProgress(s: SkillState): number {
  return s.level >= SKILL_MAX ? 1 : Math.min(1, s.xp / skillXpToNext(s.level));
}

/** Weapon/spell hit XP scaled by the target's level, so mid-game fights don't feel like a grind. */
export function hitXp(enemyLevel: number, base: number = XP_REWARDS.hit): number {
  return base * (1 + 0.15 * Math.max(0, (Number.isFinite(enemyLevel) ? enemyLevel : 1) - 1));
}
