import { describe, it, expect } from 'vitest';
import { visibleChoices, chooseOption, startNode, applyDialogueEffects, type DialogueCtx, type Dialogue, type Effect } from '../src/logic/dialogue';
import { DIALOGUES } from '../src/data/dialogues';
import { QUESTS, QUEST_POI_TARGETS } from '../src/data/quests';
import { ITEM_BASES, LOOT_TABLES } from '../src/data/items';
import { createInventory, countOf, removeByBase, type Inventory } from '../src/logic/inventory';
import { makeItem, sellPrice } from '../src/logic/items';
import { createProgress, type ProgressState } from '../src/logic/progression';
import { createQuestLog, questStageOf, startQuest, trackedObjective, type QuestLog } from '../src/logic/quests';
import { DIG_SITES, LORE_STONES, TREASURE_MAPS } from '../src/data/secrets';
import { POI_MAP } from '../src/data/pois';
import { SHOVEL_ITEM, isTreasureMap, mapForSite, poiContents } from '../src/logic/secrets';

/** A small save: just what a conversation reads and writes. */
interface World { flags: Set<string>; inv: Inventory; quests: QuestLog; progress: ProgressState }
const world = (): World => ({ flags: new Set<string>(), inv: createInventory(), quests: createQuestLog(), progress: createProgress() });
const ctxOf = (w: World): DialogueCtx => ({
  flags: w.flags, gold: w.inv.gold, items: (id) => countOf(w.inv, id),
  questStage: (q) => questStageOf(w.quests, q), skill: () => 5, perks: [],
});

/** Opens a conversation and picks the choices whose text holds the given words, applying every effect on the way. */
function talk(d: Dialogue, w: World, picks: string[]): { node: string | null; seen: string[][] } {
  let node: string | null = startNode(d, ctxOf(w));
  const seen: string[][] = [];
  const apply = (effects: readonly Effect[]) => { if (effects.length) applyDialogueEffects(effects, w); };
  apply(d.nodes[node].effects ?? []);
  for (const want of picks) {
    if (!node) throw new Error(`conversation ended before "${want}"`);
    const vis = visibleChoices(d.nodes[node], ctxOf(w));
    seen.push(vis.map((c) => c.text));
    const idx = vis.findIndex((c) => c.text.includes(want));
    if (idx < 0) throw new Error(`"${want}" not offered in ${d.id}.${node}: ${vis.map((v) => v.text).join(' | ')}`);
    const r = chooseOption(d, node, idx, ctxOf(w), { next: () => 0 });
    apply(r.effects);
    node = r.next;
  }
  return { node, seen };
}
const offered = (d: Dialogue, w: World): string[] => visibleChoices(d.nodes[startNode(d, ctxOf(w))], ctxOf(w)).map((c) => c.text);
const has = (list: string[], word: string) => list.some((t) => t.includes(word));

describe('the spade and the treasure notes as items', () => {
  it('the spade is a keepsake: it cannot be sold and says what it is for', () => {
    const base = ITEM_BASES[SHOVEL_ITEM];
    expect(base).toBeDefined();
    expect(base.kind).toBe('quest');
    expect(base.name).toMatch(/삽/);
    expect(base.desc).toMatch(/[가-힣]/);
    const it0 = makeItem(SHOVEL_ITEM);
    expect(it0.kind).toBe('quest');
    expect(sellPrice(it0, 50)).toBe(0);
  });

  it('every treasure map is an item of the same id that carries its riddle', () => {
    expect(TREASURE_MAPS.length).toBeGreaterThanOrEqual(6);
    for (const m of TREASURE_MAPS) {
      const base = ITEM_BASES[m.id];
      expect(base, m.id).toBeDefined();
      expect(base.kind).toBe('quest');
      expect(base.name).toBe(m.name);
      expect(base.desc).toContain(m.hint);
      if (m.intro) expect(base.desc).toContain(m.intro);
      const item = makeItem(m.id);
      expect(isTreasureMap(item.baseId)).toBe(true);
      expect(sellPrice(item, 50)).toBe(0);
    }
  });

  it('every map can be come by: out of the ground, or off the right kind of body', () => {
    const drops = (id: string) => Object.entries(LOOT_TABLES).filter(([, t]) => t.drops.some((d) => d.baseId === id)).map(([k]) => k);
    const dugUp = (id: string) => DIG_SITES.filter((s) => s.loot.item === id).map((s) => s.id);
    for (const m of TREASURE_MAPS) expect(drops(m.id).length + dugUp(m.id).length, `${m.id} has no source`).toBeGreaterThanOrEqual(1);
    expect(dugUp('map_jorun')).toEqual(['dig_jorun_grave']);
    expect(dugUp('map_deserter')).toEqual(['dig_deserter_camp']);
    expect(dugUp('map_queen')).toEqual(['dig_bell_tower']);
    expect(drops('map_bandit').sort()).toEqual(['bandit', 'banditArcher', 'chest_bandit']);
    expect(drops('map_keeper')).toContain('chest_rare');
    expect(drops('map_squire')).toContain('skeleton');
    // a map is never buried in the hole it leads to
    for (const m of TREASURE_MAPS) expect(dugUp(m.id)).not.toContain(m.site);
  });

  it('map drops are rare, and come last in their table so older rolls fall as before', () => {
    for (const [id, t] of Object.entries(LOOT_TABLES)) {
      const idx = t.drops.map((d, i) => (d.baseId && isTreasureMap(d.baseId) ? i : -1)).filter((i) => i >= 0);
      if (!idx.length) continue;
      expect(idx, `${id}: one map, at the end`).toEqual([t.drops.length - 1]);
      const chance = t.drops[idx[0]].chance;
      expect(chance).toBeGreaterThan(0);
      expect(chance, id).toBeLessThanOrEqual(id.startsWith('chest_') ? 0.3 : 0.12);
    }
  });
});

