// 정예: which monsters rise with a name, and what the name does to them. Pure: no three.js, no DOM.
// The modifiers themselves are data (data/elites.ts).
import { ELITE_MODS, ELITE_MAP, type EliteMod } from '../data/elites';
import type { Rng } from './rng';

export interface EliteCtx {
  /** the monster's level as it spawns */
  level: number;
  night: boolean;
  /** underground */
  dungeon: boolean;
  /** bosses are never elite */
  boss: boolean;
  /** harmless animals are never elite */
  passive?: boolean;
}

export const ELITE_BASE_CHANCE = 0.04;
export const ELITE_PER_LEVEL = 0.012;
export const ELITE_NIGHT_BONUS = 0.06;
export const ELITE_DUNGEON_BONUS = 0.1;
export const ELITE_MAX_CHANCE = 0.45;
/** a second name only from this level on, and then for this share of elites (more at night and underground) */
export const ELITE_SECOND_LEVEL = 5;
export const ELITE_SECOND_SHARE = 0.2;
export const ELITE_SECOND_MAX = 0.45;

/** Caps on what names can do together, so two names never make a wall of health. */
export const ELITE_HP_CAP = 2.6;
export const ELITE_DAMAGE_CAP = 1.5;
export const ELITE_SPEED_CAP = 1.45;
export const ELITE_XP_CAP = 3;
export const ELITE_LOOT_CAP = 0.6;
export const ELITE_RESIST_CAP = 0.4;

const num = (v: number): number => (Number.isFinite(v) ? v : 0);

/** Chance that a monster spawns elite: 4% at level 1, +1.2% a level above it, +6% at night, +10% underground, at most 45%. Never bosses or harmless animals. */
export function eliteChance(ctx: EliteCtx): number {
  if (ctx.boss || ctx.passive) return 0;
  const level = Math.max(1, num(ctx.level));
  const c = ELITE_BASE_CHANCE + ELITE_PER_LEVEL * (level - 1) + (ctx.night ? ELITE_NIGHT_BONUS : 0) + (ctx.dungeon ? ELITE_DUNGEON_BONUS : 0);
  return Math.min(ELITE_MAX_CHANCE, Math.max(0, c));
}

/** Chance that an elite carries a second name. */
export function secondModChance(ctx: EliteCtx): number {
  if (ctx.boss || ctx.passive || num(ctx.level) < ELITE_SECOND_LEVEL) return 0;
  const c = ELITE_SECOND_SHARE + 0.02 * (num(ctx.level) - ELITE_SECOND_LEVEL) + (ctx.night ? 0.05 : 0) + (ctx.dungeon ? 0.05 : 0);
  return Math.min(ELITE_SECOND_MAX, c);
}

/** The names a monster of this level may carry, optionally next to ones it already has. */
export function eligibleMods(level: number, taken: readonly EliteMod[] = []): EliteMod[] {
  return ELITE_MODS.filter((m) =>
    (m.minLevel ?? 1) <= level
    && !taken.some((t) => t.id === m.id || t.excludes?.includes(m.id) || m.excludes?.includes(t.id)));
}

function pickWeighted(rng: Rng, mods: readonly EliteMod[]): EliteMod | null {
  if (!mods.length) return null;
  const total = mods.reduce((s, m) => s + (m.weight ?? 1), 0);
  let roll = rng.next() * total;
  for (const m of mods) { roll -= m.weight ?? 1; if (roll < 0) return m; }
  return mods[mods.length - 1];
}

/**
 * Rolls a spawning monster's names: none (most of the time), one, or rarely two.
 * Draws from `rng` in a fixed order: one number for "elite at all" (always), then, only for an elite,
 * one for which name, one for "a second name", and one more for which.
 */
export function rollElite(rng: Rng, ctx: EliteCtx): EliteMod[] {
  const chance = eliteChance(ctx);
  if (chance <= 0) return [];
  if (rng.next() >= chance) return [];
  const level = Math.max(1, num(ctx.level));
  const first = pickWeighted(rng, eligibleMods(level));
  if (!first) return [];
  const out = [first];
  if (rng.next() < secondModChance(ctx)) {
    const second = pickWeighted(rng, eligibleMods(level, out));
    if (second) out.push(second);
  }
  return out;
}

