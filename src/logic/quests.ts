/** Quest log, objectives and main-quest helpers. Pure; quest content in src/data/quests.ts. */
import { hasFlag, type Flags } from './flags';
import { QUESTS } from '../data/quests';

export interface QuestStage {
  id: string;
  /** may contain {shards} (main quest) or {count} (item count) placeholders */
  text: string;
  /** location id */
  target?: string;
  /** several location ids; with targetFlags, a target is dropped once its flag is set */
  targets?: string[];
  targetFlags?: string[];
  /** collect objective: when the player holds n of item, the objective flips to thenText/thenTarget */
  count?: { item: string; n: number };
  /** flag objective: when this flag is set, the objective flips to thenText/thenTarget */
  untilFlag?: string;
  thenText?: string;
  thenTarget?: string;
}

export interface QuestDef { id: string; title: string; main?: boolean; desc?: string; stages: QuestStage[] }

export type QuestStatus = 'active' | 'done' | 'failed';
export interface QuestLog { quests: Record<string, { stage: string; status: QuestStatus }>; tracked: string | null }

export interface ObjectiveState { flags: Flags; items?: (baseId: string) => number }
export interface Objective { quest: string; title: string; text: string; target?: string; targets?: string[]; main: boolean }

export function createQuestLog(): QuestLog {
  return { quests: {}, tracked: null };
}

export function startQuest(log: QuestLog, id: string, defs: Record<string, QuestDef> = QUESTS): boolean {
  const def = defs[id];
  if (!def || log.quests[id]) return false;
  log.quests[id] = { stage: def.stages[0].id, status: 'active' };
  if (!log.tracked) log.tracked = id;
  return true;
}

export function setStage(log: QuestLog, id: string, stage: string, defs: Record<string, QuestDef> = QUESTS): boolean {
  const def = defs[id];
  if (!def || !def.stages.some(s => s.id === stage)) return false;
  const q = log.quests[id];
  if (q && q.status !== 'active') return false;
  log.quests[id] = { stage, status: 'active' };
  if (!log.tracked) log.tracked = id;
  return true;
}

export function completeQuest(log: QuestLog, id: string, defs: Record<string, QuestDef> = QUESTS): boolean {
  const def = defs[id];
  if (!def) return false;
  const last = def.stages[def.stages.length - 1].id;
  const prev = log.quests[id];
  if (prev?.status === 'done') return false;
  log.quests[id] = { stage: def.stages.some(s => s.id === 'done') ? 'done' : (prev?.stage ?? last), status: 'done' };
  if (log.tracked === id) log.tracked = null;
  return true;
}

export function failQuest(log: QuestLog, id: string): boolean {
  const q = log.quests[id];
  if (!q || q.status !== 'active') return false;
  q.status = 'failed';
  if (log.tracked === id) log.tracked = null;
  return true;
}

/** undefined = not started, 'done' = completed, otherwise the current stage id. */
export function questStageOf(log: QuestLog, id: string): string | undefined {
  const q = log.quests[id];
  if (!q) return undefined;
  if (q.status === 'done') return 'done';
  if (q.status === 'failed') return 'failed';
  return q.stage;
}

function objectiveFor(id: string, def: QuestDef, stageId: string, state: ObjectiveState): Objective | null {
  const st = def.stages.find(s => s.id === stageId);
  if (!st) return null;
  let text = st.text.replace('{shards}', String(shardCount(state.flags)));
  let target = st.target;
  let targets = st.targets ? [...st.targets] : undefined;
  if (targets && st.targetFlags) {
    targets = targets.filter((_, i) => !st.targetFlags![i] || !hasFlag(state.flags, st.targetFlags![i]));
    target = targets[0] ?? target;
  } else if (targets && !target) target = targets[0];
  let flipped = false;
  if (st.count) {
    const have = state.items ? state.items(st.count.item) : 0;
    text = text.replace('{count}', String(Math.min(have, st.count.n)));
    flipped = have >= st.count.n;
  }
  if (st.untilFlag && hasFlag(state.flags, st.untilFlag)) flipped = true;
  if (flipped) { text = st.thenText ?? text; target = st.thenTarget ?? target; targets = undefined; }
  const o: Objective = { quest: id, title: def.title, text, main: !!def.main };
  if (target) o.target = target;
  if (targets) o.targets = targets;
  return o;
}

export function activeObjectives(log: QuestLog, defs: Record<string, QuestDef> = QUESTS, state: ObjectiveState = { flags: [] }): Objective[] {
  const out: Objective[] = [];
  for (const [id, q] of Object.entries(log.quests)) {
    if (q.status !== 'active' || !defs[id]) continue;
    const o = objectiveFor(id, defs[id], q.stage, state);
    if (o) out.push(o);
  }
  return out.sort((a, b) => Number(b.main) - Number(a.main));
}

