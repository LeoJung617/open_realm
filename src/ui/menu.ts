/** The five menu tabs: bag and equipment, skills and perks, the world map, the journal with its codex, and settings. */
import { glyph } from './icons';
import { h, esc, itemIcon, itemCard, iconId, placeGlyph, type Tooltip } from './common';
import { uiSize } from './scale';
import { drawWorldMap, pixelArrow, stamp, inkCross } from './mapdraw';
import { SKILL_IDS, SKILL_NAMES, SKILL_MAX, skillProgress, charXpToNext, type SkillState } from '../logic/progression';
import { PERKS, canTakePerk } from '../logic/perks';
import { SURVEY_NAME, SURVEY_HINT, SURVEY_PERKS, surveyState, canTakeSurveyPerk } from '../logic/survey';
import { type Item, type Slot } from '../logic/items';
import { SPELLS } from '../data/spells';
import { LOCATIONS, LOC, CAMPS, PLAYABLE_HALF, WORLD_HALF } from '../logic/world';
import { revealAround, exploredFraction, isExplored } from '../logic/explore';
import { RELICS } from '../data/relics';
import { POIS } from '../data/pois';
import { LORE_STONES, DIG_SITES } from '../data/secrets';
import { LORE } from '../data/lore';
import { ENEMIES } from '../data/enemies';
import { UIS } from '../data/strings';
import type { GameState, Settings } from '../game/state';
import type { UIActions, Tab } from './ui';

// the bestiary text is optional data: read it when the file exists
const bestiaryFiles = import.meta.glob('../data/bestiary.ts', { eager: true }) as Record<string, { BESTIARY?: Record<string, { desc?: string; hint?: string }> }>;
const BESTIARY: Record<string, { desc?: string; hint?: string }> = Object.values(bestiaryFiles)[0]?.BESTIARY ?? {};

export interface MenuHost { state: GameState; settings: Settings; actions: UIActions; statsSummary: () => [string, string][]; tip: Tooltip; renderMenu(): void }

const SLOT_ORDER: Slot[] = ['head', 'trinket', 'weapon', 'body', 'offhand'];
const SLOT_GHOST: Record<Slot, string> = { weapon: 'sword', offhand: 'shield', head: 'helm', body: 'armor_leather', trinket: 'ring' };
const FACTION_GLYPH: Record<string, string> = { beast: 'beast', bandit: 'mask', undead: 'skull', hollow: 'void', wild: 'pelt' };
export const MAP_SPAN = PLAYABLE_HALF + 60;
/** Side of the world map in interface pixels (also used to paint it ahead of time). */
export function mapSize(): number { const { w, h: hh } = uiSize(); return Math.max(180, Math.min(hh - 100, w - 260, 500)) & ~1; }

interface PerkLike { id: string; name: string; desc: string; reqSkill: number; reqPerk?: string; icon: string }
type SkillKey = (typeof SKILL_IDS)[number] | 'survey';

export class MenuView {
  private selItem: string | null = null;
  private invFilter: 'all' | 'equip' | 'consumable' | 'quest' = 'all';
  private selQuest: string | null = null;
  private selSkill: SkillKey = 'blade';
  private selPerk: string | null = null;
  private jtab: 'quests' | 'relics' | 'records' | 'bestiary' = 'quests';
  private selRelic: string | null = null; private selRecord: string | null = null; private selBeast: string | null = null;
  private lastClick = { id: '', t: 0 };

  constructor(private ui: MenuHost) {}

  render(body: HTMLElement, tab: Tab): void {
    body.className = 'panel-body tab-' + tab;
    switch (tab) {
      case 'inventory': this.inventory(body); break;
      case 'skills': this.skills(body); break;
      case 'map': this.map(body); break;
      case 'journal': this.journal(body); break;
      case 'settings': this.settingsTab(body); break;
    }
  }

  /** True on the second click on the same thing within a moment. */
  private twice(id: string): boolean {
    const now = performance.now();
    const hit = this.lastClick.id === id && now - this.lastClick.t < 380;
    this.lastClick = hit ? { id: '', t: 0 } : { id, t: now };
    return hit;
  }

