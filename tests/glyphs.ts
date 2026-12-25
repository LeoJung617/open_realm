/**
 * The glyph ids the pixel icon sheet promises to draw (the contract between data and the icon painter).
 * A test helper, not a test: every `icon` field in rules and data must be one of these.
 */
export const GLYPH_IDS: readonly string[] = (
  'sword axe greatsword dagger bow staff shield helm hood armor_cloth armor_leather armor_chain armor_plate ring amulet ' +
  'potion_hp potion_mp potion_sp food tome scroll letter key shard coin gem shovel map relic bone pelt herb torch lantern ' +
  'crown skull candle bell chalice mask horn feather tooth seal hourglass book urn fire frost shock heal ward nova chain void ' +
  'skill_blade skill_archery skill_destruction skill_restoration skill_stealth skill_speech skill_athletics skill_survey ' +
  'riposte bleed whirlwind slowaim pierce multishot explode freeze manaflow aura shadowstep pickpocket assassin haggle beast ' +
  'intimidate gale roll iron eye dig sense'
).split(' ');

const SET = new Set(GLYPH_IDS);

export function isGlyph(id: unknown): boolean {
  return typeof id === 'string' && SET.has(id);
}
