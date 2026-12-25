/** Short ambient lines for minor NPCs without a dialogue graph. Picked by time of day and story progress. */
export const BARKS: Record<string, { early: string[]; mid: string[]; late: string[] }> = {
  villager: {
    early: [
      '어젯밤 그 늑대들…… 눈이 보랏빛이었어. 짐승 눈이 아니었다고.',
      '촌장님 말로는 북쪽 성에서 시작된 일이래. 왕이 미쳤다는 소문, 정말일까?',
      '해가 지면 문을 걸어 잠가. 요즘 밤은 우리 편이 아니야.',
    ],
    mid: [
      '당신 이야기를 들었어. 조각을 찾아다닌다며? 늪 마녀한테는 조심해.',
      '마른 풀은 불이 잘 붙어. 숲 근처에서 불장난했다간 다 타 버려.',
      '비 오는 밤엔 발소리가 묻혀. 사냥꾼들은 그걸 노리지.',
    ],
    late: [
      '하늘의 금이 점점 커져. 당신이 끝내 줄 거라 믿어.',
      '성으로 간다고? 신의 가호가 있기를.',
    ],
  },
  guard: {
    early: [
      '경비대장님은 초소에 계시오. 도적 놈들 때문에 골치가 아프시지.',
      '길 밖으로 나가면 내 책임은 아니오.',
    ],
    mid: [
      '망루 아래 도적들이 길을 끊었소. 대장님께 말씀드려 보시오.',
      '서리봉 쪽은 눈보라가 심하오. 따뜻한 걸 챙기시오.',
    ],
    late: [
      '세 조각이라니…… 정말 해낼 줄은 몰랐소.',
    ],
  },
};

export const CAMP_TEXT = {
  title: '모닥불',
  body: '불씨가 낮게 타오른다. 몸을 녹이고 숨을 고른다.',
  rest: '쉬고 저장하기',
  toNight: '밤까지 기다리기',
  toMorning: '아침까지 기다리기',
  leave: '일어선다',
  rested: '푹 쉬었다. 이곳이 새로운 쉼터가 되었다.',
  enemiesNear: '적이 가까이 있어 쉴 수 없다',
};

export const SHARD_TEXT = {
  guarded: (name: string) => `${name}의 기척이 너무 가깝다. 들키지 않게 다가가거나, 쓰러뜨려야 한다.`,
  stealth: '어미늑대가 눈치채기 전에 조각을 쥐었다. 숨소리 하나 내지 않고.',
  taken: '왕관 조각이 손안에서 차갑게 맥동한다.',
  talkFirst: (name: string) => `${name}이(가) 조각을 지키고 있다. 먼저 상대해야 한다.`,
};

export const MISC_TEXT = {
  chestEmpty: '빈 상자다.',
  chestOpened: '상자를 열었다',
  barrier: '보랏빛 결계가 손끝을 밀어낸다. 왕관 조각 세 개가 필요하다.',
  barrierOpen: '세 조각이 공명하자 결계가 산산이 흩어졌다! 성문이 열린다.',
};

/** 상태 이상: told once, the first time each one takes hold. */
export const AIL_TEXT: Record<'burn' | 'chill' | 'web' | 'shock', string> = {
  burn: '몸에 불이 붙었다 — 구르거나 물에 들어가면 꺼진다.',
  chill: '한기가 뼈에 스민다 — 발이 무거워지고 숨이 더디 돌아온다.',
  web: '거미줄에 감겼다 — 구르면 끊어진다.',
  shock: '공허가 몸을 훑고 지나갔다 — 기력과 마나가 빠져나간다.',
};
export const AIL_NAMES: Record<'burn' | 'chill' | 'web', string> = { burn: '불붙음', chill: '한기', web: '거미줄' };
export const LURK_TEXT = '물 밑에서 무언가 솟구친다!';

/** 탐험·발굴: what the wanderer is told while finding, sensing, digging, reading and praying. */
export const EXPLORE_TEXT = {
  found: '발견',
  goDown: '내려간다',
  dig: '땅을 판다',
  needSpade: '(삽이 필요하다)',
  noSpade: '맨손으로는 팔 수 없다. 삽이 있어야 한다.',
  needSpadeHint: '흙빛이 다른 자리가 있다. 삽이 있으면 파 볼 수 있겠다.',
  notNow: '칼끝이 이쪽을 보고 있다. 지금은 팔 수 없다.',
  digging: '땅을 판다',
  digEmpty: '흙과 돌뿐이다.',
  ambush: '흙 속에서 무언가 올라온다!',
  ambushDazed: '올라온 것이 아직 당신을 보지 못했다.',
  read: '읽는다',
  stonePoints: '글이 가리키는 자리를 알 것 같다. 그곳의 흙을 보면 알아볼 것이다.',
  mapMarked: '쪽지가 말하는 자리를 지도에 적어 두었다.',
  mapSpent: '(이 쪽지가 가리키던 자리는 이미 파냈다.)',
  pray: '손을 얹는다',
  leaveShrine: '(손을 거둔다)',
  boonTaken: '제단이 받았다',
  senseHint: '<b>V</b> — 주변을 살핀다. 묻힌 것, 읽지 않은 글, 숨은 문이 잠시 드러난다.',
  senseHintTouch: '살피기 단추로 주변을 살핀다. 묻힌 것, 읽지 않은 글, 숨은 문이 잠시 드러난다.',
  senseNothing: '아무 기척도 없다.',
  senseDanger: '붉게 뜬 자리 밑에서 무언가 웅크리고 있다.',
};

/** The first time a named monster is seen. */
export const ELITE_TEXT = '이름 붙은 것이다. 제 무리보다 사납지만, 쓰러뜨리면 더 좋은 것을 남긴다.';
export const SPLIT_TEXT = '갈라져 다시 일어난다!';
