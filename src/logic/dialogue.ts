/** Data-driven dialogue graphs with speech checks (DESIGN R-05). Pure; content in src/data/dialogues.ts. */
import { hasFlag, type Flags } from './flags';
import type { SkillId, ProgressState } from './progression';
import { XP_REWARDS, gainSkillXp, SKILL_NAMES } from './progression';
import { perkMods } from './perks';
import type { Rarity } from './items';
import { makeItem } from './items';
import type { Inventory } from './inventory';
import { addItem, removeByBase, countOf } from './inventory';
import type { QuestLog } from './quests';
import { startQuest, setStage, completeQuest, shardCount, syncMainQuest } from './quests';
import { QUESTS } from '../data/quests';
import { msg } from '../data/strings';

export type Condition =
  | { hasFlag: string }
  | { notFlag: string }
  | { gold: number }
  | { hasItem: string; count?: number }
  | { notItem: string }
  | { questStage: { quest: string; stage: string } }
  | { questActive: string }
  | { questDone: string }
  | { questNotStarted: string }
  | { skill: { id: SkillId; min: number } }
  | { perk: string }
  /** at least n crown shards */
  | { shards: number };

export type Effect =
  | { setFlag: string }
  | { clearFlag: string }
  | { giveItem: string; count?: number; rarity?: Rarity; level?: number }
  | { takeItem: string; count?: number }
  | { giveGold: number }
  | { takeGold: number }
  | { startQuest: string }
  | { setStage: { quest: string; stage: string } }
  | { completeQuest: string }
  /** adds item crown_shard_N and sets flag shardN */
  | { giveShard: 1 | 2 | 3 }
  /** enemy id of the boss / npc to fight (ends the dialogue) */
  | { startFight: string }
  | { openShop: string }
  | { skillXp: { id: SkillId; amount: number } }
  | { end: true }
  | { ally: string };

export type CheckKind = 'persuade' | 'intimidate' | 'bribe';

export interface Choice {
  text: string;
  next?: string;
  check?: { kind: CheckKind; difficulty: number; cost?: number };
  failNext?: string;
  cond?: Condition[];
  /** applied only if the check (if any) succeeds */
  effects?: Effect[];
}

export interface DialogueNode { id: string; speaker: string; text: string; choices: Choice[]; effects?: Effect[] }

export interface Dialogue {
  id: string;
  /** a node id, or the first entry whose conditions all pass (empty cond = always) */
  start: string | { cond: Condition[]; node: string }[];
  nodes: Record<string, DialogueNode>;
}

export interface DialogueCtx {
  flags: Flags;
  gold: number;
  items: (baseId: string) => number;
  /** undefined = not started, 'done' = completed (use questStageOf from quests.ts) */
  questStage: (quest: string) => string | undefined;
  skill: (id: SkillId) => number;
  perks: readonly string[];
}

export const CHECK_NAMES: Record<CheckKind, string> = { persuade: '설득', intimidate: '위협', bribe: '뇌물' };

/** Success chance 0.05..0.95: 50% at speech = difficulty, ~95% at difficulty+18 or more. Bribes always work if paid. */
export function checkChance(kind: CheckKind, speechLevel: number, difficulty: number, bonus = 0): number {
  if (kind === 'bribe') return 1;
  const p = 0.5 + (speechLevel + bonus - difficulty) / 40;
  return Math.min(0.95, Math.max(0.05, p));
}

function checkBonus(kind: CheckKind, perks: readonly string[]): number {
  const m = perkMods(perks);
  return kind === 'persuade' ? m.persuadeBonus : kind === 'intimidate' ? m.intimidateBonus : 0;
}

