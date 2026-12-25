/**
 * Dialogue content (Korean). Story flags used here and by the game:
 *  opening_done (game: opening wolves beaten) · knows_shards · knows_malrec · has_letter · bog_lore · pip_hint
 *  elda_potions · elda_potions2 · tomlin_lore · hagen_bonus · bandits_cleared (game: camp cleared)
 *  shard1 / shard2 / shard3 (set by giveShard) · shard1_stealth (game: den stolen undetected)
 *  shard2_peace · morga_persuaded · morga_bribed · morga_intimidated · shard3_peace · malrec_ally
 *  entered_castle (game: passed the gate) · king_weakened · king_defeated (game)
 *  got_spade (하겐 handed over 요른's spade) · jorun_buried (game: the grave on 역병 언덕 dug, data/secrets.ts)
 *  found_pip_bow (game: the bow dug up at the hunter's camp, data/secrets.ts) · pip_bow_told
 */
import type { Choice, Dialogue, DialogueNode, Effect } from '../logic/dialogue';

function n(id: string, speaker: string, text: string, choices: Choice[] = [], effects?: Effect[]): DialogueNode {
  const node: DialogueNode = { id, speaker, text, choices };
  if (effects) node.effects = effects;
  return node;
}
const nodes = (...list: DialogueNode[]) => Object.fromEntries(list.map(x => [x.id, x]));
const BYE: Choice = { text: '(대화를 마친다)' };

// ───────────────────────── 촌장 엘다 ─────────────────────────
const ELDA = '촌장 엘다';
const eldaAccept: Effect[] = [
  { setFlag: 'knows_shards' }, { setFlag: 'knows_malrec' }, { setFlag: 'elda_potions' },
  { setStage: { quest: 'main', stage: 'shards' } }, { giveItem: 'potion_hp', count: 3 }, { startQuest: 'letter' },
];
const eldaRecap: Choice = { text: '조각이 있는 곳을 다시 알려 주세요.', next: 'recap' };
const elda: Dialogue = {
  id: 'elda',
  start: [
    { cond: [{ hasFlag: 'king_defeated' }], node: 'after_king' },
    { cond: [{ shards: 3 }], node: 'all_shards' },
    { cond: [{ shards: 2 }], node: 'two_shards' },
    { cond: [{ shards: 1 }], node: 'one_shard' },
    { cond: [{ hasFlag: 'knows_shards' }], node: 'progress' },
    { cond: [], node: 'intro' },
  ],
  nodes: nodes(
    n('intro', ELDA, '살아 있었군요, 방랑자여. 늑대들이…… 아니, 저건 늑대가 아니었어요. 눈이 텅 빈 짐승들. 공허가 이제 마을 울타리까지 기어 왔군요.', [
      { text: '저 짐승들은 대체 뭡니까?', next: 'hollow' },
      { text: '저는 그저 지나가던 길입니다.', next: 'passing' },
    ]),
    n('passing', ELDA, '지나가는 길이라…… 이 왕국엔 이제 지나갈 곳이 없어요. 어느 길로 가든 밤이 먼저 와 있지요. 그래도 잠깐만 들어 봐요.', [
      { text: '저 짐승들은 대체 뭡니까?', next: 'hollow' },
    ]),
    n('hollow', ELDA, '공허. 우리는 그렇게 불러요. 열두 해 전, 오스릭 왕이 역병을 멈추겠다며 잿빛 왕관을 썼지요. 역병은 멈췄어요. 대신 하늘에 금이 갔고, 그 틈으로 밤이 새어 들어왔어요. 해마다 밤이 길어져요. 올겨울엔 해가 손바닥만큼밖에 뜨지 않을 거예요.', [
      { text: '왕관은 지금 어디 있습니까?', next: 'crown' },
    ]),
    n('crown', ELDA, '부서졌어요. 왕이 미쳐 버린 밤, 왕관은 세 조각으로 쪼개져 흩어졌지요. 조각은 저마다 가장 굶주린 것을 찾아갔어요. 늑대숲의 잿털 어미늑대, 잿빛 늪의 마녀 모르가, 그리고 서리봉 폐허의…… 말렉 경. 한때 왕의 기사였던 분이에요.', [
      { text: '조각을 모으면 어떻게 됩니까?', next: 'seal' },
    ]),
    n('seal', ELDA, '발드렌 왕성은 봉인되어 있어요. 왕관이 깨질 때 생긴 결계예요. 조각 셋이 한자리에 모이면 봉인이 풀리고, 누군가는 그 안으로 들어가 공허의 심장을…… 오스릭 왕이었던 것을 마주해야 해요. 저는 늙었고, 마을엔 싸울 사람이 남지 않았어요.', [
      { text: '제가 하겠습니다.', next: 'accept', effects: eldaAccept },
      { text: '목숨을 거는 일입니다. 보수는 있습니까?', check: { kind: 'persuade', difficulty: 20 }, next: 'accept_paid', failNext: 'refuse_pay', effects: [...eldaAccept, { giveGold: 100 }] },
      { text: '생각할 시간을 주십시오.', next: 'later' },
    ]),
    n('accept', ELDA, '고마워요. 이 물약을 가져가요, 미라가 달인 거예요. 조각이 있는 곳은 셋 다 위험해요. 하지만 꼭 칼로만 길을 열 필요는 없어요. 어미늑대는 밤이면 사냥을 나간다고들 하고, 모르가는 말이 통하는 마녀예요. 말렉 경은…… 여관의 톰린에게 물어봐요. 그 집안 사람이니까.', [
      { text: '명심하겠습니다.' },
    ]),
    n('accept_paid', ELDA, '(쓴웃음을 짓는다) 정직하군요. 좋아요, 마을 금고에 남은 금화예요. 이 물약도 가져가요. 어미늑대는 밤이면 사냥을 나간다고들 하고, 모르가는 말이 통하는 마녀예요. 말렉 경에 대해서는 여관의 톰린에게 물어봐요.', [
      { text: '값어치를 하겠습니다.' },
    ]),
    n('refuse_pay', ELDA, '보수라…… 이 마을에 남은 건 겨울을 날 곡식뿐이에요. 그걸 내어 주면 아이들이 굶어요. 미안해요. 그래도 당신 말고는 부탁할 사람이 없어요.', [
      { text: '……알겠습니다. 제가 하겠습니다.', next: 'accept', effects: eldaAccept },
      { text: '생각할 시간을 주십시오.', next: 'later' },
    ]),
    n('later', ELDA, '밤이 오기 전에 마음을 정해요. 밤은…… 매일 조금씩 더 일찍 오니까요.', [BYE]),
    n('progress', ELDA, '조각은 아직이군요. 서두르라곤 하지 않을게요. 다만 해 지는 걸 자주 봐요. 매일 조금씩 빨라져요.', [
      eldaRecap,
      { text: '물약이 조금 더 필요합니다.', cond: [{ notFlag: 'elda_potions2' }], next: 'potions', effects: [{ giveItem: 'potion_hp', count: 2 }, { setFlag: 'elda_potions2' }] },
      { text: '다녀오겠습니다.' },
    ]),
    n('potions', ELDA, '마지막 두 병이에요. 다음부턴 미라에게 사야 할 거예요. 그 아이 약값은 정직하니까 걱정 말아요.', [eldaRecap, { text: '고맙습니다.' }]),
    n('recap', ELDA, '서쪽 늑대숲 깊은 굴에 잿털 어미늑대. 동쪽 잿빛 늪, 물 위 오두막의 마녀 모르가. 북동쪽 서리봉 폐허의 말렉 경. 어디부터 가든 당신 마음이에요. 다만 서리봉은 가장 춥고 가장 위험해요. 준비를 단단히 해요.', [{ text: '알겠습니다.' }]),
    n('one_shard', ELDA, '조각 하나…… 손에 쥐어 보니 어때요? 차갑죠. 그 안에서 뭔가 숨 쉬는 것 같지 않아요? 마을 사람들이 벌써 당신 이야기를 해요. 남은 둘도 부탁해요.', [eldaRecap, { text: '곧 돌아오겠습니다.' }]),
    n('two_shards', ELDA, '둘. 하나만 더 있으면 돼요. 어젯밤 왕성 쪽 하늘이 보랏빛으로 떨렸어요. 그것도 알고 있는 거예요. 당신이 오고 있다는 걸.', [eldaRecap, { text: '마지막 조각을 찾겠습니다.' }]),
    n('all_shards', ELDA, '세 조각이 모두…… 봐요, 서로를 끌어당기고 있어요. 왕성의 봉인이 풀렸을 거예요. 북쪽 언덕 위, 발드렌 왕성. 오스릭 왕은…… 한때 좋은 왕이었어요. 역병에 아들을 잃기 전까지는. 그를 끝내 줘요. 원망이 아니라, 안식으로.', [
      { text: '끝을 보고 오겠습니다.', effects: [{ setStage: { quest: 'main', stage: 'castle' } }] },
    ]),
    n('after_king', ELDA, '밤이…… 짧아졌어요. 오늘 아침엔 해가 지붕 위까지 올라왔어요. 열두 해 만에. 고마워요, 방랑자. 이제 당신에게도 이름이 필요하겠군요. 마을 사람들은 벌써 당신을 "새벽을 데려온 이"라고 불러요.', [BYE]),
  ),
};