export interface EliteBase { hp: number; damage: number; speed: number }

/** Health, damage and speed with the names applied (multiplied together, then capped; health rounded). */
export function eliteStats(base: EliteBase, mods: readonly EliteMod[]): EliteBase {
  let hp = 1, damage = 1, speed = 1;
  for (const m of mods) { hp *= m.hpMult; damage *= m.damageMult; speed *= m.speedMult; }
  hp = Math.min(ELITE_HP_CAP, hp); damage = Math.min(ELITE_DAMAGE_CAP, damage); speed = Math.min(ELITE_SPEED_CAP, speed);
  return {
    hp: Math.max(1, Math.round(num(base.hp) * hp)),
    damage: Math.round(num(base.damage) * damage * 10) / 10,
    speed: Math.round(num(base.speed) * speed * 100) / 100,
  };
}

/** The names alone, for the line above the health bar: '불타는 · 재빠른'. Empty for an ordinary monster. */
export function eliteEpithet(mods: readonly EliteMod[]): string {
  return mods.map((m) => m.name).join(' · ');
}

/** '재빠른 걸귀', '불타는 재빠른 걸귀'. An ordinary monster keeps its name. */
export function eliteName(baseName: string, mods: readonly EliteMod[]): string {
  return mods.length ? `${mods.map((m) => m.name).join(' ')} ${baseName}` : baseName;
}

/** Added to the rarity boost of what it drops (0 for an ordinary monster, at most 0.6). */
export function eliteLootBoost(mods: readonly EliteMod[]): number {
  return Math.min(ELITE_LOOT_CAP, Math.round(mods.reduce((s, m) => s + m.lootBoost, 0) * 100) / 100);
}

/** Multiplier on the skill XP for killing it (1 for an ordinary monster, at most 3). */
export function eliteXpMult(mods: readonly EliteMod[]): number {
  return Math.min(ELITE_XP_CAP, Math.round(mods.reduce((p, m) => p * m.xpMult, 1) * 100) / 100);
}

/** Share of every wound it shrugs off, 0..0.4 (names stack like layers, not sums). */
export function eliteResist(mods: readonly EliteMod[]): number {
  const through = mods.reduce((p, m) => p * (1 - Math.min(1, Math.max(0, m.resist ?? 0))), 1);
  return Math.min(ELITE_RESIST_CAP, Math.round((1 - through) * 100) / 100);
}

/** How many lesser ones it leaves on death (0 = none). The lesser ones are ordinary: they never split again. */
export function eliteSplit(mods: readonly EliteMod[]): number {
  return mods.reduce((n, m) => Math.max(n, m.split ?? 0), 0);
}

/** What its blows leave on the wanderer, each once. */
export function eliteOnHit(mods: readonly EliteMod[]): NonNullable<EliteMod['onHit']>[] {
  const out: NonNullable<EliteMod['onHit']>[] = [];
  for (const m of mods) if (m.onHit && !out.includes(m.onHit)) out.push(m.onHit);
  return out;
}

/** Aura and name colour: the first name's. `null` for an ordinary monster. */
export function eliteColor(mods: readonly EliteMod[]): number | null {
  return mods.length ? mods[0].color : null;
}

/** Health and damage of each lesser one a splitting elite leaves, from the plain monster's own numbers. */
export function splitStats(base: EliteBase): EliteBase {
  return { hp: Math.max(1, Math.round(num(base.hp) * 0.35)), damage: Math.round(num(base.damage) * 0.6 * 10) / 10, speed: Math.round(num(base.speed) * 1.1 * 100) / 100 };
}

/** Names by id, for a save or a debug spawn; unknown ids are dropped. */
export function elitesById(ids: readonly string[]): EliteMod[] {
  const out: EliteMod[] = [];
  for (const id of ids) { const m = ELITE_MAP[id]; if (m && !out.includes(m)) out.push(m); }
  return out;
}
