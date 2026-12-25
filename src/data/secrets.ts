/**
 * Buried things, treasure maps, old stones and shrines.
 *  - 32 dig sites: 26 at points of interest (within 12 m of one) and 6 lonely ones. 20 are hidden.
 *    Every hidden site has a pointer somewhere: an old stone, a treasure map, or a rumour (Tomlin, data/dialogues.ts).
 *  - 6 treasure maps; each is also an item base with the same id (data/items.ts) and leads to one hidden site.
 *  - 22 old stones; 12 of them give away a hidden site when read.
 *  - 4 shrines; each offers three boons, of which the wanderer may take one, for good.
 * Rules live in logic/secrets.ts; the placement and the balance are checked in tests/secrets-data.test.ts.
 */
import type { RelicMods } from './relics';
import type { Rarity, Slot, WeaponKind } from '../logic/items';

export interface DigLoot {
  relic?: string;
  /** LOOT_TABLES id */
  table?: string;
  gold?: [number, number];
  /** item base id */
  item?: string;
  level?: number;
  /** how many of `item` (default 1) */
  count?: number;
  /** one random piece of equipment at `level`, rolled like a loot-table equip drop */
  equip?: { rarityBoost?: number; slot?: Slot; kind?: WeaponKind; minRarity?: Rarity };
}

export interface DigSite {
  id: string;
  x: number; z: number;
  /** hidden sites show no mound until a survey pulse (V) or a treasure map reveals them */
  hidden: boolean;
  /** 1..3: multiplies dig time */
  depth: 1 | 2 | 3;
  loot: DigLoot;
  /** enemy id that claws its way out when the spade strikes */
  ambush?: string;
  poi?: string;
  /** story flag set when this site has been dug */
  flag?: string;
  /** one line for the moment the spade strikes home */
  note?: string;
}

export interface TreasureMapDef {
  id: string; name: string;
  /** the riddle: names landmarks the wanderer can find on the map */
  hint: string;
  site: string;
  /** what the paper is, shown above the riddle */
  intro?: string;
}

export interface LoreStone { id: string; x: number; z: number; title: string; text: string; revealsSite?: string; poi?: string }

export interface BoonDef { id: string; name: string; desc: string; mods: RelicMods }
export interface ShrineDef { id: string; x: number; z: number; name: string; text: string; boons: BoonDef[]; poi?: string }