// ───────────────────────── 대장장이 브론 ─────────────────────────
const BRON = '대장장이 브론';
const shopSmith: Choice = { text: '물건 좀 보여 주시오.', effects: [{ openShop: 'smith' }] };
const bron: Dialogue = {
  id: 'bron',
  start: [
    { cond: [{ questDone: 'pelts' }], node: 'greet_done' },
    { cond: [{ questActive: 'pelts' }], node: 'pelts_check' },
    { cond: [], node: 'greet' },
  ],
  nodes: nodes(
    n('greet', BRON, '(망치 소리가 멎는다) 낯선 얼굴이군. 늑대 떼를 칼 한 자루로 막아 낸 게 자네인가? 그 칼, 녹이 슬어서 빵도 못 썰겠더군.', [
      shopSmith,
      { text: '도울 일이 있소?', cond: [{ questNotStarted: 'pelts' }], next: 'pelts_offer' },
      { text: '그럼 이만.' },
    ]),
    n('pelts_offer', BRON, '있지. 겨울이 길어져서 마을 사람들 외투가 다 해졌어. 늑대 가죽 세 장만 가져다주게. 숲 초입에도 늑대는 흔하니까. 대신 내가 제대로 된 무기를 하나 벼려 주지. 자네 손에 맞는 걸로.', [
      { text: '가져오겠소.', next: 'pelts_ok', effects: [{ startQuest: 'pelts' }] },
      { text: '다음에.' },
    ]),
    n('pelts_ok', BRON, '숲에서는 등 뒤를 조심하게. 요즘 늑대들은 무리 지어 사냥해. 하나가 앞에서 으르렁대면 나머지는 뒤로 돌아오지.', [BYE]),
    n('pelts_check', BRON, '가죽은 구했나?', [
      { text: '여기 늑대 가죽 세 장이오.', cond: [{ hasItem: 'wolf_pelt', count: 3 }], next: 'pelts_reward', effects: [{ takeItem: 'wolf_pelt', count: 3 }, { completeQuest: 'pelts' }] },
      shopSmith,
      { text: '아직이오.' },
    ]),
    n('pelts_reward', BRON, '(가죽을 쓸어 보고 고개를 끄덕인다) 좋은 가죽이야. 약속은 약속이지. 뭘 벼려 줄까? 칼이든, 활이든, 마법사 나부랭이들이 쓰는 막대기든 말만 하게.', [
      { text: '검을 부탁하오.', next: 'pelts_thanks', effects: [{ giveItem: 'steel_sword', rarity: 'rare', level: 4 }] },
      { text: '활을 부탁하오.', next: 'pelts_thanks', effects: [{ giveItem: 'hunting_bow', rarity: 'rare', level: 4 }] },
      { text: '지팡이를 부탁하오.', next: 'pelts_thanks', effects: [{ giveItem: 'oak_staff', rarity: 'rare', level: 4 }] },
    ]),
    n('pelts_thanks', BRON, '내 평생 벼린 것 중에 손꼽을 물건이야. 녹슬게 두면 다시는 이 대장간 문턱을 못 넘을 줄 알게.', [BYE]),
    n('greet_done', BRON, '오, 자네군. 그 물건은 잘 쓰고 있나? 마을 사람들이 새 외투를 입고 다니는 걸 보니 내 어깨가 다 으쓱해. 뭐든 필요하면 말하게.', [shopSmith, { text: '그럼 이만.' }]),
  ),
};

