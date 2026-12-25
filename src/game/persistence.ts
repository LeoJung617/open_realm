// Maps the runtime GameState to the validated SaveData format (logic/save.ts) and localStorage.
import { serializeSave, parseSave, SAVE_KEY, SAVE_VERSION, type SaveData } from '../logic/save';
import { createState, type GameState } from './state';

export function toSave(s: GameState): SaveData {
  return {
    version: SAVE_VERSION,
    progress: s.progress,
    inventory: s.inventory,
    quests: s.quests as any,
    flags: Object.keys(s.flags).filter((k) => s.flags[k]),
    player: { x: s.player.x, y: 0, z: s.player.z, hp: s.hp, mp: s.mp, sp: s.sp },
    dayTime: s.dayTime,
    weather: s.weather,
    discovered: s.discovered,
    openedChests: s.openedChests,
    defeatedBosses: s.defeated,
    playTime: s.playTime,
    stats: { ...s.stats, day: s.day, facing: s.player.facing } as any,
    spells: s.spells,
    lastCamp: s.lastCamp,
    savedAt: Date.now(),
    explored: s.explored, relics: s.relics, dug: s.dug, secrets: s.secrets, boons: s.boons,
    kills: s.kills, dungeon: s.dungeon, dungeonsCleared: s.dungeonsCleared,
    ...( { hotbar: s.hotbar, readNotes: s.readNotes } as any),
  };
}

export function fromSave(d: SaveData, raw: any): GameState {
  const s = createState();
  s.progress = d.progress;
  s.inventory = d.inventory;
  s.quests = d.quests as any;
  s.flags = Object.fromEntries(d.flags.map((f) => [f, true]));
  s.hp = d.player.hp; s.mp = d.player.mp; s.sp = d.player.sp;
  s.player = { x: d.player.x, z: d.player.z, facing: Number(d.stats.facing) || 0 };
  s.dayTime = d.dayTime;
  s.weather = d.weather;
  s.discovered = d.discovered;
  s.openedChests = d.openedChests;
  s.defeated = d.defeatedBosses;
  s.playTime = d.playTime;
  s.day = Number(d.stats.day) || 1;
  for (const k of Object.keys(s.stats) as (keyof GameState['stats'])[]) if (typeof d.stats[k] === 'number') s.stats[k] = d.stats[k];
  s.spells = d.spells;
  s.lastCamp = d.lastCamp ?? 'camp_ashford';
  if (Array.isArray(raw?.hotbar) && raw.hotbar.length === 4 && raw.hotbar.every((x: unknown) => x === null || typeof x === 'string')) s.hotbar = raw.hotbar;
  if (Array.isArray(raw?.readNotes)) s.readNotes = raw.readNotes.filter((x: unknown) => typeof x === 'string');
  // exploration and secrets: absent in saves made before them, so each falls back to a fresh value
  if (d.explored && d.explored.length === s.explored.length) s.explored = d.explored;
  s.relics = d.relics ?? []; s.dug = d.dug ?? []; s.secrets = d.secrets ?? []; s.boons = d.boons ?? [];
  s.kills = d.kills ?? {};
  s.dungeon = d.dungeon ?? null;
  s.dungeonsCleared = d.dungeonsCleared ?? [];
  s.started = true;
  return s;
}

export function saveGame(s: GameState) {
  try { localStorage.setItem(SAVE_KEY, serializeSave(toSave(s))); } catch { /* storage full or blocked */ }
}

export function loadGame(): GameState | null {
  try {
    const text = localStorage.getItem(SAVE_KEY);
    if (!text) return null;
    const d = parseSave(text);
    if (!d) return null;
    let raw: any = null;
    try { raw = JSON.parse(text); } catch { raw = null; }
    return fromSave(d, raw);
  } catch { return null; }
}

export function hasSave(): boolean {
  try { const t = localStorage.getItem(SAVE_KEY); return !!t && !!parseSave(t); } catch { return false; }
}
export function deleteSave() { try { localStorage.removeItem(SAVE_KEY); } catch { /* ignore */ } }
