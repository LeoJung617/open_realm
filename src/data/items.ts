/** Item content: bases, affixes, legendary uniques, loot tables. Korean strings. */
import type { ItemKind, Rarity, Slot, StatKey, WeaponKind } from '../logic/items';
import { TREASURE_MAPS } from './secrets';

export interface ItemBase {
  id: string;
  name: string;
  kind: ItemKind;
  slot?: Slot;
  weapon?: WeaponKind;
  damage?: number;
  armor?: number;
  /** base gold value at level 1, common */
  value: number;
  /** earliest item level it drops at */
  minLevel?: number;
  /** never produced by generateItem (quest rewards etc.) */
  noDrop?: boolean;
  /** inherent stats always on this base (shown as affix lines) */
  stats?: Partial<Record<StatKey, number>>;
  potency?: { hp?: number; mp?: number; sp?: number };
  spell?: string;
  desc?: string;
  tint?: number;
}

export interface AffixDef {
  id: string;
  stat: StatKey;
  part: 'prefix' | 'suffix';
  /** name part: prefix = adjective ("불타는"), suffix = "X의" ("그림자의") */
  label: string;
  min: number;
  max: number;
  perLevel: number;
  slots: Slot[];
  /** restrict weapon-slot use to these kinds */
  weaponKinds?: WeaponKind[];
  /** description with {v} */
  fmt: string;
}

export interface UniqueDef {
  id: string;
  base: string;
  name: string;
  effect: string;
  effectText: string;
  desc: string;
  tint: number;
  affixes: { id: string; value: number }[];
}

export interface LootDrop {
  chance: number;
  baseId?: string;
  count?: [number, number];
  equip?: { rarityBoost?: number; slot?: Slot; kind?: WeaponKind; minRarity?: Rarity };
}
export interface LootTable { gold?: [number, number]; drops: LootDrop[] }

const b = (x: ItemBase): [string, ItemBase] => [x.id, x];

