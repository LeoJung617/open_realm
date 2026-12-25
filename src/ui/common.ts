/** Small shared pieces of the interface: element helpers, which glyph an item/spell/perk gets, item cards, the tooltip. */
import { glyph, hasGlyph } from './icons';
import { uiUnit, uiSize } from './scale';
import { RARITY_NAMES, type Item } from '../logic/items';
import { UIS } from '../data/strings';

export const h = (tag: string, cls = '', html = ''): HTMLElement => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
export const esc = (s: string): string => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

const BASE_GLYPH: Record<string, string> = {
  padded_armor: 'armor_cloth', leather_armor: 'armor_leather', plate_armor: 'armor_plate',
  leather_hood: 'hood', iron_helm: 'helm', silver_ring: 'ring', amber_amulet: 'amulet',
  potion_hp: 'potion_hp', potion_hp_big: 'potion_hp', potion_mp: 'potion_mp', potion_sp: 'potion_sp',
  bread: 'food', stew: 'food', raw_meat: 'food', ale: 'chalice',
  gold: 'coin', wolf_pelt: 'pelt', troll_hide: 'pelt', glowcap: 'herb', boar_tusk: 'tooth', bone_dust: 'bone',
  hollow_ember: 'void', malrec_letter: 'letter',
};
const WORD_GLYPH: [string, string][] = [
  ['shard', 'shard'], ['letter', 'letter'], ['shovel', 'shovel'], ['spade', 'shovel'], ['map', 'map'], ['key', 'key'], ['torch', 'torch'],
  ['lantern', 'lantern'], ['scroll', 'scroll'], ['gem', 'gem'], ['ring', 'ring'], ['amulet', 'amulet'], ['pelt', 'pelt'], ['hide', 'pelt'],
  ['bone', 'bone'], ['herb', 'herb'], ['tome', 'tome'], ['book', 'book'], ['relic', 'relic'], ['chain', 'armor_chain'], ['mail', 'armor_chain'],
  ['plate', 'armor_plate'], ['leather', 'armor_leather'], ['robe', 'armor_cloth'], ['hood', 'hood'], ['helm', 'helm'], ['mask', 'mask'],
  ['horn', 'horn'], ['feather', 'feather'], ['tooth', 'tooth'], ['fang', 'tooth'], ['candle', 'candle'], ['bell', 'bell'], ['coin', 'coin'],
];

/** Which glyph an item shows: by its base id first, then by what kind of thing it is. */
export function itemGlyphId(it: Item): string {
  const byBase = BASE_GLYPH[it.baseId];
  if (byBase) return byBase;
  if (it.weapon) return it.weapon;
  if (it.slot === 'offhand') return 'shield';
  for (const [w, g] of WORD_GLYPH) if (it.baseId.includes(w)) return g;
  if (it.slot === 'head') return 'helm';
  if (it.slot === 'body') return 'armor_leather';
  if (it.slot === 'trinket') return 'amulet';
  if (it.kind === 'consumable') return it.potency?.mp ? 'potion_mp' : it.potency?.sp && !it.potency?.hp ? 'potion_sp' : 'potion_hp';
  if (it.kind === 'tome') return 'tome';
  if (it.kind === 'quest') return 'scroll';
  if (it.kind === 'material') return 'gem';
  return 'fallback';
}
/** HTML of an item's pixel glyph. */
export function itemIcon(it: Item, scale = 1): string { return glyph(itemGlyphId(it), { scale }); }

const ID_GLYPH: Record<string, string> = {
  firebolt: 'fire', frostNova: 'nova', chainLightning: 'chain', heal: 'heal', ward: 'ward',
  blade_riposte: 'riposte', blade_bleed: 'bleed', blade_whirlwind: 'whirlwind',
  arch_slowaim: 'slowaim', arch_pierce: 'pierce', arch_multishot: 'multishot',
  dest_fireExplode: 'explode', dest_frostFreeze: 'freeze', dest_chain: 'chain',
  rest_manaFlow: 'manaflow', rest_healAura: 'aura', rest_ward: 'ward',
  st_shadowstep: 'shadowstep', st_silent: 'pickpocket', st_assassin: 'assassin',
  sp_haggle: 'haggle', sp_beast: 'beast', sp_intimidate: 'intimidate',
  ath_gale: 'gale', ath_roll: 'roll', ath_iron: 'iron',
};
/** Glyph id for a spell or perk: its `icon` field when that names a glyph, else a guess from its id. */
export function iconId(icon: string | undefined, id?: string): string {
  if (icon && hasGlyph(icon)) return icon;
  if (id && ID_GLYPH[id]) return ID_GLYPH[id];
  return 'fallback';
}

