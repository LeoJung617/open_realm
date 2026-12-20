import { describe, it, expect } from 'vitest';
import { checkChance, visibleChoices, chooseOption, startNode, choiceLabel, evalCondition, applyDialogueEffects, type DialogueCtx, type Dialogue } from '../src/logic/dialogue';
import { DIALOGUES } from '../src/data/dialogues';
import { QUESTS } from '../src/data/quests';
import { ITEM_BASES, UNIQUES } from '../src/data/items';
import { SHOPS } from '../src/data/shops';
import { ENEMIES } from '../src/data/enemies';
import { createRng } from '../src/logic/rng';
import { createInventory, countOf, addItem } from '../src/logic/inventory';
import { makeItem } from '../src/logic/items';
import { createProgress } from '../src/logic/progression';
import { createQuestLog, questStageOf, startQuest } from '../src/logic/quests';

function ctxOf(o: Partial<DialogueCtx> & { inv?: ReturnType<typeof createInventory> } = {}): DialogueCtx {
  const inv = o.inv;
  return {
    flags: o.flags ?? new Set<string>(),
    gold: o.gold ?? inv?.gold ?? 0,
    items: o.items ?? ((id: string) => (inv ? countOf(inv, id) : 0)),
    questStage: o.questStage ?? (() => undefined),
    skill: o.skill ?? (() => 5),
    perks: o.perks ?? [],
  };
}

describe('checkChance', () => {
  it('is clamped to 5%..95% and reaches ~95% at difficulty+20', () => {
    expect(checkChance('persuade', 5, 90, 0)).toBeCloseTo(0.05);
    expect(checkChance('persuade', 60, 40, 0)).toBeCloseTo(0.95);
    expect(checkChance('persuade', 40, 40, 0)).toBeCloseTo(0.5);
    expect(checkChance('intimidate', 30, 40, 10)).toBeCloseTo(0.5);
    expect(checkChance('persuade', 30, 40, 0)).toBeLessThan(checkChance('persuade', 35, 40, 0));
  });
});

const tiny: Dialogue = {
  id: 'tiny',
  start: [{ cond: [{ hasFlag: 'met' }], node: 'again' }, { cond: [], node: 'hello' }],
  nodes: {
    hello: { id: 'hello', speaker: 'A', text: '안녕', choices: [
      { text: '금화를 달라', check: { kind: 'persuade', difficulty: 30 }, next: 'yes', failNext: 'no', effects: [{ giveGold: 10 }] },
      { text: '비밀', cond: [{ hasFlag: 'secret' }], next: 'yes' },
      { text: '돈을 주겠다', check: { kind: 'bribe', difficulty: 0, cost: 50 }, next: 'yes', failNext: 'no' },
      { text: '잘 가', effects: [{ end: true }] },
    ] },
    again: { id: 'again', speaker: 'A', text: '또 왔군', choices: [] },
    yes: { id: 'yes', speaker: 'A', text: '좋아', choices: [], effects: [{ setFlag: 'liked' }] },
    no: { id: 'no', speaker: 'A', text: '싫어', choices: [] },
  },
};

describe('dialogue engine', () => {
  it('picks a start node by condition', () => {
    expect(startNode(tiny, ctxOf())).toBe('hello');
    expect(startNode(tiny, ctxOf({ flags: new Set(['met']) }))).toBe('again');
    expect(startNode(tiny, ctxOf({ flags: { met: true } }))).toBe('again');
  });
  it('hides choices whose conditions fail', () => {
    expect(visibleChoices(tiny.nodes.hello, ctxOf()).map(c => c.text)).toEqual(['금화를 달라', '돈을 주겠다', '잘 가']);
    expect(visibleChoices(tiny.nodes.hello, ctxOf({ flags: new Set(['secret']) }))).toHaveLength(4);
  });
  it('a passed check goes to next with choice + node effects and speech xp', () => {
    const r = chooseOption(tiny, 'hello', 0, ctxOf({ skill: () => 100 }), { next: () => 0.01 });
    expect(r.success).toBe(true);
    expect(r.next).toBe('yes');
    expect(r.effects).toContainEqual({ giveGold: 10 });
    expect(r.effects).toContainEqual({ setFlag: 'liked' });
    expect(r.effects.some(e => 'skillXp' in e)).toBe(true);
  });
  it('a failed check goes to failNext without the choice effects', () => {
    const r = chooseOption(tiny, 'hello', 0, ctxOf({ skill: () => 5 }), { next: () => 0.99 });
    expect(r.success).toBe(false);
    expect(r.next).toBe('no');
    expect(r.effects).not.toContainEqual({ giveGold: 10 });
  });
  it('bribes need the gold and take it', () => {
    expect(chooseOption(tiny, 'hello', 1, ctxOf({ gold: 10 }), { next: () => 0 }).next).toBe('no');
    const ok = chooseOption(tiny, 'hello', 1, ctxOf({ gold: 80 }), { next: () => 0.99 });
    expect(ok.next).toBe('yes'); expect(ok.effects).toContainEqual({ takeGold: 50 });
  });
  it('choices without next end the conversation', () => {
    expect(chooseOption(tiny, 'hello', 2, ctxOf(), createRng(1)).next).toBeNull();
  });
  it('labels show the check, difficulty and odds', () => {
    const l = choiceLabel(tiny.nodes.hello.choices[0], ctxOf({ skill: () => 30 }));
    expect(l).toContain('[설득 30');
    expect(l).toContain('50%');
    expect(choiceLabel(tiny.nodes.hello.choices[2], ctxOf({ gold: 80 }))).toContain('[뇌물 50금]');
    expect(choiceLabel(tiny.nodes.hello.choices[3], ctxOf())).toBe('잘 가');
  });
  it('evaluates item counts, gold, skills, perks and quest stages', () => {
    const c = ctxOf({ items: id => (id === 'wolf_pelt' ? 2 : 0), gold: 40, skill: () => 20, perks: ['sp_haggle'], questStage: q => (q === 'pelts' ? 'collect' : undefined) });
    expect(evalCondition({ hasItem: 'wolf_pelt' }, c)).toBe(true);
    expect(evalCondition({ hasItem: 'wolf_pelt', count: 3 }, c)).toBe(false);
    expect(evalCondition({ gold: 40 }, c)).toBe(true);
    expect(evalCondition({ gold: 41 }, c)).toBe(false);
    expect(evalCondition({ skill: { id: 'speech', min: 20 } }, c)).toBe(true);
    expect(evalCondition({ perk: 'sp_haggle' }, c)).toBe(true);
    expect(evalCondition({ questStage: { quest: 'pelts', stage: 'collect' } }, c)).toBe(true);
    expect(evalCondition({ questActive: 'pelts' }, c)).toBe(true);
    expect(evalCondition({ questNotStarted: 'glowcaps' }, c)).toBe(true);
    expect(evalCondition({ shards: 1 }, ctxOf({ flags: new Set(['shard2']) }))).toBe(true);
  });
});

