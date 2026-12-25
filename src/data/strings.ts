/** UI strings and Korean text helpers. All user-facing game text is Korean (CLAUDE.md). */

export const LOCATION_NAMES: Record<string, string> = {
  ashford: '애쉬포드',
  ashford_square: '애쉬포드 광장',
  elda_house: '촌장의 집',
  smithy: '브론의 대장간',
  herbalist: '미라의 약초방',
  inn: '잠든 수사슴 여관',
  guard_post: '경비 초소',
  wolfwood: '늑대숲',
  wolf_den: '어미늑대의 굴',
  mirefen: '잿빛 늪',
  witch_hut: '모르가의 오두막',
  frosthelm: '서리봉',
  frost_ruins: '서리봉 폐허',
  bandit_camp: '도적 야영지',
  old_watchtower: '옛 망루',
  castle_gate: '왕성 정문',
  castle_keep: '옥좌의 방',
  camp_ashford: '애쉬포드 모닥불',
  camp_wolfwood: '숲길 모닥불',
  camp_mirefen: '늪가 모닥불',
  camp_frost: '서리길 모닥불',
  camp_castle: '왕성 아래 모닥불',
};

// ── Korean particles ──
function lastHangulBatchim(word: string): { has: boolean; rieul: boolean } {
  const s = word.trim();
  const ch = s.charCodeAt(s.length - 1);
  if (ch >= 0xac00 && ch <= 0xd7a3) {
    const jong = (ch - 0xac00) % 28;
    return { has: jong !== 0, rieul: jong === 8 };
  }
  const c = s[s.length - 1];
  if (c >= '0' && c <= '9') {
    // 영 일 이 삼 사 오 육 칠 팔 구
    return { has: '013678'.includes(c), rieul: '178'.includes(c) };
  }
  return { has: false, rieul: false };
}

/** '로' or '으로' after a number (12로, 13으로). */
export function josaRo(n: number): '로' | '으로' {
  const d = Math.abs(Math.floor(n)) % 10;
  return d === 0 || d === 3 || d === 6 ? '으로' : '로';
}

/** Attach a particle pair like '을/를', '이/가', '은/는', '과/와', '으로/로'. First form follows a final consonant. */
export function withJosa(word: string, pair: '을/를' | '이/가' | '은/는' | '과/와' | '으로/로' | '이라/라' | '아/야'): string {
  const [withB, withoutB] = pair.split('/');
  const { has, rieul } = lastHangulBatchim(word);
  if (pair === '으로/로') return word + (has && !rieul ? withB : withoutB);
  return word + (has ? withB : withoutB);
}

export const STR = {
  title: 'Open Realm',
  subtitle: '잿빛 왕관',
  newGame: '새 게임',
  continueGame: '이어하기',
  settings: '설정',
  quit: '나가기',
  resume: '계속하기',
  save: '저장하기',
  saved: '저장했다',
  loadFailed: '저장 파일을 읽을 수 없다. 새 게임을 시작한다.',
  levelUp: '레벨 업!',
  levelUpHint: '특성 1개와 능력치(체력/마나/기력 +10) 1개를 고를 수 있다 [K]',
  hp: '체력', mp: '마나', sp: '기력',
  gold: '금화',
  level: '레벨',
  // menus
  inventory: '소지품', skills: '숙련', perks: '특성', map: '지도', journal: '일지', spells: '주문',
  equip: '장착', unequip: '해제', use: '사용', drop: '버리기', read: '읽기', buy: '사기', sell: '팔기',
  close: '닫기', back: '뒤로',
  slotNames: { weapon: '무기', offhand: '방패', head: '머리', body: '몸', trinket: '장신구' } as Record<string, string>,
  attrHp: '최대 체력 +10', attrMp: '최대 마나 +10', attrSp: '최대 기력 +10',
  perkLocked: '잠김', perkTake: '배우기', perkPoints: '남은 특성 점수',
  // settings
  graphics: '그래픽 품질', qualityLow: '낮음', qualityMid: '중간', qualityHigh: '높음',
  volumeMaster: '전체 음량', volumeMusic: '음악', volumeSfx: '효과음', mouseSens: '마우스 감도',
  // HUD
  detected: '발각됨!', hidden: '숨어 있음', caution: '경계 중',
  sneakAttack: '은신 공격!', critical: '치명타!', blocked: '막음', perfectBlock: '완벽한 막기!',
  noStamina: '기력이 부족하다', noMana: '마나가 부족하다', cooldown: '아직 쓸 수 없다',
  potionEmpty: '물약이 없다',
  died: '당신은 쓰러졌다',
  respawn: '마지막으로 쉰 모닥불에서 눈을 뜬다…',
  restAtCamp: '모닥불에서 쉬기 [E]',
  rested: '모닥불 곁에서 숨을 고른다. 체력과 마나가 돌아왔다.',
  talk: '대화하기 [E]', pickUp: '줍기 [E]', open: '열기 [E]', readNote: '읽기 [E]',
  castleSealed: '보랏빛 봉인이 성문을 막고 있다. 왕관 조각 세 개가 모여야 열린다.',
  castleOpened: '세 조각이 울리자 봉인이 유리처럼 깨져 내린다.',
  denSneakHint: '어미늑대가 잠들어 있다. 웅크리고(Ctrl) 다가가면 들키지 않고 조각을 가져갈 수 있다.',
  fireSpreads: '불길이 마른 풀을 타고 번진다!',
  rainPutsOut: '빗줄기에 불길이 잦아든다.',
  nightFalls: '밤이 내린다. 죽은 자들이 일어난다.',
  dawnBreaks: '동이 튼다.',
  bossDefeated: '쓰러뜨렸다',
  questStarted: '새 의뢰', questUpdated: '의뢰 갱신', questDone: '의뢰 완료',
  endingTitle: '새벽을 데려온 이',
  endingStats: '여정의 기록',
  playTime: '플레이 시간', kills: '쓰러뜨린 적', deaths: '쓰러진 횟수',
  thanks: '플레이해 주셔서 고맙습니다.',
} as const;