export const ITEM_BASES: Record<string, ItemBase> = Object.fromEntries([
  // ── 무기 ──
  b({ id: 'rusty_sword', name: '녹슨 검', kind: 'equip', slot: 'weapon', weapon: 'sword', damage: 8, value: 10, minLevel: 1, tint: 0x8a6a4a, desc: '날이 무뎌지고 붉게 슬었지만, 아직 손에 붙는다.' }),
  b({ id: 'steel_sword', name: '강철 검', kind: 'equip', slot: 'weapon', weapon: 'sword', damage: 12, value: 60, minLevel: 2, tint: 0xc4ccd4, desc: '애쉬포드 대장간에서 흔히 벼려 내는 곧은 칼.' }),
  b({ id: 'knight_sword', name: '기사의 장검', kind: 'equip', slot: 'weapon', weapon: 'sword', damage: 17, value: 160, minLevel: 6, tint: 0xdfe6ee, desc: '왕국 기사단의 문장이 칼자루에 새겨져 있다.' }),
  b({ id: 'battle_axe', name: '전투 도끼', kind: 'equip', slot: 'weapon', weapon: 'axe', damage: 14, value: 75, minLevel: 3, tint: 0x9aa0a6, desc: '느리지만 한 번 박히면 뼈까지 들어간다.' }),
  b({ id: 'greatsword', name: '대검', kind: 'equip', slot: 'weapon', weapon: 'greatsword', damage: 20, value: 120, minLevel: 4, tint: 0xb0b8c0, desc: '두 손으로 휘두르는 무거운 칼. 방패를 들 수 없다.' }),
  b({ id: 'dagger', name: '단검', kind: 'equip', slot: 'weapon', weapon: 'dagger', damage: 7, value: 40, minLevel: 1, tint: 0xa8b0b8, desc: '빠르고 조용하다. 은신 공격에 특히 잘 맞는다.' }),
  b({ id: 'hunting_bow', name: '사냥꾼의 활', kind: 'equip', slot: 'weapon', weapon: 'bow', damage: 11, value: 70, minLevel: 1, tint: 0x7a5232, desc: '주목으로 만든 짧은 활. 숲 사냥꾼들이 즐겨 쓴다.' }),
  b({ id: 'longbow', name: '장궁', kind: 'equip', slot: 'weapon', weapon: 'bow', damage: 16, value: 150, minLevel: 5, tint: 0x5e3d22, desc: '키만 한 활. 당기기 힘든 만큼 멀리, 깊이 박힌다.' }),
  b({ id: 'oak_staff', name: '참나무 지팡이', kind: 'equip', slot: 'weapon', weapon: 'staff', damage: 6, value: 60, minLevel: 1, stats: { spellPower: 15 }, tint: 0x6b4a2a, desc: '마력이 잘 흐르는 늙은 참나무 가지.' }),
  b({ id: 'runed_staff', name: '룬 지팡이', kind: 'equip', slot: 'weapon', weapon: 'staff', damage: 9, value: 170, minLevel: 5, stats: { spellPower: 30 }, tint: 0x3a4a6a, desc: '옛 문자가 희미하게 빛나는 검은 지팡이.' }),
  // ── 방어구 ──
  b({ id: 'leather_hood', name: '가죽 두건', kind: 'equip', slot: 'head', armor: 4, value: 20, minLevel: 1, stats: { stealth: 3 }, tint: 0x5a4030 }),
  b({ id: 'iron_helm', name: '철 투구', kind: 'equip', slot: 'head', armor: 10, value: 55, minLevel: 3, tint: 0x8c9196 }),
  b({ id: 'padded_armor', name: '누비 갑옷', kind: 'equip', slot: 'body', armor: 6, value: 25, minLevel: 1, tint: 0x6e6450 }),
  b({ id: 'leather_armor', name: '가죽 갑옷', kind: 'equip', slot: 'body', armor: 12, value: 60, minLevel: 2, stats: { stealth: 5 }, tint: 0x5c3f28, desc: '소리가 나지 않게 무두질한 가죽. 은신에 유리하다.' }),
  b({ id: 'plate_armor', name: '판금 갑옷', kind: 'equip', slot: 'body', armor: 28, value: 180, minLevel: 5, stats: { stealth: -15 }, tint: 0xa9b0b7, desc: '단단하지만 걸을 때마다 철컥거린다. 은신에 불리하다.' }),
  b({ id: 'wooden_shield', name: '나무 방패', kind: 'equip', slot: 'offhand', armor: 8, value: 20, minLevel: 1, tint: 0x7a5a3a }),
  b({ id: 'iron_shield', name: '철 방패', kind: 'equip', slot: 'offhand', armor: 16, value: 80, minLevel: 4, tint: 0x8a9098 }),
  b({ id: 'silver_ring', name: '은 반지', kind: 'equip', slot: 'trinket', value: 50, minLevel: 1, stats: { maxMp: 10 }, tint: 0xd8dce0 }),
  b({ id: 'amber_amulet', name: '호박 목걸이', kind: 'equip', slot: 'trinket', value: 55, minLevel: 1, stats: { maxHp: 10 }, tint: 0xd89a30 }),
  // ── 소모품 ──
  b({ id: 'potion_hp', name: '체력 물약', kind: 'consumable', value: 25, potency: { hp: 50 }, desc: '붉은 약초를 달인 물약. 체력을 50 회복한다.' }),
  b({ id: 'potion_hp_big', name: '상급 체력 물약', kind: 'consumable', value: 60, potency: { hp: 120 }, desc: '진하게 졸인 물약. 체력을 120 회복한다.' }),
  b({ id: 'potion_mp', name: '마나 물약', kind: 'consumable', value: 25, potency: { mp: 40 }, desc: '푸르게 빛나는 물약. 마나를 40 회복한다.' }),
  b({ id: 'potion_sp', name: '기력 물약', kind: 'consumable', value: 20, potency: { sp: 60 }, desc: '쓴맛이 도는 초록 물약. 기력을 60 회복한다.' }),
  b({ id: 'bread', name: '검은 빵', kind: 'consumable', value: 4, potency: { hp: 15 }, desc: '딱딱하지만 배는 부르다.' }),
  b({ id: 'stew', name: '사슴고기 스튜', kind: 'consumable', value: 12, potency: { hp: 40, sp: 20 }, desc: '여관의 따뜻한 스튜. 몸이 데워진다.' }),
  b({ id: 'ale', name: '에일 한 잔', kind: 'consumable', value: 5, potency: { sp: 40 }, desc: '톰린네 지하에서 익힌 거품 많은 에일.' }),
  b({ id: 'raw_meat', name: '생고기', kind: 'consumable', value: 5, potency: { hp: 8 }, desc: '날것이라 비리다. 급할 때나 먹자.' }),
  // ── 재료 ──
  b({ id: 'gold', name: '금화', kind: 'material', value: 1 }),
  b({ id: 'wolf_pelt', name: '늑대 가죽', kind: 'material', value: 8, desc: '거칠고 두꺼운 회색 털가죽. 대장장이가 쓸모를 안다.' }),
  b({ id: 'glowcap', name: '빛버섯', kind: 'material', value: 6, desc: '늪의 썩은 둥치에서 자라는 버섯. 어둠 속에서 푸르게 빛난다.' }),
  b({ id: 'boar_tusk', name: '멧돼지 엄니', kind: 'material', value: 10 }),
  b({ id: 'troll_hide', name: '트롤 가죽', kind: 'material', value: 40, desc: '칼이 잘 들지 않는 두꺼운 가죽.' }),
  b({ id: 'bone_dust', name: '뼛가루', kind: 'material', value: 5, desc: '밤에 일어난 병사들이 남긴 하얀 가루.' }),
  b({ id: 'hollow_ember', name: '공허의 잔불', kind: 'material', value: 30, desc: '차갑게 타오르는 검보랏빛 불씨. 손에 쥐면 속삭임이 들린다.' }),
  // 땅 밑의 것들이 남기는 것 (id 의 낱말이 그림을 고른다: fang, bone, hide, candle, mask, ring)
  b({ id: 'bat_hide', name: '박쥐 날개막', kind: 'material', value: 3, desc: '손바닥만 한 얇은 가죽. 불빛에 비추면 핏줄이 보인다.' }),
  b({ id: 'spider_fang', name: '무덤 거미 송곳니', kind: 'material', value: 9, desc: '속이 빈 검은 송곳니. 끝에 끈적한 것이 말라붙어 있다.' }),
  b({ id: 'gnawed_bone', name: '갉은 뼈', kind: 'material', value: 6, desc: '걸귀가 쥐고 있던 뼈. 잇자국이 사람 것이다.' }),
  b({ id: 'hound_fang', name: '사냥개의 송곳니', kind: 'material', value: 11, desc: '누렇게 마른 송곳니. 살았을 적 주인이 쇠줄로 갈아 준 자국이 있다.' }),
  b({ id: 'grave_candle', name: '무덤 초 토막', kind: 'material', value: 16, desc: '망령이 스러진 자리에 남은 초. 불을 붙여도 따뜻하지 않다.' }),
  b({ id: 'void_mask', name: '공허 사제의 가면', kind: 'material', value: 34, desc: '눈구멍이 없는 나무 가면. 안쪽에 "보지 않으면 보이지 않는다"라고 새겨져 있다.' }),
  b({ id: 'lurker_hide', name: '잠복자의 가죽', kind: 'material', value: 28, desc: '이끼와 진흙이 한 몸이 된 미끄러운 가죽. 물을 먹지 않는다.' }),
  b({ id: 'warden_ring', name: '능지기의 인장 반지', kind: 'material', value: 90, desc: '왕릉 문의 밀랍을 찍던 반지. 왕관 둘이 새겨져 있다. 낄 손가락이 남은 사람은 없다.' }),
  // ── 퀘스트 ──
  b({ id: 'malrec_letter', name: '말렉의 편지', kind: 'quest', value: 0, desc: '누렇게 바랜 편지. "사랑하는 동생 에드윈에게"로 시작한다. 봉랍에 기사단의 문장이 찍혀 있다.' }),
  b({ id: 'crown_shard_1', name: '왕관 조각 (송곳니)', kind: 'quest', value: 0, desc: '잿빛 왕관의 첫 번째 조각. 짐승의 체온이 아직 남아 있다.' }),
  b({ id: 'crown_shard_2', name: '왕관 조각 (이끼)', kind: 'quest', value: 0, desc: '잿빛 왕관의 두 번째 조각. 늪의 물기가 마르지 않는다.' }),
  b({ id: 'crown_shard_3', name: '왕관 조각 (서리)', kind: 'quest', value: 0, desc: '잿빛 왕관의 세 번째 조각. 손끝이 시릴 만큼 차갑다.' }),
  // ── 탐사: 삽과 보물 쪽지. 쪽지의 id 는 data/secrets.ts 의 TreasureMapDef.id 와 같고, 설명은 그 쪽지의 수수께끼다 ──
  b({ id: 'shovel', name: '묘지기의 삽', kind: 'quest', value: 0, desc: '묘지기 요른이 삼백열두 번 쓴 삽. 흙이 봉긋한 자리 앞에 서면 땅을 팔 수 있다. 날이 닳아 둥글다.' }),
  ...TREASURE_MAPS.map((m) => b({ id: m.id, name: m.name, kind: 'quest', value: 0, desc: `${m.intro ? m.intro + ' ' : ''}"${m.hint}"` })),
  // ── 주문서 ──
  b({ id: 'tome_frostNova', name: '주문서: 서리 폭발', kind: 'tome', value: 150, spell: 'frostNova', desc: '읽으면 서리 폭발 주문을 익힌다. 주위의 적을 얼어붙게 한다.' }),
  b({ id: 'tome_chainLightning', name: '주문서: 연쇄 번개', kind: 'tome', value: 300, spell: 'chainLightning', desc: '읽으면 연쇄 번개 주문을 익힌다.' }),
  b({ id: 'tome_ward', name: '주문서: 수호 결계', kind: 'tome', value: 200, spell: 'ward', desc: '읽으면 수호 결계 주문을 익힌다. 정면의 공격을 막는 빛의 벽.' }),
]);