describe('dialogue content integrity', () => {
  const npcIds = ['elda', 'bron', 'mira', 'tomlin', 'hagen', 'pip', 'morga', 'malrec', 'king'];
  it('has a dialogue for every NPC and boss', () => {
    for (const id of npcIds) { expect(DIALOGUES[id], id).toBeDefined(); expect(DIALOGUES[id].id).toBe(id); }
  });
  it('every reference resolves', () => {
    for (const d of Object.values(DIALOGUES)) {
      const starts = typeof d.start === 'string' ? [d.start] : d.start.map(s => s.node);
      for (const s of starts) expect(d.nodes[s], `${d.id} start ${s}`).toBeDefined();
      for (const [key, n] of Object.entries(d.nodes)) {
        expect(n.id).toBe(key);
        expect(n.text.length, `${d.id}.${key}`).toBeGreaterThan(5);
        const effects = [...(n.effects ?? []), ...n.choices.flatMap(c => c.effects ?? [])];
        for (const c of n.choices) {
          if (c.next) expect(d.nodes[c.next], `${d.id}.${key} → ${c.next}`).toBeDefined();
          if (c.failNext) expect(d.nodes[c.failNext], `${d.id}.${key} ⇢ ${c.failNext}`).toBeDefined();
          if (c.check && c.check.kind !== 'bribe') expect(c.failNext, `${d.id}.${key} check needs failNext`).toBeDefined();
          if (c.check?.kind === 'bribe') expect(c.check.cost).toBeGreaterThan(0);
        }
        for (const e of effects) {
          if ('startQuest' in e) expect(QUESTS[e.startQuest], e.startQuest).toBeDefined();
          if ('completeQuest' in e) expect(QUESTS[e.completeQuest]).toBeDefined();
          if ('setStage' in e) expect(QUESTS[e.setStage.quest]?.stages.some(s => s.id === e.setStage.stage), JSON.stringify(e)).toBe(true);
          if ('giveItem' in e) expect(ITEM_BASES[e.giveItem] ?? UNIQUES.find(u => u.id === e.giveItem), e.giveItem).toBeDefined();
          if ('takeItem' in e) expect(ITEM_BASES[e.takeItem]).toBeDefined();
          if ('openShop' in e) expect(SHOPS[e.openShop], e.openShop).toBeDefined();
          if ('startFight' in e) expect(ENEMIES[e.startFight], e.startFight).toBeDefined();
        }
      }
    }
  });
});

function walk(d: Dialogue, ctx: DialogueCtx, pickText: string[], rng = { next: () => 0 }) {
  let node: string | null = startNode(d, ctx);
  const effects = [...(d.nodes[node].effects ?? [])];
  for (const want of pickText) {
    if (!node) break;
    const vis = visibleChoices(d.nodes[node], ctx);
    const idx = vis.findIndex(c => c.text.includes(want));
    expect(idx, `"${want}" in ${d.id}.${node}: ${vis.map(v => v.text).join(' | ')}`).toBeGreaterThanOrEqual(0);
    const r = chooseOption(d, node, idx, ctx, rng);
    effects.push(...r.effects);
    node = r.next;
  }
  return { node, effects };
}

