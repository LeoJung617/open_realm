import './style.css';
import { SKILL_IDS, SKILL_NAMES, skillProgress, charXpToNext, type SkillId } from '../logic/progression';
import { PERKS, canTakePerk } from '../logic/perks';
import { RARITY_NAMES, type Item, type Slot } from '../logic/items';
import { SPELLS } from '../data/spells';
import { LOCATIONS, LOC, groundHeight, regionMasks, WORLD_HALF, PLAYABLE_HALF } from '../logic/world';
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

const SLOT_NAMES: Record<Slot, string> = { weapon: '무기', offhand: '보조', head: '머리', body: '몸', trinket: '장신구' };
const KIND_ICON: Record<string, string> = { sword: '🗡', axe: '🪓', greatsword: '⚔', dagger: '🔪', bow: '🏹', staff: '🪄' };

export function itemIcon(it: Item): string {
  if (it.weapon) return KIND_ICON[it.weapon] ?? '⚔';
  if (it.slot === 'offhand') return '🛡';
  if (it.slot === 'head') return '⛑';
  if (it.slot === 'body') return '🥋';
  if (it.slot === 'trinket') return it.baseId.includes('ring') ? '💍' : '📿';
  if (it.kind === 'consumable') return it.potency?.mp ? '🧪' : it.potency?.sp ? '🍶' : '❤';
  if (it.kind === 'tome') return '📕';
  if (it.kind === 'quest') return it.baseId.includes('shard') ? '💠' : it.baseId.includes('letter') ? '✉' : '📜';
  return '◈';
}

const h = (tag: string, cls = '', html = '') => { const e = document.createElement(tag); if (cls) e.className = cls; if (html) e.innerHTML = html; return e; };
const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

export class UI {
  root: HTMLElement;
  hud: HTMLElement;
  private compass: HTMLElement; private compassTicks: HTMLElement; private questDist: HTMLElement;
  private tracker: HTMLElement;
  private hpFill: HTMLElement; private hpLag: HTMLElement; private mpFill: HTMLElement; private spFill: HTMLElement; private hpLbl: HTMLElement;
  private levelBadge: HTMLElement;
  private hotbar: HTMLElement;
  private crosshair: HTMLElement;
  private eye: HTMLElement;
  private prompt: HTMLElement;
  private boss: HTMLElement; private bossFill: HTMLElement; private bossName: HTMLElement;
  private notes: HTMLElement;
  floaters: HTMLElement;
  private menuEl: HTMLElement | null = null;
  menuTab: Tab | null = null;
  private selItem: string | null = null;
  private invFilter: 'all' | 'equip' | 'consumable' | 'quest' = 'all';
  private selQuest: string | null = null;
  dialogueEl: HTMLElement | null = null;
  private fpsEl: HTMLElement;
  actions!: UIActions;
  state!: GameState;
  settings!: Settings;
  private mapBase: HTMLCanvasElement | null = null;
  private hpPool: HTMLElement[] = [];
  private tagPool: HTMLElement[] = [];
  private poolUsed = 0; private tagUsed = 0;

  constructor() {
    this.root = h('div'); this.root.id = 'ui';
    document.body.appendChild(this.root);
    this.floaters = h('div', 'floaters'); this.root.appendChild(this.floaters);
    this.hud = h('div', 'hud hidden'); this.root.appendChild(this.hud);
    this.compass = h('div', 'compass'); this.compassTicks = h('div'); this.compass.appendChild(this.compassTicks); this.compass.appendChild(h('div', 'needle'));
    this.questDist = h('div', 'quest-dist');
    this.tracker = h('div', 'tracker');
    const bars = h('div', 'bars');
    this.levelBadge = h('div', 'level-badge');
    const mk = (cls: string) => { const b = h('div', 'bar ' + cls); const lag = h('div', 'lag'); const f = h('div', 'fill'); b.append(lag, f); bars.appendChild(b); return [f, lag, b] as const; };
    bars.appendChild(this.levelBadge);
    const [hf, hl, hb] = mk('hp'); this.hpFill = hf; this.hpLag = hl; this.hpLbl = h('div', 'lbl'); hb.appendChild(this.hpLbl);
    this.mpFill = mk('mp')[0]; this.spFill = mk('sp')[0];
    this.hotbar = h('div', 'hotbar');
    this.crosshair = h('div', 'crosshair');
    this.eye = h('div', 'stealth-eye hidden', '<div class="lid"></div><div class="iris"></div><div class="open"></div>');
    this.prompt = h('div', 'prompt hidden');
    this.boss = h('div', 'boss hidden'); this.bossName = h('div', 'bn'); const bb = h('div', 'bar'); this.bossFill = h('div', 'fill'); bb.appendChild(this.bossFill); this.boss.append(this.bossName, bb);
    this.notes = h('div', 'notes');
    this.fpsEl = h('div', '', ''); this.fpsEl.style.cssText = 'position:absolute;right:10px;bottom:6px;font-size:11px;color:#9a9;';
    this.hud.append(this.compass, this.questDist, this.tracker, bars, this.hotbar, this.crosshair, this.eye, this.prompt, this.boss, this.notes, this.fpsEl);
  }