export const CONTROL_HINTS: { key: string; action: string }[] = [
  { key: 'WASD', action: '이동' },
  { key: 'Shift', action: '질주' },
  { key: 'Ctrl / C', action: '웅크리기 (은신)' },
  { key: 'Space', action: '구르기' },
  { key: '좌클릭', action: '공격 (길게: 강공격)' },
  { key: '우클릭', action: '막기 / 활 조준' },
  { key: '1–4', action: '주문 선택' },
  { key: 'R', action: '주문 시전' },
  { key: 'Q', action: '물약 마시기' },
  { key: 'E', action: '상호작용' },
  { key: 'Tab / I', action: '소지품' },
  { key: 'K', action: '숙련·특성' },
  { key: 'J', action: '일지' },
  { key: 'M', action: '지도' },
  { key: '휠', action: '시점 확대/축소' },
  { key: 'Esc', action: '메뉴' },
];

/** Parameterized notifications. */
export const msg = {
  skillUp: (skillName: string, level: number) => `${skillName} 숙련이 ${level}${josaRo(level)} 올랐다`,
  charLevel: (level: number) => `레벨 ${level}! 특성과 능력치를 고르자 [K]`,
  discovered: (place: string) => `새로운 장소 발견: ${place}`,
  gotItem: (name: string, count = 1) => (count > 1 ? `${name} ×${count} 획득` : `${withJosa(name, '을/를')} 얻었다`),
  gaveItem: (name: string, count = 1) => (count > 1 ? `${name} ×${count} 건넸다` : `${withJosa(name, '을/를')} 건넸다`),
  gotGold: (n: number) => `금화 ${n}닢을 얻었다`,
  paidGold: (n: number) => `금화 ${n}닢을 건넸다`,
  questStarted: (title: string) => `새 의뢰: ${title}`,
  questUpdated: (title: string) => `의뢰 갱신: ${title}`,
  questDone: (title: string) => `의뢰 완료: ${title}`,
  shard: (n: number) => `왕관 조각을 손에 넣었다 (${n}/3)`,
  learnedSpell: (name: string) => `새 주문을 익혔다: ${name}`,
  perkTaken: (name: string) => `특성 습득: ${name}`,
  checkSuccess: (kind: string) => `${kind} 성공`,
  checkFail: (kind: string) => `${kind} 실패`,
  bought: (name: string, price: number) => `${withJosa(name, '을/를')} ${price}금에 샀다`,
  sold: (name: string, price: number) => `${withJosa(name, '을/를')} ${price}금에 팔았다`,
  notEnoughGold: (price: number) => `금화가 부족하다 (${price}금 필요)`,
  bossAppears: (name: string, title?: string) => (title ? `${title} — ${name}` : name),
  allyJoins: (name: string) => `${withJosa(name, '이/가')} 당신 곁에 섰다`,
  killed: (name: string) => `${withJosa(name, '을/를')} 쓰러뜨렸다`,
};