export const DIG_SITES: DigSite[] = [
  // ── 애쉬포드 둘레: 삽을 처음 쥐는 곳 ──
  { id: 'dig_jorun_grave', poi: 'plague_hill', x: -115, z: 200.5, hidden: false, depth: 1, flag: 'jorun_buried',
    loot: { item: 'map_jorun', gold: [12, 20] },
    note: '묫자리를 파자 삽 끝에 양철 상자가 걸린다. 요른이 제 자리에 미리 묻어 둔 것이다.' },
  { id: 'dig_grave_bell', x: 182, z: 332, hidden: true, depth: 2,
    loot: { relic: 'grave_bell', gold: [15, 30] },
    note: '둔덕 흙 속에서 방울 하나가 운다. 삽이 닿기도 전에.' },
  { id: 'dig_crypt_yard', poi: 'ashford_crypt', x: -121, z: 406.5, hidden: false, depth: 1,
    loot: { table: 'chest_common', level: 2 },
    note: '납골당에 들이지 못한 부장품. 누군가 급히 묻고 표시도 하지 않았다.' },
  { id: 'dig_wayside', poi: 'wayside_shrine', x: -58, z: 169.5, hidden: false, depth: 1,
    loot: { item: 'potion_hp', count: 2, gold: [15, 30] },
    note: '길손들이 다음 사람 몫으로 묻어 둔 것.' },
  { id: 'dig_wish_well', poi: 'wish_well', x: -218, z: 463, hidden: false, depth: 1,
    loot: { gold: [40, 70] },
    note: '우물에 던지려다 만 소원들. 동전이 헝겊에 싸여 있다.' },
  { id: 'dig_farm_cellar', poi: 'burnt_farm', x: 213, z: 178, hidden: true, depth: 2,
    loot: { table: 'chest_rare', level: 3, gold: [20, 40] },
    note: '화덕 뒤 흙 속에 은수저 여섯 벌과 씨앗 자루. 찾으러 온 아이는 없었다.' },
  { id: 'dig_south_farm', poi: 'south_farm', x: 367, z: 472, hidden: true, depth: 2,
    loot: { table: 'chest_common', level: 3, gold: [90, 140] },
    note: '맷돌 밑 항아리. 방앗간지기가 평생 모은 것이다.' },
  // ── 왕의 길과 서쪽 들 ──
  { id: 'dig_milestone', x: -24, z: 60, hidden: true, depth: 1,
    loot: { gold: [35, 55] },
    note: '이정표에서 서쪽으로 열 걸음. 경비병이 떼어먹은 통행세.' },
  { id: 'dig_gallows', poi: 'kings_gallows', x: 61, z: -73, hidden: false, depth: 2, ambush: 'skeleton',
    loot: { relic: 'prince_hourglass' },
    note: '교수대 기둥 밑. 누군가 유모의 유품을 거두어 묻어 주었다.' },
  { id: 'dig_fork_statue', poi: 'fork_statue', x: 73.5, z: -217, hidden: true, depth: 2,
    loot: { relic: 'oath_seal', gold: [20, 35] },
    note: '받침돌 밑 납 상자. 봉랍은 열두 해 전에 깨졌다.' },
  { id: 'dig_refugee_wagon', poi: 'refugee_wagon', x: -182.5, z: 5, hidden: false, depth: 1,
    loot: { table: 'chest_common', level: 2, gold: [10, 20] },
    note: '도적이 오기 전에 누군가 바퀴 밑에 묻었다. 돌아오지는 못했다.' },
  { id: 'dig_crow_field', poi: 'crow_field', x: -153, z: -242, hidden: false, depth: 2, ambush: 'skeleton',
    loot: { equip: { kind: 'sword', minRarity: 'rare', rarityBoost: 0.4 }, level: 6 },
    note: '두 번 묻힌 기사의 칼. 주인이 세 번째로 일어난다.' },
  { id: 'dig_bandit_stash', x: -335, z: -235, hidden: true, depth: 2,
    loot: { table: 'chest_bandit', level: 4, gold: [120, 180] },
    note: '두목 몰래 빼돌린 몫. 빼돌린 놈은 찾으러 오지 못했다.' },
  { id: 'dig_shepherd_stones', poi: 'shepherd_stones', x: -447.5, z: -179.5, hidden: true, depth: 3,
    loot: { relic: 'archive_key' },
    note: '가장 큰 돌 그늘, 팔 하나 깊이. 기름종이에 싼 쇠 열쇠.' },
  { id: 'dig_wind_barrow', poi: 'wind_barrow', x: -495.5, z: -433.5, hidden: true, depth: 2, ambush: 'boneHound',
    loot: { equip: { slot: 'trinket', minRarity: 'magic', rarityBoost: 0.3 }, level: 4, gold: [30, 50] },
    note: '돌 세 개 아래 장신구 함. 곁을 지키던 것이 아직 지키고 있다.' },
  { id: 'dig_knight_grave', poi: 'knight_grave', x: 611, z: -121, hidden: true, depth: 2, ambush: 'skeletonChampion',
    loot: { equip: { slot: 'offhand', minRarity: 'rare', rarityBoost: 0.4 }, level: 6 },
    note: '다시 들 자격이 없다던 방패. 주인은 생각이 다른 모양이다.' },
  // ── 늑대숲 ──
  { id: 'dig_hunter_camp', poi: 'hunter_camp', x: -494, z: 225, hidden: false, depth: 1, ambush: 'hollowWolf', flag: 'found_pip_bow',
    loot: { relic: 'pip_bow' },
    note: '무너진 천막 밑, 낙엽에 덮인 활. 손잡이에 아이 이름이 새겨져 있다.' },
  { id: 'dig_forest_chapel', poi: 'forest_chapel', x: -431, z: 259.5, hidden: true, depth: 2,
    loot: { table: 'chest_rare', level: 4 },
    note: '들뜬 바닥돌 밑 봉헌함. 돌아오지 못한 사냥꾼들이 두고 간 것.' },
  { id: 'dig_moon_stones', poi: 'moon_stones', x: -395, z: 111, hidden: true, depth: 2,
    loot: { item: 'potion_mp', count: 2, gold: [70, 110] },
    note: '그림자가 모이는 자리, 사슴 가죽 주머니. 누군가의 아버지가 묻었다.' },
  { id: 'dig_spider_cave', poi: 'spider_cave', x: -606, z: 124.5, hidden: false, depth: 1, ambush: 'graveSpider',
    loot: { table: 'chest_common', level: 3, gold: [30, 55] },
    note: '거미줄에 감긴 봇짐. 주인은 천장에 매달려 있다.' },
  // ── 잿빛 늪 ──
  { id: 'dig_plague_cart', poi: 'plague_cart', x: 319, z: 228, hidden: false, depth: 1, ambush: 'ghoul',
    loot: { relic: 'plague_mask', gold: [10, 25] },
    note: '수레 밑에 웅크린 채 묻힌 사람. 가면은 끝까지 벗지 않았다.' },
  { id: 'dig_plague_pit', poi: 'plague_pit', x: 377.5, z: 164, hidden: false, depth: 2, ambush: 'ghoul',
    loot: { table: 'chest_rare', level: 5, gold: [40, 70] },
    note: '수레꾼들이 죽은 이의 품에서 거둔 것을 여기 숨겼다. 죽은 이들은 기억한다.' },
  { id: 'dig_firefly', poi: 'firefly_shrine', x: 441, z: 229, hidden: true, depth: 1,
    loot: { item: 'glowcap', count: 4, gold: [20, 35] },
    note: '밀랍으로 봉한 약단지. 모르가가 아직 약을 짓던 시절의 것이다.' },
  { id: 'dig_keeper_hut', poi: 'keeper_hut', x: 575, z: 249, hidden: true, depth: 2,
    loot: { relic: 'keeper_book' },
    note: '화로 뒤 진흙 속, 기름 먹인 가죽에 싼 책 한 권.' },
  { id: 'dig_bog_chest', x: 438, z: 92, hidden: true, depth: 2, ambush: 'bogLurker',
    loot: { gold: [110, 160] },
    note: '진흙에 처박힌 세금 궤. 무언가 그 위에 똬리를 틀고 있었다.' },
  // ── 서리봉 ──
  { id: 'dig_squire_cache', x: 283, z: -318, hidden: true, depth: 2,
    loot: { equip: { minRarity: 'rare', rarityBoost: 0.5 }, level: 7, gold: [100, 150] },
    note: '바위 밑 군자금 궤. 뚜껑에 기사단의 문장이 찍혀 있다.' },
  { id: 'dig_frozen_beacon', poi: 'frozen_beacon', x: 250, z: -379, hidden: true, depth: 2,
    loot: { table: 'chest_rare', level: 6, gold: [50, 80] },
    note: '얼어붙은 장작 밑 급료 궤. 봉화지기들은 찾으러 오지 않았다.' },
  { id: 'dig_oath_altar', poi: 'oath_altar', x: 459.5, z: -348.5, hidden: true, depth: 3,
    loot: { relic: 'oath_ring' },
    note: '제단 밑돌 아래, 천에 싼 반지 하나.' },
  // ── 왕성 둘레 ──
  { id: 'dig_deserter_camp', poi: 'deserter_camp', x: 116, z: -391, hidden: false, depth: 1,
    loot: { item: 'map_deserter', table: 'chest_bandit', level: 5 },
    note: '벗어 놓은 갑옷 더미 밑. 나눠 갖지 못한 급료와 쪽지 한 장.' },
  { id: 'dig_bell_tower', poi: 'bell_tower', x: 172, z: -559, hidden: true, depth: 2,
    loot: { relic: 'mourning_brooch', item: 'map_queen' },
    note: '무릎 자국 아래. 검은 천 조각에 브로치와 쪽지가 싸여 있다.' },
  { id: 'dig_queen_statue', poi: 'queen_statue', x: -117, z: -463, hidden: true, depth: 2,
    loot: { relic: 'toy_knight' },
    note: '석상 발치, 아이 손수건에 싼 나무 기사.' },
  { id: 'dig_golden_crown', x: -204, z: -522, hidden: true, depth: 3,
    loot: { relic: 'golden_crown' },
    note: '못가 진흙 속에서 찌그러진 금테가 올라온다.' },
];

