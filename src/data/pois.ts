/**
 * 탐험 지점: small places worth finding between the big locations.
 * Thirty-two of them: every region has several, none sits on a road or inside a named place, and each one
 * holds something (a dig site, an old stone, a shrine or a way underground: data/secrets.ts, data/dungeons.ts).
 * The placement rules are checked in tests/pois.test.ts. This file must not import logic/world.ts
 * (the world levels the ground under every point listed here, so it imports this file).
 */
export type PoiType =
  | 'barrow' | 'crypt' | 'stones' | 'shrine' | 'farm_ruin' | 'gallows' | 'camp' | 'wreck' | 'grave'
  | 'statue' | 'tower_ruin' | 'cave' | 'chapel' | 'battlefield' | 'hermit' | 'well';

export interface PoiDef {
  id: string;
  type: PoiType;
  name: string;
  x: number; z: number;
  /** radians; the front (door, face, inscription) looks toward (sin rot, cos rot) in (x, z): 0 = south, π/2 = east */
  rot?: number;
  /** shows on the map once the wanderer has been within 30 m */
  discoverable?: boolean;
  /** id in data/dungeons when this place is an entrance */
  dungeon?: string;
  /** one line for the map and the moment of discovery */
  desc?: string;
}

const P = (id: string, type: PoiType, name: string, x: number, z: number, rot: number, desc: string, dungeon?: string): PoiDef =>
  (dungeon ? { id, type, name, x, z, rot, discoverable: true, dungeon, desc } : { id, type, name, x, z, rot, discoverable: true, desc });