describe('묘지기의 삽: 하겐 hands over the spade', () => {
  const hagen = DIALOGUES.hagen;

  it('the quest is a dig and a walk back', () => {
    const q = QUESTS.gravedigger;
    expect(q).toBeDefined();
    expect(q.main).toBeFalsy();
    expect(q.stages.map((s) => s.id)).toEqual(['dig', 'done']);
    expect(q.stages[0].untilFlag).toBe('jorun_buried');
    expect(q.stages[0].thenTarget).toBe('guard_post');
    expect(q.title).toMatch(/[가-힣]/);
    expect(q.desc).toMatch(/[가-힣]/);
  });

  it('he offers it from the first meeting, and gives it with the task', () => {
    const w = world();
    expect(startNode(hagen, ctxOf(w))).toBe('greet');
    expect(has(offered(hagen, w), '저 삽은')).toBe(true);
    const r = talk(hagen, w, ['저 삽은', '내가 파겠소']);
    expect(r.node).toBe('spade_accept');
    expect(countOf(w.inv, SHOVEL_ITEM)).toBe(1);
    expect(w.flags.has('got_spade')).toBe(true);
    expect(questStageOf(w.quests, 'gravedigger')).toBe('dig');
    expect(hagen.nodes.spade_accept.text, 'he says where the grave is').toMatch(/역병 언덕/);
    expect(hagen.nodes.spade_accept.text, 'and hints at looking the ground over').toMatch(/살피/);
    // asked once
    expect(has(offered(hagen, w), '저 삽은')).toBe(false);
    expect(has(offered(hagen, w), '어디라 했소')).toBe(true);
    expect(has(offered(hagen, w), '파 두었소')).toBe(false);
  });

  it('declining leaves everything as it was', () => {
    const w = world();
    const r = talk(hagen, w, ['저 삽은', '다음에']);
    expect(r.node).toBeNull();
    expect(countOf(w.inv, SHOVEL_ITEM)).toBe(0);
    expect(questStageOf(w.quests, 'gravedigger')).toBeUndefined();
    expect(has(offered(hagen, w), '저 삽은')).toBe(true);
  });

  it('the spade is on offer whatever else he has to say', () => {
    const busy = world();
    startQuest(busy.quests, 'bandits');
    expect(startNode(hagen, ctxOf(busy))).toBe('check');
    expect(has(offered(hagen, busy), '저 삽은')).toBe(true);
    talk(hagen, busy, ['저 삽은', '내가 파겠소']);
    expect(countOf(busy.inv, SHOVEL_ITEM)).toBe(1);
    const after = world();
    after.quests.quests.bandits = { stage: 'done', status: 'done' };
    expect(startNode(hagen, ctxOf(after))).toBe('done');
    expect(has(offered(hagen, after), '저 삽은')).toBe(true);
  });

  it('the log points at the hill, then back to the guard post once the grave is dug', () => {
    const w = world();
    talk(hagen, w, ['저 삽은', '내가 파겠소']);
    w.quests.tracked = 'gravedigger';
    const before = trackedObjective(w.quests, QUESTS, { flags: w.flags })!;
    expect(before.quest).toBe('gravedigger');
    expect(before.text).toMatch(/역병 언덕/);
    expect(before.target).toBeUndefined();
    expect(QUEST_POI_TARGETS.gravedigger.dig).toBe('plague_hill');
    w.flags.add('jorun_buried');
    const after = trackedObjective(w.quests, QUESTS, { flags: w.flags })!;
    expect(after.text).toMatch(/하겐/);
    expect(after.target).toBe('guard_post');
  });

  it('reporting the dug grave ends the quest and pays a little', () => {
    const w = world();
    talk(hagen, w, ['저 삽은', '내가 파겠소']);
    expect(() => talk(hagen, w, ['파 두었소'])).toThrow();
    w.flags.add('jorun_buried');
    const gold = w.inv.gold;
    const r = talk(hagen, w, ['파 두었소']);
    expect(r.node).toBe('spade_done');
    expect(questStageOf(w.quests, 'gravedigger')).toBe('done');
    expect(w.inv.gold).toBe(gold + 40);
    expect(countOf(w.inv, SHOVEL_ITEM), 'the spade stays with the wanderer').toBe(1);
    const left = offered(hagen, w);
    for (const word of ['저 삽은', '어디라 했소', '파 두었소', '잃어버렸소']) expect(has(left, word), word).toBe(false);
  });

  it('a lost spade is replaced, so the ground never stays shut', () => {
    const w = world();
    talk(hagen, w, ['저 삽은', '내가 파겠소']);
    expect(has(offered(hagen, w), '잃어버렸소')).toBe(false);
    expect(removeByBase(w.inv, SHOVEL_ITEM, 1)).toBe(true);
    expect(countOf(w.inv, SHOVEL_ITEM)).toBe(0);
    const r = talk(hagen, w, ['잃어버렸소']);
    expect(r.node).toBe('spade_again');
    expect(countOf(w.inv, SHOVEL_ITEM)).toBe(1);
    expect(has(offered(hagen, w), '잃어버렸소')).toBe(false);
  });

  it('the marker table names real quests, stages and places, and the place holds the grave', () => {
    for (const [quest, stages] of Object.entries(QUEST_POI_TARGETS)) {
      expect(QUESTS[quest], quest).toBeDefined();
      for (const [stage, poi] of Object.entries(stages)) {
        const st = QUESTS[quest].stages.find((s) => s.id === stage);
        expect(st, `${quest}.${stage}`).toBeDefined();
        expect(st!.target, 'a stage with its own target needs no entry here').toBeUndefined();
        expect(st!.untilFlag).toBeDefined();
        expect(POI_MAP[poi], poi).toBeDefined();
        expect(poiContents(poi).sites.some((s) => s.flag === st!.untilFlag), `${poi} has the site that sets ${st!.untilFlag}`).toBe(true);
      }
    }
  });
});

