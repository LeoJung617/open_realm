/**
 * The interface of the game: one root laid out on the pixel grid (scale.ts) holding the HUD, the things pinned
 * to the world, toasts, the menu, dialogue, shop, reader and the full screens. Game code talks only to this class.
 */
import 'galmuri/dist/galmuri.css';
import './style.css';
import { initGlyphs, glyph, glyphCanvas } from './icons';
import { initArt, initEdgeArt } from './art';
import { fitRoot, onScale, uiUnit } from './scale';
import { h, esc, itemIcon, itemCard, iconId, placeGlyph, setCss, setHtml, setOn, setText, Tooltip } from './common';
import { Hud, type HudData } from './hud';
import { MenuView, mapSize, MAP_SPAN } from './menu';
import { drawSketch, inkCross, stamp, warmWorldMap } from './mapdraw';
import { LOCATIONS, WORLD_HALF } from '../logic/world';
import { RARITY_COLORS, type Item, type Slot, type Rarity } from '../logic/items';
import { POIS } from '../data/pois';
import { UIS } from '../data/strings';
import type { GameState, Settings } from '../game/state';

export type Tab = 'inventory' | 'skills' | 'map' | 'journal' | 'settings';

export interface UIActions {
  equip(uid: string): void;
  unequip(slot: Slot): void;
  useItem(uid: string): void;
  dropItem(uid: string): void;
  takePerk(id: string): void;
  spendAttr(k: 'hp' | 'mp' | 'sp'): void;
  setHotbar(slot: number, spell: string | null): void;
  track(questId: string): void;
  setSetting<K extends keyof Settings>(k: K, v: Settings[K]): void;
  closeMenu(): void;
  saveGame(): void;
  quitToTitle(): void;
  itemStatsLines(item: Item): { lines: string[]; compare: string[] };
  questView(): { id: string; title: string; main: boolean; status: string; objectives: { text: string; done: boolean }[]; desc?: string }[];
  playerMapPos(): { x: number; z: number; facing: number };
  questTarget(): { x: number; z: number } | null;
}

export { itemIcon };
export type { HudData };

const TAB_GLYPH: Record<Tab, string> = { inventory: 'bag', skills: 'skill_blade', map: 'map', journal: 'book', settings: 'gear' };
const NOTE_GLYPH: Record<string, string> = { quest: 'quest', warn: 'exclaim', skill: 'star', level: 'crown', loot: 'bag', speech: 'skill_speech' };
const SENSE_GLYPH: Record<string, string> = { dig: 'dig', stone: 'poi_stones', chest: 'chest', door: 'door' };
const TAG_GLYPH: [string, string][] = [['설득', 'skill_speech'], ['위협', 'intimidate'], ['협박', 'intimidate'], ['뇌물', 'coin'], ['금', 'coin'], ['흥정', 'haggle'], ['은신', 'skill_stealth'], ['거짓', 'mask'], ['탐사', 'skill_survey']];

interface Pool { els: HTMLElement[]; used: number }
interface Toast { key: string; cls: string; html: string; ms: number }

/** The pixel cursor at the current scale, as a CSS cursor value. */
function cursorCss(u: number): string {
  const c = document.createElement('canvas'); c.width = c.height = 16 * u;
  const g = c.getContext('2d')!; g.imageSmoothingEnabled = false;
  g.drawImage(glyphCanvas('cursor'), 0, 0, 16 * u, 16 * u);
  return `url(${c.toDataURL('image/png')}) ${u} ${u}, default`;
}

export class UI {
  root: HTMLElement;
  hud: HTMLElement;
  floaters: HTMLElement;
  menuTab: Tab | null = null;
  dialogueEl: HTMLElement | null = null;
  actions!: UIActions;
  state!: GameState;
  settings!: Settings;
  /** rows of the character sheet; the game replaces this */
  statsSummary: () => [string, string][] = () => [];
  tip: Tooltip;
  private hudView: Hud;
  private menuView: MenuView;
  private menuEl: HTMLElement | null = null;
  private panelKind: 'menu' | 'shop' | null = null;
  private pools: Record<string, Pool> = {};
  private toastQ: Toast[] = [];
  private toastBusy = false;
  private mapWarm = false;