export const POIS: PoiDef[] = [
  // ── 들판: 애쉬포드 둘레 ──
  P('plague_hill', 'grave', '역병 언덕', -110, 195, 0.98, '역병의 해에 죽은 애쉬포드 사람 삼백열둘이 묻힌 언덕. 봉분마다 녹슨 방울이 꽂혀 있다.'),
  P('ashford_crypt', 'crypt', '애쉬포드 납골당', -117, 400, 2.17, '마을 조상들이 잠든 지하 묘실. 문은 밖에서 쇠사슬로 감겨 있다.', 'crypt_ashford'),
  P('wayside_shrine', 'shrine', '길손의 제단', -51, 167, 1.5, '길 위에서 죽은 이들을 위한 돌 제단. 지나는 이는 하나를 두고 하나를 얻어 간다.'),
  P('wish_well', 'well', '마른 소원 우물', -215, 470, 0, '물이 마른 지 오래다. 바닥에 동전이 비늘처럼 깔려 있다.'),
  P('burnt_farm', 'farm_ruin', '불탄 던모어 농가', 215, 185, -0.14, '역병이 든 집이라 이웃들이 불을 놓았다. 굴뚝만 서 있다.'),
  P('south_farm', 'farm_ruin', '방앗간지기의 집터', 360, 470, -2.29, '지붕은 내려앉았고 맷돌만 반쯤 묻혀 있다. 방앗간지기는 역병의 해를 넘기지 못했다.'),
  // ── 들판: 왕의 길과 서쪽 들 ──
  P('kings_gallows', 'gallows', '왕의 길 교수대', 54, -70, -1.57, '성으로 가는 길가에 세운 교수대. 밧줄 일곱 가닥이 아직 걸려 있다.'),
  P('fork_statue', 'statue', '갈림길의 선왕상', 71, -210, -0.79, '두 손에 왕관을 하나씩 든 첫 왕의 석상. 한쪽 손은 부러져 없다.'),
  P('refugee_wagon', 'wreck', '털린 피난민 마차', -175, 6, 1.02, '바퀴가 빠진 짐마차. 뒤진 흔적뿐이다. 아이 신발 한 짝이 남아 있다.'),
  P('crow_field', 'battlefield', '까마귀 들판', -150, -235, 0, '녹슨 창과 투구가 풀 사이에 박혀 있다. 까마귀는 이제 여기 내려앉지 않는다.'),
  P('shepherd_stones', 'stones', '양치기의 선돌', -440, -178, 0, '왕국보다 오래된 돌 일곱 개. 양치기들은 이 안에서 양을 세지 않는다.'),
  P('wind_barrow', 'barrow', '바람 언덕 봉분', -492, -440, 1.23, '옛 사람들이 어른을 묻은 흙무덤. 돌문 틈으로 찬 바람이 샌다.', 'barrow_wind'),
  P('knight_grave', 'grave', '이름 없는 기사의 무덤', 604, -118, -1.59, '칼을 꽂아 표시한 외딴 무덤. 칼자루의 문장은 누가 긁어 지웠다.'),
  // ── 늑대숲 ──
  P('hunter_camp', 'camp', '사냥꾼의 마지막 야영지', -491, 232, 0, '식은 모닥불 자리와 찢긴 천막. 화살통에 화살이 그대로 꽂혀 있다.'),
  P('forest_chapel', 'chapel', '사냥꾼의 예배당', -432, 252, 2.86, '숲에 들기 전 화살을 축복받던 작은 예배당. 지붕은 내려앉았고 제단만 남았다.'),
  P('moon_stones', 'stones', '달맞이 선돌', -392, 118, 0, '길가 숲속에 둥글게 선 돌들. 보름밤이면 그림자가 한 점에 모인다.'),
  P('spider_cave', 'cave', '거미 굴', -605, 117, 1.58, '벼랑 밑에 입을 벌린 굴. 입구의 거미줄에 새 뼈가 매달려 있다.'),
  P('moss_barrow', 'barrow', '이끼 낀 봉분', -337, 4, 1.57, '숲이 삼킨 옛 무덤. 문돌에 늑대와 여자가 나란히 새겨져 있다.', 'barrow_moss'),
  // ── 잿빛 늪 ──
  P('plague_cart', 'wreck', '뒤집힌 역병 수레', 326, 231, 0.75, '늪으로 가던 시체 수레가 길가에 엎어져 있다. 끌던 말의 뼈가 멍에에 걸려 있다.'),
  P('plague_pit', 'grave', '역병 구덩이', 385, 166, 0.88, '이름을 적을 틈도 없이 수레째 부은 구덩이. 말뚝 하나가 전부다.'),
  P('firefly_shrine', 'shrine', '반딧불 제단', 438, 222, 3.09, '늪이 푸르던 시절, 약을 받은 병자들이 등을 달고 가던 섬의 제단.'),
  P('keeper_hut', 'hermit', '서고지기의 움막', 568, 252, -1.57, '갈대로 엮은 움막. 화로의 재는 식었고, 벽에는 글씨가 빽빽하다.'),
  P('sunken_door', 'crypt', '가라앉은 성소', 415, 25, -2.36, '밤의 주인을 모시던 성소. 늪이 썩으면서 절반이 물에 잠겼다.', 'sunken_shrine'),
  P('drowned_barrow', 'barrow', '물에 잠긴 봉분', 352, 52, -1.57, '늪가에 반쯤 잠긴 흙무덤. 문턱까지 검은 물이 차 있다.', 'barrow_drowned'),
  // ── 서리봉 ──
  P('frozen_beacon', 'tower_ruin', '얼어붙은 봉화대', 253, -372, 0, '왕성의 불길에 답했어야 할 봉화대. 장작은 쌓인 채 얼어 있다.'),
  P('oath_altar', 'shrine', '서약의 제단', 456, -342, -0.93, '기사들이 서임받던 날 무릎 꿇던 제단. 돌에 이름이 빼곡하고, 거의 다 긁혀 있다.'),
  P('frost_barrow', 'barrow', '서리 덮인 봉분', 248, -451, 1.57, '눈 속에 묻힌 옛 무덤. 문돌의 얼음 밑에서 무언가 긁는 소리가 난다.', 'barrow_frost'),
  P('frost_tomb', 'crypt', '서리봉 왕릉', 352, -496, 1.25, '발드렌의 왕들이 재가 되어 눕는 곳. 문 위에 왕관 둘이 새겨져 있다.', 'frost_tomb'),
  // ── 왕성 둘레 ──
  P('deserter_camp', 'camp', '탈영병들의 야영지', 119, -384, 0, '성을 등진 근위병들이 숨어 지내던 자리. 갑옷을 벗어 쌓아 두고 떠났다.'),
  P('queen_statue', 'statue', '우는 왕비상', -120, -470, 2.19, '왕자를 안은 왕비의 석상. 빗물이 뺨에 검은 줄을 냈다.'),
  P('bell_tower', 'tower_ruin', '조종탑', 165, -556, -1.56, '죽은 이를 위해 종을 치던 탑. 꼭대기가 날아갔는데, 밤이면 종소리가 난다.'),
  P('hound_barrow', 'barrow', '사냥개들의 봉분', -135, -589, 1.32, '왕의 사냥개들을 묻던 낮은 흙무덤. 돌마다 개 이름이 새겨져 있다.', 'barrow_hounds'),
];

export const POI_MAP: Record<string, PoiDef> = Object.fromEntries(POIS.map((p) => [p.id, p]));

/** The parts of the realm the journal sorts places into (logic/secrets.ts: poiArea). */
export type PoiArea = 'meadow' | 'forest' | 'bog' | 'snow' | 'castle';
export const POI_AREAS: readonly PoiArea[] = ['meadow', 'forest', 'bog', 'snow', 'castle'];
export const POI_AREA_NAMES: Record<PoiArea, string> = { meadow: '들판', forest: '늑대숲', bog: '잿빛 늪', snow: '서리봉', castle: '왕성 둘레' };
