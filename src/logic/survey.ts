/**
 * 탐사 (survey): the eighth use-based skill. It grows by digging, finding hidden things and reading old stones.
 * Kept outside SKILL_IDS (an existing test pins the seven core skills) but it feeds character level the same way.
 * Pure: no three.js, no DOM.
 */
import { SKILL_MAX, SKILL_START, charXpToNext, skillXpToNext, type ProgressState, type SkillState } from './progression';

export const SURVEY_NAME = '탐사';
export const SURVEY_HINT = '땅을 파고, 숨겨진 것을 찾고, 옛 비석을 읽으면 오른다';
/** glyph id of the skill card */
export const SURVEY_ICON = 'skill_survey';

/**
 * XP per deed. Every deed happens once per save, so the whole world holds a fixed amount of 탐사 XP
 * (logic/secrets.ts: surveyBudget). The numbers are set so that the first dig chain (요른의 묫자리 → 쪽지 →
 * 무덤 방울) reaches the first perk (8), about three fifths of everything reaches the last one (25), and
 * finding it all ends just short of 30 (checked against the content in tests/secrets-data.test.ts).
 *  dig       finishing a dig at a site, at depth 1 (see digXp for deeper ones)
 *  discover  walking into a point of interest for the first time
 *  secret    uncovering a hidden dig site (pulse, treasure map or stone) or taking a shrine's boon
 *  lore      reading an old stone for the first time
 *  senseFind each thing a survey pulse shows for the first time
 *  relic     lifting a relic out of the ground or a tomb
 *  dungeon   looting the end room of an underground place
 */
export const SURVEY_XP = { dig: 30, discover: 16, secret: 26, lore: 20, senseFind: 5, relic: 55, dungeon: 60 } as const;

/** Dig XP grows with depth: 1 → 30, 2 → 45, 3 → 60 (deeper holes take longer and hide better things). */
export function digXp(depth: number): number {
  const d = Math.min(3, Math.max(1, Math.floor(Number.isFinite(depth) ? depth : 1)));
  return SURVEY_XP.dig * (1 + 0.5 * (d - 1));
}

/** The skill's state, created on first use (old saves have none). Mutates `p`; use surveyLevel to only read. */
export function surveyState(p: ProgressState): SkillState {
  return (p.survey ??= { level: SKILL_START, xp: 0 });
}

/** Current 탐사 level without touching the state. */
export function surveyLevel(p: ProgressState): number {
  return p.survey?.level ?? SKILL_START;
}

/** Progress toward the next 탐사 level (0..1), for the skill card. */
export function surveyProgress(p: ProgressState): number {
  const s = p.survey;
  if (!s) return 0;
  return s.level >= SKILL_MAX ? 1 : Math.min(1, s.xp / skillXpToNext(s.level));
}

export interface SurveyGain { ups: number[]; levelUps: number }

export function gainSurveyXp(p: ProgressState, amount: number): SurveyGain {
  const out: SurveyGain = { ups: [], levelUps: 0 };
  const s = surveyState(p);
  if (!Number.isFinite(amount) || amount <= 0 || s.level >= SKILL_MAX) return out;
  s.xp += amount;
  while (s.level < SKILL_MAX && s.xp >= skillXpToNext(s.level)) {
    s.xp -= skillXpToNext(s.level);
    s.level += 1;
    out.ups.push(s.level);
    p.charXp += s.level;
    while (p.charXp >= charXpToNext(p.charLevel)) {
      p.charXp -= charXpToNext(p.charLevel);
      p.charLevel += 1; p.perkPoints += 1; p.attrPoints += 1;
      out.levelUps += 1;
    }
  }
  if (s.level >= SKILL_MAX) s.xp = 0;
  return out;
}

export interface SurveyPerkDef { id: string; name: string; desc: string; reqSkill: number; reqPerk?: string; icon: string }

/**
 * Ids go into progress.perks like any other perk. Two branches grow from 예리한 눈:
 * the spade (도굴꾼의 손 → 보물 감각) and the ear (숨은 기척 → 무덤지기의 예법).
 */