  bind(state: GameState, settings: Settings, actions: UIActions) { this.state = state; this.settings = settings; this.actions = actions; }

  showHud(on: boolean) { this.hud.classList.toggle('hidden', !on); }
  fadeHud(on: boolean) { this.hud.classList.toggle('faded', on); }

  // ------------------------------------------------------------ HUD per frame
  updateHud(o: {
    camYaw: number; px: number; pz: number; region: string; clock: string;
    questText: { title: string; text: string } | null; questTarget: { x: number; z: number } | null;
    enemies: { x: number; z: number }[]; crouching: boolean; awareness: number; bow: boolean;
    prompt: string | null; boss: { name: string; frac: number } | null; cooldowns: Record<string, number>; fps: number; weaponMode: string;
  }) {
    const s = this.state, p = s.progress;
    // bars
    this.hpFill.style.transform = `scaleX(${Math.max(0, s.hp / p.maxHp)})`;
    this.hpLag.style.transform = `scaleX(${Math.max(0, s.hp / p.maxHp)})`;
    this.hpLbl.textContent = `${Math.ceil(s.hp)} / ${p.maxHp}`;
    this.mpFill.style.transform = `scaleX(${Math.max(0, s.mp / p.maxMp)})`;
    this.spFill.style.transform = `scaleX(${Math.max(0, s.sp / p.maxSp)})`;
    const xpFrac = Math.min(1, p.charXp / charXpToNext(p.charLevel));
    const pts = p.perkPoints + p.attrPoints;
    this.levelBadge.innerHTML = `<span>LV ${p.charLevel}</span><span class="xp"><i style="width:${xpFrac * 100}%"></i></span>${pts > 0 ? `<span class="pp">▲ K</span>` : ''}`;

    // compass: 0 rad yaw looks north. Bearing of a world direction relative to camera.
    const W = this.compass.clientWidth || 560;
    const span = Math.PI * 0.9; // visible angle
    const toX = (bearing: number) => {
      let d = bearing - (-o.camYaw);
      while (d > Math.PI) d -= Math.PI * 2;
      while (d < -Math.PI) d += Math.PI * 2;
      return Math.abs(d) > span / 2 ? null : W / 2 + (d / span) * W;
    };
    // bearing: angle clockwise from north
    const bearingTo = (x: number, z: number) => Math.atan2(x - o.px, -(z - o.pz));
    let html = '';
    const cards: [string, number][] = [['N', 0], ['NE', Math.PI / 4], ['E', Math.PI / 2], ['SE', 3 * Math.PI / 4], ['S', Math.PI], ['SW', -3 * Math.PI / 4], ['W', -Math.PI / 2], ['NW', -Math.PI / 4]];
    for (const [l, b] of cards) { const x = toX(b); if (x !== null) html += `<div class="tick ${l.length === 1 ? 'card' : ''}" style="left:${x}px">${l === 'N' ? '북' : l === 'S' ? '남' : l === 'E' ? '동' : l === 'W' ? '서' : '·'}</div>`; }
    for (let i = 0; i < 24; i++) { const x = toX((i / 24) * Math.PI * 2); if (x !== null && i % 3 !== 0) html += `<div class="tick minor" style="left:${x}px"></div>`; }
    for (const id of s.discovered) {
      const l = LOC[id]; if (!l) continue;
      const d = Math.hypot(l.x - o.px, l.z - o.pz); if (d < 15 || d > 500) continue;
      const x = toX(bearingTo(l.x, l.z)); if (x !== null) html += `<div class="marker loc" style="left:${x}px" title="${l.name}">⌂</div>`;
    }
    for (const e of o.enemies) { const x = toX(bearingTo(e.x, e.z)); if (x !== null) html += `<div class="marker enemy" style="left:${x}px">●</div>`; }
    if (o.questTarget) {
      const x = toX(bearingTo(o.questTarget.x, o.questTarget.z));
      if (x !== null) html += `<div class="marker quest" style="left:${x}px">◆</div>`;
      const d = Math.hypot(o.questTarget.x - o.px, o.questTarget.z - o.pz);
      this.questDist.textContent = d > 12 ? `${Math.round(d)}m` : '';
    } else this.questDist.textContent = '';
    this.compassTicks.innerHTML = html;

    // tracker
    this.tracker.innerHTML = (o.questText ? `<div class="qt">${esc(o.questText.title)}</div><div class="qo">${esc(o.questText.text)}</div>` : '') + `<div class="region">${esc(o.region)}</div><div class="clock">${o.clock}</div>`;

    // hotbar
    let hb = '';
    for (let i = 0; i < 4; i++) {
      const sid = s.hotbar[i];
      const sp = sid ? SPELLS[sid] : null;
      const cd = sp ? (o.cooldowns[sid!] ?? 0) / Math.max(0.01, sp.cooldown) : 0;
      const nomana = sp ? s.mp < sp.manaCost : false;
      hb += `<div class="slot ${nomana ? 'nomana' : ''}"><span class="key">${i + 1}</span>${sp ? sp.icon : ''}${cd > 0 ? `<div class="cd" style="transform:scaleY(${Math.min(1, cd)})"></div>` : ''}${sp ? `<span class="nm">${sp.name}</span>` : ''}</div>`;
    }
    const potions = s.inventory.items.filter((it) => it.kind === 'consumable' && it.potency?.hp).reduce((a, it) => a + (it.stack ?? 1), 0);
    hb += `<div class="slot"><span class="key">Q</span>❤<span class="cnt">${potions}</span><span class="nm">물약</span></div>`;
    const wIcon = o.weaponMode === 'bow' ? '🏹' : o.weaponMode === 'staff' ? '🪄' : '🗡';
    hb += `<div class="slot active"><span class="key">R</span>${wIcon}<span class="nm">무기</span></div>`;
    this.hotbar.innerHTML = hb;

    this.crosshair.className = 'crosshair' + (o.bow ? ' bow' : '');
    this.eye.classList.toggle('hidden', !o.crouching);
    if (o.crouching) {
      const iris = this.eye.querySelector('.iris') as HTMLElement;
      iris.style.opacity = String(0.15 + o.awareness * 0.85);
      iris.style.background = o.awareness >= 1 ? '#ff4a3a' : o.awareness > 0.3 ? '#ffcf4a' : '#e9dfc8';
    }
    if (o.prompt) { this.prompt.innerHTML = o.prompt; this.prompt.classList.remove('hidden'); } else this.prompt.classList.add('hidden');
    if (o.boss) { this.boss.classList.remove('hidden'); this.bossName.textContent = o.boss.name; this.bossFill.style.transform = `scaleX(${Math.max(0, o.boss.frac)})`; } else this.boss.classList.add('hidden');
    this.fpsEl.textContent = this.settings.showFps ? `${Math.round(o.fps)} fps` : '';
  }

