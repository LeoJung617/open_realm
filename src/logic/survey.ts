/**
 * 탐사 (survey): the eighth use-based skill. It grows by digging, finding hidden things and reading old stones.
 * Kept outside SKILL_IDS (an existing test pins the seven core skills) but it feeds character level the same way.
 * STUB — the rules below are the contract; the logic owner completes and tests them.
 */
import { SKILL_MAX, SKILL_START, charXpToNext, skillXpToNext, type ProgressState, type SkillState } from './progression';

export const SURVEY_NAME = '탐사';
export const SURVEY_HINT = '땅을 파고, 숨겨진 것을 찾고, 옛 비석을 읽으면 오른다';

/** XP per deed. */
export const SURVEY_XP = { dig: 14, discover: 6, secret: 10, lore: 6, senseFind: 3, relic: 20, dungeon: 25 } as const;

export function surveyState(p: ProgressState): SkillState {
  return (p.survey ??= { level: SKILL_START, xp: 0 });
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

/** Ids go into progress.perks like any other perk. */
export const SURVEY_PERKS: SurveyPerkDef[] = [
  { id: 'sv_keen', reqSkill: 8, icon: 'eye', name: '예리한 눈', desc: '살피기가 닿는 거리가 절반 더 늘고, 다시 쓸 수 있을 때까지의 시간이 절반으로 준다.' },
  { id: 'sv_digger', reqSkill: 15, reqPerk: 'sv_keen', icon: 'shovel', name: '도굴꾼의 손', desc: '땅을 두 배 빨리 파고, 파낸 자리에서 금화를 절반 더 찾는다.' },
  { id: 'sv_sense', reqSkill: 25, reqPerk: 'sv_digger', icon: 'relic', name: '보물 감각', desc: '살피지 않아도 가까이 묻힌 것이 미니맵에 어렴풋이 비친다.' },
];

export function canTakeSurveyPerk(p: ProgressState, id: string): boolean {
  const d = SURVEY_PERKS.find((x) => x.id === id);
  if (!d || p.perkPoints <= 0 || p.perks.includes(id)) return false;
  if (surveyState(p).level < d.reqSkill) return false;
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
}

export function surveyMods(p: ProgressState): SurveyMods {
  const lv = surveyState(p).level;
  const has = (id: string) => p.perks.includes(id);
  return {
    senseRadius: (18 + lv * 0.35) * (has('sv_keen') ? 1.5 : 1),
    senseCooldown: has('sv_keen') ? 4 : 8,
    digTime: Math.max(1.2, 3.6 - lv * 0.03) * (has('sv_digger') ? 0.5 : 1),
    digGoldMult: has('sv_digger') ? 1.5 : 1,
    passiveSense: has('sv_sense') ? 45 : 0,
  };
}
