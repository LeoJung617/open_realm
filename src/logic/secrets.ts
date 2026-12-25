/**
 * 묻힌 것들의 규칙: what a survey pulse answers to, what the spade turns up, what relics and boons add up to.
 * Content is in data/secrets.ts, data/relics.ts and data/pois.ts; the skill itself is in logic/survey.ts.
 * Pure: no three.js, no DOM. Nothing here changes the lists it is given: the game (game/explore.ts) keeps
 * the state and decides when a deed counts.
 *
 * Keys in the game's `secrets` list that these rules read (see SECRET_KEY):
 *   'site:<digSiteId>'  a hidden mound has been found out (pulse, stone, or a read map and a close look)
 *   'stone:<id>'        an old stone has been read        'shrine:<id>'  a shrine has given its boon
 *   'poi:<id>'          a place has been walked into      'map:<id>'     a treasure map has been read
 */
import { generateItem, makeItem, rollLoot, type Item } from './items';
import { SURVEY_XP, digXp, type SurveyMods } from './survey';
import { LOC, regionAt } from './world';
import { RELICS, RELIC_MAP, type RelicMods } from '../data/relics';
import { POIS, type PoiArea, type PoiDef } from '../data/pois';
import { DUNGEONS } from '../data/dungeons';
import {
  DIG_SITES, LORE_STONES, SHRINES, TREASURE_MAPS,
  type BoonDef, type DigSite, type LoreStone, type ShrineDef, type TreasureMapDef,
} from '../data/secrets';

/** Item base id of the spade. Digging needs one in the pack. */
export const SHOVEL_ITEM = 'shovel';

/** Keys kept in the game's `secrets` list, one per one-time find. */
export const SECRET_KEY = {
  stone: (id: string): string => `stone:${id}`,
  shrine: (id: string): string => `shrine:${id}`,
  site: (id: string): string => `site:${id}`,
  poi: (id: string): string => `poi:${id}`,
  map: (id: string): string => `map:${id}`,
} as const;

/** What the rules need to know of a save. The game state fits as it is. */
export interface SecretCtx {
  /** dig site ids already dug */
  dug: readonly string[];
  /** one-time finds, see SECRET_KEY */
  secrets: readonly string[];
  /** dungeon ids looted to the end; when given, their doors no longer answer a pulse */
  dungeonsCleared?: readonly string[];
}

// ───────────────────────── lookups ─────────────────────────
const byId = <T extends { id: string }>(list: readonly T[]): Record<string, T> => Object.fromEntries(list.map((x) => [x.id, x]));
const SITE_BY_ID = byId(DIG_SITES);
const MAP_BY_ID = byId(TREASURE_MAPS);
const STONE_BY_ID = byId(LORE_STONES);
const SHRINE_BY_ID = byId(SHRINES);
const POI_BY_ID = byId(POIS);
const MAP_BY_SITE: Record<string, TreasureMapDef> = Object.fromEntries(TREASURE_MAPS.map((m) => [m.site, m]));

export function siteById(id: string): DigSite | undefined { return SITE_BY_ID[id]; }
export function mapById(id: string): TreasureMapDef | undefined { return MAP_BY_ID[id]; }
export function stoneById(id: string): LoreStone | undefined { return STONE_BY_ID[id]; }
export function shrineById(id: string): ShrineDef | undefined { return SHRINE_BY_ID[id]; }
export function poiById(id: string): PoiDef | undefined { return POI_BY_ID[id]; }

/** The treasure map that leads to a dig site, if one does. */
export function mapForSite(siteId: string): TreasureMapDef | undefined { return MAP_BY_SITE[siteId]; }

/** True when an item base id is a treasure map (a map's item base has the id of its TreasureMapDef). */
export function isTreasureMap(baseId: string): boolean { return MAP_BY_ID[baseId] !== undefined; }

/** True once the place a map leads to has been dug: the paper is worth nothing now (and need not be handed out again). */
export function mapSpent(mapId: string, ctx: SecretCtx): boolean {
  const map = MAP_BY_ID[mapId];
  return map !== undefined && ctx.dug.includes(map.site);
}

/** The shrine a boon belongs to. */
export function boonById(boonId: string): { shrine: ShrineDef; boon: BoonDef } | undefined {
  for (const shrine of SHRINES) {
    const boon = shrine.boons.find((b) => b.id === boonId);
    if (boon) return { shrine, boon };
  }
  return undefined;
}