  // ------------------------------------------------------------ world-space overlays
  beginOverlays() { this.poolUsed = 0; this.tagUsed = 0; }
  hpBar(x: number, y: number, frac: number, name: string, awareness: number, level: number) {
    let el = this.hpPool[this.poolUsed];
    if (!el) { el = h('div', 'hpbar', '<i></i><span class="nm"></span><span class="aw"></span>'); this.floaters.appendChild(el); this.hpPool.push(el); }
    this.poolUsed++;
    el.style.display = 'block';
    el.style.left = x + 'px'; el.style.top = y + 'px';
    (el.firstChild as HTMLElement).style.width = `${Math.max(0, frac) * 100}%`;
    (el.children[1] as HTMLElement).textContent = `${name}  Lv${level}`;
    (el.children[2] as HTMLElement).textContent = awareness >= 1 ? '!' : awareness > 0.25 ? '?' : '';
  }
  npcTag(x: number, y: number, name: string, role: string, quest: boolean) {
    let el = this.tagPool[this.tagUsed];
    if (!el) { el = h('div', 'npc-tag'); this.floaters.appendChild(el); this.tagPool.push(el); }
    this.tagUsed++;
    el.style.display = 'block';
    el.style.left = x + 'px'; el.style.top = y + 'px';
    el.innerHTML = `${quest ? '<span class="q">!</span>' : ''}${esc(name)}<span class="role">${esc(role)}</span>`;
  }
  endOverlays() {
    for (let i = this.poolUsed; i < this.hpPool.length; i++) this.hpPool[i].style.display = 'none';
    for (let i = this.tagUsed; i < this.tagPool.length; i++) this.tagPool[i].style.display = 'none';
  }
  floatText(x: number, y: number, text: string, cls = '') {
    const el = h('div', 'dmg ' + cls, esc(text));
    el.style.left = x + 'px'; el.style.top = y + 'px';
    this.floaters.appendChild(el);
    const dx = (Math.random() - 0.5) * 40;
    el.animate([{ transform: 'translate(-50%,-50%) scale(1.4)', opacity: 1 }, { transform: `translate(calc(-50% + ${dx}px), calc(-50% - 50px)) scale(1)`, opacity: 0 }], { duration: 1000, easing: 'ease-out' });
    setTimeout(() => el.remove(), 980);
  }