export const TREASURE_MAPS: TreasureMapDef[] = [
  { id: 'map_jorun', name: '요른의 쪽지', site: 'dig_grave_bell',
    intro: '묘지기 요른이 제 묫자리에 묻어 둔 양철 상자 속 쪽지.',
    hint: '언덕의 방울이 다 울던 밤, 내 것 하나는 떼어 따로 묻었다. 애쉬포드에서 잿빛 늪으로 가는 길을 등지고 서면 거울 호수가 내려다보이는 둔덕이 있다. 길과 물 사이, 거기.' },
  { id: 'map_bandit', name: '도적의 암호 쪽지', site: 'dig_bandit_stash',
    intro: '기름 먹인 천에 숯으로 그린 약도.',
    hint: '두목 몰래 챙긴 몫. 도적 야영지에서 옛 감시탑으로 가는 길, 반쯤 갔을 때 해 지는 쪽으로 서른 걸음.' },
  { id: 'map_deserter', name: '탈영병의 그림 쪽지', site: 'dig_golden_crown',
    intro: '근위대 급료 명세서 뒷면에 그린 그림.',
    hint: '그 밤 폐하가 창밖으로 던진 것을 시종 녀석이 주웠다. 발드렌 왕성 정문에서 해 지는 쪽으로 이백 걸음, 못이 하나 있다. 못의 동쪽 기슭, 물이 닿을락 말락 하는 데. 우리는 손대지 않았다. 손댈 수가 없었다.' },
  { id: 'map_queen', name: '왕비의 쪽지', site: 'dig_queen_statue',
    intro: '상복 안감에 꿰매 두었던 쪽지. 글씨가 번져 있다.',
    hint: '아가, 네 기사는 내가 재워 두었다. 발드렌 왕성 정문에서 해 지는 쪽, 내가 너를 안고 선 자리 발치에. 네가 돌아오면 찾으렴. 정말로 네가 돌아오면.' },
  { id: 'map_keeper', name: '서고지기의 암호문', site: 'dig_keeper_hut',
    intro: '책에서 찢어 낸 낱장. 한 글자씩 걸러 읽어야 뜻이 통한다.',
    hint: '금서 목록은 끝내 태우지 못했다. 잿빛 늪의 동쪽 끝, 모르가의 오두막에서 남쪽으로 내려가면 갈대 움막이 있다. 화로 뒤를 파라. 읽고 나면 다시 묻어 다오.' },
  { id: 'map_squire', name: '종자의 쪽지', site: 'dig_squire_cache',
    intro: '얼어 죽은 종자의 장갑 속에서 나온 쪽지.',
    hint: '기사단 군자금을 지고는 내려갈 수가 없다. 서리봉 기슭 야영지에서 서리봉 폐허로 오르는 길, 모닥불이 보이지 않게 되는 첫 굽이. 길 왼편 바위 밑에 묻었다. 말렉 경께는 말씀드리지 못했다. 알아듣지 못하실 테니.' },
];

