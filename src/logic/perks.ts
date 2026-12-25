/** Perks change HOW you play (1-3-9 W2.2), gated by use-based skill levels. */
import type { ProgressState, SkillId } from './progression';

export interface PerkDef {
  id: string;
  name: string;
  desc: string;
  skill: SkillId;
  reqSkill: number;
  reqPerk?: string;
  icon: string;
}

export const PERKS: PerkDef[] = [
  // 검술
  { id: 'blade_riposte', skill: 'blade', reqSkill: 8, icon: 'riposte', name: '반격', desc: '공격이 닿기 직전에 막으면(완벽한 막기) 적이 비틀거리고, 다음 일격이 두 배 피해를 준다.' },
  { id: 'blade_bleed', skill: 'blade', reqSkill: 15, reqPerk: 'blade_riposte', icon: 'bleed', name: '출혈', desc: '칼날 공격이 상처를 남긴다. 적은 4초 동안 피를 흘리며 매초 피해를 입고, 도망치는 짐승도 멀리 가지 못한다.' },
  { id: 'blade_whirlwind', skill: 'blade', reqSkill: 25, reqPerk: 'blade_bleed', icon: 'whirlwind', name: '회전베기', desc: '강공격이 몸을 휘돌리는 베기로 바뀌어 주위의 모든 적을 한꺼번에 벤다. 포위당했을 때 진가를 발휘한다.' },
  // 궁술
  { id: 'arch_slowaim', skill: 'archery', reqSkill: 8, icon: 'slowaim', name: '시간 감속 조준', desc: '활시위를 끝까지 당기면 세상이 느려진다. 조준하는 동안 시간이 절반 속도로 흐른다.' },
  { id: 'arch_pierce', skill: 'archery', reqSkill: 15, reqPerk: 'arch_slowaim', icon: 'pierce', name: '관통 화살', desc: '화살이 첫 번째 적을 꿰뚫고 뒤의 적까지 맞힌다. 일렬로 달려오는 늑대 무리를 노려라.' },
  { id: 'arch_multishot', skill: 'archery', reqSkill: 25, reqPerk: 'arch_pierce', icon: 'multishot', name: '삼연사', desc: '한 번에 화살 세 발을 부채꼴로 쏜다. 기력은 한 발 분량만 든다.' },
  // 파괴 마법
  { id: 'dest_fireExplode', skill: 'destruction', reqSkill: 8, icon: 'explode', name: '폭발 화염구', desc: '화염구가 부딪힌 자리에서 터져 주위를 휩쓸고, 땅의 풀과 덤불에 불을 붙인다. 바람을 등지고 쏘아라.' },
  { id: 'dest_frostFreeze', skill: 'destruction', reqSkill: 15, reqPerk: 'dest_fireExplode', icon: 'freeze', name: '서리 감옥', desc: '서리 폭발이 적을 느리게 하는 데 그치지 않고 2초 동안 얼려 묶는다. 얼어붙은 적은 받는 피해가 50% 늘어난다.' },
  { id: 'dest_chain', skill: 'destruction', reqSkill: 25, reqPerk: 'dest_frostFreeze', icon: 'chain', name: '연쇄 번개', desc: '번개가 첫 대상에서 튀어 가까운 적 셋에게 차례로 옮겨붙는다. 비가 오면 더 멀리 튄다.' },
  // 회복 마법
  { id: 'rest_manaFlow', skill: 'restoration', reqSkill: 8, icon: 'manaflow', name: '마나 순환', desc: '마나가 1.5배 빠르게 차오르고, 회복 마법의 마나 비용이 25% 줄어든다.' },
  { id: 'rest_healAura', skill: 'restoration', reqSkill: 15, reqPerk: 'rest_manaFlow', icon: 'aura', name: '치유의 빛', desc: '치유가 빛의 고리로 퍼져 주위 아군도 회복시키고, 닿은 언데드와 공허의 존재를 태운다.' },
  { id: 'rest_ward', skill: 'restoration', reqSkill: 25, reqPerk: 'rest_healAura', icon: 'ward', name: '수호의 결계', desc: '수호 결계 주문을 배운다. 결계는 정면의 공격과 화살을 막아내며, 막을 때마다 마나를 소모한다.' },
  // 은신
  { id: 'st_shadowstep', skill: 'stealth', reqSkill: 8, icon: 'shadowstep', name: '그림자 걸음', desc: '웅크리고 있을 때 적에게 감지되는 거리가 절반으로 줄어든다.' },
  { id: 'st_silent', skill: 'stealth', reqSkill: 15, reqPerk: 'st_shadowstep', icon: 'pickpocket', name: '소매치기', desc: '물건을 소리 없이 줍는다. 적이 곁에 있어도 감지되지 않았다면 소굴의 보물이나 조각을 들키지 않고 훔칠 수 있다.' },
  { id: 'st_assassin', skill: 'stealth', reqSkill: 25, reqPerk: 'st_silent', icon: 'assassin', name: '암살자', desc: '들키지 않은 상태의 은신 공격 배수가 ×3에서 ×5로 오른다.' },
  // 말솜씨
  { id: 'sp_haggle', skill: 'speech', reqSkill: 8, icon: 'haggle', name: '달변가', desc: '모든 거래 가격이 20% 유리해지고, 설득 판정이 한결 쉬워진다.' },
  { id: 'sp_beast', skill: 'speech', reqSkill: 15, reqPerk: 'sp_haggle', icon: 'beast', name: '동물과의 대화', desc: '평범한 늑대와 들짐승이 당신을 적으로 여기지 않는다. 공허에 물든 짐승에게는 통하지 않는다.' },
  { id: 'sp_intimidate', skill: 'speech', reqSkill: 25, reqPerk: 'sp_beast', icon: 'intimidate', name: '위압', desc: '위협 판정이 쉬워지고, 당신보다 약한 도적과 짐승은 당신을 보면 겁에 질려 달아난다.' },
  // 체력 단련
  { id: 'ath_gale', skill: 'athletics', reqSkill: 8, icon: 'gale', name: '질풍', desc: '질주에 드는 기력이 절반으로 줄어든다.' },
  { id: 'ath_roll', skill: 'athletics', reqSkill: 15, reqPerk: 'ath_gale', icon: 'roll', name: '구르기 달인', desc: '구르기의 무적 시간이 60% 길어진다. 보스의 큰 공격을 정면으로 뚫고 지나갈 수 있다.' },
  { id: 'ath_iron', skill: 'athletics', reqSkill: 25, reqPerk: 'ath_roll', icon: 'iron', name: '강철 체력', desc: '최대 체력이 40 오르고, 막기와 피격으로 비틀거리지 않는다.' },
];