// ───────────────────────── 약초상 미라 ─────────────────────────
const MIRA = '약초상 미라';
const shopHerbs: Choice = { text: '물약을 사고 싶어요.', effects: [{ openShop: 'herbs' }] };
const askBog: Choice = { text: '잿빛 늪에 대해 아시오?', cond: [{ notFlag: 'bog_lore' }], next: 'bog' };
const mira: Dialogue = {
  id: 'mira',
  start: [
    { cond: [{ questDone: 'glowcaps' }], node: 'greet_done' },
    { cond: [{ questActive: 'glowcaps' }], node: 'caps_check' },
    { cond: [], node: 'greet' },
  ],
  nodes: nodes(
    n('greet', MIRA, '어서 와요. 약초 냄새가 좀 독하죠? 금방 익숙해질 거예요. 물약이 필요하면 말해요. 엘다 님 부탁으로 넉넉히 달여 뒀어요.', [
      shopHerbs, askBog,
      { text: '도울 일이 있을까요?', cond: [{ questNotStarted: 'glowcaps' }], next: 'caps_offer' },
      { text: '또 오겠소.' },
    ]),
    n('bog', MIRA, '그 늪은 원래 "푸른 늪"이었어요. 반딧불이가 너무 많아서 밤에도 길을 잃지 않는다고 했죠. 모르가가 조각을 얻은 뒤로 물이 잿빛으로 죽어 가요. 물고기가 배를 뒤집고, 버섯만 미친 듯이 자라요. 모르가는 늪을 사랑하는 마녀였어요. 지금 늪을 죽이는 게 자기 손에 든 그 조각이라는 걸…… 알기는 할까요?', [
      { text: '모르가에게 전할 말이 생겼군요.' },
    ], [{ setFlag: 'bog_lore' }]),
    n('caps_offer', MIRA, '빛버섯 다섯 송이가 필요해요. 늪의 썩은 둥치에서 푸르게 빛나는 버섯이요. 그걸로 해독약을 만들 수 있어요. 공허 늑대에게 물린 아이들이 열에 시달리고 있거든요. 핍의 동생도요.', [
      { text: '구해 오겠소.', next: 'caps_ok', effects: [{ startQuest: 'glowcaps' }] },
      { text: '다음에.' },
    ]),
    n('caps_ok', MIRA, '늪에선 발밑을 조심해요. 물이 검은 곳은 깊어요. 그리고 버섯은 밤에 찾는 게 쉬워요. 빛이 나니까. 물론…… 밤엔 다른 것들도 깨어나지만요.', [BYE]),
    n('caps_check', MIRA, '빛버섯은 구했어요?', [
      { text: '여기 다섯 송이요.', cond: [{ hasItem: 'glowcap', count: 5 }], next: 'caps_thanks', effects: [{ takeItem: 'glowcap', count: 5 }, { completeQuest: 'glowcaps' }, { giveItem: 'tome_ward' }, { giveGold: 80 }] },
      shopHerbs, askBog,
      { text: '아직이오.' },
    ]),
    n('caps_thanks', MIRA, '(버섯을 받아 들고 눈시울이 붉어진다) 이걸로 오늘 밤 안에 약을 만들 수 있어요. 이건 제 할머니가 남긴 주문서예요. 아이들을 지키는 빛의 벽이라고 했어요. 저보다 당신에게 더 필요할 거예요.', [BYE]),
    n('greet_done', MIRA, '아이들 열이 내렸어요. 핍의 동생은 벌써 뛰어다녀요. 다 당신 덕분이에요. 물약은 언제든 싸게 드릴게요…… 아, 값은 그대로지만 마음만은요.', [shopHerbs, askBog, { text: '또 오겠소.' }]),
  ),
};