const W: Slot[] = ['weapon'];
const ARMOR: Slot[] = ['head', 'body', 'offhand'];

export const AFFIXES: AffixDef[] = [
  // 접두 (형용사)
  { id: 'fire', stat: 'fireDmg', part: 'prefix', label: '불타는', min: 3, max: 6, perLevel: 0.8, slots: W, weaponKinds: ['sword', 'axe', 'greatsword', 'dagger', 'bow', 'staff'], fmt: '화염 피해 +{v}' },
  { id: 'frost', stat: 'frostDmg', part: 'prefix', label: '얼어붙은', min: 3, max: 6, perLevel: 0.8, slots: W, fmt: '냉기 피해 +{v}' },
  { id: 'leech', stat: 'lifeSteal', part: 'prefix', label: '피에 굶주린', min: 3, max: 6, perLevel: 0.2, slots: W, weaponKinds: ['sword', 'axe', 'greatsword', 'dagger'], fmt: '피해의 {v}%만큼 생명력 흡수' },
  { id: 'keen', stat: 'critChance', part: 'prefix', label: '예리한', min: 3, max: 7, perLevel: 0.2, slots: ['weapon', 'trinket'], fmt: '치명타 확률 +{v}%' },
  { id: 'heavy', stat: 'damage', part: 'prefix', label: '육중한', min: 2, max: 4, perLevel: 0.6, slots: W, weaponKinds: ['sword', 'axe', 'greatsword', 'dagger', 'bow'], fmt: '피해 +{v}' },
  { id: 'arcane', stat: 'spellPower', part: 'prefix', label: '신비로운', min: 6, max: 12, perLevel: 0.6, slots: ['weapon', 'head', 'trinket'], weaponKinds: ['staff'], fmt: '주문 위력 +{v}%' },
  { id: 'sturdy', stat: 'armor', part: 'prefix', label: '단단한', min: 3, max: 7, perLevel: 1, slots: ARMOR, fmt: '방어도 +{v}' },
  { id: 'swift', stat: 'moveSpeed', part: 'prefix', label: '날렵한', min: 4, max: 8, perLevel: 0.15, slots: ['body', 'head', 'trinket'], fmt: '이동 속도 +{v}%' },
  // 접미 ("X의")
  { id: 'shadow', stat: 'stealth', part: 'suffix', label: '그림자의', min: 5, max: 10, perLevel: 0.6, slots: ['head', 'body', 'trinket', 'weapon'], weaponKinds: ['dagger', 'bow'], fmt: '은신 +{v}' },
  { id: 'sage', stat: 'manaRegen', part: 'suffix', label: '현자의', min: 1, max: 2, perLevel: 0.15, slots: ['head', 'trinket', 'weapon'], weaponKinds: ['staff'], fmt: '마나 재생 +{v}/초' },
  { id: 'bear', stat: 'maxHp', part: 'suffix', label: '곰의', min: 10, max: 20, perLevel: 3, slots: ['body', 'head', 'offhand', 'trinket'], fmt: '최대 체력 +{v}' },
  { id: 'star', stat: 'maxMp', part: 'suffix', label: '별의', min: 10, max: 18, perLevel: 2, slots: ['head', 'trinket', 'weapon'], weaponKinds: ['staff'], fmt: '최대 마나 +{v}' },
  { id: 'wind', stat: 'maxSp', part: 'suffix', label: '바람의', min: 10, max: 18, perLevel: 2, slots: ['body', 'trinket', 'head'], fmt: '최대 기력 +{v}' },
  { id: 'hawk', stat: 'critChance', part: 'suffix', label: '매의', min: 3, max: 6, perLevel: 0.2, slots: ['weapon', 'head'], weaponKinds: ['bow', 'dagger'], fmt: '치명타 확률 +{v}%' },
  { id: 'guardian', stat: 'armor', part: 'suffix', label: '수호자의', min: 4, max: 8, perLevel: 1, slots: ['offhand', 'body'], fmt: '방어도 +{v}' },
  { id: 'ember', stat: 'fireDmg', part: 'suffix', label: '잿불의', min: 2, max: 5, perLevel: 0.6, slots: ['trinket'], fmt: '화염 피해 +{v}' },
];