  // ------------------------------------------------------------ notifications
  notify(text: string, cls = '', life = 4) {
    const el = h('div', 'note ' + cls, text);
    el.style.setProperty('--life', `${life}s`);
    this.notes.appendChild(el);
    while (this.notes.children.length > 6) this.notes.firstChild!.remove();
    setTimeout(() => el.remove(), (life + 0.7) * 1000);
  }
  private bannerQ: [string, string][] = [];
  private bannerBusy = false;
  /** Big centered title card. Queued so two cards never overlap. */
  banner(top: string, main: string) {
    if (this.bannerQ.some(([a, b]) => a === top && b === main)) return;
    this.bannerQ.push([top, main]);
    if (!this.bannerBusy) this.nextBanner();
  }
  private nextBanner() {
    const next = this.bannerQ.shift();
    if (!next) { this.bannerBusy = false; return; }
    this.bannerBusy = true;
    const el = h('div', 'banner', `<div class="t1">${esc(next[0])}</div><div class="t2">${esc(next[1])}</div><div class="orn"></div>`);
    this.hud.appendChild(el);
    setTimeout(() => { el.remove(); this.nextBanner(); }, 4200);
  }

  // ------------------------------------------------------------ menus
  get menuOpen() { return !!this.menuEl; }

  openMenu(tab: Tab) {
    this.menuTab = tab;
    if (!this.menuEl) { this.menuEl = h('div', 'menu'); this.root.appendChild(this.menuEl); }
    this.renderMenu();
  }
  closeMenu() { this.menuEl?.remove(); this.menuEl = null; this.menuTab = null; }

  renderMenu() {
    if (!this.menuEl || !this.menuTab) return;
    const tabs: [Tab, string, string][] = [['inventory', '소지품', 'I'], ['skills', '숙련', 'K'], ['map', '지도', 'M'], ['journal', '일지', 'J'], ['settings', '설정', 'Esc']];
    const panel = h('div', 'panel');
    const tb = h('div', 'tabs');
    for (const [id, name, key] of tabs) {
      const t = h('div', 'tab' + (id === this.menuTab ? ' on' : ''), `${name}<span class="k">${key}</span>`);
      t.onclick = () => { this.menuTab = id; this.renderMenu(); };
      tb.appendChild(t);
    }
    const x = h('div', 'close-x', '✕'); x.onclick = () => this.actions.closeMenu();
    panel.append(tb, x);
    const body = h('div', 'panel-body');
    panel.appendChild(body);
    switch (this.menuTab) {
      case 'inventory': this.renderInventory(body); break;
      case 'skills': this.renderSkills(body); break;
      case 'map': this.renderMap(body); break;
      case 'journal': this.renderJournal(body); break;
      case 'settings': this.renderSettings(body); break;
    }
    this.menuEl.innerHTML = '';
    this.menuEl.appendChild(panel);
  }

  private renderInventory(body: HTMLElement) {
    const s = this.state, inv = s.inventory;
    const left = h('div', 'col inv-list');
    const filt = h('div', 'inv-filter');
    for (const [k, n] of [['all', '전체'], ['equip', '장비'], ['consumable', '소모품'], ['quest', '중요']] as const) {
      const c = h('span', 'chip' + (this.invFilter === k ? ' on' : ''), n);
      c.onclick = () => { this.invFilter = k; this.renderMenu(); };
      filt.appendChild(c);
    }
    left.appendChild(filt);
    const list = h('div', 'scroll'); list.style.flex = '1';
    const eqUids = new Set(Object.values(inv.equipped).filter(Boolean));
    const items = inv.items.filter((it) => this.invFilter === 'all' || (this.invFilter === 'equip' ? it.kind === 'equip' : this.invFilter === 'consumable' ? (it.kind === 'consumable' || it.kind === 'tome') : (it.kind === 'quest' || it.kind === 'material')));
    items.sort((a, b) => Number(eqUids.has(b.uid)) - Number(eqUids.has(a.uid)) || (a.kind > b.kind ? 1 : -1));
    if (!this.selItem && items[0]) this.selItem = items[0].uid;
    for (const it of items) {
      const row = h('div', 'item-row' + (it.uid === this.selItem ? ' sel' : ''));
      row.innerHTML = `<span class="ic">${itemIcon(it)}</span><span class="nm r-${it.rarity}">${esc(it.name)}${(it.stack ?? 1) > 1 ? ` ×${it.stack}` : ''}</span>${eqUids.has(it.uid) ? '<span class="eq">장착</span>' : ''}<span class="v">${it.value}금</span>`;
      row.onclick = () => { this.selItem = it.uid; this.renderMenu(); };
      row.ondblclick = () => { this.selItem = it.uid; if (it.kind === 'equip') eqUids.has(it.uid) ? this.actions.unequip(it.slot!) : this.actions.equip(it.uid); else this.actions.useItem(it.uid); };
      list.appendChild(row);
    }
    if (!items.length) list.appendChild(h('div', '', '<p style="color:var(--ink-faint)">비어 있다.</p>'));
    left.appendChild(list);
    left.appendChild(h('div', '', `<div class="stats-line" style="margin-top:10px"><span>소지금</span><span class="gold">${inv.gold} 금화</span></div>`));

    const mid = h('div', 'col detail scroll');
    const it = inv.items.find((i) => i.uid === this.selItem);
    if (it) {
      const { lines, compare } = this.actions.itemStatsLines(it);
      mid.innerHTML = `<div class="dn r-${it.rarity}">${itemIcon(it)} ${esc(it.name)}</div>
        <div class="dr">${RARITY_NAMES[it.rarity]} ${it.slot ? '· ' + SLOT_NAMES[it.slot] : ''} ${it.level ? '· Lv ' + it.level : ''}</div>
        <div class="ds">${lines.join('<br>')}</div>
        ${compare.length ? `<div class="ds" style="margin-top:10px;font-size:13px">${compare.join('<br>')}</div>` : ''}
        ${it.desc ? `<div class="desc">${esc(it.desc)}</div>` : ''}`;
      const btns = h('div');
      if (it.kind === 'equip') {
        const on = eqUids.has(it.uid);
        const b = h('span', 'btn', on ? '해제' : '장착'); b.onclick = () => on ? this.actions.unequip(it.slot!) : this.actions.equip(it.uid); btns.appendChild(b);
      } else if (it.kind === 'consumable' || it.kind === 'tome' || (it.kind === 'quest' && it.baseId.includes('letter'))) {
        const b = h('span', 'btn', it.kind === 'consumable' ? '사용' : '읽기'); b.onclick = () => this.actions.useItem(it.uid); btns.appendChild(b);
      }
      if (it.kind !== 'quest' && !eqUids.has(it.uid)) { const d = h('span', 'btn dim', '버리기'); d.onclick = () => this.actions.dropItem(it.uid); btns.appendChild(d); }
      mid.appendChild(btns);
    }
    const right = h('div', 'col'); right.style.width = '280px';
    right.appendChild(h('h3', '', '장비'));
    const grid = h('div', 'equip-grid');
    for (const sl of ['weapon', 'offhand', 'head', 'body', 'trinket'] as Slot[]) {
      const uid = inv.equipped[sl];
      const e = uid ? inv.items.find((i) => i.uid === uid) : null;
      const c = h('div', 'eslot interactive', `<div class="sl">${SLOT_NAMES[sl]}</div><div class="${e ? 'r-' + e.rarity : ''}">${e ? itemIcon(e) + ' ' + esc(e.name) : '—'}</div>`);
      if (e) c.onclick = () => { this.selItem = e.uid; this.renderMenu(); };
      grid.appendChild(c);
    }
    right.appendChild(grid);
    right.appendChild(h('h3', '', '능력치'));
    const st = this.statsSummary();
    for (const [k, v] of st) right.appendChild(h('div', 'stats-line', `<span>${k}</span><span>${v}</span>`));
    body.append(left, mid, right);
  }

