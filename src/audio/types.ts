export type SfxName =
  | 'swing' | 'swingHeavy' | 'hitFlesh' | 'hitArmor' | 'block' | 'parry' | 'whoosh'
  | 'bowDraw' | 'bowRelease' | 'arrowHit'
  | 'fireCast' | 'fireImpact' | 'frostCast' | 'lightning' | 'healCast' | 'wardCast'
  | 'footstepGrass' | 'footstepStone' | 'footstepSnow' | 'footstepWater' | 'roll' | 'jumpLand'
  | 'pickup' | 'gold' | 'equip' | 'potion' | 'chestOpen' | 'doorOpen' | 'pageTurn'
  | 'levelUp' | 'skillUp' | 'questUpdate' | 'discover' | 'shardGet' | 'uiClick' | 'uiHover' | 'uiOpen' | 'uiClose' | 'error'
  | 'wolfGrowl' | 'wolfHowl' | 'wolfBite' | 'wolfYelp' | 'skeletonRattle' | 'trollRoar' | 'bossRoar' | 'witchCackle' | 'humanGrunt' | 'humanDeath' | 'playerHurt'
  | 'fireCrackle' | 'barrierHum' | 'portcullis' | 'heartbeat' | 'death'
  | 'dig' | 'digFind' | 'sense' | 'senseHit' | 'relic' | 'stoneRead' | 'shrine' | 'stoneDoor' | 'ambush' | 'crit' | 'ashes' | 'elite' | 'lootRare' | 'lootPop'
  | 'ghoulSnarl' | 'wraithWail' | 'spiderHiss' | 'batScreech' | 'houndBark';

export type MusicMood = 'title' | 'explore_day' | 'explore_night' | 'village' | 'combat' | 'boss' | 'victory' | 'silence';

export type Region = 'meadow' | 'village' | 'forest' | 'bog' | 'snow' | 'castle';

export interface AmbientState {
  /** 0..1, 0 = midnight, 0.5 = noon */
  dayTime: number;
  /** 0..1 */
  rain: number;
  /** 0..1 */
  wind: number;
  region: Region;
  /** 0..1 proximity */
  nearFire: number;
  underground?: boolean;
}

export interface PlayOpts {
  volume?: number;
  pitch?: number;
  pan?: number;
  distance?: number;
}

export const SFX_NAMES: readonly SfxName[] = [
  'swing', 'swingHeavy', 'hitFlesh', 'hitArmor', 'block', 'parry', 'whoosh',
  'bowDraw', 'bowRelease', 'arrowHit',
  'fireCast', 'fireImpact', 'frostCast', 'lightning', 'healCast', 'wardCast',
  'footstepGrass', 'footstepStone', 'footstepSnow', 'footstepWater', 'roll', 'jumpLand',
  'pickup', 'gold', 'equip', 'potion', 'chestOpen', 'doorOpen', 'pageTurn',
  'levelUp', 'skillUp', 'questUpdate', 'discover', 'shardGet', 'uiClick', 'uiHover', 'uiOpen', 'uiClose', 'error',
  'wolfGrowl', 'wolfHowl', 'wolfBite', 'wolfYelp', 'skeletonRattle', 'trollRoar', 'bossRoar', 'witchCackle', 'humanGrunt', 'humanDeath', 'playerHurt',
  'fireCrackle', 'barrierHum', 'portcullis', 'heartbeat', 'death',
  'dig', 'digFind', 'sense', 'senseHit', 'relic', 'stoneRead', 'shrine', 'stoneDoor', 'ambush', 'crit', 'ashes', 'elite', 'lootRare', 'lootPop',
  'ghoulSnarl', 'wraithWail', 'spiderHiss', 'batScreech', 'houndBark',
];

export const MUSIC_MOODS: readonly MusicMood[] = ['title', 'explore_day', 'explore_night', 'village', 'combat', 'boss', 'victory', 'silence'];