// ───────────────────────── 여관주인 톰린 ─────────────────────────
const TOMLIN = '여관주인 톰린';
const rumorBack: Choice = { text: '다른 소문은?', next: 'rumors' };
const loreText = '……좋소, 당신은 믿을 만한 사람 같구려. 말렉 경은 왕관을 쓰지 말라고 왕에게 간언한 유일한 기사였소. 왕이 듣지 않자, 그래도 곁을 지키겠다고 맹세했지. "끝까지 곁에." 그분 방패 안쪽에 새겨진 말이오. 어쩌면 그 맹세가 그분을 아직 거기 묶어 두는 건지도 모르지.';
const tomlin: Dialogue = {
  id: 'tomlin',
  start: 'greet',
  nodes: nodes(
    n('greet', TOMLIN, '어서 오시오, 여행자! 불가에 앉으시오. 이런 밤엔 에일 한 잔이 칼 한 자루보다 낫지. 잠든 수사슴 여관은 공허가 와도 문을 닫지 않소.', [
      { text: '먹을 것 좀 주시오.', effects: [{ openShop: 'inn' }] },
      { text: '요즘 도는 소문은?', next: 'rumors' },
      { text: '말렉 경에 대해 알고 싶소.', cond: [{ hasFlag: 'knows_malrec' }, { notFlag: 'has_letter' }], next: 'malrec' },
      { text: '말렉 경 이야기를 조금 더 들려주시오.', cond: [{ hasFlag: 'has_letter' }, { notFlag: 'tomlin_lore' }], check: { kind: 'persuade', difficulty: 35 }, next: 'lore_end', failNext: 'lore_fail_end', effects: [{ setFlag: 'tomlin_lore' }] },
      { text: '나중에 또 들르겠소.' },
    ]),
    n('rumors', TOMLIN, '소문이라면 넘치지. 술꾼들 입은 밤이 길수록 길어지거든. 어느 쪽 이야기가 듣고 싶소?', [
      { text: '늑대숲', next: 'r_wood' },
      { text: '잿빛 늪', next: 'r_bog' },
      { text: '서리봉', next: 'r_frost' },
      { text: '도적들', next: 'r_bandits' },
      { text: '왕성', next: 'r_castle' },
      { text: '묻힌 것들', next: 'r_buried' },
      { text: '됐소.', next: 'greet' },
    ]),
    n('r_wood', TOMLIN, '늑대숲 어미늑대 말이오? 사냥꾼들 말로는 해가 지면 굴을 나와 숲 가장자리를 돈다더군. 새끼들을 먹이려고. 굴이 비는 그 시간에 숨어 들어가면…… 아니, 미친 짓이지. 잊으시오.', [rumorBack]),
    n('r_bog', TOMLIN, '늪 마녀 모르가는 원래 약을 지어 주던 노파였소. 내 할머니도 그 집에서 해산약을 받았지. 지금은 늪에 들어간 사람이 돌아오지 않소. 그래도 금화 냄새엔 여전히 코를 킁킁댄다던데. 300닢쯤이면 마녀도 웃는다는 농담이 있소.', [rumorBack]),
    n('r_frost', TOMLIN, '서리봉 폐허엔 갑옷 입은 망령이 있다더군. 밤새 같은 자리를 돌며 누군가의 이름을 부른다고. ……에드윈. 그래, 에드윈이라고 했소. (잠시 말이 없다) 우리 할아버지 이름이오.', [rumorBack], [{ setFlag: 'knows_malrec' }]),
    n('r_bandits', TOMLIN, '남쪽 길목, 옛 망루 아래 골짜기에 도적 놈들이 진을 쳤소. 피난민 짐마차를 턴다더군. 하겐 대장이 이를 갈고 있지만 부하들이 반은 누워 있어서 손을 못 쓰고 있다오.', [rumorBack]),
    n('r_buried', TOMLIN, '역병의 해에는 다들 묻었소. 사람도, 살림도. 거울 호수 동쪽 방앗간지기는 평생 번 것을 제 집터 어디에 묻고 죽었다 하고, 늪 북쪽 마른 둔덕엔 세금 궤가 수레째 가라앉았다더군. 파 볼 생각이면 하겐 대장 초소에 가 보시오. 죽은 묘지기의 삽이 거기 있소. 땅은 가만히 서서 살피는 사람한테만 속을 보인다고, 그 노인이 늘 그랬지.', [rumorBack]),
    n('r_castle', TOMLIN, '왕성 이야기는 하지 맙시다. 밤마다 그쪽에서 종이 울리오. 종지기는 열두 해 전에 죽었는데. (잔을 내려놓는다) 한 가지는 확실하오. 그 성문은 조각 셋 없이는 열리지 않는다는 거.', [rumorBack]),
    n('malrec', TOMLIN, '(잔을 닦던 손이 멈춘다) ……말렉. 그 이름을 여기서 들을 줄은 몰랐소. 말렉 경은 내 종조부요. 할아버지 에드윈의 형님이지. 왕의 기사였고, 왕관이 깨지던 밤 왕을 지키다 사라졌소. 서리봉에 있다는 그 망령이…… 정말 그분이라면.', [
      { text: '그분을 되찾을 방법이 있을지도 모르오.', next: 'letter_give' },
      { text: '집안에 전해지는 이야기가 더 있지 않소?', check: { kind: 'persuade', difficulty: 35 }, next: 'malrec_lore', failNext: 'malrec_lore_fail', effects: [{ setFlag: 'tomlin_lore' }] },
    ]),
    n('malrec_lore', TOMLIN, loreText, [{ text: '그분을 되찾을 방법이 있을지도 모르오.', next: 'letter_give' }]),
    n('malrec_lore_fail', TOMLIN, '(고개를 젓는다) 집안일이오. 낯선 이에게 다 털어놓을 이야기는 아니지. ……하지만 당신이 그분을 만나러 간다면, 줄 것이 하나 있소.', [{ text: '무엇이오?', next: 'letter_give' }]),
    n('letter_give', TOMLIN, '(카운터 밑에서 낡은 상자를 꺼낸다) 말렉 경이 마지막 출정 전에 할아버지께 보낸 편지요. 할아버지는 답장을 쓰지 못했다고, 돌아가실 때까지 그걸 후회하셨지. 그분이 아직 그 갑옷 안에 남아 있다면, 이걸 읽어 드리시오. 자기가 무엇을 맹세했는지 기억하시도록.', [
      { text: '꼭 전하겠소.' },
    ], [{ giveItem: 'malrec_letter' }, { setFlag: 'has_letter' }, { startQuest: 'letter' }, { setStage: { quest: 'letter', stage: 'deliver' } }]),
    n('lore_end', TOMLIN, loreText, [{ text: '고맙소, 톰린.' }]),
    n('lore_fail_end', TOMLIN, '(고개를 젓는다) 편지면 충분하오. 나머지는 그분이 직접 기억해 내셔야 할 일이지.', [{ text: '알겠소.' }]),
  ),
};