  statsSummary: () => [string, string][] = () => [];

  private renderSkills(body: HTMLElement) {
    const p = this.state.progress;
    const wrap = h('div', 'col scroll'); wrap.style.flex = '1';
    const head = h('div', '', `<h3>LV ${p.charLevel} — 특성 포인트 ${p.perkPoints} · 능력 포인트 ${p.attrPoints}</h3>`);
    wrap.appendChild(head);
    if (p.attrPoints > 0) {
      const box = h('div', 'attr-box', '<div style="margin-bottom:6px">레벨이 올랐다. 무엇을 단련할까?</div>');
      for (const [k, n] of [['hp', `체력 +10 (${p.maxHp})`], ['mp', `마나 +10 (${p.maxMp})`], ['sp', `기력 +10 (${p.maxSp})`]] as const) {
        const b = h('span', 'btn', n); b.onclick = () => this.actions.spendAttr(k); box.appendChild(b);
      }
      wrap.appendChild(box);
    }
    const grid = h('div', 'skills-grid');
    for (const sid of SKILL_IDS) {
      const sk = p.skills[sid];
      const card = h('div', 'skill-card');
      card.innerHTML = `<div class="sh"><span class="sn">${SKILL_NAMES[sid]}</span><span class="sv">${sk.level}</span></div><div class="sx"><i style="width:${skillProgress(sk) * 100}%"></i></div><div style="font-size:12px;color:var(--ink-faint)">${skillHint(sid)}</div>`;
      for (const pk of PERKS.filter((x) => x.skill === sid)) {
        const have = p.perks.includes(pk.id);
        const can = !have && canTakePerk(p, pk.id);
        const el = h('div', 'perk ' + (have ? 'have' : can ? 'can' : 'lock'), `<span class="pi">${pk.icon}</span><div><div class="pn">${esc(pk.name)} <span style="font-size:11px;color:var(--ink-faint)">${SKILL_NAMES[sid]} ${pk.reqSkill}</span></div><div class="pd">${esc(pk.desc)}</div></div>`);
        if (can) el.onclick = () => this.actions.takePerk(pk.id);
        card.appendChild(el);
      }
      grid.appendChild(card);
    }
    wrap.appendChild(grid);
    // spells & hotbar
    const sp = h('div', 'skill-card'); sp.style.marginTop = '14px';
    sp.innerHTML = `<div class="sn" style="font-size:16px;font-weight:800">주문 · 단축칸 (숫자키)</div>`;
    for (const id of this.state.spells) {
      const s = SPELLS[id]; if (!s) continue;
      const row = h('div', 'perk have', `<span class="pi">${s.icon}</span><div style="flex:1"><div class="pn">${s.name} <span style="font-size:11px;color:var(--ink-faint)">마나 ${s.manaCost}</span></div><div class="pd">${esc(s.desc)}</div></div>`);
      const btns = h('div'); btns.style.whiteSpace = 'nowrap';
      for (let i = 0; i < 4; i++) {
        const on = this.state.hotbar[i] === id;
        const b = h('span', 'chip' + (on ? ' on' : ''), String(i + 1)); b.style.marginLeft = '4px';
        b.onclick = () => this.actions.setHotbar(i, on ? null : id);
        btns.appendChild(b);
      }
      row.appendChild(btns);
      sp.appendChild(row);
    }
    wrap.appendChild(sp);
    body.appendChild(wrap);
  }