// ───────────────────────── dig sites: seen or not ─────────────────────────
/**
 * Whether the mound shows in the world. Open sites always do; hidden ones only once 'site:<id>' is in
 * `secrets`. Reading a treasure map is not enough by itself: the paper says where to look, and the
 * wanderer still has to go there. A site that has been dug counts as visible too (it is an open pit
 * now); check `dug` for the difference.
 */
export function siteVisible(site: DigSite, ctx: SecretCtx): boolean {
  return !site.hidden || ctx.dug.includes(site.id) || ctx.secrets.includes(SECRET_KEY.site(site.id));
}

/**
 * Mounds the map may mark with a cross: not yet dug, and either found out (a hidden one) or standing
 * in plain sight at a place the wanderer has walked into.
 */
export function knownSites(ctx: SecretCtx): DigSite[] {
  return DIG_SITES.filter((s) => {
    if (ctx.dug.includes(s.id)) return false;
    if (ctx.secrets.includes(SECRET_KEY.site(s.id))) return true;
    return !s.hidden && s.poi !== undefined && ctx.secrets.includes(SECRET_KEY.poi(s.poi));
  });
}

// ───────────────────────── the survey pulse ─────────────────────────
export type SenseKind = 'dig' | 'stone' | 'shrine' | 'door';

export interface SenseTarget {
  kind: SenseKind;
  /** dig site, stone or shrine id; for a door, the id of its point of interest */
  id: string;
  x: number; z: number;
  /** metres from the pulse */
  dist: number;
  /** dig: the mound does not show yet (this pulse is what finds it out) */
  hidden?: boolean;
  /** dig: something waits under it. Show it only to those who know 무덤지기의 예법 (SurveyMods.ambushSense). */
  ambush?: boolean;
  /** door: the dungeon it leads down to */
  dungeon?: string;
}

/**
 * Everything a pulse of `radius` metres at (x, z) answers to, nearest first: mounds not yet dug (open
 * and hidden alike), stones not yet read, shrines not yet used, and ways underground (all of them, or
 * only those not yet followed to the end when `ctx.dungeonsCleared` is given).
 */
export function senseTargets(x: number, z: number, radius: number, ctx: SecretCtx): SenseTarget[] {
  const out: SenseTarget[] = [];
  if (!(radius > 0)) return out;
  const near = (px: number, pz: number): number => { const d = Math.hypot(px - x, pz - z); return d <= radius ? d : -1; };
  for (const s of DIG_SITES) {
    const d = near(s.x, s.z);
    if (d < 0 || ctx.dug.includes(s.id)) continue;
    const t: SenseTarget = { kind: 'dig', id: s.id, x: s.x, z: s.z, dist: d };
    if (!siteVisible(s, ctx)) t.hidden = true;
    if (s.ambush) t.ambush = true;
    out.push(t);
  }
  for (const s of LORE_STONES) {
    const d = near(s.x, s.z);
    if (d >= 0 && !ctx.secrets.includes(SECRET_KEY.stone(s.id))) out.push({ kind: 'stone', id: s.id, x: s.x, z: s.z, dist: d });
  }
  for (const s of SHRINES) {
    const d = near(s.x, s.z);
    if (d >= 0 && !ctx.secrets.includes(SECRET_KEY.shrine(s.id))) out.push({ kind: 'shrine', id: s.id, x: s.x, z: s.z, dist: d });
  }
  for (const p of POIS) {
    if (!p.dungeon) continue;
    const d = near(p.x, p.z);
    if (d >= 0 && !(ctx.dungeonsCleared ?? []).includes(p.dungeon)) out.push({ kind: 'door', id: p.id, x: p.x, z: p.z, dist: d, dungeon: p.dungeon });
  }
  return out.sort((a, b) => a.dist - b.dist);
}

// ───────────────────────── digging ─────────────────────────
/** Dig time by depth, times SurveyMods.digTime (the same steps as digXp). */
export const DEPTH_TIME: readonly number[] = [1, 1.5, 2];
/** Gold paid in place of a relic the wanderer already carries (it should not happen in a normal game). */
export const RELIC_CONSOLATION_GOLD = 80;

const depthOf = (site: DigSite): number => Math.min(3, Math.max(1, Math.floor(Number.isFinite(site.depth) ? site.depth : 1)));

