/** Enemy content. Tuned: level-1 wanderer + 녹슨 검 kills a wolf in ~4 hits; 공허왕 is a real fight at ~lv 8-10. */
export type EnemyModel = 'wolf' | 'hollowWolf' | 'bandit' | 'banditArcher' | 'skeleton' | 'troll' | 'deer' | 'boar' | 'wolfMother' | 'witch' | 'knight' | 'king';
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
  resist?: { fire?: number; frost?: number };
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