  private buildMapBase(): HTMLCanvasElement {
    const N = 360;
    const c = document.createElement('canvas'); c.width = N; c.height = N;
    const g = c.getContext('2d')!;
    const img = g.createImageData(N, N);
    const span = PLAYABLE_HALF + 60;
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = -span + (i / N) * span * 2, z = -span + (j / N) * span * 2;
      const y = groundHeight(x, z);
      const yl = groundHeight(x - 4, z - 4);
      const shade = Math.max(-1, Math.min(1, (y - yl) * 0.18));
      const m = regionMasks(x, z);
      let r = 196, gg = 178, b = 132; // parchment
      if (m.forest > 0.4) { r = 120; gg = 132; b = 88; }
      if (m.bog > 0.45) { r = 128; gg = 122; b = 88; }
      if (m.snow > 0.4 && y > 34) { r = 225; gg = 222; b = 210; }
      if (y < 0) { r = 92; gg = 112; b = 118; }
      if (y > 95) { r = 150; gg = 140; b = 120; }
      const k = 1 + shade * 0.5;
      const o = (j * N + i) * 4;
      img.data[o] = Math.min(255, r * k); img.data[o + 1] = Math.min(255, gg * k); img.data[o + 2] = Math.min(255, b * k); img.data[o + 3] = 255;
    }
    g.putImageData(img, 0, 0);
    return c;
  }

  private renderMap(body: HTMLElement) {
    if (!this.mapBase) this.mapBase = this.buildMapBase();
    const wrap = h('div', 'map-wrap');
    const S = 620;
    const c = document.createElement('canvas'); c.width = S; c.height = S;
    const g = c.getContext('2d')!;
    g.imageSmoothingEnabled = true;
    g.drawImage(this.mapBase, 0, 0, S, S);
    // vignette & tint
    const grad = g.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S * 0.75);
    grad.addColorStop(0, 'rgba(0,0,0,0)'); grad.addColorStop(1, 'rgba(60,40,20,0.55)');
    g.fillStyle = grad; g.fillRect(0, 0, S, S);
    const span = PLAYABLE_HALF + 60;
    const toS = (x: number, z: number) => [((x + span) / (span * 2)) * S, ((z + span) / (span * 2)) * S];
    g.font = '15px "Nanum Myeongjo", serif'; g.textAlign = 'center';
    const disc = new Set(this.state.discovered);
    for (const l of LOCATIONS) {
      if (!l.discoverable) continue;
      const [sx, sy] = toS(l.x, l.z);
      const known = disc.has(l.id);
      g.fillStyle = known ? '#2a1a0a' : 'rgba(42,26,10,0.35)';
      g.beginPath(); g.arc(sx, sy, known ? 5 : 3, 0, Math.PI * 2); g.fill();
      if (known) { g.fillStyle = '#2a1a0a'; g.fillText(l.name, sx, sy - 10); }
    }
    const qt = this.actions.questTarget();
    if (qt) { const [sx, sy] = toS(qt.x, qt.z); g.fillStyle = '#c8901a'; g.font = '22px serif'; g.fillText('◆', sx, sy + 7); }
    const pp = this.actions.playerMapPos();
    const [px, py] = toS(pp.x, pp.z);
    g.save(); g.translate(px, py); g.rotate(-pp.facing + Math.PI);
    g.fillStyle = '#a3262a'; g.strokeStyle = '#fff'; g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(0, -11); g.lineTo(7, 8); g.lineTo(0, 4); g.lineTo(-7, 8); g.closePath(); g.fill(); g.stroke();
    g.restore();
    g.fillStyle = '#2a1a0a'; g.font = 'bold 20px Cinzel, serif'; g.fillText('VALDREN', S / 2, 30);
    wrap.appendChild(c);
    const legend = h('div', 'legend scroll');
    legend.appendChild(h('h3', '', '장소'));
    for (const l of LOCATIONS.filter((x) => x.discoverable)) legend.appendChild(h('div', 'li' + (disc.has(l.id) ? '' : ' undisc'), disc.has(l.id) ? `◆ ${esc(l.name)}` : '◇ 알 수 없는 장소'));
    body.append(wrap, legend);
  }

  private renderJournal(body: HTMLElement) {
    const qs = this.actions.questView();
    const list = h('div', 'col journal-list scroll');
    if (!this.selQuest && qs[0]) this.selQuest = qs[0].id;
    for (const q of qs) {
      const e = h('div', 'journal-entry' + (q.main ? ' main' : '') + (q.id === this.selQuest ? ' on' : ''), `<div class="jt">${q.main ? '◆ ' : ''}${esc(q.title)}</div><div class="js">${q.status}${this.state.quests.tracked === q.id ? ' · 추적 중' : ''}</div>`);
      e.onclick = () => { this.selQuest = q.id; this.renderMenu(); };
      list.appendChild(e);
    }
    if (!qs.length) list.appendChild(h('div', '', '<p style="color:var(--ink-faint)">아직 기록된 일이 없다.</p>'));
    const det = h('div', 'col journal-detail scroll');
    const q = qs.find((x) => x.id === this.selQuest);
    if (q) {
      det.innerHTML = `<h3>${esc(q.title)}</h3>${q.desc ? `<p style="color:var(--ink-dim)">${esc(q.desc)}</p>` : ''}` + q.objectives.map((o) => `<div class="obj ${o.done ? 'done' : ''}">◆ ${esc(o.text)}</div>`).join('');
      if (q.status === '진행 중') { const b = h('span', 'btn', this.state.quests.tracked === q.id ? '추적 중' : '추적하기'); b.onclick = () => { this.actions.track(q.id); this.renderMenu(); }; det.appendChild(b); }
    }
    body.append(list, det);
  }

  private renderSettings(body: HTMLElement) {
    const st = this.settings;
    const wrap = h('div', 'col settings scroll'); wrap.style.flex = '1';
    const seg = (label: string, key: 'quality', opts: [string, string][]) => {
      const row = h('div', 'set-row', `<span>${label}</span>`);
      const sg = h('div', 'seg');
      for (const [v, n] of opts) { const s = h('span', st[key] === v ? 'on' : '', n); s.onclick = () => { this.actions.setSetting(key, v as any); this.renderMenu(); }; sg.appendChild(s); }
      row.appendChild(sg); wrap.appendChild(row);
    };
    const range = (label: string, key: 'master' | 'music' | 'sfx' | 'sensitivity', min: number, max: number, step: number) => {
      const row = h('div', 'set-row', `<span>${label}</span>`);
      const r = document.createElement('input'); r.type = 'range'; r.min = String(min); r.max = String(max); r.step = String(step); r.value = String(st[key]);
      r.oninput = () => this.actions.setSetting(key, parseFloat(r.value));
      row.appendChild(r); wrap.appendChild(row);
    };
    seg('그래픽 품질', 'quality', [['low', '낮음'], ['medium', '중간'], ['high', '높음']]);
    range('전체 음량', 'master', 0, 1, 0.05);
    range('음악', 'music', 0, 1, 0.05);
    range('효과음', 'sfx', 0, 1, 0.05);
    range('마우스 감도', 'sensitivity', 0.3, 2.5, 0.05);
    { const row = h('div', 'set-row', '<span>FPS 표시</span>'); const sg = h('div', 'seg'); for (const v of [true, false]) { const s = h('span', st.showFps === v ? 'on' : '', v ? '켜기' : '끄기'); s.onclick = () => { this.actions.setSetting('showFps', v); this.renderMenu(); }; sg.appendChild(s); } row.appendChild(sg); wrap.appendChild(row); }
    const btns = h('div');
    const sv = h('span', 'btn', '저장하기'); sv.onclick = () => this.actions.saveGame();
    const q = h('span', 'btn dim', '타이틀로'); q.onclick = () => this.actions.quitToTitle();
    btns.append(sv, q); wrap.appendChild(btns);
    wrap.appendChild(h('div', 'controls-help', `
      <div><kbd>WASD</kbd> 이동 · <kbd>Shift</kbd> 질주</div><div><kbd>마우스</kbd> 시점 · <kbd>휠</kbd> 확대/축소</div>
      <div><kbd>좌클릭</kbd> 공격 (길게: 강공격)</div><div><kbd>우클릭</kbd> 막기 / 활 조준</div>
      <div><kbd>Space</kbd> 구르기</div><div><kbd>C</kbd> 웅크리기(은신)</div>
      <div><kbd>1-4</kbd> 주문</div><div><kbd>Q</kbd> 체력 물약</div>
      <div><kbd>E</kbd> 대화 · 줍기 · 열기</div><div><kbd>R</kbd> 무기 전환(검/활/지팡이)</div>
      <div><kbd>I</kbd> 소지품 · <kbd>K</kbd> 숙련</div><div><kbd>M</kbd> 지도 · <kbd>J</kbd> 일지</div>`));
    body.appendChild(wrap);
  }

  // ------------------------------------------------------------ dialogue
  showDialogue(speaker: string, text: string, choices: { label: string; enabled: boolean; cls?: string }[], onChoose: (i: number) => void) {
    if (!this.dialogueEl) { this.dialogueEl = h('div', 'dialogue'); this.root.appendChild(this.dialogueEl); }
    const d = this.dialogueEl;
    d.innerHTML = `<div class="spk">${esc(speaker)}</div><div class="txt"></div>`;
    const txt = d.querySelector('.txt') as HTMLElement;
    // typewriter
    let i = 0;
    const full = text;
    const tick = () => { if (!d.isConnected) return; i += 2; txt.textContent = full.slice(0, i); if (i < full.length) requestAnimationFrame(tick); };
    tick();
    choices.forEach((c, idx) => {
      const el = h('div', 'choice' + (c.enabled ? '' : ' disabled'), `<span class="n">${idx + 1}.</span>${c.label}`);
      el.onclick = () => { if (c.enabled) onChoose(idx); };
      d.appendChild(el);
    });
    txt.onclick = () => { i = full.length; txt.textContent = full; };
  }
  hideDialogue() { this.dialogueEl?.remove(); this.dialogueEl = null; }

  // ------------------------------------------------------------ shop
  showShop(title: string, stock: { item: Item; price: number }[], bag: { item: Item; price: number }[], gold: number, onBuy: (i: number) => void, onSell: (uid: string) => void, onClose: () => void) {
    if (!this.menuEl) { this.menuEl = h('div', 'menu'); this.root.appendChild(this.menuEl); }
    this.menuTab = null;
    const panel = h('div', 'panel');
    const x = h('div', 'close-x', '✕'); x.onclick = onClose;
    panel.appendChild(x);
    const body = h('div', 'panel-body'); body.style.flexDirection = 'column';
    body.appendChild(h('div', '', `<h3>${esc(title)} <span style="float:right" class="gold">${gold} 금화</span></h3>`));
    const cols = h('div', 'shop-cols');
    const c1 = h('div', 'col'); c1.appendChild(h('h3', '', '상인의 물건'));
    const l1 = h('div', 'scroll'); l1.style.flex = '1';
    stock.forEach((s, i) => {
      const row = h('div', 'item-row', `<span class="ic">${itemIcon(s.item)}</span><span class="nm r-${s.item.rarity}">${esc(s.item.name)}${(s.item.stack ?? 1) > 1 ? ' ×' + s.item.stack : ''}</span><span class="v ${s.price > gold ? '' : 'gold'}">${s.price}금</span>`);
      row.title = this.actions.itemStatsLines(s.item).lines.join('\n').replace(/<[^>]+>/g, '');
      row.onclick = () => onBuy(i);
      l1.appendChild(row);
    });
    c1.appendChild(l1);
    const c2 = h('div', 'col'); c2.appendChild(h('h3', '', '내 가방 (클릭하여 판매)'));
    const l2 = h('div', 'scroll'); l2.style.flex = '1';
    bag.forEach((s) => {
      const row = h('div', 'item-row', `<span class="ic">${itemIcon(s.item)}</span><span class="nm r-${s.item.rarity}">${esc(s.item.name)}${(s.item.stack ?? 1) > 1 ? ' ×' + s.item.stack : ''}</span><span class="v">${s.price}금</span>`);
      row.title = this.actions.itemStatsLines(s.item).lines.join('\n').replace(/<[^>]+>/g, '');
      row.onclick = () => onSell(s.item.uid);
      l2.appendChild(row);
    });
    c2.appendChild(l2);
    cols.append(c1, c2);
    body.appendChild(cols);
    panel.appendChild(body);
    this.menuEl.innerHTML = '';
    this.menuEl.appendChild(panel);
  }

  // ------------------------------------------------------------ reader / modal
  showReader(title: string, text: string, onClose: () => void) {
    const m = h('div', 'modal', `<div class="reader"><h2>${esc(title)}</h2><p>${esc(text)}</p><div style="text-align:right"><span class="btn">닫기</span></div></div>`);
    (m.querySelector('.btn') as HTMLElement).onclick = () => { m.remove(); onClose(); };
    m.onclick = (e) => { if (e.target === m) { m.remove(); onClose(); } };
    this.root.appendChild(m);
    return m;
  }

  screen(cls: string, html: string): HTMLElement {
    const el = h('div', 'screen ' + cls, html);
    this.root.appendChild(el);
    return el;
  }
}

function skillHint(s: SkillId): string {
  return ({ blade: '근접 무기로 적을 베면 오른다', archery: '화살을 적중시키면 오른다', destruction: '파괴 주문으로 피해를 주면 오른다', restoration: '치유하고 결계로 막으면 오른다', stealth: '들키지 않고 적 근처를 움직이면 오른다', speech: '설득·흥정에 성공하면 오른다', athletics: '달리고 구르면 오른다' } as Record<SkillId, string>)[s];
}

export { WORLD_HALF };