  constructor() {
    initArt(); initGlyphs();
    this.root = h('div', 'ui-root'); this.root.id = 'ui';
    document.body.appendChild(this.root);
    fitRoot(this.root);
    this.floaters = h('div', 'floaters'); this.root.appendChild(this.floaters);
    this.hudView = new Hud(this);
    this.hud = this.hudView.el; this.root.appendChild(this.hud);
    this.tip = new Tooltip(this.root);
    this.menuView = new MenuView(this);
    let edgeTimer = 0, first = true;
    onScale((u, w, h) => {
      this.root.style.setProperty('--cur', cursorCss(u));
      // the screen-edge masks are as large as the interface: repaint them once the size has settled
      if (first) { first = false; initEdgeArt(w, h); }
      else { clearTimeout(edgeTimer); edgeTimer = window.setTimeout(() => initEdgeArt(w, h), 160); }
    });
  }

  bind(state: GameState, settings: Settings, actions: UIActions) { this.state = state; this.settings = settings; this.actions = actions; }

  showHud(on: boolean) { this.hud.classList.toggle('hidden', !on); }
  fadeHud(on: boolean) { this.hud.classList.toggle('faded', on); }

  // ------------------------------------------------------------ HUD per frame
  updateHud(o: HudData) {
    this.hudView.update(o);
    // paint the world map's ground a few rows a frame, so opening the map never stalls
    if (!this.mapWarm) this.mapWarm = warmWorldMap(mapSize(), MAP_SPAN, 5);
  }

  // ------------------------------------------------------------ things pinned to the world
  private take(kind: string, make: () => HTMLElement, x: number, y: number): HTMLElement {
    const p = this.pools[kind] ?? (this.pools[kind] = { els: [], used: 0 });
    let el = p.els[p.used];
    if (!el) { el = make(); this.floaters.appendChild(el); p.els.push(el); }
    p.used++;
    const u = uiUnit();
    setCss(el, 'display', 'block'); setCss(el, 'left', Math.round(x / u) + 'px'); setCss(el, 'top', Math.round(y / u) + 'px');
    return el;
  }
  beginOverlays() { for (const p of Object.values(this.pools)) p.used = 0; this.nameBoxes.length = 0; }
  /** Name plates already placed this frame (x0, x1, y triples). A later one that would sit on top of an earlier one is left out. */
  private nameBoxes: number[] = [];
  private nameFits(x: number, y: number, chars: number, extra: number): boolean {
    const u = uiUnit(), ux = x / u, uy = y / u, half = (chars * 10 + extra) / 2, nb = this.nameBoxes;
    for (let i = 0; i < nb.length; i += 3) if (Math.abs(nb[i + 2] - uy) < 13 && ux - half < nb[i + 1] && ux + half > nb[i]) return false;
    nb.push(ux - half, ux + half, uy);
    return true;
  }
  endOverlays() { for (const p of Object.values(this.pools)) for (let i = p.used; i < p.els.length; i++) setCss(p.els[i], 'display', 'none'); }