// ───────────────────────── 경비대장 하겐 ─────────────────────────
const HAGEN = '경비대장 하겐';
// 묘지기의 삽: offered whatever else 하겐 has to say (quest 'gravedigger', item 'shovel')
const hagenSpade: Choice[] = [
  { text: '(초소 벽에 기대 놓은 삽을 본다) 저 삽은 누구 것이오?', cond: [{ questNotStarted: 'gravedigger' }], next: 'spade' },
  { text: '요른의 묫자리가 어디라 했소?', cond: [{ questActive: 'gravedigger' }, { notFlag: 'jorun_buried' }], next: 'spade_where' },
  { text: '요른의 자리를 파 두었소.', cond: [{ questActive: 'gravedigger' }, { hasFlag: 'jorun_buried' }], next: 'spade_done', effects: [{ completeQuest: 'gravedigger' }, { giveGold: 40 }] },
  { text: '삽을 잃어버렸소.', cond: [{ hasFlag: 'got_spade' }, { notItem: 'shovel' }], next: 'spade_again', effects: [{ giveItem: 'shovel' }] },
];
const hagen: Dialogue = {
  id: 'hagen',
  start: [
    { cond: [{ questDone: 'bandits' }], node: 'done' },
    { cond: [{ questActive: 'bandits' }], node: 'check' },
    { cond: [], node: 'greet' },
  ],
  nodes: nodes(
    n('greet', HAGEN, '멈추시오. ……아, 늑대를 막아 준 그 방랑자로군. 고맙소. 내 부하 절반이 공허에 물려 누워 있소. 이 꼴로는 마을 하나 지키기도 벅차오.', [
      { text: '도울 일이 있소?', cond: [{ questNotStarted: 'bandits' }], next: 'offer' },
      ...hagenSpade,
      { text: '수고하시오.' },
    ]),
    n('offer', HAGEN, '옛 망루 아래 골짜기에 도적 떼가 야영지를 차렸소. 피난민 짐마차를 털고, 어제는 우물지기 아들을 끌고 갔지. 놈들을 쓸어 주시오. 마을 금고에서 150금과 경비대 갑옷 한 벌을 내겠소.', [
      { text: '맡겠소.', next: 'accept', effects: [{ startQuest: 'bandits' }] },
      { text: '목숨 값치고는 적군요. 도적이 몇이나 됩니까?', check: { kind: 'persuade', difficulty: 30 }, next: 'more', failNext: 'no_more', effects: [{ setFlag: 'hagen_bonus' }, { startQuest: 'bandits' }] },
      { text: '그 금고, 두 배로 열어야 할 거요. 내가 아니면 아무도 못 하니까.', check: { kind: 'intimidate', difficulty: 40 }, next: 'scared', failNext: 'angry', effects: [{ setFlag: 'hagen_bonus' }, { startQuest: 'bandits' }] },
      { text: '다음에.' },
    ]),
    n('accept', HAGEN, '고맙소. 궁수들을 조심하시오. 망루 위에서 쏘아 대는 놈들이 있소. 낮에 정면으로 가는 건 자살이오. 밤에 가거나, 숨어서 하나씩 줄이시오.', [BYE]),
    n('more', HAGEN, '(한숨을 쉰다) 열 명 남짓, 궁수도 끼어 있소. ……알겠소, 당신 말이 맞소. 250금, 그리고 내가 아끼던 가죽 갑옷을 주겠소. 대신 반드시 끝내 주시오.', [BYE]),
    n('no_more', HAGEN, '흥정할 여유가 없소. 150금이 마을이 낼 수 있는 전부요. 그래도 맡아 주겠소?', [
      { text: '……맡겠소.', next: 'accept', effects: [{ startQuest: 'bandits' }] },
      { text: '다음에.' },
    ]),
    n('scared', HAGEN, '(손이 칼자루로 갔다가 멈춘다) ……당신 눈빛을 보니 허풍은 아니군. 좋소. 250금과 내 가죽 갑옷이오. 대신 우물지기 아들은 살려서 데려와 주시오.', [BYE]),
    n('angry', HAGEN, '경비대장을 협박하는 거요? 여기가 도적 소굴인 줄 아시오! ……하지만 지금은 당신 같은 자라도 필요하오. 150금, 그 이상은 없소.', [
      { text: '……알겠소.', next: 'accept', effects: [{ startQuest: 'bandits' }] },
      { text: '그럼 관두지.' },
    ]),
    n('check', HAGEN, '도적들은 어찌 됐소?', [
      { text: '야영지는 정리했소.', cond: [{ hasFlag: 'bandits_cleared' }, { hasFlag: 'hagen_bonus' }], next: 'reward', effects: [{ completeQuest: 'bandits' }, { giveGold: 250 }, { giveItem: 'leather_armor', rarity: 'rare', level: 5 }] },
      { text: '야영지는 정리했소.', cond: [{ hasFlag: 'bandits_cleared' }, { notFlag: 'hagen_bonus' }], next: 'reward', effects: [{ completeQuest: 'bandits' }, { giveGold: 150 }, { giveItem: 'leather_armor', rarity: 'magic', level: 4 }] },
      ...hagenSpade,
      { text: '아직이오.' },
    ]),
    n('reward', HAGEN, '(굳은 얼굴이 처음으로 풀린다) 정말이오? 우물지기가 아들을 안고 울더군. 약속한 보수요. 경비대는 당신을 잊지 않을 거요.', [BYE]),
    n('done', HAGEN, '마을 길이 다시 안전해졌소. 피난민들이 다시 애쉬포드로 들어오고 있소. 경비대 문은 언제든 당신에게 열려 있소.', [...hagenSpade, BYE]),
    n('spade', HAGEN, '묘지기 요른의 것이오. 역병의 해에 삼백열둘을 혼자 묻은 노인이지. 그제 밤 공허 늑대에 물린 채 여기까지 기어와서 죽었소. 제 누울 자리는 진작에 역병 언덕에 봐 뒀다는데, 파 줄 사람이 없소. 부하 절반은 누워 있고 나는 초소를 비울 수 없으니. ……삼백열둘을 묻은 사람이 제 무덤은 남의 손을 빌려야 하오.', [
      { text: '내가 파겠소.', next: 'spade_accept', effects: [{ giveItem: 'shovel' }, { setFlag: 'got_spade' }, { startQuest: 'gravedigger' }] },
      { text: '다음에.' },
    ]),
    n('spade_accept', HAGEN, '고맙소. 삽은 가지시오. 요른도 그러라 했을 거요. 역병 언덕은 마을 북서쪽, 봉분마다 방울이 꽂힌 데요. 말뚝만 박아 둔 빈자리가 요른의 것이오. ……그 노인 말이, 땅은 묻은 것을 잊지 않는다고 했소. 흙이 봉긋한 데를 보거든 파 보시오. 눈에 안 띄는 것은 가만히 서서 주변을 살피면 드러난다더군.', [BYE]),
    n('spade_where', HAGEN, '마을 북서쪽 역병 언덕이오. 방울 꽂힌 봉분들 사이, 말뚝만 박아 둔 빈자리. 삽을 들고 그 앞에 서시오.', [BYE]),
    n('spade_done', HAGEN, '(투구를 벗는다) 고맙소. 해 지기 전에 옮기겠소. 수고비요, 많지는 않소. ……상자가 나왔다고? 그 노인답군. 제 무덤 파 줄 사람 몫까지 묻어 두다니. 쪽지에 적힌 데도 가 보시오. 요른은 허튼 것을 묻는 사람이 아니었소.', [BYE]),
    n('spade_again', HAGEN, '(창고에서 낡은 삽 한 자루를 꺼내 온다) 요른의 것만은 못하오. 이번엔 잃어버리지 마시오. 죽은 이들이 묻어 둔 것을 맨손으로 꺼낼 수는 없으니.', [BYE]),
  ),
};

