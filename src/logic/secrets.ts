/**
 * 묻힌 것들의 규칙: what a survey pulse finds, what the spade turns up, what relics and boons add up to.
 * Content is in data/secrets.ts, data/relics.ts and data/pois.ts; the skill itself is in logic/survey.ts.
 * Pure: no three.js, no DOM. Nothing here changes the lists it is given. Every deed returns the keys the
 * caller should push into the game's `secrets` list (`add`) and the 탐사 XP it is worth (`xp`), so the
 * caller decides when a deed counts (after the dig finishes, when the paper is closed, and so on).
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
  /** dungeon ids looted to the end; their doors no longer answer a pulse */
  dungeonsCleared?: readonly string[];
}

/** What a deed gives back: keys for `secrets`, and 탐사 XP. Both are empty when nothing was new. */
export interface Found { add: string[]; xp: number }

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

/** The shrine a boon belongs to. */
export function boonById(boonId: string): { shrine: ShrineDef; boon: BoonDef } | undefined {
  for (const shrine of SHRINES) {
    const boon = shrine.boons.find((b) => b.id === boonId);
    if (boon) return { shrine, boon };
  }
  return undefined;
}

// ───────────────────────── dig sites: seen or not ─────────────────────────
/** A site marked on the map: revealed by a pulse, a stone or a treasure map, or seen at a place the wanderer found. */
export function siteMarked(site: DigSite, ctx: SecretCtx): boolean {
  if (ctx.secrets.includes(SECRET_KEY.site(site.id))) return true;
  const map = MAP_BY_SITE[site.id];
  return map !== undefined && ctx.secrets.includes(SECRET_KEY.map(map.id));
}

/**
 * Whether the mound shows in the world. Open sites always do; hidden ones only once they are marked.
 * A site that has been dug counts as visible too (it is an open pit now); check `dug` for the difference.
 */
export function siteVisible(site: DigSite, ctx: SecretCtx): boolean {
  return !site.hidden || ctx.dug.includes(site.id) || siteMarked(site, ctx);
}

/** Mounds the map may mark with a cross: marked (see siteMarked) and not yet dug. */
export function knownSites(ctx: SecretCtx): DigSite[] {
  return DIG_SITES.filter((s) => !ctx.dug.includes(s.id) && siteMarked(s, ctx));
}

/** Metres within which the spade reaches a mound. */
export const DIG_REACH = 2.4;

/** The nearest mound the wanderer could dig from here: visible, not yet dug, within reach. */
export function diggableSite(x: number, z: number, ctx: SecretCtx, reach = DIG_REACH): DigSite | null {
  let best: DigSite | null = null, bestD = reach;
  for (const s of DIG_SITES) {
    const d = Math.hypot(s.x - x, s.z - z);
    if (d > bestD || ctx.dug.includes(s.id) || !siteVisible(s, ctx)) continue;
    best = s; bestD = d;
  }
  return best;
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
  /** dig: nothing marked this site before (the pulse is what finds it) */
  fresh?: boolean;
  /** dig: the mound did not show before */
  hidden?: boolean;
  /** dig: something waits under it. Show this only with 무덤지기의 예법 (resolvePulse strips it otherwise). */
  ambush?: boolean;
  /** door: the dungeon it leads down to */
  dungeon?: string;
}

/**
 * Everything a pulse of `radius` metres at (x, z) answers to, nearest first:
 * mounds not yet dug (hidden ones too), stones not yet read, shrines not yet used, and ways underground
 * not yet followed to the end.
 */