  /** Health bar over an enemy. `elite`: the elite's epithet, shown above its name in amber. Positions are canvas CSS pixels. */
  hpBar(x: number, y: number, frac: number, name: string, awareness: number, level: number, elite?: string) {
    const el = this.take('ebar', () => h('div', 'ebar', '<span class="el"></span><span class="en"></span><div class="eb"><i></i></div><span class="aw"></span>'), x, y);
    const c = el.children as HTMLCollectionOf<HTMLElement>;
    const fits = this.nameFits(x, y, Math.max(name.length, elite ? elite.length : 0), 28);
    setText(c[0], fits ? elite ?? '' : '');
    setHtml(c[1], fits ? `${esc(name)} <i>${UIS.lv}${level}</i>` : '');
    setCss(c[2].firstChild as HTMLElement, 'width', Math.round(Math.max(0, Math.min(1, frac)) * 42) + 'px');
    setHtml(c[3], awareness >= 1 ? glyph('exclaim') : awareness > 0.25 ? glyph('question') : '');
    setOn(el, 'elite', !!elite);
  }
  npcTag(x: number, y: number, name: string, role: string, quest: boolean) {
    const el = this.take('ntag', () => h('div', 'ntag', `<span class="q">${glyph('exclaim')}</span><div class="nb"><span class="nn"></span><span class="nr"></span></div>`), x, y);
    setCss(el.children[0] as HTMLElement, 'display', quest ? 'block' : 'none');
    const nb = el.children[1].children as HTMLCollectionOf<HTMLElement>;
    const fits = this.nameFits(x, y - 14 * uiUnit(), Math.max(name.length, role.length), 8);
    setText(nb[0], fits ? name : ''); setText(nb[1], fits ? role : '');
  }
  /** Name of an item lying on the ground, in its rarity colour. Pooled like the bars: call between begin/endOverlays. */
  lootLabel(x: number, y: number, name: string, rarity: Rarity) {
    const el = this.take('loot', () => h('div', 'w-loot', '<span></span>'), x, y);
    setCss(el, 'display', 'flex');
    setText(el.firstChild as HTMLElement, name);
    setCss(el, 'color', RARITY_COLORS[rarity] ?? '#e6dcc0');
  }
  /** A pulsing mark over something a survey pulse has found. Pooled: call between begin/endOverlays. */
  senseMarker(x: number, y: number, kind: 'dig' | 'stone' | 'chest' | 'door') {
    const el = this.take('sense', () => h('div', 'w-sense'), x, y);
    setHtml(el, glyph(SENSE_GLYPH[kind] ?? 'sense'));
  }
  floatText(x: number, y: number, text: string, cls = '') {
    const u = uiUnit();
    const el = h('div', 'dmg ' + cls, `<span>${esc(text)}</span>`);
    el.style.left = Math.round(x / u) + 'px'; el.style.top = Math.round(y / u) + 'px';
    this.floaters.appendChild(el);
    const dx = Math.round((Math.random() - 0.5) * 16);
    el.animate([
      { transform: 'translate(0,4px)', opacity: 1 },
      { transform: `translate(${dx}px,-12px)`, opacity: 1, offset: 0.55 },
      { transform: `translate(${dx}px,-24px)`, opacity: 0 },
    ], { duration: 900, easing: 'steps(9)' });
    setTimeout(() => el.remove(), 880);
  }

  // ------------------------------------------------------------ notifications and toasts
  notify(text: string, cls = '', life = 4) {
    const icon = NOTE_GLYPH[cls.split(' ')[0]] ?? 'feather';
    const el = h('div', 'note ' + cls, `${glyph(icon)}<span>${text}</span>`);
    el.style.setProperty('--life', `${life}s`);
    const notes = this.hudView.notes;
    notes.appendChild(el);
    while (notes.children.length > 6) notes.firstChild!.remove();
    setTimeout(() => el.remove(), (life + 0.6) * 1000);
  }
  /** Big centred title card. Queued so two cards never overlap. */
  banner(top: string, main: string) {
    this.toast({ key: `b|${top}|${main}`, cls: 'banner', ms: 4200, html: `<div class="t1">${esc(top)}</div><div class="t2">${esc(main)}</div><div class="orn">${glyph('quest')}</div>` });
  }
  /** The "relic found" card: icon, name, what it does and its story. Waits its turn behind banners. */
  toastRelic(def: { name: string; icon: string; effectText: string; lore: string }) {
    this.toast({
      key: `r|${def.name}`, cls: 'relic-toast', ms: 7000,
      html: `<div class="card"><div class="rt-top"><i></i><span>${UIS.relicFound}</span><i></i></div><div class="rt-row"><span class="slot big r-void">${glyph(iconId(def.icon), { scale: 2 })}</span><div class="rt-main"><div class="rt-name">${esc(def.name)}</div><div class="rt-eff">${esc(def.effectText)}</div></div></div><div class="rt-lore">${esc(def.lore)}</div></div>`,
    });
  }
  private toast(t: Toast) {
    if (this.toastQ.some((q) => q.key === t.key)) return;
    this.toastQ.push(t);
    if (!this.toastBusy) this.nextToast();
  }
  private nextToast() {
    const next = this.toastQ.shift();
    if (!next) { this.toastBusy = false; return; }
    this.toastBusy = true;
    const el = h('div', next.cls, next.html);
    this.hud.appendChild(el);
    setTimeout(() => { el.remove(); this.nextToast(); }, next.ms);
  }