// ───────────────────────── 아이 핍 ─────────────────────────
const PIP = '아이 핍';
const pip: Dialogue = {
  id: 'pip',
  start: [
    { cond: [{ hasFlag: 'found_pip_bow' }, { notFlag: 'pip_bow_told' }], node: 'bow' },
    { cond: [{ hasFlag: 'shard1' }], node: 'after' },
    { cond: [], node: 'greet' },
  ],
  nodes: nodes(
    n('bow', PIP, '(당신 등에 멘 것을 보고 말을 멈춘다) ……그거. 손잡이에 뭐라고 새겨져 있어요?', [
      { text: '"핍"이라고 새겨져 있구나. 네 아버지의 야영지에서 찾았다.', next: 'bow_truth' },
      { text: '(말없이 활을 내밀어 보여 준다)', next: 'bow_truth' },
    ]),
    n('bow_truth', PIP, '(한참 손잡이를 쓰다듬는다) 아빠가 내 이름을 새겼어요. 내가 크면 준다고. ……아빠는 안 와요? (대답을 기다리지 않는다) 그럼 방랑자님이 갖고 있어요. 아직 내 팔이 짧아서 시위가 안 당겨져요. 내가 다 크면, 그때 돌려주러 와요. 약속.', [
      { text: '약속하마.' },
    ], [{ setFlag: 'pip_bow_told' }, { skillXp: { id: 'speech', amount: 15 } }]),
    n('greet', PIP, '방랑자님! 늑대 막는 거 다 봤어요! 칼이 휙, 늑대가 깨갱! 진짜 멋있었어요!', [
      { text: '늑대숲에 대해 아는 게 있니?', next: 'hint' },
      { text: '위험하니 집에 들어가렴.', next: 'home' },
    ]),
    n('hint', PIP, '있잖아요, 우리 아빠가 사냥꾼이었거든요. 아빠가 그랬어요. 큰 어미늑대는 밤이 되면 새끼들 먹이를 찾으러 굴에서 나간대요. 그때는 굴이 텅 비어 있대요. 살금살금 웅크리고 가면 아무도 모른대요! ……근데 아빠는 그 얘기 하고 나서 숲에 갔다가 안 돌아왔어요.', [
      { text: '……고맙다, 핍.', next: 'thanks' },
    ], [{ setFlag: 'pip_hint' }]),
    n('thanks', PIP, '꼭 반짝이는 거 찾아요! 그리고…… 혹시 숲에서 활 하나 보이면요, 손잡이에 "핍"이라고 새긴 거요. 그거 우리 아빠 거예요.', [BYE]),
    n('home', PIP, '칫. 엄마랑 똑같은 소리 해. 나도 크면 칼 들 거예요!', [BYE]),
    n('after', PIP, '진짜로 조각 가져왔어요? 우와아! 나도 크면 방랑자 할래요! 이름 없는 방랑자! ……근데 방랑자님은 진짜 이름이 뭐예요?', [{ text: '(웃으며 머리를 쓰다듬는다)' }]),
  ),
};

