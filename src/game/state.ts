import { createProgress, type ProgressState } from '../logic/progression';
import { createInventory, type Inventory } from '../logic/inventory';
import type { WeatherKind } from '../logic/weather';
import { startingSpells } from '../data/spells';

export interface Settings { quality: 'low' | 'medium' | 'high'; master: number; music: number; sfx: number; sensitivity: number; showFps: boolean }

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
}

export const DEFAULT_SETTINGS: Settings = { quality: 'high', master: 0.8, music: 0.6, sfx: 0.9, sensitivity: 1, showFps: false };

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
    dayTime: 0.74, // dusk: the opening attack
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
  };
}
