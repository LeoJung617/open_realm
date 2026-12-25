/** Enemy content. Tuned: level-1 wanderer + 녹슨 검 kills a wolf in ~4 hits; 공허왕 is a real fight at ~lv 8-10. */
export type EnemyModel = 'wolf' | 'hollowWolf' | 'bandit' | 'banditArcher' | 'skeleton' | 'troll' | 'deer' | 'boar' | 'wolfMother' | 'witch' | 'knight' | 'king'
  // 땅 밑과 밤의 것들. How each fights is keyed by model in game/ai.ts (HABITS).
  | 'ghoul' | 'wraith' | 'cultist' | 'guardian' | 'skeletonArcher' | 'skeletonChampion' | 'spider' | 'bat' | 'lurker' | 'hound';
export type Faction = 'beast' | 'bandit' | 'undead' | 'hollow' | 'wild';

export interface BossPhase {
  /** phase starts when hp fraction ≤ this */
  hpFrac: number;
  damageMult: number;
  speedMult: number;
  /** enemy id summoned when the phase starts */
  summon?: string;
  summonCount?: number;
  /** shown as a boss line when the phase starts */
  line?: string;
}

export interface EnemyDef {
  id: string;
  name: string;
  model: EnemyModel;
  hp: number;
  damage: number;
  armor: number;
  /** m/s chase speed */
  speed: number;
  attackRange: number;
  aggroRange: number;
  level: number;
  lootTable: string;
  passive?: boolean;
  nightOnly?: boolean;
  boss?: boolean;
  ranged?: boolean;
  /** 0..1 shrugged off, negative = weakness. `physical`: blades and arrows (a wraith is half not there). */
  resist?: { fire?: number; frost?: number; physical?: number };
  undead?: boolean;
  faction: Faction;
  /** seconds between attacks */
  attackCooldown?: number;
  /** flees below this hp fraction (animals) */
  fleeAt?: number;
  /** model scale */
  scale?: number;
  phases?: BossPhase[];
  /** boss title shown on the health bar */
  title?: string;
}

const e = (d: EnemyDef): [string, EnemyDef] => [d.id, d];