/** Seconds of digging before the spade strikes home. */
export function digDuration(site: DigSite, mods: Pick<SurveyMods, 'digTime'>): number {
  return mods.digTime * DEPTH_TIME[depthOf(site) - 1];
}

export interface DigOpts {
  /** relic ids the wanderer already holds: a relic among them is never returned again */
  owned?: readonly string[];
  /** lifts rolled gear and table gold to the wanderer's level when that is above the site's own */
  charLevel?: number;
}

export interface DigResult {
  /** already multiplied by SurveyMods.digGoldMult; gold-find from relics is the caller's to add */
  gold: number;
  items: Item[];
  /** relic id to hand over (never one in `opts.owned`) */
  relic?: string;
  /** enemy id that comes up with the spade */
  ambush?: string;
  /** story flag to set (the site's own `flag`) */
  flag?: string;
  /** one line to show as the spade strikes (the site's own `note`) */
  note?: string;
  /** 탐사 XP for the dig itself: digXp(depth). A relic's own XP is given when it joins the collection, not here. */
  xp: number;
}

/**
 * What a finished dig turns up. Same rng state, same result (item uids aside). The order of rolls is
 * fixed: the site's own gold, its loot table, then its piece of equipment.
 */
export function resolveDig(site: DigSite, rng: { next(): number }, mods: Pick<SurveyMods, 'digGoldMult'>, opts: DigOpts = {}): DigResult {
  const loot = site.loot;
  const own = Math.max(1, Math.floor(loot.level ?? 1));
  const level = Math.max(own, Math.floor(Number.isFinite(opts.charLevel) ? opts.charLevel! : 0));
  const ri = (a: number, b: number): number => { const lo = Math.min(a, b), hi = Math.max(a, b); return lo + Math.floor(rng.next() * (hi - lo + 1)); };
  let gold = loot.gold ? ri(loot.gold[0], loot.gold[1]) : 0;
  const items: Item[] = [];
  if (loot.item) items.push(makeItem(loot.item, { level: own, count: loot.count ?? 1 }));
  if (loot.table) {
    for (const it of rollLoot(rng, loot.table, level)) {
      if (it.baseId === 'gold') gold += it.stack ?? 1; else items.push(it);
    }
  }
  if (loot.equip) items.push(generateItem(rng, { level, ...loot.equip }));
  const out: DigResult = { gold: 0, items, xp: digXp(site.depth) };
  if (loot.relic && RELIC_MAP[loot.relic]) {
    if ((opts.owned ?? []).includes(loot.relic)) gold += RELIC_CONSOLATION_GOLD; else out.relic = loot.relic;
  }
  const mult = Number.isFinite(mods.digGoldMult) && mods.digGoldMult > 0 ? mods.digGoldMult : 1;
  out.gold = Math.round(gold * mult);
  if (site.ambush) out.ambush = site.ambush;
  if (site.flag) out.flag = site.flag;
  if (site.note) out.note = site.note;
  return out;
}

// ───────────────────────── relics and boons ─────────────────────────
/** No relic, no boon: every sum at zero, the price multiplier at one. */
export function emptyRelicStats(): Required<RelicMods> {
  return {
    maxHp: 0, maxMp: 0, maxSp: 0, armor: 0, moveSpeed: 0, critChance: 0, lifeSteal: 0, spellPower: 0, goldFind: 0,
    senseRadius: 0, stealth: 0, manaRegen: 0, priceMult: 1, nightSight: 0, rollIFrames: 0,
  };
}

/** Every field of RelicMods, for the interface to list. */
export const RELIC_STAT_KEYS = Object.keys(emptyRelicStats()) as (keyof RelicMods)[];

const tidy = (v: number): number => Math.round(v * 1e4) / 1e4;

/**
 * The lasting effect of every relic found and every boon taken. Everything adds up, except `priceMult`,
 * which multiplies. Unknown ids and repeats are ignored. A boon costs something, so a sum can end below
 * zero; the game puts its own floors on the totals it adds them to. Only three are bounded here:
 * `nightSight` stays within 0..1, `rollIFrames` is never negative and `priceMult` never below 0.5.
 */
