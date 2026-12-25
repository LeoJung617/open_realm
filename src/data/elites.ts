/**
 * 정예 수식어: a named twist on an ordinary monster. The rules that pick and apply them are in
 * logic/elites.ts. Each asks something of the player rather than only adding numbers: outrun it or
 * not, roll the fire out, strike before it drinks back, leave room for what it splits into.
 */
export interface EliteMod {
  id: string;
  /** prefix shown before the monster name, e.g. '재빠른' */
  name: string;
  desc: string;
  /** aura / name colour */
  color: number;
  hpMult: number; damageMult: number; speedMult: number; xpMult: number;
  /** added to the rarity boost of its drops */
  lootBoost: number;
  onHit?: 'burn' | 'chill' | 'leech' | 'shock';
  /** damage it shrugs off, 0..1 */
  resist?: number;
  /** splits into this many lesser ones on death */
  split?: number;
  /** never on a monster below this level (default 1) */
  minLevel?: number;
  /** how often it is chosen next to the others (default 1) */
  weight?: number;
  /** ids it never shares a monster with */
  excludes?: string[];
}

export const ELITE_MODS: EliteMod[] = [
  { id: 'swift', name: '재빠른', desc: '보통 것보다 한 걸음 먼저 닿는다. 등을 보이고 달아날 수 없다.',
    color: 0xe8d27a, hpMult: 1.15, damageMult: 1.1, speedMult: 1.35, xpMult: 1.5, lootBoost: 0.15, weight: 1.3 },
  { id: 'tough', name: '강인한', desc: '맞아도 물러서지 않는다. 오래 걸리는 싸움이 된다.',
    color: 0xb9b2a4, hpMult: 1.9, damageMult: 1.1, speedMult: 0.95, xpMult: 1.6, lootBoost: 0.2, resist: 0.15, weight: 1.3 },
  { id: 'burning', name: '불타는', desc: '닿은 자리에 불이 옮겨붙는다. 굴러서 꺼야 한다.',
    color: 0xff7a2a, hpMult: 1.3, damageMult: 1.15, speedMult: 1, xpMult: 1.6, lootBoost: 0.2, onHit: 'burn', excludes: ['frozen'] },
  { id: 'frozen', name: '얼어붙은', desc: '닿으면 팔다리가 굳는다. 걸음이 느려지고 숨이 더디 돌아온다.',
    color: 0x9fd8ff, hpMult: 1.4, damageMult: 1.1, speedMult: 0.95, xpMult: 1.6, lootBoost: 0.2, onHit: 'chill', excludes: ['burning'] },
  { id: 'storm', name: '벼락 깃든', desc: '닿을 때마다 기력과 마나가 튄다. 방패 뒤에 오래 서 있을 수 없다.',
    color: 0xc9b8ff, hpMult: 1.25, damageMult: 1.2, speedMult: 1.15, xpMult: 1.7, lootBoost: 0.25, onHit: 'shock', minLevel: 2 },
  { id: 'leeching', name: '흡혈하는', desc: '낸 상처만큼 제 살을 채운다. 맞지 않는 것이 곧 때리는 것이다.',
    color: 0xc23a4a, hpMult: 1.3, damageMult: 1.15, speedMult: 1, xpMult: 1.7, lootBoost: 0.25, onHit: 'leech', minLevel: 3 },
  { id: 'splitting', name: '분열하는', desc: '쓰러지면 작은 것 둘로 갈라져 다시 일어난다. 벽을 등지고 끝내지 마라.',
    color: 0x8fd66a, hpMult: 1.2, damageMult: 1, speedMult: 1, xpMult: 1.8, lootBoost: 0.2, split: 2, minLevel: 3, weight: 0.8 },
  { id: 'hollow', name: '공허에 물든', desc: '왕관의 밤이 속까지 스몄다. 칼도 불도 덜 먹히고, 한 번 맞으면 크게 아프다.',
    color: 0xa050ff, hpMult: 1.5, damageMult: 1.3, speedMult: 1.1, xpMult: 2, lootBoost: 0.35, resist: 0.25, minLevel: 5, weight: 0.7 },
];

export const ELITE_MAP: Record<string, EliteMod> = Object.fromEntries(ELITE_MODS.map((m) => [m.id, m]));