export const ENEMIES: Record<string, EnemyDef> = Object.fromEntries([
  e({ id: 'wolf', name: '늑대', model: 'wolf', hp: 32, damage: 6, armor: 0, speed: 6.5, attackRange: 1.8, aggroRange: 18, level: 1, lootTable: 'wolf', faction: 'beast', attackCooldown: 1.4, fleeAt: 0.2 }),
  e({ id: 'hollowWolf', name: '공허 늑대', model: 'hollowWolf', hp: 46, damage: 9, armor: 5, speed: 7, attackRange: 1.9, aggroRange: 22, level: 2, lootTable: 'hollowWolf', faction: 'hollow', attackCooldown: 1.3, resist: { frost: 0.25 } }),
  e({ id: 'bandit', name: '도적', model: 'bandit', hp: 60, damage: 10, armor: 15, speed: 4.8, attackRange: 2.2, aggroRange: 16, level: 3, lootTable: 'bandit', faction: 'bandit', attackCooldown: 1.6 }),
  e({ id: 'banditArcher', name: '도적 궁수', model: 'banditArcher', hp: 45, damage: 9, armor: 8, speed: 4.6, attackRange: 22, aggroRange: 26, level: 3, lootTable: 'banditArcher', faction: 'bandit', ranged: true, attackCooldown: 2.2 }),
  e({ id: 'skeleton', name: '해골 병사', model: 'skeleton', hp: 70, damage: 12, armor: 20, speed: 4.2, attackRange: 2.2, aggroRange: 18, level: 4, lootTable: 'skeleton', faction: 'undead', nightOnly: true, undead: true, attackCooldown: 1.7, resist: { frost: 0.5, fire: -0.25 } }),
  e({ id: 'troll', name: '동굴 트롤', model: 'troll', hp: 220, damage: 22, armor: 25, speed: 4.4, attackRange: 2.8, aggroRange: 16, level: 6, lootTable: 'troll', faction: 'wild', attackCooldown: 2.2, resist: { frost: 0.3, fire: -0.5 }, scale: 1.6 }),
  e({ id: 'deer', name: '사슴', model: 'deer', hp: 25, damage: 0, armor: 0, speed: 8, attackRange: 0, aggroRange: 14, level: 1, lootTable: 'deer', faction: 'wild', passive: true, fleeAt: 1 }),
  e({ id: 'boar', name: '멧돼지', model: 'boar', hp: 50, damage: 8, armor: 6, speed: 6, attackRange: 1.8, aggroRange: 8, level: 2, lootTable: 'boar', faction: 'wild', attackCooldown: 1.8, fleeAt: 0.15 }),
  // ── 땅 밑과 밤의 것들 ──
  // Tuned against the habits in game/ai.ts: a bat is in reach only as it dives, so one or two blows end it;
  // a web halves speed for 2.4 s, so the spider itself bites softly; ghouls come three at a time and each
  // falls in two or three blows; a wraith slips away every 5 s, so it has little health but takes a third
  // less from steel; a lurker is one heavy surprise; a champion is the skeleton soldier's elder brother.
  e({ id: 'caveBat', name: '동굴 박쥐', model: 'bat', hp: 12, damage: 4, armor: 0, speed: 7.5, attackRange: 1.6, aggroRange: 14, level: 1, lootTable: 'caveBat', faction: 'wild', attackCooldown: 1.2, scale: 1 }),
  e({ id: 'graveSpider', name: '무덤 거미', model: 'spider', hp: 30, damage: 6, armor: 4, speed: 6.2, attackRange: 1.9, aggroRange: 15, level: 2, lootTable: 'graveSpider', faction: 'wild', attackCooldown: 1.7, resist: { fire: -0.3 } }),
  e({ id: 'ghoul', name: '걸귀', model: 'ghoul', hp: 40, damage: 8, armor: 0, speed: 6.4, attackRange: 1.9, aggroRange: 17, level: 3, lootTable: 'ghoul', faction: 'undead', undead: true, attackCooldown: 1.3, resist: { frost: 0.2, fire: -0.25 } }),
  e({ id: 'skeletonArcher', name: '해골 궁수', model: 'skeletonArcher', hp: 48, damage: 11, armor: 10, speed: 4, attackRange: 20, aggroRange: 22, level: 4, lootTable: 'skeletonArcher', faction: 'undead', undead: true, ranged: true, attackCooldown: 2.4, resist: { frost: 0.5, fire: -0.25 } }),
  e({ id: 'boneHound', name: '뼈 사냥개', model: 'hound', hp: 50, damage: 10, armor: 8, speed: 7.6, attackRange: 1.9, aggroRange: 20, level: 4, lootTable: 'boneHound', faction: 'undead', undead: true, attackCooldown: 1.3, resist: { frost: 0.5, fire: -0.25 } }),
  e({ id: 'wraith', name: '망령', model: 'wraith', hp: 58, damage: 14, armor: 0, speed: 3.8, attackRange: 16, aggroRange: 20, level: 5, lootTable: 'wraith', faction: 'undead', undead: true, ranged: true, attackCooldown: 2.4, resist: { frost: 0.6, physical: 0.3 } }),
  e({ id: 'cultist', name: '공허 사제', model: 'cultist', hp: 62, damage: 13, armor: 6, speed: 4.2, attackRange: 16, aggroRange: 22, level: 5, lootTable: 'cultist', faction: 'hollow', ranged: true, attackCooldown: 2.2, resist: { frost: 0.2 } }),
  e({ id: 'bogLurker', name: '늪 잠복자', model: 'lurker', hp: 130, damage: 19, armor: 16, speed: 4.6, attackRange: 2.4, aggroRange: 7, level: 5, lootTable: 'bogLurker', faction: 'wild', attackCooldown: 1.9, resist: { fire: 0.3, frost: -0.25 }, scale: 1.2 }),
  e({ id: 'skeletonChampion', name: '해골 용사', model: 'skeletonChampion', hp: 150, damage: 18, armor: 35, speed: 4.5, attackRange: 2.5, aggroRange: 18, level: 6, lootTable: 'skeletonChampion', faction: 'undead', undead: true, attackCooldown: 1.8, resist: { frost: 0.5, fire: -0.25 }, scale: 1.15 }),
  // ── 땅 밑을 지키는 자들: the reward chest of their dungeon stays shut while they stand. They call nothing up
  // (a summoned thing would stand in rock, and would not leave with the dungeon), they only grow fiercer. ──
  e({ id: 'cryptGuardian', name: '납골당 수호자', title: '마지막 잔을 지키는 자', model: 'guardian', hp: 300, damage: 15, armor: 30, speed: 3.9, attackRange: 2.7, aggroRange: 16, level: 4, lootTable: 'cryptGuardian', faction: 'undead', boss: true, undead: true, attackCooldown: 2, resist: { frost: 0.4, fire: -0.15 }, scale: 1.25,
    phases: [
      { hpFrac: 1, damageMult: 1, speedMult: 1 },
      { hpFrac: 0.4, damageMult: 1.25, speedMult: 1.2, line: '"문은…… 안에서…… 잠갔다……"' },
    ] }),
  e({ id: 'lampKeeper', name: '등불지기', title: '초를 켜는 자', model: 'wraith', hp: 300, damage: 15, armor: 0, speed: 3.6, attackRange: 16, aggroRange: 22, level: 5, lootTable: 'lampKeeper', faction: 'undead', boss: true, undead: true, ranged: true, attackCooldown: 2, resist: { frost: 0.6, physical: 0.25 }, scale: 1.3,
    phases: [
      { hpFrac: 1, damageMult: 1, speedMult: 1, line: '"불을 켜 두었소. 데리러 오실 거요."' },
      { hpFrac: 0.45, damageMult: 1.25, speedMult: 1.3, line: '"초가 모자라오. 그대 것을 주시오."' },
    ] }),
  e({ id: 'tombWarden', name: '왕릉지기', title: '빈 자리를 지키는 자', model: 'guardian', hp: 520, damage: 23, armor: 45, speed: 4.2, attackRange: 2.9, aggroRange: 18, level: 7, lootTable: 'tombWarden', faction: 'undead', boss: true, undead: true, attackCooldown: 1.9, resist: { frost: 0.6, fire: -0.15 }, scale: 1.45,
    phases: [
      { hpFrac: 1, damageMult: 1, speedMult: 1, line: '"재가 된 왕만이…… 이 방에 든다……"' },
      { hpFrac: 0.5, damageMult: 1.3, speedMult: 1.15, line: '"왕자의 자리는…… 비워 둔다……!"' },
    ] }),
  // ── 보스 ──
  e({ id: 'wolfMother', name: '잿털 어미늑대', title: '늑대숲의 어미', model: 'wolfMother', hp: 380, damage: 16, armor: 10, speed: 7.2, attackRange: 2.6, aggroRange: 20, level: 4, lootTable: 'wolfMother', faction: 'hollow', boss: true, attackCooldown: 1.5, scale: 1.9,
    phases: [
      { hpFrac: 1, damageMult: 1, speedMult: 1 },
      { hpFrac: 0.5, damageMult: 1.2, speedMult: 1.15, summon: 'wolf', summonCount: 2, line: '어미늑대가 울부짖자 숲 곳곳에서 늑대들이 답한다.' },
    ] }),
  e({ id: 'morga', name: '늪 마녀 모르가', title: '잿빛 늪의 주인', model: 'witch', hp: 320, damage: 18, armor: 12, speed: 4, attackRange: 18, aggroRange: 24, level: 6, lootTable: 'morga', faction: 'hollow', boss: true, ranged: true, attackCooldown: 2, resist: { fire: 0.3, frost: -0.2 },
    phases: [
      { hpFrac: 1, damageMult: 1, speedMult: 1 },
      { hpFrac: 0.4, damageMult: 1.25, speedMult: 1.2, summon: 'skeleton', summonCount: 2, line: '"늪아, 네 죽은 것들을 깨워라!"' },
    ] }),
  e({ id: 'malrec', name: '공허 기사 말렉 경', title: '서리봉의 망령', model: 'knight', hp: 600, damage: 26, armor: 60, speed: 4.8, attackRange: 2.8, aggroRange: 18, level: 8, lootTable: 'malrec', faction: 'hollow', boss: true, undead: true, attackCooldown: 1.8, resist: { frost: 0.5, fire: -0.15 }, scale: 1.3,
    phases: [
      { hpFrac: 1, damageMult: 1, speedMult: 1 },
      { hpFrac: 0.5, damageMult: 1.3, speedMult: 1.1, line: '"맹세는…… 아직…… 끝나지 않았다……!"' },
    ] }),
  e({ id: 'hollowKing', name: '공허왕', title: '오스릭이었던 것', model: 'king', hp: 1500, damage: 32, armor: 40, speed: 5, attackRange: 3.4, aggroRange: 30, level: 10, lootTable: 'hollowKing', faction: 'hollow', boss: true, attackCooldown: 1.6, resist: { frost: 0.2, fire: 0.2 }, scale: 1.8,
    phases: [
      { hpFrac: 1, damageMult: 1, speedMult: 1, line: '"왕관을…… 돌려다오……"' },
      { hpFrac: 0.5, damageMult: 1.35, speedMult: 1.25, summon: 'hollowWolf', summonCount: 3, line: '"밤은 끝나지 않는다. 내가 곧 밤이니!"' },
    ] }),
]);
