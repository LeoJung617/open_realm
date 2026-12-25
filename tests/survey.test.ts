import { describe, it, expect } from 'vitest';
import {
  SURVEY_NAME, SURVEY_HINT, SURVEY_ICON, SURVEY_XP, SURVEY_PERKS, SENSE_REVEAL_SECONDS,
  surveyState, surveyLevel, surveyProgress, gainSurveyXp, digXp,
  getSurveyPerk, canTakeSurveyPerk, takeSurveyPerk, surveyMods,
} from '../src/logic/survey';
import { createProgress, gainSkillXp, skillXpToNext, charXpToNext, SKILL_IDS, SKILL_START, SKILL_MAX } from '../src/logic/progression';
import { PERKS } from '../src/logic/perks';
import { isGlyph } from './glyphs';

/** XP that lifts a fresh 탐사 skill exactly to `level`. */
function xpTo(level: number): number {
  let sum = 0;
  for (let l = SKILL_START; l < level; l++) sum += skillXpToNext(l);
  return sum;
}

describe('survey skill', () => {
  it('is the eighth skill, kept beside the seven', () => {
    expect(SURVEY_NAME).toBe('탐사');
    expect(SURVEY_HINT).toMatch(/[가-힣]/);
    expect(isGlyph(SURVEY_ICON)).toBe(true);
    expect(SKILL_IDS as readonly string[]).not.toContain('survey');
    const p = createProgress();
    expect(p.survey).toBeUndefined();
    expect(surveyLevel(p)).toBe(SKILL_START);
    expect(p.survey, 'reading the level must not create the state').toBeUndefined();
    expect(surveyProgress(p)).toBe(0);
    expect(surveyState(p)).toEqual({ level: SKILL_START, xp: 0 });
    expect(p.survey).toEqual({ level: SKILL_START, xp: 0 });
  });

  it('rises by digging and finding, at the pace of any other skill', () => {
    const a = createProgress();
    const b = createProgress();
    for (const amount of [SURVEY_XP.dig, SURVEY_XP.discover, SURVEY_XP.secret, SURVEY_XP.lore, SURVEY_XP.relic, SURVEY_XP.dungeon, 333]) {
      const ra = gainSurveyXp(a, amount);
      const rb = gainSkillXp(b, 'blade', amount);
      expect(ra.ups).toEqual(rb.skillUps.map((u) => u.level));
      expect(ra.levelUps).toBe(rb.levelUps);
    }
    expect(a.survey).toEqual(b.skills.blade);
    expect(a.charLevel).toBe(b.charLevel);
    expect(a.charXp).toBe(b.charXp);
    expect(a.perkPoints).toBe(b.perkPoints);
    expect(a.attrPoints).toBe(b.attrPoints);
    expect(surveyLevel(a)).toBeGreaterThan(SKILL_START);
  });

  it('the first dig is felt at once: one finished dig is most of a level, two always raise it', () => {
    const p = createProgress();
    expect(SURVEY_XP.dig).toBeGreaterThanOrEqual(skillXpToNext(SKILL_START) * 0.75);
    const r1 = gainSurveyXp(p, digXp(1));
    const r2 = gainSurveyXp(p, digXp(1));
    expect(r1.ups.length + r2.ups.length).toBeGreaterThanOrEqual(1);
    expect(surveyLevel(p)).toBeGreaterThanOrEqual(SKILL_START + 1);
    expect(surveyProgress(p)).toBeGreaterThanOrEqual(0);
    expect(surveyProgress(p)).toBeLessThan(1);
  });

  it('a level-up feeds character xp by the new level and can grant a perk point', () => {
    const p = createProgress();
    const r = gainSurveyXp(p, skillXpToNext(SKILL_START));
    expect(r.ups).toEqual([SKILL_START + 1]);
    expect(p.charXp).toBe(SKILL_START + 1);
    expect(r.levelUps).toBe(0);
    const q = createProgress();
    const big = gainSurveyXp(q, xpTo(12));
    expect(surveyLevel(q)).toBe(12);
    expect(big.ups).toEqual([6, 7, 8, 9, 10, 11, 12]);
    expect(big.levelUps).toBeGreaterThanOrEqual(1);
    expect(q.perkPoints).toBe(big.levelUps);
    expect(q.attrPoints).toBe(big.levelUps);
    expect(q.charXp).toBeLessThan(charXpToNext(q.charLevel));
  });

  it('ignores bad amounts and caps at the skill maximum', () => {
    const p = createProgress();
    for (const bad of [0, -5, NaN, Infinity, -Infinity]) {
      const r = gainSurveyXp(p, bad);
      expect(r).toEqual({ ups: [], levelUps: 0 });
    }
    expect(surveyState(p)).toEqual({ level: SKILL_START, xp: 0 });
    gainSurveyXp(p, 1e9);
    expect(surveyLevel(p)).toBe(SKILL_MAX);
    expect(p.survey!.xp).toBe(0);
    expect(surveyProgress(p)).toBe(1);
    const again = gainSurveyXp(p, 5000);
    expect(again.ups).toEqual([]);
    expect(surveyLevel(p)).toBe(SKILL_MAX);
  });

  it('deeper holes teach more, and odd depths are clamped', () => {
    expect(digXp(1)).toBe(SURVEY_XP.dig);
    expect(digXp(2)).toBeGreaterThan(digXp(1));
    expect(digXp(3)).toBeGreaterThan(digXp(2));
    expect(digXp(3)).toBeLessThanOrEqual(SURVEY_XP.dig * 2);
    expect(digXp(0)).toBe(digXp(1));
    expect(digXp(-4)).toBe(digXp(1));
    expect(digXp(99)).toBe(digXp(3));
    expect(digXp(NaN)).toBe(digXp(1));
    expect(digXp(2.9)).toBe(digXp(2));
  });

  it('every deed is worth something, and rare deeds are worth more than common ones', () => {
    for (const v of Object.values(SURVEY_XP)) { expect(Number.isFinite(v)).toBe(true); expect(v).toBeGreaterThan(0); }
    expect(SURVEY_XP.relic).toBeGreaterThan(SURVEY_XP.dig);
    expect(SURVEY_XP.dungeon).toBeGreaterThan(SURVEY_XP.dig);
    expect(SURVEY_XP.secret).toBeGreaterThan(SURVEY_XP.discover);
    // a pulse must not be worth spamming: finding one thing with it gives far less than digging it up
    expect(SURVEY_XP.senseFind * 4).toBeLessThan(SURVEY_XP.dig);
  });
});