export function senseTargets(x: number, z: number, radius: number, ctx: SecretCtx): SenseTarget[] {
  const out: SenseTarget[] = [];
  if (!(radius > 0)) return out;
  const near = (px: number, pz: number): number => { const d = Math.hypot(px - x, pz - z); return d <= radius ? d : -1; };
  for (const s of DIG_SITES) {
    const d = near(s.x, s.z);
    if (d < 0 || ctx.dug.includes(s.id)) continue;
    const t: SenseTarget = { kind: 'dig', id: s.id, x: s.x, z: s.z, dist: d };
    if (!siteMarked(s, ctx)) t.fresh = true;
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

export interface Revealed extends Found { targets: SenseTarget[] }

/**
 * What looking over the ground within `radius` uncovers. `add` holds 'site:<id>' for every mound that was
 * not marked before. XP is given once per mound, because the key remembers it: a hidden one is worth
 * `secret + senseFind`, one that showed anyway only `senseFind`. Stones, shrines and doors give nothing
 * here; they pay when they are read, used or entered.
 */
export function revealAround(x: number, z: number, radius: number, ctx: SecretCtx): Revealed {
  const targets = senseTargets(x, z, radius, ctx);
  const add: string[] = [];
  let xp = 0;
  for (const t of targets) {
    if (t.kind !== 'dig' || !t.fresh) continue;
    add.push(SECRET_KEY.site(t.id));
    xp += SURVEY_XP.senseFind + (t.hidden ? SURVEY_XP.secret : 0);
  }
  return { targets, add, xp };
}

/** Metres a pulse reaches once relics and boons have had their say (`senseRadiusPct` is relicStats().senseRadius). */
export function effectiveSenseRadius(mods: Pick<SurveyMods, 'senseRadius'>, senseRadiusPct = 0): number {
  const pct = Number.isFinite(senseRadiusPct) ? senseRadiusPct : 0;
  return Math.max(6, mods.senseRadius * (1 + pct / 100));
}

export interface PulseResult extends Revealed {
  /** metres this pulse reached */
  radius: number;
}

/** One press of the survey key. The `ambush` mark is kept only for those who know 무덤지기의 예법. */
export function resolvePulse(x: number, z: number, ctx: SecretCtx, mods: SurveyMods, senseRadiusPct = 0): PulseResult {
  const radius = effectiveSenseRadius(mods, senseRadiusPct);
  const r = revealAround(x, z, radius, ctx);
  if (!mods.ambushSense) for (const t of r.targets) delete t.ambush;
  return { radius, ...r };
}

/** 보물 감각: what shows by itself as the wanderer walks (nothing without the perk). Call it now and then, not every frame. */
export function passiveReveal(x: number, z: number, ctx: SecretCtx, mods: SurveyMods): Revealed {
  if (!(mods.passiveSense > 0)) return { targets: [], add: [], xp: 0 };
  const r = revealAround(x, z, mods.passiveSense, ctx);
  if (!mods.ambushSense) for (const t of r.targets) delete t.ambush;
  return r;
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
  /** relic ids the wanderer already holds */
  owned?: readonly string[];
  /** the wanderer's level */
  charLevel?: number;
}

export interface DigResult {
  /** already multiplied by SurveyMods.digGoldMult; gold-find from relics is the caller's to add */
  gold: number;
  items: Item[];
  /** relic id to hand over (never one in `owned`) */
  relic?: string;
  /** enemy id that comes up with the spade */
  ambush?: string;
  /** story flag to set */
  flag?: string;
  /** one line to show as the spade strikes */
  note?: string;
  /** 탐사 XP for the dig itself. A relic's own XP is given when it joins the collection, not here. */
  xp: number;
}

/**
 * What a finished dig turns up. Same rng state, same result (item uids aside); the rolls come in a fixed
 * order: the site's own gold, its loot table, its piece of equipment.
 * `owned` is the list of relic ids already held (or a DigOpts object carrying it and the level).
 * `playerLevel` lifts the level of rolled gear and table gold to the wanderer's own when that is higher,
 * so an early site dug late is still worth the walk.
 */
export function resolveDig(
  site: DigSite, rng: { next(): number }, mods: Pick<SurveyMods, 'digGoldMult'>,
  owned: readonly string[] | DigOpts = [], playerLevel = 0,
): DigResult {
  const opts: DigOpts = Array.isArray(owned) ? { owned: owned as readonly string[], charLevel: playerLevel } : (owned as DigOpts);
  const have = opts.owned ?? [];
  const charLevel = opts.charLevel ?? playerLevel;
  const loot = site.loot;
  const own = Math.max(1, Math.floor(loot.level ?? 1));
  const level = Math.max(own, Math.floor(Number.isFinite(charLevel) ? charLevel : 0));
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
    if (have.includes(loot.relic)) gold += RELIC_CONSOLATION_GOLD; else out.relic = loot.relic;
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
 * which multiplies. Unknown ids and repeats are ignored. Boons can push a sum below zero (each one costs
 * something); `nightSight` stays within 0..1, `rollIFrames` never goes below zero and `priceMult` never below 0.5.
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

// ───────────────────────── treasure maps ─────────────────────────
export interface MapRead extends Found {
  map: TreasureMapDef;
  site: DigSite;
  /** nothing in `secrets` said this map had been read */
  first: boolean;
  /** its place has been dug already: the paper is worth nothing now */
  spent: boolean;
}

/**
 * Reading a treasure map (the item's base id is the map id). The first read marks the place:
 * `add` holds 'map:<id>' and, unless it is there already, 'site:<siteId>'. XP (`secret`) only when the
 * place was neither marked nor dug before. Returns null for an unknown map.
 */
export function readMap(mapId: string, ctx: SecretCtx): MapRead | null {
  const map = MAP_BY_ID[mapId];
  const site = map ? SITE_BY_ID[map.site] : undefined;
  if (!map || !site) return null;
  const mapKey = SECRET_KEY.map(map.id), siteKey = SECRET_KEY.site(site.id);
  const first = !ctx.secrets.includes(mapKey);
  const spent = ctx.dug.includes(site.id);
  const known = ctx.secrets.includes(siteKey) || !first;
  const add: string[] = [];
  if (first) add.push(mapKey);
  if (!ctx.secrets.includes(siteKey) && !spent) add.push(siteKey);
  return { map, site, first, spent, add, xp: !known && !spent ? SURVEY_XP.secret : 0 };
}

/** True once the place a map leads to has been dug: the paper can be thrown away (or not handed out at all). */
export function mapSpent(mapId: string, ctx: SecretCtx): boolean {
  const map = MAP_BY_ID[mapId];
  return map !== undefined && ctx.dug.includes(map.site);
}

// ───────────────────────── old stones ─────────────────────────
export interface StoneRead extends Found {
  stone: LoreStone;
  first: boolean;
  /** the buried thing this reading gave away, when it was not known before */
  reveals?: DigSite;
}

/**
 * Reading an old stone. The first read adds 'stone:<id>' and gives `lore` XP; if the stone gives away a
 * buried thing not yet marked or dug, also 'site:<siteId>' and `secret` XP. Returns null for an unknown stone.
 */
export function readStone(stoneId: string, ctx: SecretCtx): StoneRead | null {
  const stone = STONE_BY_ID[stoneId];
  if (!stone) return null;
  const key = SECRET_KEY.stone(stone.id);
  const first = !ctx.secrets.includes(key);
  const out: StoneRead = { stone, first, add: [], xp: 0 };
  if (!first) return out;
  out.add.push(key);
  out.xp = SURVEY_XP.lore;
  const site = stone.revealsSite ? SITE_BY_ID[stone.revealsSite] : undefined;
  if (site && !ctx.dug.includes(site.id) && !siteMarked(site, ctx)) {
    out.add.push(SECRET_KEY.site(site.id));
    out.xp += SURVEY_XP.secret;
    out.reveals = site;
  }
  return out;
}

// ───────────────────────── shrines ─────────────────────────
/** A shrine gives one boon, once. */
export function shrineUsed(shrineId: string, ctx: SecretCtx): boolean {
  return ctx.secrets.includes(SECRET_KEY.shrine(shrineId));
}

export function canTakeBoon(shrineId: string, boonId: string, ctx: SecretCtx): boolean {
  const shrine = SHRINE_BY_ID[shrineId];
  return shrine !== undefined && !shrineUsed(shrineId, ctx) && shrine.boons.some((b) => b.id === boonId);
}

export interface BoonTaken extends Found { shrine: ShrineDef; boon: BoonDef }

/**
 * Taking a boon: `add` holds 'shrine:<id>', XP is `secret`. The caller also pushes `boon.id` into the
 * game's `boons` list (relicStats reads it from there). Returns null when the shrine has been used or
 * the boon is not this shrine's.
 */
export function takeBoon(shrineId: string, boonId: string, ctx: SecretCtx): BoonTaken | null {
  if (!canTakeBoon(shrineId, boonId, ctx)) return null;
  const shrine = SHRINE_BY_ID[shrineId];
  const boon = shrine.boons.find((b) => b.id === boonId)!;
  return { shrine, boon, add: [SECRET_KEY.shrine(shrine.id)], xp: SURVEY_XP.secret };
}

// ───────────────────────── points of interest ─────────────────────────
/** Metres within which a point of interest is found. */
export const POI_DISCOVER_RADIUS = 30;

export interface PoisFound extends Found { pois: PoiDef[] }

/**
 * Points of interest the wanderer has just walked into. `add` holds 'poi:<id>' for each, and 'site:<id>'
 * for the open mounds there (they go on the map with the place; hidden ones still have to be found).
 * XP is `discover` per place.
 */
export function discoverPois(x: number, z: number, ctx: SecretCtx, radius = POI_DISCOVER_RADIUS): PoisFound {
  const out: PoisFound = { pois: [], add: [], xp: 0 };
  for (const p of POIS) {
    if (p.discoverable === false || Math.hypot(p.x - x, p.z - z) > radius) continue;
    const key = SECRET_KEY.poi(p.id);
    if (ctx.secrets.includes(key)) continue;
    out.pois.push(p);
    out.add.push(key);
    out.xp += SURVEY_XP.discover;
    for (const s of DIG_SITES) {
      if (s.poi !== p.id || s.hidden || ctx.dug.includes(s.id)) continue;
      const sk = SECRET_KEY.site(s.id);
      if (!ctx.secrets.includes(sk) && !out.add.includes(sk)) out.add.push(sk);
    }
  }
  return out;
}

export interface PoiContents { sites: DigSite[]; stones: LoreStone[]; shrine?: ShrineDef; dungeon?: string }

/** What a point of interest holds (for placing its props and for the journal). */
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
 * followed to its end. Hidden mounds count in the total from the start, so a place can show "2/3" and
 * tell the wanderer something is still under the ground.
 */
export function poiProgress(poiId: string, ctx: SecretCtx): { done: number; total: number } {
  const c = poiContents(poiId);
  let done = 0;
  for (const s of c.sites) if (ctx.dug.includes(s.id)) done++;
  for (const s of c.stones) if (ctx.secrets.includes(SECRET_KEY.stone(s.id))) done++;
  if (c.shrine && shrineUsed(c.shrine.id, ctx)) done++;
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
 * All the 탐사 XP the world holds (every deed counts once per save). `secret` counts each hidden mound
 * and each shrine once; the few points a pulse adds on top (`senseFind`) are left out, so this is a floor.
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
