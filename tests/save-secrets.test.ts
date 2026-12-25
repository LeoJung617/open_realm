import { describe, it, expect } from 'vitest';
import { SAVE_VERSION, MAX_EXPLORED_CELLS, serializeSave, parseSave, newSaveData, type SaveData } from '../src/logic/save';
import { gainSurveyXp, takeSurveyPerk, surveyLevel } from '../src/logic/survey';
import { gainSkillXp } from '../src/logic/progression';

/** A save as the game wrote it before exploration and secrets existed: none of the new fields. */
function oldSave(): SaveData {
  const d = newSaveData();
  gainSkillXp(d.progress, 'blade', 300);
  d.flags = ['opening_done'];
  d.discovered = ['ashford'];
  d.playTime = 900;
  return d;
}

/** A save from deep into the dig: every new field filled. */
function richSave(): SaveData {
  const d = oldSave();
  gainSurveyXp(d.progress, 400);
  d.progress.perkPoints += 1;
  takeSurveyPerk(d.progress, 'sv_keen');
  d.explored = Array.from({ length: 48 * 48 }, (_, i) => (i % 3 === 0 ? 1 : 0));
  d.relics = ['relic_a', 'relic_b'];
  d.dug = ['dig_1', 'dig_2'];
  d.secrets = ['stone:s1', 'shrine:h1', 'site:dig_9', 'poi:p1', 'map:m1'];
  d.boons = ['boon_x'];
  d.kills = { wolf: 12, ghoul: 3, skeleton: 0 };
  d.dungeon = 'crypt_ashford';
  d.dungeonsCleared = ['barrow_1'];
  return d;
}

describe('save: exploration and secrets', () => {
  it('a save written before these fields existed still loads, untouched', () => {
    const d = oldSave();
    const text = serializeSave(d);
    const raw = JSON.parse(text);
    for (const k of ['explored', 'relics', 'dug', 'secrets', 'boons', 'kills', 'dungeon', 'dungeonsCleared']) expect(k in raw, k).toBe(false);
    expect('survey' in raw.progress).toBe(false);
    const back = parseSave(text);
    expect(back).not.toBeNull();
    expect(back).toEqual(d);
    expect(back!.relics).toBeUndefined();
    expect(back!.dungeon).toBeUndefined();
    expect(back!.progress.survey).toBeUndefined();
    expect(surveyLevel(back!.progress)).toBe(5);
  });

  it('a fresh save has none of them, so the format version did not move', () => {
    const d = newSaveData();
    expect(d.version).toBe(SAVE_VERSION);
    expect(SAVE_VERSION).toBe(1);
    expect(d.explored).toBeUndefined();
    expect(d.kills).toBeUndefined();
  });

  it('round-trips every new field', () => {
    const d = richSave();
    const back = parseSave(serializeSave(d));
    expect(back).toEqual(d);
    expect(back!.progress.survey!.level).toBeGreaterThan(5);
    expect(back!.progress.perks).toContain('sv_keen');
    expect(back!.explored).toHaveLength(48 * 48);
    expect(back!.kills).toEqual({ wolf: 12, ghoul: 3, skeleton: 0 });
    expect(back!.dungeon).toBe('crypt_ashford');
  });

  it('standing on the surface is saved as dungeon: null', () => {
    const d = richSave();
    d.dungeon = null;
    const back = parseSave(serializeSave(d));
    expect(back).not.toBeNull();
    expect(back!.dungeon).toBeNull();
  });

  it('accepts empty collections', () => {
    const d = oldSave();
    d.explored = []; d.relics = []; d.dug = []; d.secrets = []; d.boons = []; d.kills = {}; d.dungeonsCleared = [];
    expect(parseSave(serializeSave(d))).toEqual(d);
  });

  it('rejects malformed new fields without throwing', () => {
    const mutations: ((o: any) => void)[] = [
      o => { o.explored = [0, 1, 2]; },
      o => { o.explored = [0, 0.5]; },
      o => { o.explored = [true, false]; },
      o => { o.explored = ['1', '0']; },
      o => { o.explored = '0101'; },
      o => { o.explored = { 0: 1 }; },
      o => { o.explored = null; },
      o => { o.explored = new Array(MAX_EXPLORED_CELLS + 1).fill(0); },
      o => { o.relics = [1, 2]; },
      o => { o.relics = 'relic_a'; },
      o => { o.relics = null; },
      o => { o.dug = [null]; },
      o => { o.dug = {}; },
      o => { o.secrets = [['stone:s1']]; },
      o => { o.secrets = 7; },
      o => { o.boons = [{ id: 'b' }]; },
      o => { o.kills = { wolf: -1 }; },
      o => { o.kills = { wolf: 'many' }; },
      o => { o.kills = { wolf: null }; },
      o => { o.kills = { wolf: 1e400 }; },
      o => { o.kills = ['wolf']; },
      o => { o.kills = 12; },
      o => { o.kills = null; },
      o => { o.dungeon = 5; },
      o => { o.dungeon = ['crypt_ashford']; },
      o => { o.dungeon = { id: 'crypt_ashford' }; },
      o => { o.dungeon = false; },
      o => { o.dungeonsCleared = [3]; },
      o => { o.dungeonsCleared = 'barrow_1'; },
      o => { o.dungeonsCleared = null; },
      o => { o.progress.survey = { level: 0, xp: 0 }; },
      o => { o.progress.survey = { level: 101, xp: 0 }; },
      o => { o.progress.survey = { level: 'five', xp: 0 }; },
      o => { o.progress.survey = { level: 5, xp: -1 }; },
      o => { o.progress.survey = { level: 5 }; },
      o => { o.progress.survey = { xp: 3 }; },
      o => { o.progress.survey = 9; },
      o => { o.progress.survey = null; },
      o => { o.progress.survey = [5, 0]; },
    ];
    for (const m of mutations) {
      const o = JSON.parse(serializeSave(richSave())); m(o);
      const text = JSON.stringify(o);
      expect(() => parseSave(text), m.toString()).not.toThrow();
      expect(parseSave(text), m.toString()).toBeNull();
    }
  });

  it('a fog grid up to the cap is fine; the loader, not the format, matches it to its grid', () => {
    const d = oldSave();
    d.explored = new Array(MAX_EXPLORED_CELLS).fill(1);
    expect(parseSave(serializeSave(d))).not.toBeNull();
    d.explored = [1, 0, 1]; // any length passes validation
    expect(parseSave(serializeSave(d))).toEqual(d);
    expect(MAX_EXPLORED_CELLS).toBeGreaterThanOrEqual(48 * 48);
  });

  it('never throws on random truncations of a rich save', () => {
    const s = serializeSave(richSave());
    for (let i = 0; i < s.length; i += 11) expect(() => parseSave(s.slice(0, i))).not.toThrow();
  });
});