export const SURVEY_PERKS: SurveyPerkDef[] = [
  { id: 'sv_keen', reqSkill: 8, icon: 'eye', name: '예리한 눈', desc: '살피기가 닿는 거리가 절반 더 늘고, 다시 쓸 수 있을 때까지의 시간이 절반으로 준다.' },
  { id: 'sv_digger', reqSkill: 15, reqPerk: 'sv_keen', icon: 'dig', name: '도굴꾼의 손', desc: '땅을 두 배 빨리 파고, 파낸 자리에서 금화를 절반 더 찾는다.' },
  { id: 'sv_sense', reqSkill: 25, reqPerk: 'sv_digger', icon: 'sense', name: '보물 감각', desc: '살피지 않아도 가까이 묻힌 것이 미니맵에 어렴풋이 비친다.' },
  { id: 'sv_echo', reqSkill: 12, reqPerk: 'sv_keen', icon: 'bell', name: '숨은 기척', desc: '살피기의 울림이 벽과 어둠 너머 숨 쉬는 것까지 훑는다. 닿은 적은 몇 초 동안 윤곽이 드러나고 미니맵에 찍힌다. 싸울지 돌아갈지, 문을 열기 전에 정할 수 있다.' },
  { id: 'sv_grave', reqSkill: 20, reqPerk: 'sv_echo', icon: 'bone', name: '무덤지기의 예법', desc: '삽을 대기 전에 땅 밑의 기척을 읽는다. 살피기가 무언가 웅크린 자리를 붉게 알려 주고, 파헤쳐져 나온 것은 한동안 당신을 알아보지 못한다. 등을 보인 채로.' },
];

const SURVEY_PERK_MAP = new Map(SURVEY_PERKS.map((d) => [d.id, d]));

export function getSurveyPerk(id: string): SurveyPerkDef | undefined {
  return SURVEY_PERK_MAP.get(id);
}

export function canTakeSurveyPerk(p: ProgressState, id: string): boolean {
  const d = SURVEY_PERK_MAP.get(id);
  if (!d || p.perkPoints <= 0 || p.perks.includes(id)) return false;
  if (surveyLevel(p) < d.reqSkill) return false;
  if (d.reqPerk && !p.perks.includes(d.reqPerk)) return false;
  return true;
}

export function takeSurveyPerk(p: ProgressState, id: string): boolean {
  if (!canTakeSurveyPerk(p, id)) return false;
  p.perkPoints -= 1;
  p.perks.push(id);
  return true;
}

export interface SurveyMods {
  /** metres the survey pulse (V) reaches */
  senseRadius: number;
  /** seconds between pulses */
  senseCooldown: number;
  /** seconds to dig a depth-1 site */
  digTime: number;
  digGoldMult: number;
  /** metres within which buried things show on the minimap without a pulse (0 = off) */
  passiveSense: number;
  /** 숨은 기척: the pulse also shows enemies inside its radius, through walls */
  senseEnemies?: boolean;
  /** seconds a pulsed enemy stays outlined (0 without 숨은 기척) */
  senseEnemySeconds?: number;
  /** 무덤지기의 예법: the pulse marks dig sites where something waits */
  ambushSense?: boolean;
  /** seconds a dug-up ambusher stays unaware of the digger (0 = it attacks at once) */
  ambushDaze?: number;
}

/** Seconds a pulse keeps buried things marked. */
export const SENSE_REVEAL_SECONDS = 10;

/** Reads only: never creates the skill state. Every field is filled. */
export function surveyMods(p: ProgressState): Required<SurveyMods> {
  const lv = surveyLevel(p);
  const has = (id: string) => p.perks.includes(id);
  return {
    senseRadius: (18 + lv * 0.35) * (has('sv_keen') ? 1.5 : 1),
    senseCooldown: has('sv_keen') ? 4 : 8,
    digTime: Math.max(1.2, 3.6 - lv * 0.03) * (has('sv_digger') ? 0.5 : 1),
    digGoldMult: has('sv_digger') ? 1.5 : 1,
    passiveSense: has('sv_sense') ? 45 : 0,
    senseEnemies: has('sv_echo'),
    senseEnemySeconds: has('sv_echo') ? 6 : 0,
    ambushSense: has('sv_grave'),
    ambushDaze: has('sv_grave') ? 3 : 0,
  };
}
