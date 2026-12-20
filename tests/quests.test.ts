import { describe, it, expect } from 'vitest';
import { createQuestLog, startQuest, setStage, completeQuest, failQuest, questStageOf, activeObjectives, trackedObjective, shardCount, castleUnlocked, endingSummary, syncMainQuest } from '../src/logic/quests';
import { QUESTS } from '../src/data/quests';
import { LOCATION_NAMES } from '../src/data/strings';

describe('quest data', () => {
  it('has the five quests with valid location targets', () => {
    for (const id of ['main', 'pelts', 'glowcaps', 'bandits', 'letter']) expect(QUESTS[id], id).toBeDefined();
    expect(QUESTS.main.main).toBe(true);
    expect(QUESTS.main.stages.map(s => s.id)).toEqual(['arrive', 'talk_elda', 'shards', 'castle', 'king', 'done']);
    for (const q of Object.values(QUESTS)) for (const s of q.stages) {
      for (const t of [s.target, s.thenTarget, ...(s.targets ?? [])]) if (t) expect(LOCATION_NAMES[t], `${q.id}.${s.id} ${t}`).toBeDefined();
      expect(s.text).toMatch(/[가-힣]/);
    }
  });
});

describe('quest log', () => {
  it('start → stage → complete', () => {
    const log = createQuestLog();
    expect(questStageOf(log, 'pelts')).toBeUndefined();
    expect(startQuest(log, 'pelts')).toBe(true);
    expect(startQuest(log, 'pelts')).toBe(false);
    expect(questStageOf(log, 'pelts')).toBe('collect');
    completeQuest(log, 'pelts');
    expect(questStageOf(log, 'pelts')).toBe('done');
    expect(log.quests.pelts.status).toBe('done');
    expect(startQuest(log, 'nope')).toBe(false);
  });
  it('setStage starts the quest if needed and refuses unknown stages', () => {
    const log = createQuestLog();
    expect(setStage(log, 'letter', 'deliver')).toBe(true);
    expect(questStageOf(log, 'letter')).toBe('deliver');
    expect(setStage(log, 'letter', 'bogus')).toBe(false);
    failQuest(log, 'letter');
    expect(log.quests.letter.status).toBe('failed');
  });
  it('objectives fill item counts and switch to the turn-in target', () => {
    const log = createQuestLog(); startQuest(log, 'pelts'); log.tracked = 'pelts';
    let pelts = 1;
    const state = { flags: new Set<string>(), items: (id: string) => (id === 'wolf_pelt' ? pelts : 0) };
    let o = trackedObjective(log, QUESTS, state)!;
    expect(o.text).toContain('1/3'); expect(o.target).toBe('wolfwood');
    pelts = 3;
    o = trackedObjective(log, QUESTS, state)!;
    expect(o.target).toBe('smithy');
    expect(activeObjectives(log, QUESTS, state).map(a => a.quest)).toEqual(['pelts']);
  });
  it('the shard stage shows the count and only remaining targets', () => {
    const log = createQuestLog(); setStage(log, 'main', 'shards');
    const o = trackedObjective(log, QUESTS, { flags: new Set(['shard2']) })!;
    expect(o.text).toContain('1/3');
    expect(o.targets).toEqual(['wolf_den', 'frost_ruins']);
    expect(o.target).toBe('wolf_den');
  });
  it('tracked falls back to the main quest; null when nothing is active', () => {
    const log = createQuestLog();
    expect(trackedObjective(log, QUESTS, { flags: [] })).toBeNull();
    startQuest(log, 'main'); startQuest(log, 'bandits');
    expect(trackedObjective(log, QUESTS, { flags: [] })!.quest).toBe('main');
  });
  it('flag-gated stages switch to the report target', () => {
    const log = createQuestLog(); startQuest(log, 'bandits'); log.tracked = 'bandits';
    expect(trackedObjective(log, QUESTS, { flags: [] })!.target).toBe('bandit_camp');
    expect(trackedObjective(log, QUESTS, { flags: ['bandits_cleared'] })!.target).toBe('guard_post');
  });
});

describe('main quest', () => {
  it('shards unlock the castle', () => {
    expect(shardCount(new Set())).toBe(0);
    expect(shardCount({ shard1: true, shard3: true })).toBe(2);
    expect(castleUnlocked(['shard1', 'shard2'])).toBe(false);
    expect(castleUnlocked(['shard1', 'shard2', 'shard3'])).toBe(true);
  });
  it('syncMainQuest walks the story forward from flags', () => {
    const log = createQuestLog(); startQuest(log, 'main');
    const flags = new Set<string>();
    expect(syncMainQuest(log, flags)).toBe(false);
    flags.add('opening_done'); syncMainQuest(log, flags);
    expect(questStageOf(log, 'main')).toBe('talk_elda');
    flags.add('knows_shards'); syncMainQuest(log, flags);
    expect(questStageOf(log, 'main')).toBe('shards');
    flags.add('shard1'); flags.add('shard2'); syncMainQuest(log, flags);
    expect(questStageOf(log, 'main')).toBe('shards');
    flags.add('shard3'); syncMainQuest(log, flags);
    expect(questStageOf(log, 'main')).toBe('castle');
    flags.add('entered_castle'); syncMainQuest(log, flags);
    expect(questStageOf(log, 'main')).toBe('king');
    flags.add('king_defeated'); syncMainQuest(log, flags);
    expect(log.quests.main.status).toBe('done');
  });
  it('ending summary reflects how each shard was won', () => {
    const violent = endingSummary(['shard1', 'shard2', 'shard3', 'king_defeated']);
    const peaceful = endingSummary(['shard1', 'shard1_stealth', 'shard2', 'shard2_peace', 'morga_persuaded', 'shard3', 'shard3_peace', 'malrec_ally', 'king_defeated']);
    expect(violent.length).toBeGreaterThanOrEqual(4);
    expect(peaceful.join('\n')).not.toBe(violent.join('\n'));
    expect(peaceful.join('\n')).toContain('3/3');
    expect(violent.join('\n')).toContain('0/3');
    expect(peaceful.join('\n')).toContain('말렉');
  });
});