// ───────────────────────── 늪 마녀 모르가 ─────────────────────────
const MORGA = '늪 마녀 모르가';
const morgaPeace = (how: string): Effect[] => [{ giveShard: 2 }, { setFlag: 'shard2_peace' }, { setFlag: how }];
const morgaFight: Choice = { text: '그렇다면 힘으로 가져가겠다.', effects: [{ startFight: 'morga' }] };
const morgaBribe: Choice = { text: '(금화 주머니를 흔든다) 이 정도 뇌물이면 마음이 바뀌겠지.', check: { kind: 'bribe', difficulty: 0, cost: 300 }, next: 'bribed', failNext: 'bribe_fail', effects: morgaPeace('morga_bribed') };
const morgaThreat: Choice = { text: '조각을 내놓지 않으면 이 오두막째 불태우겠다.', check: { kind: 'intimidate', difficulty: 60 }, next: 'scared', failNext: 'intimidate_fail', effects: morgaPeace('morga_intimidated') };
const morga: Dialogue = {
  id: 'morga',
  start: [{ cond: [{ hasFlag: 'shard2' }], node: 'after' }, { cond: [], node: 'intro' }],
  nodes: nodes(
    n('intro', MORGA, '흐흐…… 발소리가 무겁구나. 칼 든 손이냐, 금화 든 손이냐? 아니면 둘 다? 이 조각을 가지러 왔겠지. 다들 그래. 그리고 다들 늪 밑에 눕지.', [
      { text: '그 조각이 당신의 늪을 죽이고 있소. 푸른 늪을 기억하시오? 반딧불이는 다 어디 갔소?', cond: [{ hasFlag: 'bog_lore' }], check: { kind: 'persuade', difficulty: 45 }, next: 'persuaded', failNext: 'persuade_fail', effects: morgaPeace('morga_persuaded') },
      { text: '그 조각은 당신에게 독이오. 내려놓으시오.', cond: [{ notFlag: 'bog_lore' }], check: { kind: 'persuade', difficulty: 60 }, next: 'persuaded', failNext: 'persuade_fail', effects: morgaPeace('morga_persuaded') },
      morgaBribe, morgaThreat, morgaFight,
    ]),
    n('persuaded', MORGA, '……푸른 늪. 반딧불이. (마녀의 목소리가 떨린다) 언제부터였지, 물에서 썩은 냄새가 난 게. 나는 이 돌멩이가 늪을 지켜 준다고 믿었어. 밤이 와도 늪만은…… (조각을 내민다) 가져가라. 그리고 그 미친 왕에게 전해라. 늪의 마녀가 저주한다고.', [
      { text: '늪이 다시 푸르러지길 바라오.' },
    ]),
    n('persuade_fail', MORGA, '말은 번지르르하구나, 애송이. 늪은 내 거다. 조각도 내 거고. 다른 할 말이 있느냐, 아니면 늪 밑으로 가겠느냐?', [morgaBribe, morgaThreat, morgaFight]),
    n('bribed', MORGA, '(금화를 한 닢 깨물어 본다) 흐흐흐, 진짜 금이구나. 요즘 늪엔 금이 귀해. 좋다, 이 차가운 돌멩이보다 따뜻한 금이 낫지. 가져가라. 아, 거스름돈은 없다.', [
      { text: '좋은 거래였소.' },
    ]),
    n('bribe_fail', MORGA, '흐흐, 주머니가 가볍구나. 금화 300닢이다, 한 닢도 덜은 안 돼. 세는 법은 알지?', [morgaThreat, morgaFight, { text: '다시 오겠소.' }]),
    n('scared', MORGA, '(마녀가 움찔 물러선다) 불…… 불은 안 돼! 내 약초, 내 단지들! 알았다, 알았어! 가져가, 이 짐승 같은 것! 늪이 네 이름을 기억할 거다!', [
      { text: '현명한 선택이오.' },
    ]),
    n('intimidate_fail', MORGA, '흐하하하! 불? 늪은 젖어 있단다, 애송이. 네 불씨 따윈 꺼져 버려. 이제 내 차례다!', [], [{ startFight: 'morga' }]),
    n('after', MORGA, '아직도 볼일이 남았느냐? ……늪이 조금 맑아졌다. 어젯밤엔 반딧불이 하나가 창가에 앉더구나. 고맙단 말은 안 한다. 가라.', [BYE]),
  ),
};

