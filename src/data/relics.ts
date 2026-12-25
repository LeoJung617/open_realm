/**
 * 유물: collectible finds with a lasting effect (W2.2).
 * Fifteen things left by the royal house of 발드렌 and by the people the Hollow took. Each changes one
 * different thing about the wanderer, modestly (about one magic affix), and each tells one beat of how the
 * king went mad and the crown broke. Every relic has exactly one source: a dig site (data/secrets.ts) or
 * the end room of an underground place (data/dungeons.ts).
 */

/** Additive unless noted. Applied on top of equipment stats by the game. */
export interface RelicMods {
  maxHp?: number; maxMp?: number; maxSp?: number;
  armor?: number;
  /** percent */
  moveSpeed?: number; critChance?: number; lifeSteal?: number; spellPower?: number; goldFind?: number; senseRadius?: number;
  stealth?: number;
  manaRegen?: number;
  /** multiplies shop prices (0.9 = 10% cheaper) */
  priceMult?: number;
  /** 0..1 extra visibility at night */
  nightSight?: number;
  /** seconds added to the roll's invulnerability */
  rollIFrames?: number;
}

export interface RelicDef {
  id: string;
  name: string;
  /** pixel glyph id (see ui/icons) */
  icon: string;
  /** 2-4 sentences of story */
  lore: string;
  /** one line: what it does */
  effectText: string;
  mods: RelicMods;
  /** one vague line on where it lies, for an empty slot in the collection */
  hint?: string;
}