  // ================================================================== bag
  private inventory(body: HTMLElement) {
    const { state: s, actions } = this.ui, inv = s.inventory;
    const eqUids = new Set(Object.values(inv.equipped).filter(Boolean) as string[]);
    const card = (it: Item) => itemCard(it, { stats: actions.itemStatsLines(it), equipped: eqUids.has(it.uid) });

    // ---- left: the figure and what it wears
    const left = h('div', 'col inv-doll');
    left.appendChild(h('div', 'head', UIS.equipment));
    const doll = h('div', 'doll');
    for (const sl of SLOT_ORDER) {
      const uid = inv.equipped[sl];
      const it = uid ? inv.items.find((i) => i.uid === uid) : null;
      const c = h('div', `eq eq-${sl}`, `<div class="slot big ${it ? 'r-' + it.rarity : 'ghost'}">${it ? itemIcon(it, 2) : glyph(SLOT_GHOST[sl], { tint: '#4a4654', scale: 2 })}</div><span>${UIS.slot[sl]}</span>`);
      if (it) {
        c.classList.add('interactive');
        c.onclick = () => { if (this.twice('eq' + it.uid)) actions.unequip(sl); else { this.selItem = it.uid; this.ui.renderMenu(); } };
        this.ui.tip.attach(c, () => card(it));
      }
      doll.appendChild(c);
    }
    left.appendChild(doll);
    left.appendChild(h('div', 'head', UIS.stats));
    const st = h('div', 'stats scroll');
    for (const [k, v] of this.ui.statsSummary()) st.appendChild(h('div', 'stat', `<span>${k}</span><b>${v}</b>`));
    left.appendChild(st);
    left.appendChild(h('div', 'purse', `${glyph('coin')}<b class="gold">${inv.gold}</b><span>${UIS.gold}</span>`));

    // ---- middle: the bag
    const mid = h('div', 'col inv-bag');
    const filt = h('div', 'chips');
    for (const k of ['all', 'equip', 'consumable', 'quest'] as const) {
      const c = h('span', 'chip interactive' + (this.invFilter === k ? ' on' : ''), UIS.filters[k]);
      c.onclick = () => { this.invFilter = k; this.ui.renderMenu(); };
      filt.appendChild(c);
    }
    mid.appendChild(filt);
    const items = inv.items.filter((it) => this.invFilter === 'all' || (this.invFilter === 'equip' ? it.kind === 'equip' : this.invFilter === 'consumable' ? (it.kind === 'consumable' || it.kind === 'tome') : (it.kind === 'quest' || it.kind === 'material')));
    const kindOrder: Record<string, number> = { equip: 0, consumable: 1, tome: 2, quest: 3, material: 4 };
    items.sort((a, b) => Number(eqUids.has(b.uid)) - Number(eqUids.has(a.uid)) || kindOrder[a.kind] - kindOrder[b.kind] || (a.slot ?? '').localeCompare(b.slot ?? ''));
    if (!items.some((i) => i.uid === this.selItem)) this.selItem = items[0]?.uid ?? null;
    const well = h('div', 'well scroll');
    const grid = h('div', 'grid');
    const detail = h('div', 'col inv-detail');
    const showDetail = () => {
      const it = inv.items.find((i) => i.uid === this.selItem);
      detail.innerHTML = '';
      if (!it) { detail.appendChild(h('div', 'hint-box', UIS.selectHint)); return; }
      const box = h('div', 'detail-card scroll', card(it));
      const btns = h('div', 'btn-row');
      const on = eqUids.has(it.uid);
      if (it.kind === 'equip') {
        const b = h('span', 'btn interactive', on ? UIS.act.unequip : UIS.act.equip); b.onclick = () => (on ? actions.unequip(it.slot!) : actions.equip(it.uid)); btns.appendChild(b);
      } else if (it.kind === 'consumable' || it.kind === 'tome' || (it.kind === 'quest' && it.baseId.includes('letter'))) {
        const b = h('span', 'btn interactive', it.kind === 'consumable' ? UIS.act.use : UIS.act.read); b.onclick = () => actions.useItem(it.uid); btns.appendChild(b);
      }
      if (it.kind !== 'quest' && !on) { const d = h('span', 'btn dim interactive', UIS.act.drop); d.onclick = () => actions.dropItem(it.uid); btns.appendChild(d); }
      detail.append(box, btns);
    };
    for (const it of items) {
      const n = it.stack ?? 1;
      const c = h('div', `slot big interactive r-${it.rarity}${it.uid === this.selItem ? ' sel' : ''}`, `${itemIcon(it, 2)}${n > 1 ? `<span class="cnt">${n}</span>` : ''}${eqUids.has(it.uid) ? '<i class="eqm"></i>' : ''}`);
      c.dataset.uid = it.uid;
      c.onclick = () => {
        if (this.twice(it.uid)) {
          if (it.kind === 'equip') { if (eqUids.has(it.uid)) actions.unequip(it.slot!); else actions.equip(it.uid); } else actions.useItem(it.uid);
          return;
        }
        this.selItem = it.uid;
        grid.querySelectorAll('.slot.sel').forEach((e) => e.classList.remove('sel'));
        c.classList.add('sel');
        showDetail();
      };
      this.ui.tip.attach(c, () => card(it));
      grid.appendChild(c);
    }
    for (let i = items.length; i < Math.max(66, Math.ceil((items.length + 1) / 11) * 11); i++) grid.appendChild(h('div', 'slot big void'));
    well.appendChild(grid);
    mid.append(well, h('div', 'foot-hint', UIS.invHint));
    showDetail();
    body.append(left, mid, detail);
  }