export interface ItemCardOpts { stats: { lines: string[]; compare: string[] }; equipped?: boolean; price?: { label: string; amount: number; ok: boolean }; hint?: string }
/** The card that describes an item: used by the hover tooltip and by the detail pane. */
export function itemCard(it: Item, o: ItemCardOpts): string {
  const sub = [RARITY_NAMES[it.rarity], it.slot ? UIS.slot[it.slot] : UIS.kind[it.kind] ?? '', it.kind === 'equip' && it.level ? `Lv ${it.level}` : ''].filter(Boolean).join(' · ');
  const n = (it.stack ?? 1) > 1 ? ` <span class="dim">×${it.stack}</span>` : '';
  return `<div class="icard r-${it.rarity}">
    <div class="ic-head"><span class="slot big r-${it.rarity}">${itemIcon(it, 2)}</span><div><div class="ic-name r-${it.rarity}">${esc(it.name)}${n}</div><div class="ic-sub">${sub}${o.equipped ? ` · <span class="up">${UIS.equipped}</span>` : ''}</div></div></div>
    <div class="ic-lines">${o.stats.lines.map((l) => `<div>${l}</div>`).join('')}</div>
    ${o.stats.compare.length ? `<div class="ic-cmp">${o.stats.compare.map((l) => `<div>${l}</div>`).join('')}</div>` : ''}
    ${it.desc ? `<div class="ic-desc">${esc(it.desc)}</div>` : ''}
    ${o.price ? `<div class="ic-price ${o.price.ok ? '' : 'no'}">${o.price.label} ${glyph('coin')}<b>${o.price.amount}</b></div>` : ''}
    ${o.hint ? `<div class="ic-hint">${o.hint}</div>` : ''}
  </div>`;
}

/** One floating card that follows the pointer. */
export class Tooltip {
  el: HTMLElement;
  private owner: HTMLElement | null = null;
  constructor(root: HTMLElement) {
    this.el = h('div', 'tip hidden');
    root.appendChild(this.el);
  }
  /** Shows html() while the pointer is over el. */
  attach(el: HTMLElement, html: () => string): void {
    el.addEventListener('pointerenter', (e) => { if (e.pointerType === 'touch') return; this.owner = el; this.el.innerHTML = html(); this.el.classList.remove('hidden'); this.place(e); });
    el.addEventListener('pointermove', (e) => { if (this.owner === el) this.place(e); });
    el.addEventListener('pointerleave', () => { if (this.owner === el) this.hide(); });
  }
  private place(e: PointerEvent) {
    const u = uiUnit(), { w, h: hh } = uiSize();
    const tw = this.el.offsetWidth, th = this.el.offsetHeight;
    let x = Math.round(e.clientX / u) + 12, y = Math.round(e.clientY / u) + 14;
    if (x + tw > w - 4) x = Math.round(e.clientX / u) - tw - 10;
    if (y + th > hh - 4) y = Math.max(4, hh - 4 - th);
    this.el.style.left = Math.max(4, x) + 'px';
    this.el.style.top = y + 'px';
  }
  hide(): void { this.owner = null; this.el.classList.add('hidden'); }
  /** Call after a redraw: the element under the pointer may be gone. */
  sweep(): void { if (this.owner && !this.owner.isConnected) this.hide(); }
}

const LOC_GLYPH: Record<string, string> = {
  ashford: 'loc_village', wolf_den: 'loc_den', witch_hut: 'loc_hut', frost_ruins: 'loc_ruins', bandit_camp: 'loc_camp',
  old_watchtower: 'loc_tower', castle_gate: 'loc_castle', lake: 'loc_lake',
};
/** Glyph of a named place; null for wide regions that are a name on the map, not a spot. */
export function placeGlyph(id: string): string | null {
  if (LOC_GLYPH[id]) return LOC_GLYPH[id];
  if (id.startsWith('camp_')) return 'campfire';
  return null;
}
/** Sets text only when it changed (the HUD runs every frame). */
export function setText(el: HTMLElement, s: string): void { const a = el as HTMLElement & { _t?: string }; if (a._t !== s) { a._t = s; el.textContent = s; } }
export function setHtml(el: HTMLElement, s: string): void { const a = el as HTMLElement & { _h?: string }; if (a._h !== s) { a._h = s; el.innerHTML = s; } }
export function setCss(el: HTMLElement, prop: string, v: string): void { const a = el as HTMLElement & { _s?: Record<string, string> }; const m = a._s ?? (a._s = {}); if (m[prop] !== v) { m[prop] = v; el.style.setProperty(prop, v); } }
export function setOn(el: HTMLElement, cls: string, on: boolean): void { const a = el as HTMLElement & { _c?: Record<string, boolean> }; const m = a._c ?? (a._c = {}); if (m[cls] !== on) { m[cls] = on; el.classList.toggle(cls, on); } }