describe('survey perks', () => {
  it('are well-formed, Korean, drawn with known glyphs and never collide with the seven skills\' perks', () => {
    expect(SURVEY_PERKS.length).toBeGreaterThanOrEqual(3);
    const ids = SURVEY_PERKS.map((d) => d.id);
    expect(new Set(ids).size).toBe(ids.length);
    const core = new Set(PERKS.map((d) => d.id));
    for (const d of SURVEY_PERKS) {
      expect(core.has(d.id), d.id).toBe(false);
      expect(d.id.startsWith('sv_'), d.id).toBe(true);
      expect(d.name, d.id).toMatch(/[가-힣]/);
      expect(d.desc.length, d.id).toBeGreaterThan(15);
      expect(d.desc, d.id).toMatch(/[가-힣]/);
      expect(isGlyph(d.icon), `${d.id} icon ${d.icon}`).toBe(true);
      expect(d.reqSkill, d.id).toBeGreaterThan(SKILL_START);
      expect(d.reqSkill, d.id).toBeLessThanOrEqual(SKILL_MAX);
      expect(getSurveyPerk(d.id)).toBe(d);
    }
    expect(getSurveyPerk('nope')).toBeUndefined();
    for (const id of ['sv_keen', 'sv_digger', 'sv_sense']) expect(ids, id).toContain(id);
  });

  it('prerequisites exist, ask for less skill than what they unlock, and form no cycle', () => {
    for (const d of SURVEY_PERKS) {
      if (!d.reqPerk) continue;
      const pre = getSurveyPerk(d.reqPerk);
      expect(pre, `${d.id} requires ${d.reqPerk}`).toBeDefined();
      expect(pre!.reqSkill, d.id).toBeLessThan(d.reqSkill);
      const seen = new Set<string>([d.id]);
      for (let cur = pre; cur; cur = cur.reqPerk ? getSurveyPerk(cur.reqPerk) : undefined) {
        expect(seen.has(cur.id), `cycle at ${cur.id}`).toBe(false);
        seen.add(cur.id);
      }
    }
    expect(SURVEY_PERKS.filter((d) => !d.reqPerk).map((d) => d.id)).toEqual(['sv_keen']);
  });

  it('need a perk point, the skill level and the perk before them', () => {
    const p = createProgress();
    p.perkPoints = 1;
    expect(canTakeSurveyPerk(p, 'sv_keen')).toBe(false); // level 5 < 8
    p.survey = { level: 8, xp: 0 };
    expect(canTakeSurveyPerk(p, 'nope')).toBe(false);
    expect(canTakeSurveyPerk(p, 'sv_digger')).toBe(false); // needs 15 and sv_keen
    expect(canTakeSurveyPerk(p, 'sv_keen')).toBe(true);
    expect(takeSurveyPerk(p, 'sv_keen')).toBe(true);
    expect(p.perks).toEqual(['sv_keen']);
    expect(p.perkPoints).toBe(0);
    expect(takeSurveyPerk(p, 'sv_keen')).toBe(false); // owned
    p.survey = { level: 30, xp: 0 };
    expect(canTakeSurveyPerk(p, 'sv_digger')).toBe(false); // no point left
    p.perkPoints = 5;
    expect(canTakeSurveyPerk(p, 'sv_sense')).toBe(false); // sv_digger missing
    expect(takeSurveyPerk(p, 'sv_sense')).toBe(false);
    expect(p.perkPoints).toBe(5);
    expect(takeSurveyPerk(p, 'sv_digger')).toBe(true);
    expect(takeSurveyPerk(p, 'sv_sense')).toBe(true);
    expect(p.perkPoints).toBe(3);
    expect(p.perks).toEqual(['sv_keen', 'sv_digger', 'sv_sense']);
  });

  it('every perk can be reached by a character who has the level and the points', () => {
    const p = createProgress();
    p.survey = { level: SKILL_MAX, xp: 0 };
    p.perkPoints = SURVEY_PERKS.length;
    let progress = true;
    while (progress) {
      progress = false;
      for (const d of SURVEY_PERKS) if (takeSurveyPerk(p, d.id)) progress = true;
    }
    expect([...p.perks].sort()).toEqual(SURVEY_PERKS.map((d) => d.id).sort());
    expect(p.perkPoints).toBe(0);
  });
});