export function relicStats(relics: readonly string[], boons: readonly string[] = []): Required<RelicMods> {
  const out = emptyRelicStats();
  const apply = (mods: RelicMods): void => {
    for (const k of RELIC_STAT_KEYS) {
      const v = mods[k];
      if (v === undefined || !Number.isFinite(v)) continue;
      if (k === 'priceMult') out.priceMult *= v; else out[k] += v;
    }
  };
  for (const id of new Set(relics)) { const r = RELIC_MAP[id]; if (r) apply(r.mods); }
  for (const id of new Set(boons)) { const b = boonById(id); if (b) apply(b.boon.mods); }
  for (const k of RELIC_STAT_KEYS) out[k] = tidy(out[k]);
  out.nightSight = Math.min(1, Math.max(0, out.nightSight));
  out.rollIFrames = Math.max(0, out.rollIFrames);
  out.priceMult = Math.max(0.5, out.priceMult);
  return out;
}

// ───────────────────────── points of interest ─────────────────────────
export interface PoiContents { sites: DigSite[]; stones: LoreStone[]; shrine?: ShrineDef; dungeon?: string }

/** What a point of interest holds (for the journal and the map). */
export function poiContents(poiId: string): PoiContents {
  const out: PoiContents = {
    sites: DIG_SITES.filter((s) => s.poi === poiId),
    stones: LORE_STONES.filter((s) => s.poi === poiId),
  };
  const shrine = SHRINES.find((s) => s.poi === poiId);
  if (shrine) out.shrine = shrine;
  const dungeon = POI_BY_ID[poiId]?.dungeon;
  if (dungeon) out.dungeon = dungeon;
  return out;
}

/**
 * How much of a place has been done: mounds dug, stones read, the shrine used, the way underground
 * followed to its end (needs `ctx.dungeonsCleared`). Hidden mounds count in the total from the start,
 * so a place can read "2/3" and tell the wanderer that something still lies under it.
 */
export function poiProgress(poiId: string, ctx: SecretCtx): { done: number; total: number } {
  const c = poiContents(poiId);
  let done = 0;
  for (const s of c.sites) if (ctx.dug.includes(s.id)) done++;
  for (const s of c.stones) if (ctx.secrets.includes(SECRET_KEY.stone(s.id))) done++;
  if (c.shrine && ctx.secrets.includes(SECRET_KEY.shrine(c.shrine.id))) done++;
  if (c.dungeon && (ctx.dungeonsCleared ?? []).includes(c.dungeon)) done++;
  return { done, total: c.sites.length + c.stones.length + (c.shrine ? 1 : 0) + (c.dungeon ? 1 : 0) };
}

/** Metres from the keep within which a place counts as the castle's surroundings. */
export const CASTLE_APPROACH_RADIUS = 260;

/** Which part of the realm a spot belongs to, for the journal's lists (names: POI_AREA_NAMES in data/pois.ts). */
export function poiArea(x: number, z: number): PoiArea {
  const r = regionAt(x, z);
  if (r === 'forest' || r === 'bog' || r === 'snow' || r === 'castle') return r;
  const keep = LOC.castle_keep;
  if (keep && Math.hypot(x - keep.x, z - keep.z) <= CASTLE_APPROACH_RADIUS) return 'castle';
  return 'meadow';
}

// ───────────────────────── how much there is to find ─────────────────────────
export interface SurveyBudget { dig: number; discover: number; secret: number; lore: number; relic: number; dungeon: number; total: number }

/**
 * All the 탐사 XP the world holds (every deed counts once per save): digs by depth, places walked into,
 * hidden mounds found out and shrines used (`secret`), stones read, relics, and underground places
 * followed to the end. The few points a pulse adds for each thing it marks first (`senseFind`) are left
 * out, so this is a floor.
 */
export function surveyBudget(): SurveyBudget {
  const dig = DIG_SITES.reduce((sum, s) => sum + digXp(s.depth), 0);
  const discover = POIS.filter((p) => p.discoverable !== false).length * SURVEY_XP.discover;
  const secret = (DIG_SITES.filter((s) => s.hidden).length + SHRINES.length) * SURVEY_XP.secret;
  const lore = LORE_STONES.length * SURVEY_XP.lore;
  const relic = RELICS.length * SURVEY_XP.relic;
  const dungeon = DUNGEONS.length * SURVEY_XP.dungeon;
  return { dig, discover, secret, lore, relic, dungeon, total: dig + discover + secret + lore + relic + dungeon };
}