describe('story paths', () => {
  it('엘다 accepts the wanderer: main quest moves to shards and potions are given', () => {
    const flags = new Set<string>(['opening_done']);
    const inv = createInventory(); const quests = createQuestLog(); const progress = createProgress();
    startQuest(quests, 'main');
    const { effects } = walk(DIALOGUES.elda, ctxOf({ flags, inv }), ['뭡니까', '어디', '모으면', '제가 하겠습니다']);
    const out = applyDialogueEffects(effects, { flags, inv, quests, progress });
    expect(questStageOf(quests, 'main')).toBe('shards');
    expect(countOf(inv, 'potion_hp')).toBeGreaterThanOrEqual(3);
    expect(flags.has('knows_malrec')).toBe(true);
    expect(out.notices.length).toBeGreaterThan(0);
  });
  it('모르가 can be bribed for shard 2', () => {
    const flags = new Set<string>(); const inv = createInventory(); inv.gold = 400;
    const quests = createQuestLog(); const progress = createProgress();
    const { effects } = walk(DIALOGUES.morga, ctxOf({ flags, inv, gold: 400 }), ['뇌물']);
    const out = applyDialogueEffects(effects, { flags, inv, quests, progress });
    expect(flags.has('shard2')).toBe(true);
    expect(flags.has('shard2_peace')).toBe(true);
    expect(inv.gold).toBe(100);
    expect(countOf(inv, 'crown_shard_2')).toBe(1);
    expect(out.fight).toBeUndefined();
  });
  it('모르가: the bog lore persuasion is easier than the blind one', () => {
    const blind = visibleChoices(DIALOGUES.morga.nodes[startNode(DIALOGUES.morga, ctxOf())], ctxOf()).find(c => c.check?.kind === 'persuade')!;
    const lore = visibleChoices(DIALOGUES.morga.nodes[startNode(DIALOGUES.morga, ctxOf())], ctxOf({ flags: new Set(['bog_lore']) })).find(c => c.check?.kind === 'persuade')!;
    expect(lore.check!.difficulty).toBe(45);
    expect(blind.check!.difficulty).toBeGreaterThan(45);
  });
  it('모르가 fight option starts the boss fight', () => {
    const { effects } = walk(DIALOGUES.morga, ctxOf(), ['힘으로']);
    const out = applyDialogueEffects(effects, { flags: new Set(), inv: createInventory(), quests: createQuestLog(), progress: createProgress() });
    expect(out.fight).toBe('morga');
  });
  it('말렉의 편지 restores 말렉 경: shard 3 and an ally for the final fight', () => {
    const flags = new Set<string>(['has_letter']); const inv = createInventory();
    addItem(inv, makeItem('malrec_letter'));
    const quests = createQuestLog(); const progress = createProgress();
    startQuest(quests, 'letter');
    const ctx = ctxOf({ flags, inv });
    const vis = visibleChoices(DIALOGUES.malrec.nodes[startNode(DIALOGUES.malrec, ctx)], ctx);
    const letterChoice = vis.find(c => c.cond?.some(k => 'hasItem' in k && k.hasItem === 'malrec_letter'));
    expect(letterChoice).toBeDefined();
    const { effects } = walk(DIALOGUES.malrec, ctx, [letterChoice!.text, '']);
    const out = applyDialogueEffects(effects, { flags, inv, quests, progress });
    expect(flags.has('shard3')).toBe(true);
    expect(flags.has('malrec_ally')).toBe(true);
    expect(out.allies).toContain('malrec');
    expect(questStageOf(quests, 'letter')).toBe('done');
  });
  it('톰린 hands over the letter once the player knows of 말렉', () => {
    const flags = new Set<string>(['knows_malrec']); const inv = createInventory();
    const quests = createQuestLog(); const progress = createProgress();
    const { effects } = walk(DIALOGUES.tomlin, ctxOf({ flags, inv }), ['말렉', '되찾을']);
    applyDialogueEffects(effects, { flags, inv, quests, progress });
    expect(countOf(inv, 'malrec_letter')).toBe(1);
    expect(flags.has('has_letter')).toBe(true);
  });
  it('브론 takes 3 pelts and lets you pick a rare reward', () => {
    const flags = new Set<string>(); const inv = createInventory();
    const quests = createQuestLog(); const progress = createProgress();
    startQuest(quests, 'pelts');
    addItem(inv, makeItem('wolf_pelt', { count: 3 }));
    const ctx = ctxOf({ flags, inv, questStage: q => questStageOf(quests, q) });
    const { effects } = walk(DIALOGUES.bron, ctx, ['세 장', '활']);
    applyDialogueEffects(effects, { flags, inv, quests, progress });
    expect(countOf(inv, 'wolf_pelt')).toBe(0);
    expect(questStageOf(quests, 'pelts')).toBe('done');
    const bow = inv.items.find(i => i.weapon === 'bow');
    expect(bow?.rarity).toBe('rare');
  });
  it('공허왕 hears from 말렉 when he is an ally', () => {
    const allyStart = startNode(DIALOGUES.king, ctxOf({ flags: new Set(['malrec_ally']) }));
    const plain = startNode(DIALOGUES.king, ctxOf());
    expect(allyStart).not.toBe(plain);
  });
});