export function evalCondition(c: Condition, ctx: DialogueCtx): boolean {
  if ('hasFlag' in c) return hasFlag(ctx.flags, c.hasFlag);
  if ('notFlag' in c) return !hasFlag(ctx.flags, c.notFlag);
  if ('gold' in c) return ctx.gold >= c.gold;
  if ('hasItem' in c) return ctx.items(c.hasItem) >= (c.count ?? 1);
  if ('notItem' in c) return ctx.items(c.notItem) <= 0;
  if ('questStage' in c) return ctx.questStage(c.questStage.quest) === c.questStage.stage;
  if ('questActive' in c) { const s = ctx.questStage(c.questActive); return s !== undefined && s !== 'done' && s !== 'failed'; }
  if ('questDone' in c) return ctx.questStage(c.questDone) === 'done';
  if ('questNotStarted' in c) return ctx.questStage(c.questNotStarted) === undefined;
  if ('skill' in c) return ctx.skill(c.skill.id) >= c.skill.min;
  if ('perk' in c) return ctx.perks.includes(c.perk);
  if ('shards' in c) return shardCount(ctx.flags) >= c.shards;
  return false;
}

const allPass = (conds: Condition[] | undefined, ctx: DialogueCtx) => !conds || conds.every(c => evalCondition(c, ctx));

export function startNode(dialogue: Dialogue, ctx: DialogueCtx): string {
  if (typeof dialogue.start === 'string') return dialogue.start;
  for (const s of dialogue.start) if (allPass(s.cond, ctx)) return s.node;
  return dialogue.start[dialogue.start.length - 1].node;
}

/** Effects of entering a node (call for the start node; chooseOption already includes them for later nodes). */
export function nodeEffects(dialogue: Dialogue, nodeId: string): Effect[] {
  return [...(dialogue.nodes[nodeId]?.effects ?? [])];
}

export function visibleChoices(node: DialogueNode, ctx: DialogueCtx): Choice[] {
  return node.choices.filter(c => allPass(c.cond, ctx));
}

/** UI label: "[설득 45 · 72%] text", "[뇌물 300금] text". */
export function choiceLabel(choice: Choice, ctx: DialogueCtx): string {
  const ch = choice.check;
  if (!ch) return choice.text;
  if (ch.kind === 'bribe') {
    const cost = ch.cost ?? 0;
    return `[뇌물 ${cost}금] ${choice.text}${ctx.gold < cost ? ' (금화 부족)' : ''}`;
  }
  const p = checkChance(ch.kind, ctx.skill('speech'), ch.difficulty, checkBonus(ch.kind, ctx.perks));
  return `[${CHECK_NAMES[ch.kind]} ${ch.difficulty} · ${Math.round(p * 100)}%] ${choice.text}`;
}

/**
 * Resolve a choice. `choiceIndex` indexes visibleChoices(node, ctx) — what the UI shows.
 * Returns the next node (null = conversation over) and every effect to apply (choice + entered node).
 */
export function chooseOption(dialogue: Dialogue, nodeId: string, choiceIndex: number, ctx: DialogueCtx, rng: { next(): number }): { next: string | null; effects: Effect[]; success?: boolean } {
  const node = dialogue.nodes[nodeId];
  if (!node) return { next: null, effects: [] };
  const choice = visibleChoices(node, ctx)[choiceIndex];
  if (!choice) return { next: nodeId, effects: [] };
  const effects: Effect[] = [];
  let next = choice.next ?? null;
  let success: boolean | undefined;
  const ch = choice.check;
  if (ch) {
    if (ch.kind === 'bribe') success = ctx.gold >= (ch.cost ?? 0);
    else success = rng.next() < checkChance(ch.kind, ctx.skill('speech'), ch.difficulty, checkBonus(ch.kind, ctx.perks));
    if (success) {
      if (ch.kind === 'bribe' && ch.cost) effects.push({ takeGold: ch.cost });
      effects.push({ skillXp: { id: 'speech', amount: XP_REWARDS.persuade } });
      effects.push(...(choice.effects ?? []));
    } else {
      next = choice.failNext ?? null;
    }
  } else {
    effects.push(...(choice.effects ?? []));
  }
  if (effects.some(e => 'end' in e || 'startFight' in e)) next = null;
  if (next) {
    if (!dialogue.nodes[next]) next = null;
    else effects.push(...(dialogue.nodes[next].effects ?? []));
  }
  const res: { next: string | null; effects: Effect[]; success?: boolean } = { next, effects };
  if (success !== undefined) res.success = success;
  return res;
}