export const RELICS: RelicDef[] = [
  // ── 왕가: 왕관이 씌워지기까지 ──
  {
    id: 'oath_seal', name: '대관식 인장', icon: 'seal',
    lore: '발드렌의 왕은 즉위하는 날 왕관을 둘 받는다. 하나는 쓰기 위해, 하나는 쓰지 않기 위해. 이 인장은 두 번째 왕관을 서고에 가두고 찍던 것이다. 오스릭도 찍었다. 손이 떨리지 않았다고 한다.',
    effectText: '상인이 값을 6% 깎아 준다',
    mods: { priceMult: 0.94 },
    hint: '첫 왕은 맹세를 제 발밑에 묻었다.',
  },
  {
    id: 'archive_key', name: '금지된 서고의 열쇠', icon: 'key',
    lore: '잿빛 왕관은 금으로 만든 것이 아니다. 죽은 왕들을 태운 재를 한 줌씩 빚어 굳힌 것이다. 서고지기는 왕이 문을 부수던 밤에도 이 열쇠를 내주지 않았다. 문은 부서졌고, 열쇠는 쓸모없어졌다.',
    effectText: '최대 마나 +15',
    mods: { maxMp: 15 },
    hint: '서고지기는 열쇠를 왕들보다 오래된 돌 아래 두었다.',
  },
  {
    id: 'keeper_book', name: '서고지기의 금서 목록', icon: 'book',
    lore: '마지막 장에 한 줄이 덧붙어 있다. "재의 왕관: 죽음에게 명할 수 있다. 죽음은 따른다. 그러나 죽음이 비운 자리는 비어 있지 않다." 그 아래 떨리는 글씨. "폐하께 이 줄을 읽어 드렸다. 폐하는 앞의 두 문장만 들으셨다."',
    effectText: '주문 위력 +8%',
    mods: { spellPower: 8 },
    hint: '늪 동쪽 끝, 갈대 움막의 화로 뒤.',
  },
  {
    id: 'plague_mask', name: '역병 의원의 부리 가면', icon: 'mask',
    lore: '왕실 의원이 왕자의 병상을 지키며 쓰던 가면. 부리 속 약초는 재가 되었다. 의원은 왕이 왕관을 쓴 지 이레째 밤, 마지막 역병 수레 밑에 숨어 성을 빠져나왔다. 수레는 늪까지 가지 못했다.',
    effectText: '최대 체력 +15',
    mods: { maxHp: 15 },
    hint: '늪으로 가던 수레는 길가에 엎어졌다.',
  },
  {
    id: 'hound_skull', name: '사냥개 브란의 두개골', icon: 'skull',
    lore: '왕의 가장 빠른 개. 왕자보다 사흘 먼저 같은 병으로 죽었다. 왕은 왕관을 쓰고 가장 먼저 이 개를 불렀다. 개는 돌아왔다. 꼬리를 흔들지 않았고, 왕을 알아보지 못했다. 왕은 그래도 아들을 불렀다.',
    effectText: '이동 속도 +4%',
    mods: { moveSpeed: 4 },
    hint: '왕의 개들은 성 서쪽 낮은 봉분에 묻혔다.',
  },
  {
    id: 'golden_crown', name: '버려진 금관', icon: 'crown',
    lore: '쓰기 위한 왕관. 한쪽이 찌그러져 있다. 왕은 잿빛 왕관을 쓰던 밤 이것을 창밖으로 던졌다. 주운 시종은 못가에 묻고 달아났다. 발드렌에 왕이 없게 된 것은 그 밤부터다.',
    effectText: '금화를 15% 더 찾는다',
    mods: { goldFind: 15 },
    hint: '성을 등진 근위병들은 그 밤 무엇이 창밖으로 떨어졌는지 보았다.',
  },
  // ── 왕가: 이레, 그리고 세 번의 종 ──
  {
    id: 'prince_hourglass', name: '왕자의 모래시계', icon: 'hourglass',
    lore: '유모가 왕자의 약 시간을 재던 것. 왕자가 돌아온 뒤에도 유모는 때마다 모래시계를 뒤집었다. 방 안의 것은 약을 먹지 않았다. 이레째에 유모는 말했다. "폐하, 저것은 왕자님이 아닙니다." 유모는 왕의 길에 매달렸다.',
    effectText: '구르기의 무적 시간 +0.05초',
    mods: { rollIFrames: 0.05 },
    hint: '왕의 길가, 밧줄 일곱 가닥 아래.',
  },
  {
    id: 'toy_knight', name: '왕자의 나무 기사', icon: 'helm',
    lore: '발바닥에 서툰 글씨로 "말렉"이라 새겨져 있다. 왕자는 제일 좋아하는 기사의 이름을 붙였다. 왕비는 아들의 방을 밖에서 잠근 날, 이것 하나만 들고 나와 묻었다. 태울 수 없게 된 아이 대신.',
    effectText: '방어도 +6',
    mods: { armor: 6 },
    hint: '왕비는 쪽지를 남겼다. 읽을 아이가 돌아온다면.',
  },
  {
    id: 'mourning_brooch', name: '왕비의 상복 브로치', icon: 'amulet',
    lore: '그 성에서 상복을 입은 사람은 왕비 하나였다. 왕비는 종지기 노인을 찾아가 말했다. "아이의 조종은 세 번이지요." 두 사람이 탑에 올랐고, 세 번째 종이 울릴 때 왕관은 세 조각으로 갈라졌다. 종은 지금도 밤마다 세 번 운다.',
    effectText: '은신 +6',
    mods: { stealth: 6 },
    hint: '조종탑 아래, 열두 해 동안 풀이 나지 않은 자리.',
  },
  {
    id: 'oath_ring', name: '말렉의 서약 반지', icon: 'ring',
    lore: '안쪽에 "끝까지 곁에"라고 새겨져 있다. 왕관이 갈라지던 밤, 조각 하나가 왕 앞을 막아선 말렉 경의 손에 떨어졌다. 그는 반지를 빼 제단에 묻고 서리봉으로 올라갔다. 자신은 물들어도 맹세만은 물들지 않게.',
    effectText: '최대 기력 +15',
    mods: { maxSp: 15 },
    hint: '긁히지 않은 이름 하나가 남은 제단.',
  },
  {
    id: 'empty_urn', name: '왕자의 빈 유골함', icon: 'urn',
    lore: '발드렌 왕가는 죽은 이를 태워 서리봉에 모신다. 왕자의 자리에는 이름을 새긴 유골함이 놓여 있고, 안은 비어 있다. 왕은 아들을 태우지 못하게 했다. 재가 되지 못한 것은 떠나지도 못한다.',
    effectText: '마나 재생 +0.5/초',
    mods: { manaRegen: 0.5 },
    hint: '서리봉 왕릉의 가장 깊은 방.',
  },
  // ── 공허가 데려간 사람들 ──
  {
    id: 'grave_bell', name: '무덤 방울', icon: 'bell',
    lore: '역병의 해, 묘지기 요른은 묻는 이마다 손목에 방울을 달았다. 덜 죽은 채 묻힌 사람이 깨어나면 울리라고. 열두 해 전 어느 밤, 언덕의 방울이 한꺼번에 울렸다. 요른은 그날부터 삽을 문 옆에 세워 두고 잤다.',
    effectText: '살피기가 닿는 거리 +20%',
    mods: { senseRadius: 20 },
    hint: '묘지기는 제 방울 하나를 따로 묻었다.',
  },
  {
    id: 'pip_bow', name: '"핍"이라 새긴 활', icon: 'bow',
    lore: '손잡이에 아이 이름이 칼끝으로 새겨져 있다. 사냥꾼은 잿털 어미가 굴을 비우는 때를 아흐레 동안 지켜보았고, 열흘째에 숲으로 들어갔다. 시위는 멀쩡하다. 당겨 보지도 못한 것이다.',
    effectText: '치명타 확률 +3%',
    mods: { critChance: 3 },
    hint: '늑대숲 깊은 곳, 식은 모닥불 자리.',
  },
  {
    id: 'last_chalice', name: '마지막 성찬의 잔', icon: 'chalice',
    lore: '역병의 해, 애쉬포드의 사제는 앓는 이들을 데리고 납골당으로 내려가 안에서 문을 잠갔다. 마을로 병이 올라오지 않게. 마지막 잔을 돌렸고, 아무도 올라오지 않았다. 열두 해 전부터 안에서 문을 두드리는 소리가 난다.',
    effectText: '준 피해의 2%만큼 생명력을 되찾는다',
    mods: { lifeSteal: 2 },
    hint: '애쉬포드 납골당의 가장 깊은 방.',
  },
  {
    id: 'vigil_candle', name: '꺼지지 않는 조문 초', icon: 'candle',
    lore: '밤의 주인은 불빛을 보고 죽은 이를 데리러 온다고 했다. 성소의 등불지기는 역병의 해에 실려 온 이들 머리맡에 초를 하나씩 켰다. 왕관이 씌워진 밤부터는 아무도 데리러 오지 않았다. 초는 아직 타고 있다.',
    effectText: '밤눈이 밝아진다 (어둠 속 시야 +30%)',
    mods: { nightSight: 0.3 },
    hint: '가라앉은 성소의 가장 깊은 방.',
  },
];

export const RELIC_MAP: Record<string, RelicDef> = Object.fromEntries(RELICS.map((r) => [r.id, r]));
