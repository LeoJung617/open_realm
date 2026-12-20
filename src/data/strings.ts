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