export const UNIQUES: UniqueDef[] = [
  { id: 'u_ash_oath', base: 'steel_sword', name: '재의 맹세', effect: 'igniteOnHit', tint: 0xff6a2a,
    effectText: '적중한 적에게 불이 붙는다. 마른 풀 위라면 불길이 번진다.',
    desc: '역병의 해, 마지막까지 성문을 지킨 기사가 불탄 집의 재를 칼에 바르며 맹세했다고 한다.',
    affixes: [{ id: 'fire', value: 6 }, { id: 'keen', value: 5 }] },
  { id: 'u_wolfking_fang', base: 'dagger', name: '늑대왕의 송곳니', effect: 'sneakDouble', tint: 0xe8e0d0,
    effectText: '들키지 않은 상태의 은신 공격 피해가 추가로 두 배가 된다.',
    desc: '전설 속 늑대왕의 이빨을 갈아 만든 단검. 달 없는 밤에 가장 날카롭다.',
    affixes: [{ id: 'shadow', value: 10 }, { id: 'hawk', value: 6 }] },
  { id: 'u_starlight_staff', base: 'oak_staff', name: '별빛 지팡이', effect: 'spellCost30', tint: 0x9ec8ff,
    effectText: '모든 주문의 마나 비용이 30% 줄어든다.',
    desc: '별이 지던 밤 벼락 맞은 참나무에서 깎았다. 끝에 작은 별 하나가 갇혀 있다.',
    affixes: [{ id: 'arcane', value: 15 }, { id: 'star', value: 20 }] },
  { id: 'u_malrec_shield', base: 'iron_shield', name: '말렉의 방패', effect: 'blockHeal', tint: 0x6a7fa8,
    effectText: '완벽한 막기에 성공하면 체력을 15 회복한다.',
    desc: '공허에 삼켜지기 전, 말렉 경이 동생에게 물려주려 했던 방패. 안쪽에 "끝까지 곁에"라고 새겨져 있다.',
    affixes: [{ id: 'bear', value: 25 }, { id: 'guardian', value: 8 }] },
  { id: 'u_windwhisper', base: 'hunting_bow', name: '바람의 속삭임', effect: 'silentArrows', tint: 0xb8e0c8,
    effectText: '화살이 소리 없이 날아간다. 맞은 적 말고는 아무도 깨지 않는다.',
    desc: '시위를 놓아도 바람 소리만 난다. 사냥꾼들은 이 활을 "숨"이라 불렀다.',
    affixes: [{ id: 'hawk', value: 6 }, { id: 'shadow', value: 8 }] },
  { id: 'u_mourning_ring', base: 'silver_ring', name: '애도의 반지', effect: 'killMana', tint: 0x8a6ad8,
    effectText: '적을 쓰러뜨릴 때마다 마나를 20 회복한다.',
    desc: '역병으로 죽은 이들의 이름이 안쪽에 빼곡히 새겨져 있다. 끼면 귓가가 서늘하다.',
    affixes: [{ id: 'sage', value: 2 }, { id: 'star', value: 15 }] },
];

