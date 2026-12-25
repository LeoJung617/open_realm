/** Quest content (Korean). Stage ids are referenced by dialogues. */
import type { QuestDef } from '../logic/quests';

export const QUESTS: Record<string, QuestDef> = {
  main: {
    id: 'main', title: '잿빛 왕관', main: true,
    desc: '미친 왕의 왕관이 부서져 세 조각이 흩어졌다. 조각을 모두 모으면 왕성의 봉인이 풀린다.',
    stages: [
      { id: 'arrive', text: '애쉬포드를 덮친 공허 늑대들을 물리쳐라.', target: 'ashford_square' },
      { id: 'talk_elda', text: '촌장 엘다를 찾아가 무슨 일인지 들어라.', target: 'elda_house' },
      { id: 'shards', text: '잿빛 왕관의 조각을 모아라 ({shards}/3)', targets: ['wolf_den', 'witch_hut', 'frost_ruins'], targetFlags: ['shard1', 'shard2', 'shard3'] },
      { id: 'castle', text: '세 조각이 서로를 끌어당긴다. 북쪽 언덕의 발드렌 왕성으로 가라.', target: 'castle_gate' },
      { id: 'king', text: '왕성 깊은 곳, 옥좌의 방에서 공허왕을 마주하라.', target: 'castle_keep' },
      { id: 'done', text: '밤이 물러갔다. 발드렌에 다시 새벽이 온다.' },
    ],
  },
  pelts: {
    id: 'pelts', title: '겨울 외투',
    desc: '대장장이 브론이 마을 사람들의 외투를 기울 늑대 가죽을 구한다.',
    stages: [
      { id: 'collect', text: '늑대 가죽을 모아라 ({count}/3)', target: 'wolfwood', count: { item: 'wolf_pelt', n: 3 }, thenText: '대장장이 브론에게 늑대 가죽을 가져가라.', thenTarget: 'smithy' },
      { id: 'done', text: '브론이 약속대로 무기를 벼려 주었다.' },
    ],
  },
  glowcaps: {
    id: 'glowcaps', title: '열병의 해독약',
    desc: '공허 늑대에게 물린 아이들이 열에 시달린다. 약초상 미라에게 빛버섯이 필요하다.',
    stages: [
      { id: 'collect', text: '잿빛 늪에서 빛버섯을 모아라 ({count}/5)', target: 'mirefen', count: { item: 'glowcap', n: 5 }, thenText: '약초상 미라에게 빛버섯을 가져가라.', thenTarget: 'herbalist' },
      { id: 'done', text: '아이들의 열이 내렸다.' },
    ],
  },
  bandits: {
    id: 'bandits', title: '망루 아래의 도적들',
    desc: '옛 망루 아래 골짜기에 도적들이 진을 쳤다. 경비대장 하겐이 도움을 청했다.',
    stages: [
      { id: 'clear', text: '옛 망루 아래 도적 야영지를 소탕하라.', target: 'bandit_camp', untilFlag: 'bandits_cleared', thenText: '경비대장 하겐에게 돌아가 보고하라.', thenTarget: 'guard_post' },
      { id: 'done', text: '마을 길이 다시 안전해졌다.' },
    ],
  },
  letter: {
    id: 'letter', title: '기사의 편지',
    desc: '서리봉 폐허의 망령은 한때 왕의 기사였다. 그의 과거를 아는 사람이 애쉬포드에 있다.',
    stages: [
      { id: 'ask', text: '여관주인 톰린에게 말렉 경에 대해 물어라.', target: 'inn' },
      { id: 'deliver', text: '말렉의 편지를 서리봉 폐허의 말렉 경에게 읽어 주어라.', target: 'frost_ruins' },
      { id: 'done', text: '말렉 경이 맹세를 내려놓았다.' },
    ],
  },
  gravedigger: {
    id: 'gravedigger', title: '묘지기의 삽',
    desc: '역병의 해에 삼백열둘을 혼자 묻은 묘지기 요른이 죽었다. 그의 묫자리를 파 줄 사람이 없다.',
    stages: [
      // the grave lies at a point of interest, not a named location: its marker comes from QUEST_POI_TARGETS
      { id: 'dig', text: '애쉬포드 북서쪽 역병 언덕에서 요른의 묫자리를 파라.', untilFlag: 'jorun_buried', thenText: '경비대장 하겐에게 돌아가 알려라.', thenTarget: 'guard_post' },
      { id: 'done', text: '요른이 제 손으로 봐 둔 자리에 누웠다.' },
    ],
  },
};

/**
 * Where a stage points when its place is a point of interest (data/pois.ts) and not a named location:
 * quest id → stage id → point-of-interest id. It holds until the stage's own flag is set
 * (after that the stage's thenTarget takes over).
 */
export const QUEST_POI_TARGETS: Record<string, Record<string, string>> = {
  gravedigger: { dig: 'plague_hill' },
};
