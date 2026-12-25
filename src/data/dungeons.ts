/**
 * Underground places, drawn as text on a 4 m grid. Legend and the rules a plan must keep are in
 * logic/dungeon.ts (`parseDungeon`, `validateDungeon`); the game builds straight from `layout`.
 *
 * Three big ones (애쉬포드 납골당, 가라앉은 성소, 서리봉 왕릉) and five barrows. Each is entered from the
 * point of interest that names it in data/pois.ts (`PoiDef.dungeon`). The reward chest of a big one
 * stays shut while its keeper (an enemy with `boss: true` in the last pack) stands.
 */
export interface DungeonDef {
  id: string;
  name: string;
  theme: 'crypt' | 'sunken' | 'frost' | 'barrow';
  /** enemy level */
  level: number;
  /** rows of equal length */
  layout: string[];
  /** digit in the layout -> enemy ids spawned around that cell */
  groups: Record<string, string[]>;
  reward?: { relic?: string; table?: string; gold?: [number, number] };
  /** one or two sentences for the journal or the arrival banner */
  desc?: string;
}

export const DUNGEONS: DungeonDef[] = [
  {
    // 아래(남쪽) 계단방에서 올라가면 뼈를 쌓은 회랑. 서쪽 계단은 앓던 이들을 뉘인 방으로, 동쪽 계단은 예배실로 곧장 오른다.
    // 두 방은 북쪽 뒷통로로 이어져 한 바퀴를 이룬다: 수호자 앞으로 바로 들어가거나, 서쪽을 돌아 등 뒤로 들어간다.
    id: 'crypt_ashford', name: '애쉬포드 납골당', theme: 'crypt', level: 3,
    desc: '역병의 해에 안에서 잠긴 납골당. 조상들의 뼈 사이에, 올라오지 못한 사람들이 아직 있다.',
    layout: [
      '################',
      '#t..c.t..t.B..t#',
      '#..............#',
      '#.2..####...3..#',
      '#....####......#',
      '##..########..##',
      '##..p.....p...##',
      '##t....1.....t##',
      '##..p.....p...##',
      '#..####..####..#',
      '#c.####..####.c#',
      '######t...######',
      '######.E..######',
      '################',
    ],
    groups: { 1: ['ghoul', 'ghoul', 'ghoul'], 2: ['skeleton', 'skeletonArcher'], 3: ['cryptGuardian', 'skeleton'] },
    reward: { relic: 'last_chalice', table: 'chest_rare', gold: [60, 100] },
  },
  {
    // 서쪽 문에서 긴 회중석. 그 끝은 막힌 제단벽이고, 북쪽 경당(사제들)과 물에 잠긴 남쪽 경당(물 밑의 것) 가운데 하나를 지나야
    // 동쪽의 긴 안치소에 닿는다. 어느 쪽으로 가든 한 무리는 피할 수 있다. 등불지기는 안치소 한가운데 제단 앞에 있다.
    id: 'sunken_shrine', name: '가라앉은 성소', theme: 'sunken', level: 5,
    desc: '밤의 주인의 집. 뉘인 이들 머리맡에 초가 타고, 데리러 오는 이는 없다.',
    layout: [
      '##################',
      '#####c.....t#t..t#',
      '#####.....2......#',
      '#####...........t#',
      '#######..####....#',
      '#...tp....t##...p#',
      '#E......1..##t4.B#',
      '#.........c##...p#',
      '#t...p.....##....#',
      '#######..####...t#',
      '#####............#',
      '#####.....3......#',
      '#####c.....t#t..t#',
      '##################',
    ],
    groups: { 1: ['ghoul', 'ghoul', 'ghoul'], 2: ['cultist', 'ghoul', 'ghoul'], 3: ['bogLurker', 'ghoul'], 4: ['lampKeeper', 'wraith'] },
    reward: { relic: 'vigil_candle', table: 'chest_rare', gold: [90, 140] },
  },
  {
    // 서쪽 선왕의 회랑은 길고 곧다: 끝에서 궁수들이 쏘고, 기둥 둘이 가려 준다. 그 끝 문이 왕들의 방.
    // 가운데 가로 통로는 동쪽 유골함 회랑으로 빠진다: 나오는 자리가 두 무리 사이다. 남쪽 끝이 보물고, 북쪽 끝이 왕들의 방 뒷문.
    id: 'frost_tomb', name: '서리봉 왕릉', theme: 'frost', level: 7,
    desc: '재가 된 왕들이 다음 왕을 내려다보는 곳. 가장 깊은 방에 자리 하나가 비어 있다.',
    layout: [
      '##################',
      '#t..#t..B..t#t..c#',
      '#................#',
      '#.....p.4.p......#',
      '#.1.#.......#p..p#',
      '#...#t.....t#....#',
      '#..p#########.2..#',
      '#t..#########...t#',
      '#......t.........#',
      '#.........t......#',
      '#p..#########...t#',
      '#...#########.3..#',
      '#tEt#########c..c#',
      '##################',
    ],
    groups: { 1: ['skeletonChampion', 'skeletonArcher', 'skeletonArcher'], 2: ['wraith', 'skeletonChampion'], 3: ['skeletonChampion', 'skeletonArcher', 'boneHound'], 4: ['tombWarden', 'skeletonChampion', 'skeletonChampion'] },
    reward: { relic: 'empty_urn', table: 'chest_royal', gold: [140, 220] },
  },
  {
    // 어른과 개 하나, 그리고 바람을 타고 들어온 박쥐. 다른 개 하나는 문돌 곁 땅을 지킨다.
    id: 'barrow_wind', name: '바람 언덕 봉분', theme: 'barrow', level: 4,
    desc: '양 천 마리의 주인이 개와 함께 누운 방. 돌 틈으로 바람이 운다.',
    layout: [
      '#######',
      '#t...B#',
      '#...1.#',
      '#.....#',
      '#.....#',
      '#E...t#',
      '#######',
    ],
    groups: { 1: ['skeleton', 'boneHound', 'caveBat', 'caveBat'] },
    reward: { table: 'chest_rare', gold: [20, 40] },
  },
  {
    // 무너진 벽을 돌아 들어가는 ㄱ자 방. 기둥 하나가 거미줄을 피할 자리다.
    id: 'barrow_moss', name: '이끼 낀 봉분', theme: 'barrow', level: 3,
    desc: '뿌리가 천장을 뚫고 내려온 방. 거미줄이 관을 덮었다.',
    layout: [
      '########',
      '###ct.B#',
      '###..1.#',
      '###....#',
      '#t.#p..#',
      '#......#',
      '#E....t#',
      '########',
    ],
    groups: { 1: ['graveSpider', 'graveSpider', 'graveSpider'] },
    reward: { table: 'chest_rare', gold: [15, 35] },
  },
  {
    // 허리가 잘록한 두 칸. 안쪽 칸 물 밑에 잠복자가 누워 있다.
    id: 'barrow_drowned', name: '물에 잠긴 봉분', theme: 'barrow', level: 5,
    desc: '무릎까지 검은 물이 찬 방. 물 밑에서 무언가 숨을 참고 있다.',
    layout: [
      '#########',
      '#c..#..B#',
      '#.......#',
      '#.....1t#',
      '#.......#',
      '#E.t#t..#',
      '#########',
    ],
    groups: { 1: ['bogLurker', 'ghoul', 'ghoul'] },
    reward: { table: 'chest_rare', gold: [30, 55] },
  },
  {
    // 긴 방. 긁던 것들과, 그것들을 가둬 둔 자.
    id: 'barrow_frost', name: '서리 덮인 봉분', theme: 'barrow', level: 6,
    desc: '얼음이 문을 봉한 방. 안쪽 벽에 손톱 자국이 가득하다.',
    layout: [
      '#######',
      '#c.B.t#',
      '#.....#',
      '#..1..#',
      '#p...p#',
      '#.....#',
      '#.....#',
      '#t.E.t#',
      '#######',
    ],
    groups: { 1: ['skeletonChampion', 'ghoul', 'ghoul'] },
    reward: { table: 'chest_rare', gold: [40, 70] },
  },
  {
    // 둥근 방과 양옆 개집 벽감. 떼로 덤비는 넷: 기둥을 등지고 싸운다.
    id: 'barrow_hounds', name: '사냥개들의 봉분', theme: 'barrow', level: 6,
    desc: '왕의 사냥개들이 이름 새긴 돌 아래 누운 방. 몇은 부름을 듣고 일어났다.',
    layout: [
      '#########',
      '###tB.###',
      '##p...p##',
      '#t..1...#',
      '#c.....c#',
      '#......t#',
      '##p...p##',
      '###tEt###',
      '#########',
    ],
    groups: { 1: ['boneHound', 'boneHound', 'boneHound', 'boneHound'] },
    reward: { relic: 'hound_skull', table: 'chest_common', gold: [40, 70] },
  },
];

export const DUNGEON_MAP: Record<string, DungeonDef> = Object.fromEntries(DUNGEONS.map((d) => [d.id, d]));