export const LORE_STONES: LoreStone[] = [
  // ── 애쉬포드 둘레 ──
  { id: 'st_plague_hill', poi: 'plague_hill', x: -104.5, z: 194.5, title: '역병 언덕의 비석',
    text: '"역병의 해에 죽은 애쉬포드 사람 삼백열둘, 여기 눕다. 이름은 묘지기가 안다." 그 아래 다른 손으로 새긴 글. "방울을 달아 묻었다. 깨어나면 울리라고. 한 번도 울리지 않기를 바랐다."' },
  { id: 'st_crypt_door', poi: 'ashford_crypt', x: -115.5, z: 395, title: '납골당 문의 경고',
    text: '"역병의 해에 이 문을 밖에서 감았다. 안에서 두드려도 열지 마라. 그들은 우리를 살리려고 내려간 사람들이다. 그러니 더욱 열지 마라."' },
  { id: 'st_farm_post', poi: 'burnt_farm', x: 217.5, z: 190, title: '던모어 농가의 문설주', revealsSite: 'dig_farm_cellar',
    text: '그을린 문설주에 칼끝으로 새긴 글. "불 놓으러 온다는 말을 들었다. 원망하지 않는다. 우리가 먼저였어도 그랬을 것이다. 은수저와 씨앗은 화덕 뒤에 묻는다. 살아남은 아이가 있거든 주어라."' },
  // ── 왕의 길과 서쪽 들 ──
  { id: 'st_milestone', x: -14, z: 66, title: '왕의 길 이정표', revealsSite: 'dig_milestone',
    text: '"발드렌 왕성 십 리. 애쉬포드 오 리." 돌 뒷면에 칼로 긁은 글. "통행세는 서쪽으로 열 걸음. 대장한테는 비밀."' },
  { id: 'st_gallows', poi: 'kings_gallows', x: 49.5, z: -66.5, title: '교수대의 죄패',
    text: '죄패 일곱 개에 같은 글이 적혀 있다. "죄명: 돌아오신 왕자님을 죽었다고 함." 맨 끝 죄패에만 한 줄이 더 있다. "유모."' },
  { id: 'st_fork_statue', poi: 'fork_statue', x: 70.5, z: -204.5, title: '선왕상의 받침돌', revealsSite: 'dig_fork_statue',
    text: '"발드렌의 왕은 왕관을 둘 받는다. 금은 산 자를 다스리고, 재는 누구도 다스리지 않는다. 이 맹세를 내 발밑에 묻으니, 깨는 자는 내 재를 밟고 가라." 받침돌 뒤쪽 흙이 꺼져 있다.' },
  { id: 'st_crow_field', poi: 'crow_field', x: -146.5, z: -230.5, title: '까마귀 들판의 돌무지',
    text: '"왕성이 타던 밤, 성으로 달리던 서른 기가 여기서 멈췄다. 길을 막아선 것들은 며칠 전 우리 손으로 묻은 전우들이었다. 우리는 그들을 두 번 묻었다."' },
  { id: 'st_shepherd', poi: 'shepherd_stones', x: -436.5, z: -173.5, title: '양치기의 선돌',
    text: '가장 큰 돌에 옛 글자가 남아 있다. 읽을 수 있는 것은 몇 마디뿐이다. "흙에 뉘인 자는 흙이 된다. 흙이 되지 못한 자는 문 앞에 선다."' },
  { id: 'st_wind_barrow', poi: 'wind_barrow', x: -487, z: -441.5, title: '봉분의 문돌', revealsSite: 'dig_wind_barrow',
    text: '"양 천 마리의 주인, 바람 언덕의 어른 여기 눕다. 개 둘과 함께." 문돌 왼편 땅에 돌 세 개가 나란히 박혀 있다. 무언가를 표시해 둔 것처럼.' },
  { id: 'st_knight_grave', poi: 'knight_grave', x: 599.5, z: -114.5, title: '이름 없는 무덤의 묘표', revealsSite: 'dig_knight_grave',
    text: '"맹세를 지우고 떠난 자 여기 눕다. 동쪽 끝까지 왔으나 밤이 먼저 와 있었다. 방패는 함께 묻는다. 다시 들 자격이 없으므로."' },
  // ── 늑대숲 ──
  { id: 'st_chapel', poi: 'forest_chapel', x: -434, z: 247, title: '예배당의 봉헌판', revealsSite: 'dig_forest_chapel',
    text: '"숲에 드는 자는 화살 하나를 두고 간다. 돌아오는 자는 찾아간다." 판 밑에 화살촉이 수북하다. 찾아가지 않은 것들이다. 제단 뒤 바닥돌 하나가 들떠 있다.' },
  { id: 'st_moon', poi: 'moon_stones', x: -388.5, z: 122.5, title: '달맞이 선돌의 홈', revealsSite: 'dig_moon_stones',
    text: '가운데 돌에 손가락 굵기의 홈이 패어 있다. 홈은 북쪽 돌 둘 사이를 가리킨다. 그 아래 서툰 글씨. "보름에 그림자가 닿는 데. 아버지가 그러셨다."' },
  // ── 잿빛 늪 ──
  { id: 'st_sunken', poi: 'sunken_door', x: 409.5, z: 24.5, title: '성소의 문기둥',
    text: '"밤의 주인의 집. 죽은 이를 뉘이고 머리맡에 불을 켜라. 불빛을 보고 데리러 오신다." 기둥 아래쪽에 긁어 쓴 글. "수레가 하루에 일곱 대 온다. 초가 모자란다."' },
  { id: 'st_plague_pit', poi: 'plague_pit', x: 390.5, z: 166, title: '구덩이의 말뚝',
    text: '"수레 열아홉 대 분. 이름은 적지 못했다. 성소가 가득 차 여기 부었다. 밤의 주인이여, 불빛이 없어도 찾아와 주소서."' },
  { id: 'st_firefly', poi: 'firefly_shrine', x: 435, z: 217.5, title: '제단의 등걸이', revealsSite: 'dig_firefly',
    text: '"모르가 할멈에게 약을 받은 이는 등을 하나 달고 가시오. 다음 사람이 길을 잃지 않게." 등걸이는 수백 개인데 등은 하나도 없다. 제단 밑동에 약단지 뚜껑이 삐죽 나와 있다.' },
  { id: 'st_keeper_wall', poi: 'keeper_hut', x: 563.5, z: 255.5, title: '서고지기의 벽 글씨', revealsSite: 'dig_shepherd_stones',
    text: '움막 벽 가득 같은 문장을 고쳐 쓴 흔적. "내가 문을 열어 드린 것이 아니다. 그러나 열쇠를 쥔 자가 문 곁을 떠났으니 같은 죄다. 열쇠는 왕들보다 오래된 돌 아래 두었다. 서쪽 들, 양치기도 양을 세지 않는 곳."' },
  // ── 서리봉 ──
  { id: 'st_beacon', poi: 'frozen_beacon', x: 256.5, z: -367.5, title: '봉화지기의 장부', revealsSite: 'dig_frozen_beacon',
    text: '얼어붙은 장부의 마지막 줄. "왕성 쪽 하늘이 보랏빛. 서쪽 망루에 불이 올랐다. 답하려 했으나 칙령이 있다. 종도 봉화도 올리지 말 것, 아무도 죽지 않으니. 우리는 불을 붙이지 않았다. 급료 궤는 장작 밑에 묻고 내려간다."' },
  { id: 'st_oath', poi: 'oath_altar', x: 454.5, z: -336.5, title: '서약의 제단', revealsSite: 'dig_oath_altar',
    text: '돌에 새긴 기사들의 이름은 거의 다 칼로 긁혀 있다. 성을 버리고 떠나며 제 손으로 지운 것이다. 긁히지 않은 이름은 하나다. 그 이름 아래, 제단 밑돌이 한 번 들렸다 놓인 자국이 있다.' },
  { id: 'st_frost_tomb', poi: 'frost_tomb', x: 357, z: -498, title: '왕릉 문의 명문',
    text: '"발드렌의 왕은 불에 들어 재로 나온다. 한 줌은 왕관에, 나머지는 이 산에. 재가 된 왕만이 다음 왕을 내려다본다." 문 위에 새긴 이름들 끝에 자리 하나가 비어 있다.' },
  // ── 왕성 둘레 ──
  { id: 'st_queen', poi: 'queen_statue', x: -118.5, z: -475.5, title: '왕비상의 받침돌',
    text: '"왕자의 탄생을 기려 세우다." 그 아래 누군가 못으로 긁어 덧붙였다. "아가, 네 기사는 내가 재워 두었다."' },
  { id: 'st_bell_tower', poi: 'bell_tower', x: 160.5, z: -552.5, title: '조종탑의 명패', revealsSite: 'dig_bell_tower',
    text: '"죽은 이를 위해 종을 친다. 아이는 세 번, 여인은 여섯 번, 사내는 아홉 번." 명패 아래 흙에 무릎 자국 같은 것이 둘 패어 있다. 열두 해 동안 풀이 나지 않았다.' },
  { id: 'st_hound', poi: 'hound_barrow', x: -130, z: -591, title: '사냥개들의 묘비',
    text: '"브란. 폐하의 가장 빠른 개. 왕자님보다 사흘 먼저 갔다." 묘비 앞 흙은 안에서 밖으로 파헤쳐져 있다.' },
];

