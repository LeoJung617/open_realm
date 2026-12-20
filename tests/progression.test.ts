import { describe, it, expect } from 'vitest';
import { createProgress, skillXpToNext, charXpToNext, gainSkillXp, spendAttr, XP_REWARDS, SKILL_NAMES, SKILL_IDS } from '../src/logic/progression';

describe('progression', () => {
  it('creates a fresh character', () => {
    const p = createProgress();
    expect(p.charLevel).toBe(1);
    expect(p.maxHp).toBe(100); expect(p.maxMp).toBe(60); expect(p.maxSp).toBe(100);
    expect(SKILL_IDS).toHaveLength(7);
    for (const id of SKILL_IDS) { expect(p.skills[id]).toEqual({ level: 5, xp: 0 }); expect(SKILL_NAMES[id].length).toBeGreaterThan(0); }
    expect(SKILL_NAMES.blade).toBe('검술');
    expect(p.perkPoints).toBe(0); expect(p.perks).toEqual([]);
  });

  it('skill 5→6 takes about six good hits and cost grows with level', () => {
    const hits = skillXpToNext(5) / XP_REWARDS.hit;
    expect(hits).toBeGreaterThanOrEqual(5);
    expect(hits).toBeLessThanOrEqual(8);
    expect(skillXpToNext(20)).toBeGreaterThan(skillXpToNext(10));
    expect(skillXpToNext(50)).toBeGreaterThan(skillXpToNext(20) * 3);
  });

  it('using a skill raises it and feeds character xp by the new level', () => {
    const p = createProgress();
    const r = gainSkillXp(p, 'blade', skillXpToNext(5));
    expect(r.skillUps).toEqual([{ skill: 'blade', level: 6 }]);
    expect(p.skills.blade.level).toBe(6);
    expect(p.charXp).toBe(6);
    expect(r.levelUps).toBe(0);
  });

  it('three early skill-ups give the first character level, with a perk and an attribute point', () => {
    const p = createProgress();
    gainSkillXp(p, 'blade', skillXpToNext(5));
    gainSkillXp(p, 'athletics', skillXpToNext(5));
    expect(p.charLevel).toBe(1);
    const r = gainSkillXp(p, 'blade', skillXpToNext(6));
    expect(r.levelUps).toBe(1);
    expect(p.charLevel).toBe(2);
    expect(p.perkPoints).toBe(1);
    expect(p.attrPoints).toBe(1);
    expect(charXpToNext(2)).toBeGreaterThan(charXpToNext(1));
  });

  it('a large xp grant can raise several levels at once', () => {
    const p = createProgress();
    const r = gainSkillXp(p, 'destruction', 5000);
    expect(r.skillUps.length).toBeGreaterThan(3);
    expect(r.skillUps[0]).toEqual({ skill: 'destruction', level: 6 });
    expect(p.skills.destruction.level).toBe(r.skillUps[r.skillUps.length - 1].level);
  });

  it('skills cap at 100', () => {
    const p = createProgress();
    gainSkillXp(p, 'stealth', 1e9);
    expect(p.skills.stealth.level).toBe(100);
    const r = gainSkillXp(p, 'stealth', 1000);
    expect(r.skillUps).toEqual([]);
    expect(p.skills.stealth.level).toBe(100);
  });

  it('ignores invalid amounts', () => {
    const p = createProgress();
    gainSkillXp(p, 'speech', -50); gainSkillXp(p, 'speech', Number.NaN);
    expect(p.skills.speech).toEqual({ level: 5, xp: 0 });
  });

  it('spending attribute points raises a pool by 10', () => {
    const p = createProgress();
    expect(spendAttr(p, 'hp')).toBe(false);
    p.attrPoints = 2;
    expect(spendAttr(p, 'hp')).toBe(true);
    expect(spendAttr(p, 'mp')).toBe(true);
    expect(p.maxHp).toBe(110); expect(p.maxMp).toBe(70);
    expect(p.attrPoints).toBe(0);
  });
});

import { hitXp } from '../src/logic/progression';
describe('hitXp', () => {
  it('grows with enemy level so mid-game is not a grind', () => {
    expect(hitXp(1)).toBe(XP_REWARDS.hit);
    expect(hitXp(10)).toBeGreaterThan(hitXp(3));
    expect(hitXp(Number.NaN)).toBe(XP_REWARDS.hit);
  });
});

describe('XP_REWARDS aliases used by the game layer', () => {
  it('kill = killBonus and healPer10 = 10 × healPerHp', () => {
    expect(XP_REWARDS.kill).toBe(XP_REWARDS.killBonus);
    expect(XP_REWARDS.healPer10).toBeCloseTo(XP_REWARDS.healPerHp * 10);
  });
});