describe('what the ground gives back to the story', () => {
  it('every flag a dig sets is one a quest or a conversation waits for', () => {
    const story = JSON.stringify(DIALOGUES) + JSON.stringify(QUESTS);
    const flags = DIG_SITES.filter((s) => s.flag).map((s) => s.flag!);
    expect(flags.sort()).toEqual(['found_pip_bow', 'jorun_buried']);
    for (const f of flags) expect(story.includes(`"${f}"`), f).toBe(true);
  });

  it('핍 knows the bow: once, and then the talk goes on as before', () => {
    const pip = DIALOGUES.pip;
    const w = world();
    expect(startNode(pip, ctxOf(w))).toBe('greet');
    w.flags.add('found_pip_bow');
    expect(startNode(pip, ctxOf(w))).toBe('bow');
    const r = talk(pip, w, ['새겨져 있구나', '약속']);
    expect(r.node).toBeNull();
    expect(w.flags.has('pip_bow_told')).toBe(true);
    expect(w.progress.skills.speech.xp + w.progress.skills.speech.level).toBeGreaterThan(createProgress().skills.speech.xp + createProgress().skills.speech.level);
    expect(startNode(pip, ctxOf(w))).toBe('greet');
    w.flags.add('shard1');
    expect(startNode(pip, ctxOf(w))).toBe('after');
    // the silent answer leads to the same place
    const v = world();
    v.flags.add('found_pip_bow');
    talk(pip, v, ['말없이', '약속']);
    expect(v.flags.has('pip_bow_told')).toBe(true);
    // the bow lies where his father camped
    expect(DIG_SITES.find((s) => s.flag === 'found_pip_bow')!.loot.relic).toBe('pip_bow');
  });

  it('톰린 passes on the rumours that are the only pointer to two hiding places', () => {
    const tomlin = DIALOGUES.tomlin;
    expect(tomlin.nodes.rumors.choices.some((c) => c.next === 'r_buried')).toBe(true);
    const text = tomlin.nodes.r_buried.text;
    expect(text).toMatch(/거울 호수/);
    expect(text).toMatch(/늪/);
    expect(text, 'and says where the spade is').toMatch(/하겐/);
    expect(tomlin.nodes.r_buried.choices.some((c) => c.next === 'rumors')).toBe(true);
    // every hidden place has a pointer: a stone, a map, or this rumour
    const pointed = new Set<string>([...LORE_STONES.map((s) => s.revealsSite).filter((x): x is string => !!x)]);
    const rumoured = DIG_SITES.filter((s) => s.hidden && !pointed.has(s.id) && !mapForSite(s.id)).map((s) => s.id).sort();
    expect(rumoured).toEqual(['dig_bog_chest', 'dig_south_farm']);
  });
});