export const SHRINES: ShrineDef[] = [
  { id: 'sh_wayside', poi: 'wayside_shrine', x: -51, z: 167, name: '길손의 제단',
    text: '길 위에서 죽은 이들의 제단이다. 돌 위에 앞사람이 두고 간 것들이 놓여 있다. 하나를 두면 하나를 얻는다. 한 번뿐이다.',
    boons: [
      { id: 'boon_road_purse', name: '두둑한 전대', desc: '금화를 25% 더 찾는다. 대신 전대가 어깨를 눌러 최대 기력이 15 줄어든다.', mods: { goldFind: 25, maxSp: -15 } },
      { id: 'boon_road_tongue', name: '장사치의 혀', desc: '모든 거래가 10% 유리해진다. 대신 입이 가벼워져 은신이 8 줄어든다.', mods: { priceMult: 0.9, stealth: -8 } },
      { id: 'boon_road_legs', name: '길손의 다리', desc: '이동 속도가 6% 오른다. 대신 가볍게 입는 버릇이 들어 방어도가 8 줄어든다.', mods: { moveSpeed: 6, armor: -8 } },
    ] },
  { id: 'sh_hunter', poi: 'forest_chapel', x: -432, z: 252, name: '사냥꾼의 제단',
    text: '숲에 드는 사냥꾼은 이 제단에서 한 가지를 빌었다. 숲은 무엇이든 주고, 무엇이든 그 값을 받아 갔다.',
    boons: [
      { id: 'boon_hunt_shadow', name: '숨죽인 자', desc: '은신이 12 오른다. 대신 웅크리고 사는 몸이 되어 최대 체력이 12 줄어든다.', mods: { stealth: 12, maxHp: -12 } },
      { id: 'boon_hunt_owl', name: '올빼미의 눈', desc: '밤눈이 크게 밝아진다. 대신 먼 데를 보는 눈은 발밑을 놓친다. 살피기가 닿는 거리가 15% 줄어든다.', mods: { nightSight: 0.4, senseRadius: -15 } },
      { id: 'boon_hunt_beast', name: '짐승의 몸놀림', desc: '구르기의 무적 시간이 0.08초 늘어난다. 대신 짐승은 주문을 외지 않는다. 최대 마나가 15 줄어든다.', mods: { rollIFrames: 0.08, maxMp: -15 } },
    ] },
  { id: 'sh_firefly', poi: 'firefly_shrine', x: 438, z: 222, name: '반딧불 제단',
    text: '등은 다 꺼졌지만 제단의 물그릇에는 아직 맑은 물이 고여 있다. 늪이 푸르던 때의 물이다. 한 모금이면 족하다.',
    boons: [
      { id: 'boon_fen_well', name: '깊은 샘', desc: '최대 마나가 30 오른다. 대신 몸의 기운을 샘에 덜어 주어 최대 체력이 15 줄어든다.', mods: { maxMp: 30, maxHp: -15 } },
      { id: 'boon_fen_stream', name: '흐르는 물', desc: '마나가 초당 1.5 더 차오른다. 대신 물은 한곳에 고이지 않는다. 주문 위력이 10% 줄어든다.', mods: { manaRegen: 1.5, spellPower: -10 } },
      { id: 'boon_fen_wick', name: '타오르는 심지', desc: '주문 위력이 15% 오른다. 대신 심지는 빨리 탄다. 마나 재생이 초당 1 줄어든다.', mods: { spellPower: 15, manaRegen: -1 } },
    ] },
  { id: 'sh_oath', poi: 'oath_altar', x: 456, z: -342, name: '서약의 제단',
    text: '기사들은 이 돌 앞에서 한 가지를 맹세하고 한 가지를 내놓았다. 돌은 아직 맹세를 받는다. 지킬 사람이 남았다면.',
    boons: [
      { id: 'boon_oath_shield', name: '방패의 서약', desc: '방어도가 15 오른다. 대신 물러서지 않는 발은 느리다. 이동 속도가 4% 줄어든다.', mods: { armor: 15, moveSpeed: -4 } },
      { id: 'boon_oath_blood', name: '피의 서약', desc: '준 피해의 6%만큼 생명력을 되찾는다. 대신 제단에 피를 먼저 바친다. 최대 체력이 15 줄어든다.', mods: { lifeSteal: 6, maxHp: -15 } },
      { id: 'boon_oath_edge', name: '칼날의 서약', desc: '치명타 확률이 6% 오른다. 대신 갑옷의 이음매를 풀어 방어도가 10 줄어든다.', mods: { critChance: 6, armor: -10 } },
    ] },
];
