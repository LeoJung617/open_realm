import { LOC } from '../logic/world';

export interface SpawnPoint {
  id: string; x: number; z: number; enemy: string; count: number; radius: number;
  night?: 'only' | 'never'; respawn: number; levelBonus?: number; tag?: string; mixed?: string[];
}

const P = (id: string, x: number, z: number, enemy: string, count: number, o: Partial<SpawnPoint> = {}): SpawnPoint =>
  ({ id, x, z, enemy, count, radius: 8, respawn: 300, ...o });

export const SPAWNS: SpawnPoint[] = [
  // meadow wildlife
  P('deer1', 90, 220, 'deer', 3, { radius: 14 }), P('deer2', -120, 260, 'deer', 3, { radius: 14 }), P('deer3', 160, 40, 'deer', 4, { radius: 16 }),
  P('deer4', -60, -40, 'deer', 3, { radius: 14 }), P('deer5', 220, 380, 'deer', 2, { radius: 12 }),
  P('boar1', 130, 140, 'boar', 2), P('boar2', -160, 120, 'boar', 2), P('boar3', 330, 330, 'boar', 2),
  P('wolfm1', 60, 120, 'wolf', 2, { radius: 10 }), P('wolfm2', -90, 30, 'wolf', 2, { radius: 10, night: 'only' }), P('wolfm3', 140, -80, 'wolf', 3, { radius: 10 }),
  // wolfwood
  P('ww1', -330, 160, 'wolf', 3), P('ww2', -390, 230, 'wolf', 2), P('ww3', -440, 110, 'wolf', 3), P('ww4', -360, 40, 'wolf', 2),
  P('ww5', -470, 160, 'hollowWolf', 2, { levelBonus: 0 }), P('ww6', -500, 80, 'hollowWolf', 2), P('ww7', -420, -10, 'boar', 2), P('ww8', -280, 90, 'deer', 3, { radius: 12 }),
  P('wwn', -380, 180, 'skeleton', 2, { night: 'only' }),
  // bandits
  P('bandit_camp', LOC.bandit_camp.x, LOC.bandit_camp.z, 'bandit', 4, { radius: 12, tag: 'bandits', respawn: 99999, mixed: ['bandit', 'bandit', 'banditArcher', 'bandit', 'banditArcher', 'bandit'] }),
  P('bandit_road', -120, 60, 'bandit', 2, { radius: 6, respawn: 600 }),
  // mirefen
  P('bog1', 360, 230, 'hollowWolf', 2), P('bog2', 430, 120, 'boar', 2), P('bog3', 480, 230, 'skeleton', 2, { night: 'only' }), P('bog4', 400, 60, 'hollowWolf', 3, { levelBonus: 1 }),
  P('bog5', 520, 180, 'skeleton', 3, { night: 'only', levelBonus: 1 }), P('bog6', 330, 140, 'wolf', 3),
  // frosthelm
  P('fr1', 300, -330, 'hollowWolf', 2, { levelBonus: 1 }), P('fr2', 360, -420, 'hollowWolf', 3, { levelBonus: 2 }), P('fr3', 470, -380, 'troll', 1, { radius: 4, levelBonus: 1 }),
  P('fr4', 400, -520, 'skeleton', 3, { night: 'only', levelBonus: 2 }), P('fr5', 300, -470, 'skeleton', 2, { levelBonus: 2 }),
  // watchtower
  P('wt', LOC.old_watchtower.x + 10, LOC.old_watchtower.z - 10, 'troll', 1, { radius: 3, respawn: 99999 }),
  P('wt2', -330, -300, 'wolf', 3),
  // castle approach
  P('ca1', -30, -330, 'hollowWolf', 3, { levelBonus: 3 }), P('ca2', 40, -420, 'skeleton', 3, { levelBonus: 3 }), P('ca3', -50, -440, 'skeleton', 2, { levelBonus: 3, night: 'only' }),
  P('ca4', 60, -300, 'hollowWolf', 2, { levelBonus: 2 }),
  // ---- what keeps the old places (each stands a little off the place itself; kinds the data does not
  // know yet are skipped by the spawner, so this list may name monsters before their rules land)
  // meadow and the king's road
  P('poi_gallows', 66, -62, 'ghoul', 1, { night: 'only', radius: 5 }),
  P('poi_burnt_farm', 226, 196, 'ghoul', 2, { night: 'only', radius: 6 }),
  P('poi_crow_field', -138, -246, 'boneHound', 3, { radius: 10 }), P('poi_crow_field_n', -162, -224, 'skeletonArcher', 2, { night: 'only', radius: 6 }),
  P('poi_wagon', -186, 16, 'graveSpider', 2, { radius: 5 }),
  // wolfwood
  P('poi_spider_cave', -596, 126, 'graveSpider', 4, { radius: 8, respawn: 420 }), P('poi_spider_cave_b', -612, 104, 'caveBat', 3, { radius: 6 }),
  P('poi_moss_barrow', -326, 14, 'graveSpider', 2, { radius: 5 }),
  P('poi_hunter_camp', -502, 222, 'graveSpider', 2, { radius: 5 }),
  P('poi_forest_chapel', -422, 262, 'caveBat', 3, { radius: 6 }), P('poi_forest_chapel_n', -440, 242, 'wraith', 1, { night: 'only', radius: 4 }),
  P('poi_moon_stones', -382, 128, 'wraith', 1, { night: 'only', radius: 4 }),
  P('poi_shepherd_stones', -428, -168, 'cultist', 2, { night: 'only', radius: 5, levelBonus: 1 }),
  P('poi_wind_barrow', -480, -430, 'caveBat', 4, { radius: 7, levelBonus: 1 }),
  // mirefen
  P('poi_plague_pit', 396, 176, 'ghoul', 3, { radius: 7 }), P('poi_plague_cart', 316, 240, 'bogLurker', 2, { radius: 6 }),
  P('poi_sunken_door', 404, 36, 'bogLurker', 2, { radius: 7 }), P('poi_sunken_door_n', 426, 14, 'ghoul', 2, { night: 'only', radius: 6, levelBonus: 1 }),
  P('poi_drowned_barrow', 342, 62, 'bogLurker', 2, { radius: 6 }),
  P('bog_lurk1', 455, 165, 'bogLurker', 2, { radius: 9 }), P('bog_lurk2', 500, 95, 'bogLurker', 3, { radius: 10, levelBonus: 1 }),
  P('poi_knight_grave', 594, -108, 'ghoul', 2, { radius: 6, levelBonus: 1 }), P('poi_knight_grave_n', 612, -128, 'wraith', 1, { night: 'only', radius: 4, levelBonus: 1 }),
  // frosthelm
  P('poi_beacon', 262, -362, 'skeletonArcher', 2, { radius: 5, levelBonus: 1 }),
  P('poi_frost_barrow', 258, -441, 'wraith', 1, { night: 'only', radius: 4, levelBonus: 2 }),
  P('poi_frost_tomb', 342, -486, 'skeletonChampion', 1, { radius: 4, levelBonus: 1, mixed: ['skeletonChampion', 'skeletonArcher', 'skeletonArcher'] }),
  // the king's land
  P('poi_deserter_camp', 129, -374, 'skeletonChampion', 1, { radius: 6, levelBonus: 1, mixed: ['skeletonChampion', 'skeleton', 'skeleton'] }),
  P('poi_queen_statue', -108, -460, 'cultist', 2, { radius: 5, levelBonus: 2 }),
  P('poi_bell_tower', 176, -546, 'cultist', 3, { radius: 6, levelBonus: 2, mixed: ['cultist', 'cultist', 'skeletonChampion'] }),
  P('poi_hound_barrow', -124, -578, 'boneHound', 4, { radius: 8, levelBonus: 2 }),
  P('ca5', 10, -380, 'cultist', 2, { radius: 6, levelBonus: 2 }),
];

export interface BossSpawn { id: string; enemy: string; x: number; z: number; tag: string; parley?: string; shard?: 1 | 2 | 3 }
export const BOSSES: BossSpawn[] = [
  { id: 'boss_wolf', enemy: 'wolfMother', x: LOC.wolf_den.x - 2, z: LOC.wolf_den.z - 2, tag: 'boss_wolf', shard: 1 },
  { id: 'boss_witch', enemy: 'morga', x: LOC.witch_hut.x - 5, z: LOC.witch_hut.z + 3, tag: 'boss_witch', parley: 'morga', shard: 2 },
  { id: 'boss_knight', enemy: 'malrec', x: LOC.frost_ruins.x, z: LOC.frost_ruins.z + 4, tag: 'boss_knight', parley: 'malrec', shard: 3 },
  { id: 'boss_king', enemy: 'hollowKing', x: LOC.castle_keep.x, z: LOC.castle_keep.z + 6, tag: 'boss_king', parley: 'king' },
];