const PERK_MAP = new Map(PERKS.map(p => [p.id, p]));

export function getPerk(id: string): PerkDef | undefined {
  return PERK_MAP.get(id);
}

export function canTakePerk(progress: ProgressState, id: string): boolean {
  const p = PERK_MAP.get(id);
  if (!p || progress.perkPoints <= 0 || progress.perks.includes(id)) return false;
  if (progress.skills[p.skill].level < p.reqSkill) return false;
  if (p.reqPerk && !progress.perks.includes(p.reqPerk)) return false;
  return true;
}

/** Takes a perk. Permanent stat perks (강철 체력) are applied to progress here. */
export function takePerk(progress: ProgressState, id: string): boolean {
  if (!canTakePerk(progress, id)) return false;
  progress.perkPoints -= 1;
  progress.perks.push(id);
  if (id === 'ath_iron') progress.maxHp += IRON_HP;
  return true;
}

const IRON_HP = 40;

export interface PerkMods {
  whirlwind: boolean;
  bleed: boolean;
  riposte: boolean;
  pierce: boolean;
  slowAim: boolean;
  multishot: boolean;
  fireExplode: boolean;
  chainLightning: boolean;
  /** number of targets a lightning bolt hits */
  chainCount: number;
  frostFreeze: boolean;
  healAura: boolean;
  manaFlow: boolean;
  manaRegenMult: number;
  /** multiplier on restoration spell cost */
  restorationCostMult: number;
  ward: boolean;
  sneakMult: number;
  crouchDetectMult: number;
  silentLoot: boolean;
  /** buy prices ×priceMult, sell prices ÷priceMult */
  priceMult: number;
  persuadeBonus: number;
  intimidate: boolean;
  intimidateBonus: number;
  beastSpeech: boolean;
  sprintCostMult: number;
  rollIFrameMult: number;
  /** informational: already added to progress.maxHp by takePerk — do NOT add again */
  hpBonus: number;
  noStagger: boolean;
}

export function perkMods(perks: readonly string[]): PerkMods {
  const has = (id: string) => perks.includes(id);
  return {
    whirlwind: has('blade_whirlwind'),
    bleed: has('blade_bleed'),
    riposte: has('blade_riposte'),
    pierce: has('arch_pierce'),
    slowAim: has('arch_slowaim'),
    multishot: has('arch_multishot'),
    fireExplode: has('dest_fireExplode'),
    chainLightning: has('dest_chain'),
    chainCount: has('dest_chain') ? 3 : 1,
    frostFreeze: has('dest_frostFreeze'),
    healAura: has('rest_healAura'),
    manaFlow: has('rest_manaFlow'),
    manaRegenMult: has('rest_manaFlow') ? 1.5 : 1,
    restorationCostMult: has('rest_manaFlow') ? 0.75 : 1,
    ward: has('rest_ward'),
    sneakMult: has('st_assassin') ? 5 : 3,
    crouchDetectMult: has('st_shadowstep') ? 0.5 : 1,
    silentLoot: has('st_silent'),
    priceMult: has('sp_haggle') ? 0.8 : 1,
    persuadeBonus: has('sp_haggle') ? 10 : 0,
    intimidate: has('sp_intimidate'),
    intimidateBonus: has('sp_intimidate') ? 15 : 0,
    beastSpeech: has('sp_beast'),
    sprintCostMult: has('ath_gale') ? 0.5 : 1,
    rollIFrameMult: has('ath_roll') ? 1.6 : 1,
    hpBonus: has('ath_iron') ? IRON_HP : 0,
    noStagger: has('ath_iron'),
  };
}