  // ------------------------------------------------------------ menus
  get menuOpen() { return !!this.menuEl; }

  private frame(kind: 'menu' | 'shop'): HTMLElement {
    if (!this.menuEl) { this.menuEl = h('div', 'menu'); this.root.appendChild(this.menuEl); this.root.classList.add('windowed'); }
    let panel = this.menuEl.firstElementChild as HTMLElement | null;
    if (!panel || this.panelKind !== kind) {
      panel = h('div', 'panel' + (kind === 'shop' ? ' shop' : ''));
      this.menuEl.innerHTML = '';
      this.menuEl.appendChild(panel);
      this.panelKind = kind;
    }
    return panel;
  }
  openMenu(tab: Tab) {
    this.menuTab = tab;
    this.renderMenu();
  }
  closeMenu() { this.menuEl?.remove(); this.menuEl = null; this.menuTab = null; this.panelKind = null; this.tip.hide(); this.root.classList.remove('windowed'); }

  renderMenu() {
    if (!this.menuTab) return;
    const panel = this.frame('menu');
    const tab = this.menuTab;
    const oldBody = panel.querySelector('.panel-body');
    const keep = oldBody && oldBody.classList.contains('tab-' + tab) ? [...oldBody.querySelectorAll('.scroll')].map((e) => e.scrollTop) : [];
    panel.innerHTML = '';
    const tb = h('div', 'tabs');
    for (const id of ['inventory', 'skills', 'map', 'journal', 'settings'] as Tab[]) {
      const t = h('div', 'tab interactive' + (id === tab ? ' on' : ''), `${glyph(TAB_GLYPH[id])}${UIS.tabs[id]}<span class="k">${UIS.tabKeys[id]}</span>`);
      t.onclick = () => { this.menuTab = id; this.renderMenu(); };
      tb.appendChild(t);
    }
    const x = h('div', 'close-x interactive', glyph('cross')); x.title = UIS.close; x.onclick = () => this.actions.closeMenu();
    const body = h('div', 'panel-body');
    panel.append(tb, x, body);
    this.menuView.render(body, tab);
    body.querySelectorAll('.scroll').forEach((e, i) => { if (keep[i]) e.scrollTop = keep[i]; });
    this.tip.sweep();
  }

