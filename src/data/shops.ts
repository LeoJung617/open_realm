/** Shop content. 'generated' entries are rolled by buildShopStock(def, seed). */
import type { ShopDef } from '../logic/shop';

export const SHOPS: Record<string, ShopDef> = {
  smith: {
    id: 'smith', name: '브론의 대장간', keeper: '대장장이 브론',
    greeting: '쇠는 거짓말을 안 하지. 골라 보게.',
    buysKinds: ['equip', 'material'],
    stock: [
      { baseId: 'steel_sword' },
      { baseId: 'dagger' },
      { baseId: 'hunting_bow' },
      { baseId: 'wooden_shield' },
      { baseId: 'leather_hood' },
      { baseId: 'padded_armor' },
      { baseId: 'leather_armor' },
      { baseId: 'gen_weapon', generated: { slot: 'weapon', level: 3, rarityBoost: 0.3 } },
      { baseId: 'gen_weapon', generated: { slot: 'weapon', level: 4, rarityBoost: 0.4 } },
      { baseId: 'gen_weapon', generated: { kind: 'greatsword', level: 4, rarityBoost: 0.2 } },
      { baseId: 'gen_armor', generated: { slot: 'body', level: 4, rarityBoost: 0.3 } },
      { baseId: 'gen_armor', generated: { slot: 'head', level: 3, rarityBoost: 0.3 } },
      { baseId: 'gen_armor', generated: { slot: 'offhand', level: 4, rarityBoost: 0.3 } },
      { baseId: 'gen_rare', generated: { level: 6, rarityBoost: 0.6, minRarity: 'rare' } },
    ],
  },
  herbs: {
    id: 'herbs', name: '미라의 약초방', keeper: '약초상 미라',
    greeting: '쓴 게 몸에 좋대요. 제 물약은 아주 쓰죠.',
    buysKinds: ['consumable', 'material', 'tome'],
    stock: [
      { baseId: 'potion_hp', count: 8 },
      { baseId: 'potion_hp_big', count: 3 },
      { baseId: 'potion_mp', count: 6 },
      { baseId: 'potion_sp', count: 5 },
      { baseId: 'tome_frostNova' },
      { baseId: 'tome_chainLightning' },
      { baseId: 'oak_staff' },
      { baseId: 'gen_trinket', generated: { slot: 'trinket', level: 3, rarityBoost: 0.4, minRarity: 'magic' } },
    ],
  },
  inn: {
    id: 'inn', name: '잠든 수사슴 여관', keeper: '여관주인 톰린',
    greeting: '배부터 채우시오. 공허도 빈속은 더 잘 파고드는 법이오.',
    buysKinds: ['consumable', 'material'],
    stock: [
      { baseId: 'bread', count: 10 },
      { baseId: 'stew', count: 6 },
      { baseId: 'ale', count: 8 },
      { baseId: 'potion_hp', count: 2 },
    ],
  },
};
