/** Spell content (Korean). */
import type { SpellDef } from '../logic/spells';

export const SPELLS: Record<string, SpellDef> = {
  firebolt: {
    id: 'firebolt', name: '화염구', skill: 'destruction', kind: 'projectile', manaCost: 14, cooldown: 0.6,
    baseDamage: 16, speed: 28, range: 40, radius: 3.5, element: 'fire', ignites: true, icon: 'fire',
    desc: '손끝에서 불덩이를 쏘아 보낸다. 맞은 적은 불이 붙고, 마른 풀에 떨어지면 들불이 번진다. 비가 오면 불길은 금세 잦아든다.',
  },
  frostNova: {
    id: 'frostNova', name: '서리 폭발', skill: 'destruction', kind: 'nova', manaCost: 28, cooldown: 5,
    baseDamage: 12, radius: 6, duration: 3, element: 'frost', icon: 'nova',
    desc: '발밑에서 냉기를 터뜨려 주위의 적을 느리게 만든다. 「서리 감옥」 특성이 있으면 얼려서 묶는다. 불붙은 땅도 꺼뜨린다.',
  },
  chainLightning: {
    id: 'chainLightning', name: '연쇄 번개', skill: 'destruction', kind: 'chain', manaCost: 24, cooldown: 1.5,
    baseDamage: 20, range: 18, radius: 7, element: 'shock', icon: 'chain',
    desc: '가장 가까운 적에게 번개를 내리꽂는다. 「연쇄 번개」 특성이 있으면 근처의 적 셋에게 옮겨붙는다.',
  },
  heal: {
    id: 'heal', name: '치유', skill: 'restoration', kind: 'heal', manaCost: 20, cooldown: 1,
    heal: 35, radius: 6, element: 'holy', icon: 'heal',
    desc: '따스한 빛으로 상처를 아물게 한다. 「치유의 빛」 특성이 있으면 빛이 퍼져 아군을 함께 치유하고 언데드를 태운다.',
  },
  ward: {
    id: 'ward', name: '수호 결계', skill: 'restoration', kind: 'ward', manaCost: 10, cooldown: 2,
    duration: 6, absorbPerMana: 2, element: 'holy', requiresPerk: 'rest_ward', icon: 'ward',
    desc: '정면에 빛의 벽을 세워 근접 공격과 화살을 막는다. 막을 때마다 마나가 깎인다. 특성이나 주문서로 배울 수 있다.',
  },
};

export const startingSpells: string[] = ['firebolt', 'heal'];