/** The objective shown on the compass: tracked quest, else the main quest, else any active one. */
export function trackedObjective(log: QuestLog, defs: Record<string, QuestDef> = QUESTS, state: ObjectiveState = { flags: [] }): Objective | null {
  const all = activeObjectives(log, defs, state);
  return all.find(o => o.quest === log.tracked) ?? all.find(o => o.main) ?? all[0] ?? null;
}

export function shardCount(flags: Flags): number {
  return ['shard1', 'shard2', 'shard3'].filter(f => hasFlag(flags, f)).length;
}

export function castleUnlocked(flags: Flags): boolean {
  return shardCount(flags) === 3;
}

/**
 * Advances the main quest from story flags. Call after any flag change. Returns true if something changed.
 * Flags: opening_done → talk_elda, knows_shards → shards, 3 shards → castle, entered_castle → king, king_defeated → done.
 */
export function syncMainQuest(log: QuestLog, flags: Flags): boolean {
  const q = log.quests.main;
  if (!q || q.status !== 'active') return false;
  const before = q.stage;
  if (q.stage === 'arrive' && hasFlag(flags, 'opening_done')) q.stage = 'talk_elda';
  if ((q.stage === 'arrive' || q.stage === 'talk_elda') && hasFlag(flags, 'knows_shards')) q.stage = 'shards';
  if (q.stage === 'shards' && castleUnlocked(flags)) q.stage = 'castle';
  if (q.stage === 'castle' && hasFlag(flags, 'entered_castle')) q.stage = 'king';
  if (hasFlag(flags, 'king_defeated')) { completeQuest(log, 'main'); return true; }
  return q.stage !== before;
}

/** Korean lines for the ending screen, describing how each shard was won. */
export function endingSummary(flags: Flags): string[] {
  const f = (n: string) => hasFlag(flags, n);
  const lines: string[] = [];
  if (f('shard1_stealth')) lines.push('늑대숲 — 어미늑대가 사냥을 나간 밤, 당신은 그림자처럼 굴에 스며들어 조각만 가져왔다. 숲은 오늘도 그녀의 울음으로 깨어난다.');
  else if (f('shard1')) lines.push('늑대숲 — 잿털 어미늑대는 당신의 칼끝에서 쓰러졌다. 굴 안의 새끼들은 그날 밤 숲으로 흩어졌다.');
  if (f('morga_persuaded')) lines.push('잿빛 늪 — 모르가는 조각이 늪을 죽이고 있었음을 깨닫고 스스로 내려놓았다. 이듬해 봄, 늪에 반딧불이가 돌아왔다.');
  else if (f('morga_bribed')) lines.push('잿빛 늪 — 모르가는 금화 300닢에 조각을 팔았다. 늪 마녀는 지금도 그 금화를 세며 웃는다고 한다.');
  else if (f('morga_intimidated')) lines.push('잿빛 늪 — 불을 두려워한 모르가는 떨리는 손으로 조각을 내밀었다. 마녀는 당신의 이름을 저주 속에 넣었다.');
  else if (f('shard2')) lines.push('잿빛 늪 — 늪 마녀 모르가는 자신의 늪 속으로 가라앉았다. 늪은 천천히, 아주 천천히 맑아지고 있다.');
  if (f('malrec_ally')) lines.push('서리봉 폐허 — 말렉 경은 자신의 편지를 듣고 맹세를 내려놓았다. 그는 마지막 싸움에서 당신의 곁을 지켰다. 끝까지 곁에.');
  else if (f('shard3_peace')) lines.push('서리봉 폐허 — 말렉 경은 빈 왕좌를 지키던 긴 밤을 끝내고 조각을 건넸다. 그는 얼음 속에서 마침내 잠들었다.');
  else if (f('shard3')) lines.push('서리봉 폐허 — 공허 기사 말렉 경은 마지막까지 왕의 기사로서 싸우다 쓰러졌다. 그의 방패는 이제 당신의 것이다.');
  const peaceful = (f('shard1_stealth') ? 1 : 0) + (f('shard2_peace') ? 1 : 0) + (f('shard3_peace') || f('malrec_ally') ? 1 : 0);
  lines.push(`피 흘리지 않고 얻은 조각: ${peaceful}/3`);
  if (f('king_weakened')) lines.push('왕성 — 당신의 말이 오스릭의 가슴에 닿았다. 왕관에 먹힌 왕은 한순간 아버지의 얼굴로 돌아왔다.');
  if (f('king_defeated')) lines.push('공허왕이 쓰러지자 하늘의 금이 닫혔다. 발드렌의 밤은 그날부터 하루에 한 줌씩 짧아졌다.');
  return lines;
}