// ───────────────────────── 공허 기사 말렉 경 ─────────────────────────
const MALREC = '공허 기사 말렉 경';
const malrecFight: Choice = { text: '길을 비켜라, 망령.', effects: [{ startFight: 'malrec' }] };
const malrec: Dialogue = {
  id: 'malrec',
  start: [{ cond: [{ hasFlag: 'shard3' }], node: 'after' }, { cond: [], node: 'intro' }],
  nodes: nodes(
    n('intro', MALREC, '(얼어붙은 갑옷 안에서 쇳소리 섞인 목소리가 울린다) ……멈춰라. 이 너머는…… 폐하의…… 땅이다. 나는…… 맹세했다…… 끝까지…… 곁에…… 에드윈…… 에드윈은 어디 있지……?', [
      { text: '(편지를 꺼낸다) 당신이 에드윈에게 쓴 편지를 가져왔습니다. 들어 보십시오.', cond: [{ hasItem: 'malrec_letter' }], next: 'letter', effects: [{ takeItem: 'malrec_letter' }] },
      { text: '"끝까지 곁에." 당신의 왕은 이미 떠났습니다. 빈 왕좌를 지키실 겁니까?', cond: [{ hasFlag: 'tomlin_lore' }], check: { kind: 'persuade', difficulty: 50 }, next: 'persuaded', failNext: 'fail', effects: [{ giveShard: 3 }, { setFlag: 'shard3_peace' }] },
      { text: '당신은 기사였습니다. 무엇을 지키려 했는지 기억하십시오.', check: { kind: 'persuade', difficulty: 70 }, next: 'persuaded', failNext: 'fail', effects: [{ giveShard: 3 }, { setFlag: 'shard3_peace' }] },
      malrecFight,
    ]),
    n('letter', MALREC, '(편지를 받아 든 손가락이 떨린다) ……이건 내 글씨다. "사랑하는 동생 에드윈. 나는 끝까지 폐하 곁에 남겠다. 허나 폐하가 더는 폐하가 아니게 되는 날이 오면, 그날 나는 이 맹세를 내려놓으리라. 왕이 아니라 사람을 지키는 것, 그것이 기사이니." (투구 틈의 보랏빛이 흔들리다 꺼진다) ……나는 무엇을 지키고 있었던 거지. 얼음과, 망령과, 미친 왕의 꿈을.', [
      { text: '이제 맹세를 내려놓으셔도 됩니다, 말렉 경.', next: 'restored' },
    ]),
    n('restored', '말렉 경', '(무릎을 꿇고 얼음 속에서 조각을 꺼낸다) 가져가라, 방랑자. 이 조각이 나를 붙들고 있었다. ……아니, 내가 붙들고 있었던 것이지. 이 방패도 가져가라. 에드윈에게 물려주려던 것이다. 왕성으로 가거든 나를 불러라. 오스릭을 끝내는 자리에, 그의 마지막 기사가 없어서야 되겠는가.', [
      { text: '왕성에서 뵙겠습니다.' },
    ], [{ giveShard: 3 }, { setFlag: 'shard3_peace' }, { setFlag: 'malrec_ally' }, { ally: 'malrec' }, { giveItem: 'u_malrec_shield', level: 6 }, { completeQuest: 'letter' }]),
    n('persuaded', MALREC, '(긴 침묵) ……폐하는…… 떠나셨다. 그래. 나는 빈 왕좌를 지키고 있었군. (조각을 내민다) 가져가라. 그리고 나를 내버려 둬라. 나는 너무 오래 얼어 있었다. 이제는…… 잠들고 싶다.', [
      { text: '편히 쉬십시오.' },
    ]),
    n('fail', MALREC, '(검이 뽑힌다) 거짓말…… 거짓말이다! 폐하를 모욕하는 자는…… 베어야 한다!', [], [{ startFight: 'malrec' }]),
    n('after', '말렉 경', '왕성에서 보자, 방랑자. 이번에는…… 끝까지 곁에.', [BYE]),
  ),
};

// ───────────────────────── 공허왕 ─────────────────────────
const KING = '공허왕';
const kingFight: Choice = { text: '당신이 낫게 한 건 아무것도 없소. 끝내러 왔소.', effects: [{ startFight: 'hollowKing' }] };
const kingPlead: Choice = { text: '오스릭. 아들은 이미 떠났소. 왕관을 내려놓으시오.', check: { kind: 'persuade', difficulty: 80 }, next: 'falter', failNext: 'rage', effects: [{ setFlag: 'king_weakened' }] };
const king: Dialogue = {
  id: 'king',
  start: [{ cond: [{ hasFlag: 'malrec_ally' }], node: 'intro_ally' }, { cond: [], node: 'intro' }],
  nodes: nodes(
    n('intro', KING, '(부서진 옥좌 위, 왕관 없는 머리에서 검은 빛이 흘러내린다) ……왔구나. 조각을 가져왔구나. 착하지. 그것을 이리 다오. 다시 쓰면…… 이번에는…… 모두 낫게 할 수 있다. 내 아들도. 내 왕국도.', [kingFight, kingPlead]),
    n('intro_ally', KING, '(부서진 옥좌 위, 왕관 없는 머리에서 검은 빛이 흘러내린다) ……왔구나. 조각을 가져왔구나. 그것을 이리 다오. 다시 쓰면 모두 낫게 할 수 있다. ……그 뒤의 그림자는 누구냐?', [
      { text: '(말렉 경이 앞으로 나선다)', next: 'malrec_speaks' },
    ]),
    n('malrec_speaks', '말렉 경', '폐하. 말렉입니다. 끝까지 곁에 있겠다던 그 기사입니다. ……그러니 끝도 제 손으로 지켜 드리겠습니다.', [
      { text: '(공허왕을 바라본다)', next: 'king_betrayed' },
    ]),
    n('king_betrayed', KING, '말렉…… 너마저…… 너마저 나를 버리느냐! 좋다. 둘 다 밤 속에 묻어 주마!', [
      { text: '함께 갑시다, 말렉 경.', effects: [{ startFight: 'hollowKing' }] },
      kingPlead,
    ]),
    n('falter', KING, '(검은 빛이 잠시 걷히고, 지친 노인의 얼굴이 드러난다) ……아들아. 나는…… 나는 그저…… (빛이 다시 솟구친다) 아니다! 왕관은 내 것이다! 밤은 내 것이다!', [], [{ startFight: 'hollowKing' }]),
    n('rage', KING, '왕에게 명령하느냐! 무릎 꿇어라, 벌레야. 네 조각과 함께 영원한 밤이 되어라!', [], [{ startFight: 'hollowKing' }]),
  ),
};

export const DIALOGUES: Record<string, Dialogue> = { elda, bron, mira, tomlin, hagen, pip, morga, malrec, king };

/** NPC id → display name, for name plates. */
export const NPC_NAMES: Record<string, string> = {
  elda: '촌장 엘다', bron: '대장장이 브론', mira: '약초상 미라', tomlin: '여관주인 톰린', hagen: '경비대장 하겐', pip: '아이 핍',
  morga: '늪 마녀 모르가', malrec: '말렉 경', king: '공허왕',
};
