/** Save format + defensive validation (DESIGN R-09). parseSave never throws; bad data → null. */
import { createProgress, SKILL_IDS, type ProgressState } from './progression';
import { createInventory, type Inventory } from './inventory';
import { createQuestLog, type QuestLog } from './quests';
import { RARITIES, SLOTS, type Item } from './items';
import { WEATHER_KINDS, type WeatherKind } from './weather';
import { startingSpells } from '../data/spells';

export const SAVE_VERSION = 1;
export const SAVE_KEY = 'open_realm_save_v1';

export interface SaveData {
  version: typeof SAVE_VERSION;
  progress: ProgressState;
  inventory: Inventory;
  quests: QuestLog;
  flags: string[];
  player: { x: number; y: number; z: number; hp: number; mp: number; sp: number };
  /** 0..1, 0 = midnight */
  dayTime: number;
  weather: WeatherKind;
  discovered: string[];
  openedChests: string[];
  defeatedBosses: string[];
  /** seconds */
  playTime: number;
  /** free-form counters: kills, deaths, goldEarned, … */
  stats: Record<string, number>;
  /** learned spell ids (starting + tomes) */
  spells: string[];
  /** last campfire rested at (respawn point), optional */
  lastCamp?: string;
  savedAt?: number;
  // ── exploration & secrets (R-18..R-20). All optional: saves written before them still load. ──
  /** fog-of-war grid, one 0/1 per cell (logic/explore.ts). The loader checks the length against its own grid. */
  explored?: number[];
  /** relic ids found */
  relics?: string[];
  /** dig site ids already dug */
  dug?: string[];
  /** one-time finds: 'stone:<id>', 'shrine:<id>', 'site:<id>', 'poi:<id>', 'map:<id>' */
  secrets?: string[];
  /** shrine boon ids taken */
  boons?: string[];
  /** kills per enemy id (bestiary) */
  kills?: Record<string, number>;
  /** dungeon the wanderer is inside, null = on the surface */
  dungeon?: string | null;
  /** dungeons whose end room has been looted */
  dungeonsCleared?: string[];
}

/** Most cells a saved fog grid may have (the game uses 48 x 48); anything larger is treated as corrupt. */
export const MAX_EXPLORED_CELLS = 128 * 128;

export function newSaveData(): SaveData {
  return {
    version: SAVE_VERSION,
    progress: createProgress(),
    inventory: createInventory(),
    quests: createQuestLog(),
    flags: [],
    player: { x: 0, y: 0, z: 0, hp: 100, mp: 60, sp: 100 },
    dayTime: 0.78,
    weather: 'clear',
    discovered: [],
    openedChests: [],
    defeatedBosses: [],
    playTime: 0,
    stats: { kills: 0, deaths: 0 },
    spells: [...startingSpells],
  };
}

export function serializeSave(data: SaveData): string {
  return JSON.stringify(data);
}

// ── validators ──
type V = (x: unknown) => boolean;
const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const num: V = x => typeof x === 'number' && Number.isFinite(x);
const nonNeg: V = x => num(x) && (x as number) >= 0;
const str: V = x => typeof x === 'string';
const strArr: V = x => Array.isArray(x) && x.every(str);
const opt = (v: V): V => x => x === undefined || v(x);
const oneOf = (list: readonly string[]): V => x => typeof x === 'string' && list.includes(x);
const shape = (spec: Record<string, V>): V => x => isObj(x) && Object.entries(spec).every(([k, v]) => v(x[k]));
const recordOf = (v: V): V => x => isObj(x) && Object.values(x).every(v);

const skillV = shape({ level: x => num(x) && (x as number) >= 1 && (x as number) <= 100, xp: nonNeg });
const progressV: V = x => shape({
  charLevel: x2 => num(x2) && (x2 as number) >= 1, charXp: nonNeg, perkPoints: nonNeg, attrPoints: nonNeg,
  perks: strArr, maxHp: nonNeg, maxMp: nonNeg, maxSp: nonNeg,
  skills: s => isObj(s) && SKILL_IDS.every(id => skillV(s[id])),
  // 탐사: the eighth skill lives beside the seven (logic/survey.ts); absent in saves made before it
  survey: opt(skillV),
})(x);
const bitArr: V = x => Array.isArray(x) && x.length <= MAX_EXPLORED_CELLS && x.every(v => v === 0 || v === 1);

const affixV = shape({ id: str, value: num, text: str });
const itemV: V = shape({
  uid: str, baseId: str, name: str, kind: oneOf(['equip', 'consumable', 'quest', 'tome', 'material']),
  rarity: oneOf(RARITIES), level: num, value: num,
  affixes: x => Array.isArray(x) && x.every(affixV),
  slot: opt(oneOf(SLOTS)), weapon: opt(oneOf(['sword', 'axe', 'greatsword', 'dagger', 'bow', 'staff'])),
  damage: opt(num), armor: opt(num), stack: opt(nonNeg), desc: opt(str), tint: opt(num), unique: opt(str), spell: opt(str),
  potency: opt(shape({ hp: opt(num), mp: opt(num), sp: opt(num) })),
});
const inventoryV: V = shape({
  items: x => Array.isArray(x) && x.every(itemV),
  gold: nonNeg,
  equipped: e => isObj(e) && SLOTS.every(s => e[s] === null || typeof e[s] === 'string'),
});
const questsV: V = shape({
  quests: recordOf(shape({ stage: str, status: oneOf(['active', 'done', 'failed']) })),
  tracked: x => x === null || str(x),
});
const saveV: V = shape({
  version: x => x === SAVE_VERSION,
  progress: progressV,
  inventory: inventoryV,
  quests: questsV,
  flags: strArr,
  player: shape({ x: num, y: num, z: num, hp: num, mp: num, sp: num }),
  dayTime: num,
  weather: oneOf(WEATHER_KINDS),
  discovered: strArr, openedChests: strArr, defeatedBosses: strArr,
  playTime: nonNeg,
  stats: recordOf(num),
  spells: strArr,
  lastCamp: opt(str),
  savedAt: opt(num),
  explored: opt(bitArr),
  relics: opt(strArr), dug: opt(strArr), secrets: opt(strArr), boons: opt(strArr),
  kills: opt(recordOf(nonNeg)),
  dungeon: x => x === undefined || x === null || str(x),
  dungeonsCleared: opt(strArr),
});

/** Parse and validate. Returns null for anything malformed (wrong version, wrong types, NaN/Infinity, missing fields). */
export function parseSave(text: string): SaveData | null {
  try {
    if (typeof text !== 'string' || !text) return null;
    const data: unknown = JSON.parse(text);
    if (!saveV(data)) return null;
    const d = data as SaveData;
    // equipped uids must point at owned items
    for (const s of SLOTS) {
      const uid = d.inventory.equipped[s];
      if (uid !== null && !d.inventory.items.some((i: Item) => i.uid === uid)) d.inventory.equipped[s] = null;
    }
    return d;
  } catch {
    return null;
  }
}