// Treasure maps (data/secrets.ts) come last in a table, so the rolls before them fall as they always did.
export const LOOT_TABLES: Record<string, LootTable> = {
  wolf: { gold: [2, 6], drops: [
    { chance: 0.65, baseId: 'wolf_pelt' }, { chance: 0.25, baseId: 'raw_meat' }, { chance: 0.06, baseId: 'potion_hp' }, { chance: 0.08, equip: {} }] },
  hollowWolf: { gold: [4, 10], drops: [
    { chance: 0.45, baseId: 'wolf_pelt' }, { chance: 0.3, baseId: 'hollow_ember' }, { chance: 0.1, baseId: 'potion_hp' }, { chance: 0.15, equip: { rarityBoost: 0.1 } }] },
  bandit: { gold: [8, 22], drops: [
    { chance: 0.25, baseId: 'potion_hp' }, { chance: 0.2, baseId: 'bread' }, { chance: 0.1, baseId: 'ale' }, { chance: 0.3, equip: {} },
    { chance: 0.04, baseId: 'map_bandit' }] },
  banditArcher: { gold: [8, 20], drops: [
    { chance: 0.2, baseId: 'potion_hp' }, { chance: 0.15, equip: { kind: 'bow' } }, { chance: 0.2, equip: {} },
    { chance: 0.04, baseId: 'map_bandit' }] },
  skeleton: { gold: [5, 15], drops: [
    { chance: 0.5, baseId: 'bone_dust' }, { chance: 0.12, baseId: 'potion_mp' }, { chance: 0.3, equip: { rarityBoost: 0.1 } },
    { chance: 0.03, baseId: 'map_squire' }] },
  troll: { gold: [25, 50], drops: [
    { chance: 0.85, baseId: 'troll_hide' }, { chance: 0.35, baseId: 'potion_hp_big' }, { chance: 0.75, equip: { rarityBoost: 0.3, minRarity: 'magic' } }] },
  deer: { drops: [{ chance: 1, baseId: 'raw_meat', count: [1, 2] }] },
  boar: { gold: [0, 0], drops: [{ chance: 0.8, baseId: 'boar_tusk' }, { chance: 0.6, baseId: 'raw_meat' }] },
  wolfMother: { gold: [60, 100], drops: [
    { chance: 1, baseId: 'wolf_pelt', count: [3, 4] }, { chance: 1, baseId: 'potion_hp', count: [1, 2] },
    { chance: 1, equip: { rarityBoost: 0.6, minRarity: 'rare' } }] },
  morga: { gold: [80, 140], drops: [
    { chance: 1, baseId: 'potion_mp', count: [2, 3] }, { chance: 1, baseId: 'glowcap', count: [2, 4] }, { chance: 0.5, baseId: 'tome_frostNova' },
    { chance: 1, equip: { rarityBoost: 0.6, minRarity: 'rare' } }] },
  malrec: { gold: [100, 180], drops: [
    { chance: 1, baseId: 'u_malrec_shield' }, { chance: 1, baseId: 'potion_hp_big', count: [1, 2] }, { chance: 1, equip: { rarityBoost: 0.6, minRarity: 'rare' } }] },
  hollowKing: { gold: [300, 400], drops: [{ chance: 1, equip: { minRarity: 'legendary' } }] },
  // 땅 밑과 밤의 것들
  caveBat: { drops: [{ chance: 0.4, baseId: 'bat_hide' }] },
  graveSpider: { drops: [{ chance: 0.5, baseId: 'spider_fang' }, { chance: 0.05, baseId: 'potion_hp' }] },
  ghoul: { gold: [1, 6], drops: [
    { chance: 0.4, baseId: 'gnawed_bone' }, { chance: 0.06, baseId: 'potion_hp' }, { chance: 0.08, equip: {} }] },
  skeletonArcher: { gold: [5, 14], drops: [
    { chance: 0.45, baseId: 'bone_dust' }, { chance: 0.15, equip: { kind: 'bow', rarityBoost: 0.1 } }, { chance: 0.15, equip: { rarityBoost: 0.1 } }] },
  boneHound: { drops: [{ chance: 0.5, baseId: 'hound_fang' }, { chance: 0.3, baseId: 'bone_dust' }] },
  wraith: { gold: [6, 18], drops: [
    { chance: 0.5, baseId: 'grave_candle' }, { chance: 0.25, baseId: 'potion_mp' }, { chance: 0.2, equip: { rarityBoost: 0.2, slot: 'trinket' } }] },
  cultist: { gold: [12, 28], drops: [
    { chance: 0.3, baseId: 'void_mask' }, { chance: 0.3, baseId: 'potion_mp' }, { chance: 0.2, baseId: 'hollow_ember' },
    { chance: 0.15, equip: { kind: 'staff', rarityBoost: 0.2 } }, { chance: 0.03, baseId: 'map_keeper' }] },
  bogLurker: { gold: [10, 26], drops: [
    { chance: 0.7, baseId: 'lurker_hide' }, { chance: 0.3, baseId: 'glowcap', count: [1, 2] }, { chance: 0.35, equip: { rarityBoost: 0.2 } }] },
  skeletonChampion: { gold: [14, 34], drops: [
    { chance: 0.6, baseId: 'bone_dust', count: [1, 2] }, { chance: 0.2, baseId: 'potion_hp' }, { chance: 0.5, equip: { rarityBoost: 0.25 } },
    { chance: 0.05, baseId: 'map_squire' }] },
  cryptGuardian: { gold: [40, 70], drops: [
    { chance: 1, baseId: 'potion_hp', count: [1, 2] }, { chance: 1, equip: { rarityBoost: 0.45, minRarity: 'magic' } }, { chance: 0.4, equip: { rarityBoost: 0.3 } }] },
  lampKeeper: { gold: [60, 100], drops: [
    { chance: 1, baseId: 'grave_candle', count: [2, 3] }, { chance: 1, baseId: 'potion_mp', count: [1, 2] },
    { chance: 1, equip: { rarityBoost: 0.55, minRarity: 'magic' } }, { chance: 0.35, baseId: 'tome_ward' }] },
  tombWarden: { gold: [90, 150], drops: [
    { chance: 1, baseId: 'warden_ring' }, { chance: 1, baseId: 'potion_hp_big', count: [1, 2] }, { chance: 1, equip: { rarityBoost: 0.6, minRarity: 'rare' } }] },
  chest_royal: { gold: [90, 160], drops: [
    { chance: 1, equip: { rarityBoost: 0.6, minRarity: 'rare' } }, { chance: 1, equip: { rarityBoost: 0.4, minRarity: 'magic' } },
    { chance: 0.6, baseId: 'potion_hp_big', count: [1, 2] }, { chance: 0.25, baseId: 'tome_chainLightning' }] },
  chest_common: { gold: [10, 30], drops: [
    { chance: 0.4, baseId: 'potion_hp' }, { chance: 0.25, baseId: 'potion_mp' }, { chance: 0.2, baseId: 'potion_sp' }, { chance: 0.5, equip: { rarityBoost: 0.15 } }] },
  chest_rare: { gold: [40, 90], drops: [
    { chance: 1, equip: { rarityBoost: 0.4, minRarity: 'magic' } }, { chance: 0.5, equip: { rarityBoost: 0.3 } },
    { chance: 0.5, baseId: 'potion_hp_big' }, { chance: 0.15, baseId: 'tome_ward' }, { chance: 0.1, baseId: 'map_keeper' }] },
  chest_bandit: { gold: [60, 130], drops: [
    { chance: 1, equip: { rarityBoost: 0.35, minRarity: 'magic' } }, { chance: 0.6, baseId: 'potion_hp', count: [1, 3] }, { chance: 0.3, baseId: 'ale', count: [1, 2] },
    { chance: 0.3, baseId: 'map_bandit' }] },
};