export interface EffectWorld { flags: Set<string>; inv: Inventory; quests: QuestLog; progress: ProgressState }
export interface EffectOutcome {
  /** enemy id to fight now */
  fight?: string;
  /** shop id to open */
  shop?: string;
  end: boolean;
  allies: string[];
  shardsGained: number[];
  /** Korean notification lines for the HUD */
  notices: string[];
  skillUps: { skill: SkillId; level: number }[];
  levelUps: number;
}

/**
 * Applies flag / item / gold / quest / xp effects to game state. Things the scene must do itself
 * (fight, shop, ally spawn, ending the conversation) are returned. Also re-syncs the main quest.
 */
export function applyDialogueEffects(effects: readonly Effect[], w: EffectWorld): EffectOutcome {
  const out: EffectOutcome = { end: false, allies: [], shardsGained: [], notices: [], skillUps: [], levelUps: 0 };
  for (const e of effects) {
    if ('setFlag' in e) w.flags.add(e.setFlag);
    else if ('clearFlag' in e) w.flags.delete(e.clearFlag);
    else if ('giveItem' in e) {
      const count = Math.max(1, e.count ?? 1);
      const first = makeItem(e.giveItem, { count, rarity: e.rarity, level: e.level });
      if (first.kind === 'equip') {
        addItem(w.inv, first);
        for (let i = 1; i < count; i++) addItem(w.inv, makeItem(e.giveItem, { rarity: e.rarity, level: e.level }));
      } else addItem(w.inv, first);
      out.notices.push(msg.gotItem(first.name, count));
    } else if ('takeItem' in e) {
      const n = Math.min(e.count ?? 1, countOf(w.inv, e.takeItem));
      const name = w.inv.items.find(i => i.baseId === e.takeItem)?.name;
      if (n > 0 && removeByBase(w.inv, e.takeItem, n) && name) out.notices.push(msg.gaveItem(name, n));
    } else if ('giveGold' in e) { w.inv.gold += e.giveGold; out.notices.push(msg.gotGold(e.giveGold)); }
    else if ('takeGold' in e) { const n = Math.min(w.inv.gold, e.takeGold); w.inv.gold -= n; out.notices.push(msg.paidGold(n)); }
    else if ('startQuest' in e) { if (startQuest(w.quests, e.startQuest)) out.notices.push(msg.questStarted(QUESTS[e.startQuest]?.title ?? e.startQuest)); }
    else if ('setStage' in e) {
      const fresh = !w.quests.quests[e.setStage.quest];
      if (setStage(w.quests, e.setStage.quest, e.setStage.stage)) {
        const t = QUESTS[e.setStage.quest]?.title ?? e.setStage.quest;
        out.notices.push(fresh ? msg.questStarted(t) : msg.questUpdated(t));
      }
    } else if ('completeQuest' in e) { if (completeQuest(w.quests, e.completeQuest)) out.notices.push(msg.questDone(QUESTS[e.completeQuest]?.title ?? e.completeQuest)); }
    else if ('giveShard' in e) {
      const flag = `shard${e.giveShard}`;
      if (!w.flags.has(flag)) {
        w.flags.add(flag);
        addItem(w.inv, makeItem(`crown_shard_${e.giveShard}`));
        out.shardsGained.push(e.giveShard);
        out.notices.push(msg.shard(shardCount(w.flags)));
      }
    } else if ('startFight' in e) { out.fight = e.startFight; out.end = true; }
    else if ('openShop' in e) out.shop = e.openShop;
    else if ('skillXp' in e) {
      const r = gainSkillXp(w.progress, e.skillXp.id, e.skillXp.amount);
      out.skillUps.push(...r.skillUps);
      out.levelUps += r.levelUps;
      for (const s of r.skillUps) out.notices.push(msg.skillUp(SKILL_NAMES[s.skill], s.level));
    } else if ('end' in e) out.end = true;
    else if ('ally' in e) out.allies.push(e.ally);
  }
  syncMainQuest(w.quests, w.flags);
  return out;
}