/** Interface text of the pixel UI (R-17): labels, hints and small messages that belong to no single system. */
export const UIS = {
  slot: { weapon: '무기', offhand: '보조', head: '머리', body: '몸', trinket: '장신구' } as Record<string, string>,
  kind: { equip: '장비', consumable: '소모품', quest: '중요한 물건', tome: '주문서', material: '재료' } as Record<string, string>,
  equipped: '장착 중',
  tabs: { inventory: '소지품', skills: '숙련', map: '지도', journal: '일지', settings: '설정' } as Record<string, string>,
  tabKeys: { inventory: 'I', skills: 'K', map: 'M', journal: 'J', settings: 'Esc' } as Record<string, string>,
  close: '닫기',
  // HUD
  compass: { n: '북', e: '동', s: '남', w: '서' },
  potion: '물약', weapon: '무기', sense: '살피기',
  shards: '왕관 조각',
  noQuest: '정해진 길은 없다. 발길 닿는 대로.',
  lv: 'Lv',
  pointsPip: '배울 것이 있다',
  underground: '땅 밑',
  day: (d: number) => `${d}일째`,
  metres: (m: number) => `${m}m`,
  // toasts
  relicFound: '유물 발견',
  // inventory
  filters: { all: '전체', equip: '장비', consumable: '소모품', quest: '중요' } as Record<string, string>,
  empty: '비어 있다.',
  gold: '금화',
  stats: '능력치', equipment: '차림',
  act: { equip: '장착', unequip: '해제', use: '사용', read: '읽기', drop: '버리기' },
  invHint: '두 번 누르면 바로 장착하거나 쓴다',
  selectHint: '물건을 고르면 여기에 자세히 보인다.',
  emptySlot: '비어 있음',
  value: '값',
  // skills
  level: '레벨', perkPoints: '특성 점수', attrPoints: '능력 점수',
  attrAsk: '레벨이 올랐다. 무엇을 단련할까?',
  attr: { hp: '체력', mp: '마나', sp: '기력' } as Record<string, string>,
  perk: { have: '익힌 특성', can: '배울 수 있다', lock: '아직 잠겨 있다', learn: '배우기', need: '필요', noPoints: '특성 점수가 없다', first: '먼저' },
  perkPick: '특성을 고르면 여기에 풀이가 보인다.',
  spells: '주문', spellsHint: '숫자를 눌러 단축칸에 넣는다', mana: '마나', seconds: '초', noSpells: '아는 주문이 없다.',
  skillHints: {
    blade: '근접 무기로 적을 베면 오른다', archery: '화살을 적중시키면 오른다', destruction: '파괴 주문으로 피해를 주면 오른다',
    restoration: '치유하고 결계로 막으면 오른다', stealth: '들키지 않고 적 근처를 움직이면 오른다', speech: '설득·흥정에 성공하면 오른다',
    athletics: '달리고 구르면 오른다',
  } as Record<string, string>,
  // map
  mapTitle: '발드렌 변경', legend: '범례', places: '찾아낸 곳', unknownPlace: '아직 모르는 곳', explored: '밝힌 땅',
  mark: { you: '지금 선 곳', quest: '의뢰가 가리키는 곳', camp: '모닥불', dig: '묻힌 것의 흔적', poi: '찾아낸 곳', fog: '아직 가 보지 않은 땅' },
  north: '북',
  // journal
  journalTabs: { quests: '의뢰', relics: '유물', records: '기록', bestiary: '괴물' } as Record<string, string>,
  noQuests: '아직 기록된 일이 없다.', track: '추적하기', tracking: '추적 중', mainQuest: '큰 줄기',
  unknown: '???',
  relicsNone: '아직 세상에 알려진 유물이 없다.',
  relicLocked: '아직 찾지 못했다. 땅속과 무덤, 잊힌 자리를 뒤져 보라.',
  found: (a: number, b: number) => `${a} / ${b}`,
  recordsNone: '아직 읽은 기록이 없다. 쪽지와 옛 비석을 찾아 읽어 보라.',
  recordKind: { note: '쪽지', stone: '비석' },
  bestiaryNone: '아직 쓰러뜨린 것이 없다.',
  killsN: (n: number) => `쓰러뜨린 수 ${n}`,
  bestiaryUnknown: '마주친 적은 있으나, 쓰러뜨려 본 적이 없다.',
  enemyStats: { hp: '체력', damage: '피해', armor: '방어', level: '레벨' },
  faction: { beast: '짐승', bandit: '도적', undead: '죽은 자', hollow: '공허에 물든 것', wild: '들짐승' } as Record<string, string>,
  // settings
  set: {
    quality: '그래픽 품질', pixel: '도트 강도', master: '전체 음량', music: '음악', sfx: '효과음', sens: '마우스 감도', fps: 'FPS 표시',
    on: '켜기', off: '끄기', low: '낮음', mid: '중간', high: '높음', pxOff: '끔', pxSoft: '약', pxMid: '중', pxHard: '강',
    save: '저장하기', toTitle: '타이틀로', keys: '조작', display: '화면', sound: '소리', control: '조작감',
    pixelHint: '세상을 얼마나 굵은 점으로 그릴지 정한다.',
    brightness: '밝기', brightnessHint: '어두운 곳이 잘 보이지 않으면 올리세요.',
  },
  keys: [
    ['WASD', '이동'], ['Shift', '질주'], ['C / Ctrl', '웅크리기 (은신)'], ['Space', '구르기'],
    ['좌클릭', '공격 (길게: 강공격)'], ['우클릭', '막기 / 활 조준'], ['1–4', '주문'], ['Q', '체력 물약'],
    ['R', '무기 바꾸기'], ['E / F', '말 걸기 · 줍기 · 열기'], ['V', '살피기'], ['T', '추적할 의뢰 바꾸기'],
    ['I / Tab', '소지품'], ['K', '숙련'], ['M', '지도'], ['J', '일지'], ['휠', '시점 거리'], ['Esc', '메뉴'],
  ] as [string, string][],
  // dialogue
  dlgLeave: '떠나기', dlgMore: '눌러서 넘기기',
  // shop
  shop: { stock: '상인의 물건', bag: '내 가방', buyHint: '누르면 산다', sellHint: '누르면 판다', emptyStock: '남은 물건이 없다.', emptyBag: '팔 만한 것이 없다.', buy: '사는 값', sell: '파는 값' },
  // reader, treasure map
  fold: '접어 넣기',
  // title, loading
  confirmNew: '저장된 여정이 지워진다. 새로 시작할까?', confirmYes: '새로 시작한다', confirmNo: '그만둔다',
  loading: '세계를 짓는 중',
  tips: [
    '밤은 죽은 자들의 시간이다. 모닥불 곁에서 새벽을 기다릴 수도 있다.',
    '웅크리면 들키기 어렵다. 비와 어둠은 발소리를 숨겨 준다.',
    '기술은 쓰는 만큼 자란다. 정해진 직업은 없다.',
    '마른 풀에 붙은 불은 바람을 타고 번진다. 적도, 너도 탈 수 있다.',
    '옛 비석과 무덤에는 지도에 없는 것들이 묻혀 있다.',
    '말로 풀 수 있는 일을 굳이 칼로 풀 까닭은 없다.',
  ],
  // touch buttons
  touch: { attack: '공격', block: '막기', roll: '구르기', interact: '손', crouch: '은신', sprint: '질주', potion: '물약', sense: '살피기', swap: '무기' } as Record<string, string>,
  touchHint: '늑대 울음소리 — 마을이 습격당하고 있다! 오른쪽 아래의 <b>칼</b>로 공격, <b>방패</b>로 막고, <b>화살표</b>로 구른다',
  // first minutes
  hintFight: '늑대 울음소리 — 마을이 습격당하고 있다! <b>좌클릭</b> 공격 · <b>우클릭</b> 막기 · <b>Space</b> 구르기',
  hintMove: '<b>WASD</b> 이동 · <b>Shift</b> 달리기 · <b>Ctrl</b> 웅크리기 · <b>E</b> 상호작용 · <b>Tab</b> 소지품 · <b>K</b> 숙련',
  introBanner: ['애쉬포드', '늦은 오후'] as [string, string],
  backBanner: ['돌아왔다', '잿빛 왕관'] as [string, string],
  logo: 'OPEN REALM',
  pressAny: '아무 키나 눌러 시작',
  fatal: '세계를 불러오지 못했다.', fatalHint: 'WebGL을 지원하는 최신 브라우저가 필요합니다.',
};