  // ================================================================== skills
  private skillInfo(k: SkillKey): { name: string; hint: string; st: SkillState; perks: PerkLike[]; can: (id: string) => boolean } {
    const p = this.ui.state.progress;
    if (k === 'survey') return { name: SURVEY_NAME, hint: SURVEY_HINT, st: surveyState(p), perks: SURVEY_PERKS, can: (id) => canTakeSurveyPerk(p, id) };
    return { name: SKILL_NAMES[k], hint: UIS.skillHints[k], st: p.skills[k], perks: PERKS.filter((x) => x.skill === k), can: (id) => canTakePerk(p, id) };
  }

  private skills(body: HTMLElement) {
    const { state: s, actions } = this.ui, p = s.progress;
    const keys: SkillKey[] = [...SKILL_IDS, 'survey'];
    // ---- left: the eight skills
    const left = h('div', 'col sk-list');
    const xpF = Math.round(Math.min(1, p.charXp / charXpToNext(p.charLevel)) * 100);
    left.appendChild(h('div', 'sk-top', `<div class="lv-big"><span>${UIS.level}</span><b>${p.charLevel}</b></div><div class="lv-side"><div class="bar gold"><i style="width:${xpF}%"></i></div><div class="pts"><span class="${p.perkPoints ? 'gold' : 'dim'}">${UIS.perkPoints} <b>${p.perkPoints}</b></span><span class="${p.attrPoints ? 'gold' : 'dim'}">${UIS.attrPoints} <b>${p.attrPoints}</b></span></div></div>`));
    if (p.attrPoints > 0) {
      const box = h('div', 'attr-box', `<div>${UIS.attrAsk}</div>`);
      const row = h('div', 'btn-row');
      for (const [k, max] of [['hp', p.maxHp], ['mp', p.maxMp], ['sp', p.maxSp]] as const) {
        const b = h('span', `btn interactive a-${k}`, `${UIS.attr[k]} +10 <i>${max}</i>`); b.onclick = () => actions.spendAttr(k); row.appendChild(b);
      }
      box.appendChild(row); left.appendChild(box);
    }
    const list = h('div', 'sk-rows scroll');
    for (const k of keys) {
      const info = this.skillInfo(k);
      const open = info.perks.some((pk) => !p.perks.includes(pk.id) && info.can(pk.id));
      const row = h('div', 'sk-row interactive' + (k === this.selSkill ? ' on' : ''), `<span class="slot">${glyph('skill_' + k)}</span><div class="sk-mid"><div class="sk-name">${info.name}${open ? `<i class="dot"></i>` : ''}</div><div class="bar"><i style="width:${Math.round(skillProgress(info.st) * 100)}%"></i></div></div><b class="sk-lv">${info.st.level}</b>`);
      row.onclick = () => { this.selSkill = k; this.selPerk = null; this.ui.renderMenu(); };
      list.appendChild(row);
    }
    left.appendChild(list);

    // ---- middle: the chosen skill and its perk tree
    const info = this.skillInfo(this.selSkill);
    const mid = h('div', 'col sk-detail');
    mid.appendChild(h('div', 'sk-head', `<span class="slot big">${glyph('skill_' + this.selSkill, { scale: 2 })}</span><div><div class="title">${info.name} <b>${info.st.level}</b><span class="dim"> / ${SKILL_MAX}</span></div><div class="dim">${info.hint}</div></div>`));
    const tree = h('div', 'tree');
    const kids = new Map<string, PerkLike[]>();
    const ids = new Set(info.perks.map((x) => x.id));
    const roots: PerkLike[] = [];
    for (const pk of info.perks) { if (pk.reqPerk && ids.has(pk.reqPerk)) { const a = kids.get(pk.reqPerk) ?? []; a.push(pk); kids.set(pk.reqPerk, a); } else roots.push(pk); }
    const pos = new Map<string, { col: number; depth: number }>();
    let nextCol = 0, maxDepth = 0;
    const place = (pk: PerkLike, depth: number): number => {
      const ch = kids.get(pk.id) ?? [];
      const col = ch.length ? ch.map((c) => place(c, depth + 1)).reduce((a, b) => a + b, 0) / ch.length : nextCol++;
      pos.set(pk.id, { col, depth }); maxDepth = Math.max(maxDepth, depth);
      return col;
    };
    roots.forEach((r) => place(r, 0));
    const CW = 112, RH = 80, NS = 40;
    const cols = Math.max(1, nextCol);
    tree.style.width = cols * CW + 'px'; tree.style.height = (maxDepth + 1) * RH + 'px';
    const nx = (id: string) => Math.round(pos.get(id)!.col * CW + (CW - NS) / 2), ny = (id: string) => pos.get(id)!.depth * RH;
    const stateOf = (pk: PerkLike) => (p.perks.includes(pk.id) ? 'have' : info.can(pk.id) ? 'can' : 'lock');
    for (const pk of info.perks) {
      if (!pk.reqPerk || !ids.has(pk.reqPerk)) continue;
      const x0 = nx(pk.reqPerk) + NS / 2, y0 = ny(pk.reqPerk) + NS, x1 = nx(pk.id) + NS / 2, y1 = ny(pk.id), ym = y1 - 6;
      const cls = 'pl ' + stateOf(pk);
      const seg = (x: number, y: number, w: number, hh: number) => { const e = h('i', cls); e.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${hh}px`; tree.appendChild(e); };
      if (x0 === x1) seg(x0 - 1, y0 + 16, 2, y1 - y0 - 16);
      else { seg(x0 - 1, y0 + 16, 2, ym - y0 - 16); seg(Math.min(x0, x1) - 1, ym, Math.abs(x1 - x0) + 2, 2); seg(x1 - 1, ym, 2, y1 - ym); }
    }
    const detail = h('div', 'perk-detail');
    const showPerk = () => {
      const pk = info.perks.find((x) => x.id === this.selPerk);
      detail.innerHTML = '';
      if (!pk) { detail.appendChild(h('div', 'hint-box', UIS.perkPick)); return; }
      const stt = stateOf(pk);
      const req = `${info.name} ${pk.reqSkill}` + (pk.reqPerk ? ` · ${UIS.perk.first} ${esc(info.perks.find((x) => x.id === pk.reqPerk)?.name ?? '')}` : '');
      detail.innerHTML = `<div class="pd-head"><span class="slot big ${stt === 'have' ? 'r-rare' : ''}">${glyph(iconId(pk.icon, pk.id), { scale: 2 })}</span><div><div class="title">${esc(pk.name)}</div><div class="pd-state ${stt}">${UIS.perk[stt]}</div></div></div><div class="pd-req ${info.st.level >= pk.reqSkill ? '' : 'down'}">${UIS.perk.need}: ${req}</div><div class="pd-desc">${esc(pk.desc)}</div>`;
      if (stt === 'can') { const b = h('span', 'btn interactive', UIS.perk.learn); b.onclick = () => actions.takePerk(pk.id); detail.appendChild(b); }
      else if (stt === 'lock' && p.perkPoints <= 0 && info.st.level >= pk.reqSkill) detail.appendChild(h('div', 'dim', UIS.perk.noPoints));
    };
    if (!this.selPerk || !ids.has(this.selPerk)) this.selPerk = (info.perks.find((x) => stateOf(x) === 'can') ?? info.perks[0])?.id ?? null;
    for (const pk of info.perks) {
      const stt = stateOf(pk);
      const n = h('div', `node interactive ${stt}${pk.id === this.selPerk ? ' on' : ''}`, `<span class="slot big">${glyph(iconId(pk.icon, pk.id), stt === 'lock' ? { tint: '#6a6672', scale: 2 } : { scale: 2 })}${stt === 'lock' ? glyph('lock', { cls: 'lk' }) : ''}</span><span class="nn">${esc(pk.name)}</span>`);
      n.style.left = nx(pk.id) - (CW - NS) / 2 + 'px'; n.style.top = ny(pk.id) + 'px'; n.style.width = CW + 'px';
      n.onclick = () => {
        if (stt === 'can' && this.twice(pk.id)) { actions.takePerk(pk.id); return; }
        this.selPerk = pk.id;
        tree.querySelectorAll('.node.on').forEach((e) => e.classList.remove('on'));
        n.classList.add('on'); showPerk();
      };
      tree.appendChild(n);
    }
    const tw = h('div', 'tree-wrap scroll'); tw.appendChild(tree);
    showPerk();
    mid.append(tw, detail);

    // ---- right: spells and the hotbar
    const right = h('div', 'col sk-spells');
    right.appendChild(h('div', 'head', `${UIS.spells}<span class="dim"> · ${UIS.spellsHint}</span>`));
    const sl = h('div', 'sp-list scroll');
    for (const id of s.spells) {
      const sp = SPELLS[id]; if (!sp) continue;
      const row = h('div', 'sp-row', `<span class="slot">${glyph(iconId(sp.icon, sp.id))}</span><div class="sp-mid"><div class="sp-name">${esc(sp.name)}</div><div class="dim">${UIS.mana} ${sp.manaCost} · ${sp.cooldown}${UIS.seconds}</div></div>`);
      const keys4 = h('div', 'keys4');
      for (let i = 0; i < 4; i++) {
        const on = s.hotbar[i] === id;
        const b = h('span', 'chip key interactive' + (on ? ' on' : ''), String(i + 1));
        b.onclick = () => actions.setHotbar(i, on ? null : id);
        keys4.appendChild(b);
      }
      row.appendChild(keys4);
      this.ui.tip.attach(row, () => `<div class="icard"><div class="ic-name">${esc(sp.name)}</div><div class="ic-desc">${esc(sp.desc)}</div></div>`);
      sl.appendChild(row);
    }
    if (!s.spells.length) sl.appendChild(h('div', 'hint-box', UIS.noSpells));
    right.appendChild(sl);
    body.append(left, mid, right);
  }

  // ================================================================== map
  private map(body: HTMLElement) {
    const { state: s, actions } = this.ui;
    const S = mapSize();
    const wrap = h('div', 'map-wrap');
    const sheet = h('div', 'map-sheet');
    sheet.style.width = sheet.style.height = S + 'px';
    const c = document.createElement('canvas'); c.width = c.height = S;
    const g = c.getContext('2d')!; g.imageSmoothingEnabled = false;
    const pp = actions.playerMapPos();
    const inWorld = Math.abs(pp.x) <= WORLD_HALF && Math.abs(pp.z) <= WORLD_HALF;
    // what the map shows as known: the walked ground, plus the surroundings of every known place and of the wanderer
    const grid = s.explored.slice();
    if (inWorld) revealAround(grid, pp.x, pp.z, 70);
    const disc = new Set(s.discovered);
    for (const id of disc) { const l = LOC[id]; if (l) revealAround(grid, l.x, l.z, Math.max(45, Math.min(90, l.radius))); }
    const view = drawWorldMap(g, S, MAP_SPAN, grid);
    const labels: string[] = [];
    const label = (x: number, y: number, text: string, cls = '') => labels.push(`<span class="ml ${cls}" style="left:${x}px;top:${y}px"><em>${esc(text)}</em></span>`);
    for (const id of CAMPS) { const l = LOC[id]; if (l && isExplored(grid, l.x, l.z)) { const [x, y] = view.toMap(l.x, l.z); stamp(g, 'campfire', x, y); } }
    const secrets = new Set(s.secrets), dug = new Set(s.dug);
    const foundPois = POIS.filter((p) => secrets.has('poi:' + p.id));
    for (const p of foundPois) { const [x, y] = view.toMap(p.x, p.z); stamp(g, 'poi_' + p.type, x, y); }
    for (const d of DIG_SITES) { if (!secrets.has('site:' + d.id) || dug.has(d.id)) continue; const [x, y] = view.toMap(d.x, d.z); inkCross(g, x, y, 3, '#8c1c1c'); }
    for (const l of LOCATIONS) {
      if (!l.discoverable || !disc.has(l.id)) continue;
      const [x, y] = view.toMap(l.x, l.z);
      const gl = placeGlyph(l.id);
      if (gl) { stamp(g, gl, x, y); label(x, y + 8, l.name); } else label(x, y - 6, l.name, 'region');
    }
    const qt = actions.questTarget();
    if (qt) { const [x, y] = view.toMap(qt.x, qt.z); stamp(g, 'quest', x, y - 13); }
    if (inWorld) { const [x, y] = view.toMap(pp.x, pp.z); pixelArrow(g, x, y, Math.PI - pp.facing, 5, '#b6242c', '#f6eed6'); }
    const lay = h('div', 'map-labels', labels.join(''));
    sheet.append(c, lay, h('div', 'map-title', UIS.mapTitle), h('div', 'map-north', `<b>${UIS.north}</b>`));
    wrap.appendChild(sheet);

    const side = h('div', 'col map-side');
    side.appendChild(h('div', 'head', UIS.explored));
    const frac = Math.round(exploredFraction(grid) * 100);
    side.appendChild(h('div', 'explore', `<div class="bar gold"><i style="width:${frac}%"></i></div><b>${frac}%</b>`));
    side.appendChild(h('div', 'head', UIS.legend));
    const lg = h('div', 'legend');
    const li = (icon: string, text: string) => lg.appendChild(h('div', 'li', `${icon}<span>${text}</span>`));
    li('<i class="lg lg-you"></i>', UIS.mark.you); li(glyph('quest'), UIS.mark.quest); li(glyph('campfire'), UIS.mark.camp);
    li('<i class="lg lg-x"></i>', UIS.mark.dig); li('<i class="lg lg-fog"></i>', UIS.mark.fog);
    side.appendChild(lg);
    const known = LOCATIONS.filter((x) => x.discoverable);
    const allPois = POIS.filter((x) => x.discoverable !== false);
    side.appendChild(h('div', 'head', `${UIS.places} <span class="dim">${known.filter((x) => disc.has(x.id)).length + foundPois.length} / ${known.length + allPois.length}</span>`));
    const pl = h('div', 'places scroll');
    for (const l of known) pl.appendChild(h('div', 'li' + (disc.has(l.id) ? '' : ' undisc'), disc.has(l.id) ? `${glyph(placeGlyph(l.id) ?? 'pin')}<span>${esc(l.name)}</span>` : `${glyph('question', { tint: '#5a5564' })}<span>${UIS.unknownPlace}</span>`));
    for (const p of foundPois) {
      const row = h('div', 'li', `${glyph('poi_' + p.type)}<span>${esc(p.name)}</span>`);
      if (p.desc) this.ui.tip.attach(row, () => `<div class="icard"><div class="ic-name">${esc(p.name)}</div><div class="ic-desc">${esc(p.desc ?? '')}</div></div>`);
      pl.appendChild(row);
    }
    side.appendChild(pl);
    body.append(wrap, side);
  }

  // ================================================================== journal
  private journal(body: HTMLElement) {
    const tabs = h('div', 'subtabs');
    const icons: Record<string, string> = { quests: 'quest', relics: 'relic', records: 'scroll', bestiary: 'skull' };
    for (const k of ['quests', 'relics', 'records', 'bestiary'] as const) {
      const t = h('span', 'st interactive' + (this.jtab === k ? ' on' : ''), `${glyph(icons[k])}${UIS.journalTabs[k]}`);
      t.onclick = () => { this.jtab = k; this.ui.renderMenu(); };
      tabs.appendChild(t);
    }
    const page = h('div', 'jpage');
    body.append(tabs, page);
    if (this.jtab === 'quests') this.jQuests(page);
    else if (this.jtab === 'relics') this.jRelics(page);
    else if (this.jtab === 'records') this.jRecords(page);
    else this.jBestiary(page);
  }

  private listDetail(page: HTMLElement): [HTMLElement, HTMLElement] {
    const list = h('div', 'col jlist scroll'), det = h('div', 'col jdetail scroll');
    page.append(list, det);
    return [list, det];
  }

  private jQuests(page: HTMLElement) {
    const { state: s, actions } = this.ui;
    const qs = actions.questView();
    const [list, det] = this.listDetail(page);
    if (!qs.some((q) => q.id === this.selQuest)) this.selQuest = (qs.find((q) => q.id === s.quests.tracked) ?? qs[0])?.id ?? null;
    for (const q of qs) {
      const tracked = s.quests.tracked === q.id;
      const e = h('div', 'jrow interactive' + (q.main ? ' main' : '') + (q.id === this.selQuest ? ' on' : ''), `${glyph(q.main ? 'crown' : 'scroll')}<div><div class="jt">${esc(q.title)}</div><div class="js">${q.main ? UIS.mainQuest + ' · ' : ''}${esc(q.status)}${tracked ? ` · <span class="gold">${UIS.tracking}</span>` : ''}</div></div>`);
      e.onclick = () => { this.selQuest = q.id; this.ui.renderMenu(); };
      list.appendChild(e);
    }
    if (!qs.length) list.appendChild(h('div', 'hint-box', UIS.noQuests));
    const q = qs.find((x) => x.id === this.selQuest);
    if (!q) return;
    det.innerHTML = `<div class="title">${esc(q.title)}</div>${q.desc ? `<p class="jdesc">${esc(q.desc)}</p>` : ''}<div class="objs">${q.objectives.map((o) => `<div class="obj ${o.done ? 'done' : ''}">${glyph(o.done ? 'check' : 'quest')}<span>${esc(o.text)}</span></div>`).join('')}</div>`;
    if (q.status === '진행 중') {
      const on = s.quests.tracked === q.id;
      const b = h('span', 'btn interactive' + (on ? ' dim' : ''), on ? UIS.tracking : UIS.track);
      b.onclick = () => { actions.track(q.id); this.ui.renderMenu(); };
      det.appendChild(b);
    }
  }

  private jRelics(page: HTMLElement) {
    const s = this.ui.state;
    const have = new Set(s.relics);
    const left = h('div', 'col jlist');
    left.appendChild(h('div', 'head', `${UIS.journalTabs.relics} <span class="dim">${UIS.found(RELICS.filter((r) => have.has(r.id)).length, RELICS.length)}</span>`));
    const well = h('div', 'well scroll'); const grid = h('div', 'grid');
    const det = h('div', 'col jdetail scroll');
    if (!RELICS.some((r) => r.id === this.selRelic)) this.selRelic = (RELICS.find((r) => have.has(r.id)) ?? RELICS[0])?.id ?? null;
    const show = () => {
      const r = RELICS.find((x) => x.id === this.selRelic);
      if (!r) { det.innerHTML = `<div class="hint-box">${UIS.relicsNone}</div>`; return; }
      const got = have.has(r.id);
      det.innerHTML = got
        ? `<div class="relic-head"><span class="slot big r-void">${glyph(iconId(r.icon), { scale: 2 })}</span><div><div class="title">${esc(r.name)}</div><div class="up">${esc(r.effectText)}</div></div></div><p class="lore">${esc(r.lore)}</p>`
        : `<div class="relic-head"><span class="slot big">${glyph('question', { scale: 2, tint: '#5a5564' })}</span><div><div class="title dim">${UIS.unknown}</div><div class="dim">${UIS.relicLocked}</div></div></div>${r.hint ? `<p class="lore">${esc(r.hint)}</p>` : ''}`;
    };
    for (const r of RELICS) {
      const got = have.has(r.id);
      const c = h('div', `slot big interactive ${got ? 'r-void' : 'unknown'}${r.id === this.selRelic ? ' sel' : ''}`, got ? glyph(iconId(r.icon), { scale: 2 }) : glyph('question', { tint: '#4a4654', scale: 2 }));
      c.onclick = () => { this.selRelic = r.id; grid.querySelectorAll('.slot.sel').forEach((e) => e.classList.remove('sel')); c.classList.add('sel'); show(); };
      grid.appendChild(c);
    }
    for (let i = RELICS.length; i < 18; i++) grid.appendChild(h('div', 'slot big void'));
    well.appendChild(grid); left.appendChild(well);
    show();
    page.append(left, det);
  }

  private jRecords(page: HTMLElement) {
    const s = this.ui.state;
    const [list, det] = this.listDetail(page);
    const recs: { id: string; kind: 'note' | 'stone'; title: string; text: string }[] = [];
    for (const id of s.readNotes) { const n = LORE.find((x) => x.id === id); if (n) recs.push({ id: 'n:' + id, kind: 'note', title: n.title, text: n.body }); }
    for (const st of LORE_STONES) if (s.secrets.includes('stone:' + st.id)) recs.push({ id: 's:' + st.id, kind: 'stone', title: st.title, text: st.text });
    if (!recs.some((r) => r.id === this.selRecord)) this.selRecord = recs[0]?.id ?? null;
    for (const r of recs) {
      const e = h('div', 'jrow interactive' + (r.id === this.selRecord ? ' on' : ''), `${glyph(r.kind === 'note' ? 'letter' : 'poi_stones')}<div><div class="jt">${esc(r.title)}</div><div class="js">${UIS.recordKind[r.kind]}</div></div>`);
      e.onclick = () => { this.selRecord = r.id; this.ui.renderMenu(); };
      list.appendChild(e);
    }
    if (!recs.length) { list.appendChild(h('div', 'hint-box', UIS.recordsNone)); return; }
    const r = recs.find((x) => x.id === this.selRecord)!;
    det.classList.add('paper');
    det.innerHTML = `<div class="title">${esc(r.title)}</div><p>${esc(r.text)}</p>`;
  }

  private jBestiary(page: HTMLElement) {
    const s = this.ui.state;
    const [list, det] = this.listDetail(page);
    // every kind has a line; one that has never fallen to the wanderer is only "???"
    const kills: Record<string, number> = s.kills ?? {};
    const all = Object.keys(ENEMIES).sort((a, b) => ENEMIES[a].level - ENEMIES[b].level);
    const known = all.filter((id) => (kills[id] ?? 0) > 0);
    if (!this.selBeast || !ENEMIES[this.selBeast]) this.selBeast = known[0] ?? all[0] ?? null;
    list.appendChild(h('div', 'head', `${UIS.journalTabs.bestiary} <span class="dim">${UIS.found(known.length, all.length)}</span>`));
    for (const id of all) {
      const d = ENEMIES[id], n = kills[id] ?? 0;
      const e = h('div', 'jrow interactive' + (id === this.selBeast ? ' on' : '') + (n > 0 ? '' : ' unknown'), n > 0
        ? `${glyph(d.boss ? 'boss' : FACTION_GLYPH[d.faction] ?? 'enemy')}<div><div class="jt">${esc(d.name)}</div><div class="js">${UIS.killsN(n)}</div></div>`
        : `${glyph('question', { tint: '#5a5564' })}<div><div class="jt dim">${UIS.unknown}</div></div>`);
      e.onclick = () => { this.selBeast = id; this.ui.renderMenu(); };
      list.appendChild(e);
    }
    if (!this.selBeast) { list.appendChild(h('div', 'hint-box', UIS.bestiaryNone)); return; }
    if (!((kills[this.selBeast] ?? 0) > 0)) {
      det.innerHTML = `<div class="relic-head"><span class="slot big">${glyph('question', { scale: 2, tint: '#5a5564' })}</span><div><div class="title dim">${UIS.unknown}</div></div></div>`;
      return;
    }
    const d = ENEMIES[this.selBeast!], b = BESTIARY[this.selBeast!] ?? {};
    const E = UIS.enemyStats;
    det.innerHTML = `<div class="relic-head"><span class="slot big">${glyph(d.boss ? 'boss' : FACTION_GLYPH[d.faction] ?? 'enemy', { scale: 2 })}</span><div><div class="title">${esc(d.name)}</div><div class="dim">${d.title ? esc(d.title) + ' · ' : ''}${UIS.faction[d.faction] ?? ''}</div></div></div>
      <div class="estats"><span>${E.level} <b>${d.level}</b></span><span>${E.hp} <b>${d.hp}</b></span><span>${E.damage} <b>${d.damage}</b></span><span>${E.armor} <b>${d.armor}</b></span></div>
      ${b.desc ? `<p class="lore">${esc(b.desc)}</p>` : ''}${b.hint ? `<p class="hint">${glyph('exclaim')}<span>${esc(b.hint)}</span></p>` : ''}`;
  }

  // ================================================================== settings
  private settingsTab(body: HTMLElement) {
    const { settings: st, actions } = this.ui;
    const S = UIS.set;
    const left = h('div', 'col settings scroll');
    const seg = <K extends keyof Settings>(label: string, key: K, opts: [Settings[K], string][], hint = '') => {
      const row = h('div', 'set-row', `<span>${label}${hint ? `<small>${hint}</small>` : ''}</span>`);
      const sg = h('div', 'seg');
      for (const [v, n] of opts) { const sp = h('span', 'interactive' + ((st[key] ?? 'mid') === v ? ' on' : ''), n); sp.onclick = () => { actions.setSetting(key, v); this.ui.renderMenu(); }; sg.appendChild(sp); }
      row.appendChild(sg); left.appendChild(row);
    };
    const range = (label: string, key: 'master' | 'music' | 'sfx' | 'sensitivity' | 'brightness', min: number, max: number, step: number, hint = '') => {
      const row = h('div', 'set-row', `<span>${label}${hint ? `<small>${hint}</small>` : ''}</span>`);
      const box = h('div', 'range');
      const r = document.createElement('input'); r.type = 'range'; r.className = 'interactive'; r.min = String(min); r.max = String(max); r.step = String(step); r.value = String(st[key] ?? (key === 'brightness' ? 0.5 : 1));
      const val = h('b', '', '');
      const show = () => { val.textContent = key === 'sensitivity' ? Number(r.value).toFixed(2) : String(Math.round(Number(r.value) * 100)); };
      r.oninput = () => { actions.setSetting(key, parseFloat(r.value)); show(); };
      show(); box.append(r, val); row.appendChild(box); left.appendChild(row);
    };
    left.appendChild(h('div', 'head', S.display));
    seg(S.quality, 'quality', [['low', S.low], ['medium', S.mid], ['high', S.high]]);
    seg(S.pixel, 'pixel', [['off', S.pxOff], ['soft', S.pxSoft], ['mid', S.pxMid], ['hard', S.pxHard]], S.pixelHint);
    seg(S.fps, 'showFps', [[true, S.on], [false, S.off]]);
    range(S.brightness, 'brightness', 0, 1, 0.05, S.brightnessHint);
    left.appendChild(h('div', 'head', S.sound));
    range(S.master, 'master', 0, 1, 0.05); range(S.music, 'music', 0, 1, 0.05); range(S.sfx, 'sfx', 0, 1, 0.05);
    left.appendChild(h('div', 'head', S.control));
    range(S.sens, 'sensitivity', 0.3, 2.5, 0.05);
    const btns = h('div', 'btn-row');
    const sv = h('span', 'btn interactive', `${glyph('save')}${S.save}`); sv.onclick = () => actions.saveGame();
    const q = h('span', 'btn dim interactive', `${glyph('exit')}${S.toTitle}`); q.onclick = () => actions.quitToTitle();
    btns.append(sv, q); left.appendChild(btns);
    const right = h('div', 'col keys scroll');
    right.appendChild(h('div', 'head', S.keys));
    right.appendChild(h('div', 'keylist', UIS.keys.map(([k, a]) => `<div><kbd>${k}</kbd><span>${a}</span></div>`).join('')));
    body.append(left, right);
  }
}
