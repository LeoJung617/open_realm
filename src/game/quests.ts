import type { Game } from './game';
import type { Enemy } from '../entities/enemy';
import { QUESTS, QUEST_POI_TARGETS } from '../data/quests';
import { POI_MAP } from '../data/pois';
import { startQuest, setStage, completeQuest, activeObjectives, trackedObjective, syncMainQuest, questStageOf, shardCount } from '../logic/quests';
import { countOf } from '../logic/inventory';
import { LOC } from '../logic/world';
import { audio } from '../audio/audio';

function objState(g: Game) {
  return { flags: g.state.flags, items: (b: string) => countOf(g.state.inventory, b) };
}

let lastText = '';

export const questApi = {
  start(g: Game, id: string) {
    if (startQuest(g.state.quests as any, id)) {
      g.ui.notify(`새 임무: <b>${QUESTS[id]?.title}</b>`, 'quest', 5);
      audio.play('questUpdate');
      if (!g.state.quests.tracked || id === 'main') g.state.quests.tracked = id;
    }
  },
  sync(g: Game) {
    const before = g.state.quests.quests.main?.stage;
    if (syncMainQuest(g.state.quests as any, g.state.flags)) {
      const after = g.state.quests.quests.main?.stage;
      if (after !== before) { g.ui.notify(`임무 갱신: <b>${QUESTS.main.title}</b>`, 'quest', 5); audio.play('questUpdate'); }
    }
  },
  onFlag(g: Game, f: string) {
    questApi.sync(g);
    if (f === 'shard3' && g.state.quests.quests.letter?.status === 'active') completeQuest(g.state.quests as any, 'letter');
  },
  onItem(g: Game, _baseId: string) { /* count-based objectives update automatically */ },
  onDiscover(g: Game, id: string) {
    if (id === 'castle_gate' && shardCount(g.state.flags) < 3 && !g.flag('saw_barrier')) { g.setFlag('saw_barrier'); g.ui.notify('보랏빛 결계가 성문을 막고 있다. 왕관 조각이 필요하다.', 'quest', 6); }
  },
  onKill(g: Game, e: Enemy) {
    if (e.tag === 'opening' && !g.flag('opening_done')) {
      const left = g.enemies.filter((x) => x.alive && x.tag === 'opening').length;
      if (left === 0) {
        g.setFlag('opening_done');
        g.ui.banner('애쉬포드', '습격을 막아냈다');
        g.ui.notify('촌장 엘다가 너를 찾는다 — 나침반의 <span style="color:#ffd34f">◆</span>를 따라가라', 'quest', 7);
      }
    }
    if (e.tag === 'bandits' && !g.flag('bandits_cleared')) {
      const left = g.enemies.filter((x) => x.alive && x.tag === 'bandits').length;
      if (left === 0) { g.setFlag('bandits_cleared'); g.ui.notify('도적 야영지를 소탕했다', 'quest', 5); audio.play('questUpdate'); }
    }
    if (e.tag === 'boss_wolf') { g.state.defeated.push('boss_wolf'); g.ui.banner('처치', e.def.name); }
    if (e.tag === 'boss_witch') { g.state.defeated.push('boss_witch'); g.ui.banner('처치', e.def.name); g.interact.grantShardAt(2); }
    if (e.tag === 'boss_knight') { g.state.defeated.push('boss_knight'); g.ui.banner('처치', e.def.name); g.interact.grantShardAt(3); }
    if (e.tag === 'boss_king') {
      g.state.defeated.push('boss_king');
      g.setFlag('king_defeated');
      g.interact.ending();
    }
  },
  update(g: Game, _dt: number) {
    // entering the castle courtyard
    if (!g.flag('entered_castle') && g.flag('shard1') && g.flag('shard2') && g.flag('shard3')) {
      const k = LOC.castle_keep;
      if (Math.hypot(g.player.pos.x - k.x, g.player.pos.z - k.z) < 60) g.setFlag('entered_castle');
    }
    // pelts / glowcaps objective flips are computed on the fly
    const t = questApi.trackedText(g);
    const s = t ? t.text : '';
    if (s && s !== lastText && lastText) { /* objective text changed */ }
    lastText = s;
  },
  trackedText(g: Game): { title: string; text: string } | null {
    const o = trackedObjective(g.state.quests as any, QUESTS, objState(g));
    return o ? { title: o.title, text: o.text } : null;
  },
  target(g: Game): { x: number; z: number } | null {
    const o = trackedObjective(g.state.quests as any, QUESTS, objState(g));
    if (!o) return null;
    let id = o.target;
    if (o.targets && o.targets.length) {
      // nearest remaining target
      let bd = Infinity;
      for (const t of o.targets) { const l = LOC[t]; if (!l) continue; const d = Math.hypot(l.x - g.player.pos.x, l.z - g.player.pos.z); if (d < bd) { bd = d; id = t; } }
    }
    const l = id ? LOC[id] : null;
    if (l) return { x: l.x, z: l.z };
    // some objectives lead to a point of interest (a grave, a ruin) and not to a named place
    const stage = g.state.quests.quests[o.quest]?.stage;
    const poi = stage ? POI_MAP[QUEST_POI_TARGETS[o.quest]?.[stage] ?? ''] : undefined;
    return poi ? { x: poi.x, z: poi.z } : null;
  },
  cycleTrack(g: Game) {
    const all = activeObjectives(g.state.quests as any, QUESTS, objState(g));
    if (!all.length) return;
    const i = all.findIndex((o) => o.quest === g.state.quests.tracked);
    const next = all[(i + 1) % all.length];
    g.state.quests.tracked = next.quest;
    g.ui.notify(`추적: <b>${next.title}</b>`, 'quest', 2);
  },
  view(g: Game) {
    const out: { id: string; title: string; main: boolean; status: string; objectives: { text: string; done: boolean }[]; desc?: string }[] = [];
    const objs = activeObjectives(g.state.quests as any, QUESTS, objState(g));
    for (const [id, q] of Object.entries(g.state.quests.quests)) {
      const def = QUESTS[id];
      if (!def) continue;
      const objectives: { text: string; done: boolean }[] = [];
      const idx = def.stages.findIndex((s) => s.id === q.stage);
      def.stages.forEach((s, i) => {
        if (s.id === 'done') return;
        if (q.status === 'done' || i < idx) objectives.push({ text: s.text.replace('{shards}', '3').replace('{count}', ''), done: true });
      });
      if (q.status === 'active') { const o = objs.find((x) => x.quest === id); if (o) objectives.push({ text: o.text, done: false }); }
      out.push({ id, title: def.title, main: !!def.main, status: q.status === 'done' ? '완료' : q.status === 'failed' ? '실패' : '진행 중', objectives, desc: def.desc });
    }
    return out.sort((a, b) => Number(b.main) - Number(a.main) || (a.status === '진행 중' ? -1 : 1));
  },
  npcHasNews(g: Game, npcId: string): boolean {
    const f = g.state.flags;
    const st = (q: string) => questStageOf(g.state.quests as any, q);
    switch (npcId) {
      case 'elda': return (g.flag('opening_done') && !f.knows_shards) || (shardCount(f) === 3 && !f.elda_castle);
      case 'bron': return !st('pelts') || (st('pelts') === 'collect' && countOf(g.state.inventory, 'wolf_pelt') >= 3);
      case 'mira': return !st('glowcaps') || (st('glowcaps') === 'collect' && countOf(g.state.inventory, 'glowcap') >= 5);
      case 'hagen': return !st('bandits') || (st('bandits') === 'clear' && !!f.bandits_cleared) || !st('gravedigger') || (st('gravedigger') === 'dig' && !!f.jorun_buried);
      case 'tomlin': return !!f.knows_malrec && !f.has_letter;
      default: return false;
    }
  },
  setStage(g: Game, q: string, s: string) { setStage(g.state.quests as any, q, s); },
  complete(g: Game, q: string) { completeQuest(g.state.quests as any, q); },
};
