import { createProgress, type ProgressState } from '../logic/progression';
import { createInventory, type Inventory } from '../logic/inventory';
import type { WeatherKind } from '../logic/weather';
import { startingSpells } from '../data/spells';
import { createExplored } from '../logic/explore';

/** pixel: how strongly the picture is drawn as pixel art (internal lines: off = native, soft 540, mid 360, hard 270) */
export type PixelMode = 'off' | 'soft' | 'mid' | 'hard';
export interface Settings { quality: 'low' | 'medium' | 'high'; master: number; music: number; sfx: number; sensitivity: number; showFps: boolean; pixel: PixelMode; /** 0 (darkest) .. 1 (brightest), 0.5 = as designed */ brightness: number }

export interface QuestEntry { stage: string; status: 'active' | 'done' | 'failed' }

export interface GameState {
  progress: ProgressState;
  inventory: Inventory;
  quests: { quests: Record<string, QuestEntry>; tracked: string | null };
  flags: Record<string, boolean>;
  spells: string[];
  hotbar: (string | null)[]; // 4 spell ids
  hp: number; mp: number; sp: number;
  dayTime: number;
  day: number;
  weather: WeatherKind;
  weatherT: number;
  discovered: string[];
  openedChests: string[];
  readNotes: string[];
  defeated: string[];
  lastCamp: string;
  player: { x: number; z: number; facing: number };
  playTime: number;
  stats: { kills: number; deaths: number; goldEarned: number; sneakKills: number; spellsCast: number; persuaded: number; itemsFound: number };
  started: boolean;
  /** fog-of-war grid (logic/explore.ts) */
  explored: number[];
  /** relic ids found (data/relics.ts) */
  relics: string[];
  /** dig site ids already dug (data/secrets.ts) */
  dug: string[];
  /** other one-time finds: lore stones read ('stone:<id>'), shrines used ('shrine:<id>'), sites revealed ('site:<id>'), POIs found ('poi:<id>'), treasure maps read ('map:<id>') */
  secrets: string[];
  /** shrine boon ids taken (data/secrets.ts) */
  boons: string[];
  /** kills per enemy id, for the bestiary */
  kills: Record<string, number>;
  /** dungeon id the wanderer is inside, or null */
  dungeon: string | null;
  /** dungeons whose end room has been looted */
  dungeonsCleared: string[];
}

export const DEFAULT_SETTINGS: Settings = { quality: 'high', master: 0.8, music: 0.6, sfx: 0.9, sensitivity: 1, showFps: false, pixel: 'mid', brightness: 0.5 };

export function createState(): GameState {
  const p = createProgress();
  return {
    progress: p,
    inventory: createInventory(),
    quests: { quests: {}, tracked: null },
    flags: {},
    spells: [...startingSpells],
    hotbar: ['firebolt', 'heal', null, null],
    hp: p.maxHp, mp: p.maxMp, sp: p.maxSp,
    dayTime: 0.6, // late afternoon: about two minutes of daylight for the opening fight and the village, then the sun goes down
    day: 1,
    weather: 'clear',
    weatherT: 240,
    discovered: [],
    openedChests: [],
    readNotes: [],
    defeated: [],
    lastCamp: 'camp_ashford',
    player: { x: 2, z: 392, facing: Math.PI },
    playTime: 0,
    stats: { kills: 0, deaths: 0, goldEarned: 0, sneakKills: 0, spellsCast: 0, persuaded: 0, itemsFound: 0 },
    started: false,
    explored: createExplored(),
    relics: [], dug: [], secrets: [], boons: [], kills: {}, dungeon: null, dungeonsCleared: [],
  };
}