  // ------------------------------------------------------------ dialogue
  /**
   * Speaker plate, typed-out text and numbered choices. A choice label that starts with "[...]" gets that part
   * as a check tag (skill, cost, chance). `portrait`: data URL of the speaker's pixel face, or nothing.
   */
  showDialogue(speaker: string, text: string, choices: { label: string; enabled: boolean; cls?: string }[], onChoose: (i: number) => void, portrait?: string | null) {
    if (!this.dialogueEl) { this.dialogueEl = h('div', 'dialogue'); this.root.appendChild(this.dialogueEl); }
    this.root.classList.add('talking');
    const d = this.dialogueEl;
    d.innerHTML = `<div class="dlg">${portrait ? `<div class="dlg-port"><img src="${portrait}" alt=""></div>` : ''}<div class="dlg-main"><div class="spk">${esc(speaker)}</div><div class="txt"><span></span><span style="visibility:hidden"></span></div><div class="choices"></div></div></div>`;
    const txt = d.querySelector('.txt') as HTMLElement;
    const [typed, rest] = txt.children as unknown as HTMLElement[];
    rest.textContent = text;
    let t0 = performance.now(), shown = -1;
    const tick = () => {
      if (!txt.isConnected) return;
      const n = Math.min(text.length, Math.floor(((performance.now() - t0) / 1000) * 70));
      if (n !== shown) { shown = n; typed.textContent = text.slice(0, n); rest.textContent = text.slice(n); }
      if (n < text.length) requestAnimationFrame(tick);
    };
    tick();
    (d.firstElementChild as HTMLElement).addEventListener('click', (e) => { if (!(e.target as HTMLElement).closest('.choice')) { t0 = -1e9; tick(); } });
    const list = d.querySelector('.choices') as HTMLElement;
    choices.forEach((c, idx) => {
      const m = /^\[([^\]]+)\]\s*([\s\S]*)$/.exec(c.label);
      let tag = '';
      if (m) {
        const pct = /(\d+)\s*%/.exec(m[1]);
        const tone = pct ? (Number(pct[1]) >= 70 ? 'good' : Number(pct[1]) >= 40 ? 'mid' : 'bad') : '';
        const gl = TAG_GLYPH.find(([w]) => m[1].includes(w))?.[1] ?? 'skill_speech';
        tag = `<span class="ctag ${tone}">${glyph(gl)}${m[1]}</span>`;
      }
      const el = h('div', 'choice interactive' + (c.enabled ? '' : ' disabled') + (c.cls ? ' ' + c.cls : ''), `<kbd class="n">${idx + 1}</kbd>${tag}<span>${m ? m[2] : c.label}</span>`);
      el.onclick = () => { if (c.enabled) onChoose(idx); };
      list.appendChild(el);
    });
    if (!choices.length) list.remove();
  }
  hideDialogue() { this.dialogueEl?.remove(); this.dialogueEl = null; this.root.classList.remove('talking'); }

  // ------------------------------------------------------------ shop
  showShop(title: string, stock: { item: Item; price: number }[], bag: { item: Item; price: number }[], gold: number, onBuy: (i: number) => void, onSell: (uid: string) => void, onClose: () => void) {
    this.menuTab = null;
    const panel = this.frame('shop');
    const keep = [...panel.querySelectorAll('.scroll')].map((e) => e.scrollTop);
    panel.innerHTML = '';
    const head = h('div', 'shop-head', `<span class="title">${esc(title)}</span><div class="purse">${glyph('coin')}<b class="gold">${gold}</b></div>`);
    const x = h('div', 'close-x interactive', glyph('cross')); x.title = UIS.close; x.onclick = onClose;
    const body = h('div', 'panel-body');
    const cols = h('div', 'shop-cols');
    const S = UIS.shop;
    const column = (headText: string, rows: { item: Item; price: number }[], empty: string, buying: boolean) => {
      const col = h('div', 'col');
      col.appendChild(h('div', 'head', headText));
      const list = h('div', 'well scroll');
      rows.forEach((s, i) => {
        const it = s.item, n = it.stack ?? 1;
        const poor = buying && s.price > gold;
        const row = h('div', 'item-row interactive' + (poor ? ' poor' : ''), `<span class="slot r-${it.rarity}">${itemIcon(it)}</span><span class="nm r-${it.rarity}">${esc(it.name)}${n > 1 ? ` <span class="dim">×${n}</span>` : ''}</span><span class="v${poor ? ' no' : ''}">${glyph('coin')}${s.price}</span>`);
        row.onclick = () => (buying ? onBuy(i) : onSell(it.uid));
        this.tip.attach(row, () => itemCard(it, { stats: this.actions.itemStatsLines(it), price: { label: buying ? S.buy : S.sell, amount: s.price, ok: !poor }, hint: buying ? S.buyHint : S.sellHint }));
        list.appendChild(row);
      });
      if (!rows.length) list.appendChild(h('div', 'hint-box', empty));
      col.appendChild(list);
      return col;
    };
    cols.append(column(S.stock, stock, S.emptyStock, true), column(S.bag, bag, S.emptyBag, false));
    body.appendChild(cols);
    panel.append(head, x, body);
    panel.querySelectorAll('.scroll').forEach((e, i) => { if (keep[i]) e.scrollTop = keep[i]; });
    this.tip.sweep();
  }

  // ------------------------------------------------------------ reader, treasure map, screens
  showReader(title: string, text: string, onClose: () => void) {
    const m = h('div', 'modal', `<div class="reader scroll"><h2>${esc(title)}</h2><p>${esc(text)}</p><div class="btn-row"><span class="btn interactive">${UIS.close}</span></div></div>`);
    const close = () => { m.remove(); onClose(); };
    (m.querySelector('.btn') as HTMLElement).onclick = close;
    m.onclick = (e) => { if (e.target === m) close(); };
    this.root.appendChild(m);
    return m;
  }

  /**
   * A treasure map: a brown-ink sketch of the land around `target` (the mark sits off-centre), the riddle beneath.
   * `intro`: an optional line on what the paper is.
   */
  showTreasureMap(title: string, hint: string, target: { x: number; z: number }, onClose: () => void, intro?: string): HTMLElement {
    const SIZE = 232, SPAN = 150;
    const m = h('div', 'modal', `<div class="reader tmap scroll"><h2>${esc(title)}</h2>${intro ? `<p class="intro">${esc(intro)}</p>` : ''}<canvas width="${SIZE}" height="${SIZE}" style="width:${SIZE}px;height:${SIZE}px"></canvas><p class="riddle">${esc(hint)}</p><div class="btn-row"><span class="btn interactive">${UIS.fold}</span></div></div>`);
    const g = (m.querySelector('canvas') as HTMLCanvasElement).getContext('2d')!;
    g.imageSmoothingEnabled = false;
    // the same map always shows the same piece of land, with the mark away from the middle
    const hx = Math.sin(target.x * 12.9898 + target.z * 78.233) * 43758.5453, hz = Math.sin(target.x * 39.346 + target.z * 11.135) * 24634.6345;
    const lim = WORLD_HALF - SPAN;
    const cx = Math.max(-lim, Math.min(lim, target.x + ((hx - Math.floor(hx)) - 0.5) * 150));
    const cz = Math.max(-lim, Math.min(lim, target.z + ((hz - Math.floor(hz)) - 0.5) * 150));
    const view = drawSketch(g, SIZE, cx, cz, SPAN);
    const inside = (x: number, y: number) => x > 8 && y > 8 && x < SIZE - 8 && y < SIZE - 8;
    for (const l of LOCATIONS) { const gl = placeGlyph(l.id); if (!gl) continue; const [x, y] = view.toMap(l.x, l.z); if (inside(x, y)) stamp(g, gl, x, y, '#5a3c1e'); }
    for (const p of POIS) { const [x, y] = view.toMap(p.x, p.z); if (inside(x, y)) stamp(g, 'poi_' + p.type, x, y, '#6a4826'); }
    const [tx, ty] = view.toMap(target.x, target.z);
    inkCross(g, tx, ty, 5, '#a01818'); inkCross(g, tx, ty + 1, 5, '#a01818');
    g.fillStyle = '#5a3c1e'; g.fillRect(SIZE - 14, 8, 2, 14); g.fillRect(SIZE - 16, 10, 6, 2); g.fillRect(SIZE - 15, 9, 4, 1);
    const close = () => { m.remove(); onClose(); };
    (m.querySelector('.btn') as HTMLElement).onclick = close;
    m.onclick = (e) => { if (e.target === m) close(); };
    this.root.appendChild(m);
    return m;
  }

  /** A yes/no question in a small framed box (used instead of the browser's own dialog). */
  confirm(text: string, yes: string, no: string, onYes: () => void, onNo?: () => void): HTMLElement {
    const m = h('div', 'modal', `<div class="confirm"><div>${esc(text)}</div><div class="btn-row"><span class="btn interactive" id="c-yes">${esc(yes)}</span><span class="btn dim interactive" id="c-no">${esc(no)}</span></div></div>`);
    (m.querySelector('#c-yes') as HTMLElement).onclick = () => { m.remove(); onYes(); };
    (m.querySelector('#c-no') as HTMLElement).onclick = () => { m.remove(); onNo?.(); };
    this.root.appendChild(m);
    return m;
  }

  screen(cls: string, html: string): HTMLElement {
    const el = h('div', 'screen ' + cls, html);
    this.root.appendChild(el);
    return el;
  }
}

export { WORLD_HALF };
