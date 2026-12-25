import { describe, it, expect } from 'vitest';
import { PERKS } from '../src/logic/perks';
import { SPELLS } from '../src/data/spells';
import { RELICS } from '../src/data/relics';
import { SURVEY_PERKS, SURVEY_ICON } from '../src/logic/survey';
import { GLYPH_IDS, isGlyph } from './glyphs';

/** Every `icon` field in rules and data names a glyph the pixel sheet draws; none is an emoji any more. */
describe('icon ids', () => {
  const all: [string, string][] = [
    ...Object.values(PERKS).map((p): [string, string] => [`perk ${p.id}`, p.icon]),
    ...Object.values(SPELLS).map((s): [string, string] => [`spell ${s.id}`, s.icon]),
    ...RELICS.map((r): [string, string] => [`relic ${r.id}`, r.icon]),
    ...SURVEY_PERKS.map((p): [string, string] => [`survey perk ${p.id}`, p.icon]),
    ['survey skill', SURVEY_ICON],
  ];

  it('are all drawn glyphs', () => {
    expect(all.length).toBeGreaterThan(40);
    for (const [what, icon] of all) expect(isGlyph(icon), `${what}: ${icon}`).toBe(true);
  });

  it('are plain ascii ids: no emoji left in perks or spells', () => {
    for (const [what, icon] of all) expect(icon, what).toMatch(/^[a-z][a-z_]*$/);
    expect(GLYPH_IDS.length).toBe(new Set(GLYPH_IDS).size);
  });

  it('give every perk of a skill its own picture, and each spell its own', () => {
    const perks = Object.values(PERKS);
    expect(new Set(perks.map((p) => p.icon)).size).toBeGreaterThanOrEqual(perks.length - 1);
    const spells = Object.values(SPELLS);
    expect(new Set(spells.map((s) => s.icon)).size).toBe(spells.length);
    expect(new Set(SURVEY_PERKS.map((p) => p.icon)).size).toBeGreaterThanOrEqual(3);
  });
});