describe('surveyMods', () => {
  it('a fresh wanderer senses 18 m plus a little per level, every 8 s, and digs slowly', () => {
    const p = createProgress();
    const m = surveyMods(p);
    expect(p.survey, 'surveyMods only reads').toBeUndefined();
    expect(m.senseRadius).toBeCloseTo(18 + SKILL_START * 0.35, 6);
    expect(m.senseCooldown).toBe(8);
    expect(m.digTime).toBeCloseTo(3.6 - SKILL_START * 0.03, 6);
    expect(m.digGoldMult).toBe(1);
    expect(m.passiveSense).toBe(0);
    expect(m.senseEnemies).toBe(false);
    expect(m.senseEnemySeconds).toBe(0);
    expect(m.ambushSense).toBe(false);
    expect(m.ambushDaze).toBe(0);
    expect(SENSE_REVEAL_SECONDS).toBeGreaterThan(m.senseCooldown);
  });

  it('skill widens the pulse and quickens the spade, without ever digging instantly', () => {
    const lo = createProgress(); lo.survey = { level: 10, xp: 0 };
    const hi = createProgress(); hi.survey = { level: 60, xp: 0 };
    const max = createProgress(); max.survey = { level: SKILL_MAX, xp: 0 };
    expect(surveyMods(hi).senseRadius).toBeGreaterThan(surveyMods(lo).senseRadius);
    expect(surveyMods(lo).senseRadius).toBeCloseTo(18 + 10 * 0.35, 6);
    expect(surveyMods(hi).digTime).toBeLessThan(surveyMods(lo).digTime);
    expect(surveyMods(max).digTime).toBeGreaterThanOrEqual(1.2);
    max.perks = SURVEY_PERKS.map((d) => d.id);
    const m = surveyMods(max);
    expect(m.digTime).toBeGreaterThanOrEqual(0.6);
    expect(m.senseRadius).toBeLessThan(90); // a pulse never covers a whole region
  });

  it('each perk changes what the wanderer can do', () => {
    const base = createProgress(); base.survey = { level: 30, xp: 0 };
    const b = surveyMods(base);
    const withPerk = (...ids: string[]) => { const p = createProgress(); p.survey = { level: 30, xp: 0 }; p.perks = ids; return surveyMods(p); };

    const keen = withPerk('sv_keen');
    expect(keen.senseRadius).toBeCloseTo(b.senseRadius * 1.5, 6);
    expect(keen.senseCooldown).toBe(b.senseCooldown / 2);

    const digger = withPerk('sv_digger');
    expect(digger.digTime).toBeCloseTo(b.digTime / 2, 6);
    expect(digger.digGoldMult).toBe(1.5);
    expect(digger.senseRadius).toBe(b.senseRadius);

    const sense = withPerk('sv_sense');
    expect(sense.passiveSense).toBeGreaterThan(0);
    expect(sense.passiveSense).toBeGreaterThan(b.senseRadius); // worth a perk only if it reaches past the pulse

    const echo = withPerk('sv_echo');
    expect(echo.senseEnemies).toBe(true);
    expect(echo.senseEnemySeconds).toBeGreaterThan(0);
    expect(echo.ambushSense).toBe(false);

    const grave = withPerk('sv_grave');
    expect(grave.ambushSense).toBe(true);
    expect(grave.ambushDaze).toBeGreaterThan(0);
    expect(grave.senseEnemies).toBe(false);

    // perks of the seven other skills leave the survey untouched
    expect(withPerk('blade_riposte', 'st_shadowstep')).toEqual(b);
  });
});
