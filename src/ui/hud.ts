/** The play HUD: vials and hotbar, compass, quest tracker, minimap, boss bar, prompt and the small states around the crosshair. */
import { glyph } from './icons';
import { uiSize } from './scale';
import { drawVial, VIAL_SIZE } from './art';
import { MiniMap, pixelArrow, pixelDot, pixelDiamond, stamp } from './mapdraw';
import { h, esc, setText, setHtml, setCss, setOn, iconId, placeGlyph } from './common';
import { charXpToNext } from '../logic/progression';
import { SPELLS } from '../data/spells';
import { LOC, CAMPS } from '../logic/world';
import { timeInfo } from '../logic/weather';
import { POIS } from '../data/pois';
import { STR, UIS } from '../data/strings';
import type { GameState, Settings } from '../game/state';

export interface HudData {
  camYaw: number; px: number; pz: number; region: string; clock: string;
  questText: { title: string; text: string } | null; questTarget: { x: number; z: number } | null;
  enemies: { x: number; z: number; elite?: boolean }[]; crouching: boolean; awareness: number; bow: boolean;
  prompt: string | null; boss: { name: string; frac: number } | null; cooldowns: Record<string, number>; fps: number; weaponMode: string;
  maxHp?: number; maxMp?: number; maxSp?: number;
  /** crown shards held, 0..3 */
  shards?: number;
  /** a timed action in progress (digging, reading): centred bar */
  channel?: { label: string; frac: number } | null;
  /** survey pulse (V): 0 = ready, 1 = just used */
  senseCd?: number;
  /** name of the underground place the wanderer is in: the minimap shows it instead of terrain */
  indoor?: string | null;
  /** buried things sensed nearby: glints on the minimap */
  hidden?: { x: number; z: number }[];
  /** t: seconds left, shown after the name when given */
  buffs?: { icon: string; label: string; t?: number }[];
}

const MM = 88;           // minimap view, interface pixels
const BAND = 264;        // compass width
const STRIP = 576;       // compass pixels per full turn
const WEATHER_GLYPH: Record<string, string> = { cloudy: 'cloud', rain: 'rain', fog: 'fog', storm: 'storm' };

interface Slot { el: HTMLElement; icon: HTMLElement; cd: HTMLElement; cdn: HTMLElement; cnt: HTMLElement }

/** buff icons that mean harm rather than a blessing */
const HARM = new Set(['fire', 'frost', 'chain']);

export class Hud {
  el: HTMLElement;
  notes: HTMLElement;
  private strip: HTMLElement; private marks: HTMLElement; private markPool: HTMLElement[] = []; private cdist: HTMLElement;
  private tracker: HTMLElement; private tqTitle: HTMLElement; private tqText: HTMLElement; private socks: HTMLElement;
  private mmCanvas: HTMLCanvasElement; private mmCtx: CanvasRenderingContext2D; private mmIndoor: HTMLElement; private mmRegion: HTMLElement; private mmClock: HTMLElement; private mmSky: HTMLElement; private mmBox: HTMLElement;
  private mini = new MiniMap();
  private boss: HTMLElement; private bossName: HTMLElement; private bossFill: HTMLElement; private bossLag: HTMLElement; private bossLagV = 1;
  private eye: HTMLElement; private eyeIcon: HTMLElement; private eyeLbl: HTMLElement;
  private crosshair: HTMLElement; private prompt: HTMLElement;
  private channel: HTMLElement; private chLabel: HTMLElement; private chFill: HTMLElement;
  private hpC: CanvasRenderingContext2D; private mpC: CanvasRenderingContext2D; private hpNum: HTMLElement; private mpNum: HTMLElement; private hpVial: HTMLElement;
  private spFill: HTMLElement; private spBar: HTMLElement; private xpFill: HTMLElement; private lvl: HTMLElement; private pip: HTMLElement;
  private slots: Slot[] = []; private senseSlot: Slot;
  private buffs: HTMLElement; private lowhp: HTMLElement; private fpsEl: HTMLElement;
  private hpLag = 1; private mpLag = 1; private lastVial = 0; private lastMini = 0; private lastT = 0;
  private poiCache: { key: string; list: { x: number; z: number; g: string }[] } = { key: '', list: [] };

  constructor(private host: { state: GameState; settings: Settings }) {
    const el = this.el = h('div', 'hud hidden');
    this.lowhp = h('div', 'lowhp');
    // compass
    const compass = h('div', 'compass');
    const band = h('div', 'cband');
    this.strip = h('div', 'cstrip');
    let s = '';
    const cards = [UIS.compass.n, UIS.compass.e, UIS.compass.s, UIS.compass.w];
    for (let rep = 0; rep < 2; rep++) for (let i = 0; i < 24; i++) {
      const x = rep * STRIP + i * (STRIP / 24);
      s += i % 6 === 0 ? `<b style="left:${x}px">${cards[i / 6]}</b>` : `<i class="${i % 3 === 0 ? 'mid' : ''}" style="left:${x}px"></i>`;
    }
    this.strip.innerHTML = s;
    this.marks = h('div', 'cmarks');
    band.append(this.strip);
    this.cdist = h('div', 'cdist');
    compass.append(band, this.marks, h('div', 'cneedle'), this.cdist);
    // quest tracker
    this.tracker = h('div', 'tracker');
    this.tqTitle = h('div', 'tq-title'); this.tqText = h('div', 'tq-text'); this.socks = h('div', 'socks');
    const tbody = h('div', 'tq-body'); tbody.append(this.tqTitle, this.tqText);
    const trow = h('div', 'tq-row', glyph('quest')); trow.appendChild(tbody);
    this.tracker.append(trow, this.socks);
    // minimap
    this.mmBox = h('div', 'mm');
    this.mmCanvas = document.createElement('canvas'); this.mmCanvas.width = this.mmCanvas.height = MM;
    this.mmCtx = this.mmCanvas.getContext('2d')!; this.mmCtx.imageSmoothingEnabled = false;
    this.mmIndoor = h('div', 'mm-indoor hidden');
    const frame = h('div', 'mm-frame'); frame.append(this.mmCanvas, this.mmIndoor, h('span', 'mm-n', UIS.north));
    this.mmRegion = h('div', 'mm-region'); this.mmClock = h('span', 'mm-clock'); this.mmSky = h('span', 'mm-sky');
    const foot = h('div', 'mm-foot'); foot.append(this.mmSky, this.mmClock);
    this.mmBox.append(frame, this.mmRegion, foot);
    this.notes = h('div', 'notes');
    // boss
    this.boss = h('div', 'boss hidden');
    this.bossName = h('div', 'bn'); this.bossLag = h('i', 'lag'); this.bossFill = h('i', 'fill');
    const bb = h('div', 'bbar'); bb.append(this.bossLag, this.bossFill, h('i', 'ticks'));
    const brow = h('div', 'brow', glyph('boss')); brow.append(bb); brow.insertAdjacentHTML('beforeend', glyph('boss'));
    this.boss.append(this.bossName, brow);
    // centre states
    this.eye = h('div', 'eye hidden'); this.eyeIcon = h('span', 'eye-i'); this.eyeLbl = h('span', 'eye-l'); this.eye.append(this.eyeIcon, this.eyeLbl);
    this.crosshair = h('div', 'crosshair', '<i></i><i></i><i></i><i></i><b></b>');
    this.prompt = h('div', 'prompt hidden');
    this.channel = h('div', 'channel hidden'); this.chLabel = h('div', 'ch-l'); this.chFill = h('i', 'fill');
    const chb = h('div', 'ch-b'); chb.appendChild(this.chFill); this.channel.append(this.chLabel, chb);
    // belt: vials and hotbar
    const belt = h('div', 'belt');
    const vial = (cls: string): [HTMLElement, CanvasRenderingContext2D, HTMLElement] => {
      const v = h('div', 'vial ' + cls); const c = document.createElement('canvas'); c.width = VIAL_SIZE.w; c.height = VIAL_SIZE.h;
      const n = h('span', 'num'); v.append(c, n); return [v, c.getContext('2d')!, n];
    };
    const [hv, hc, hn] = vial('hp'); const [mv, mc, mn] = vial('mp');
    this.hpVial = hv; this.hpC = hc; this.mpC = mc; this.hpNum = hn; this.mpNum = mn;
    const deck = h('div', 'deck');
    this.spBar = h('div', 'spbar'); this.spFill = h('i', 'fill'); this.spBar.appendChild(this.spFill);
    const row = h('div', 'slots');
    this.lvl = h('div', 'lvl'); this.pip = h('div', 'pip hidden', glyph('star') + '<span>K</span>');
    const lw = h('div', 'lvl-wrap'); lw.append(this.lvl, this.pip); row.appendChild(lw);
    const mkSlot = (key: string, cls = ''): Slot => {
      const e = h('div', 'slot hs ' + cls); const icon = h('span', 'ic'); const cd = h('i', 'cd'); const cdn = h('span', 'cdn'); const cnt = h('span', 'cnt');
      e.append(icon, cd, cdn, cnt, h('span', 'kc', key)); row.appendChild(e);
      return { el: e, icon, cd, cdn, cnt };
    };
    for (let i = 0; i < 4; i++) this.slots.push(mkSlot(String(i + 1), i === 3 ? 'gap' : ''));
    this.slots.push(mkSlot('Q')); this.slots.push(mkSlot('R'));
    this.senseSlot = mkSlot('V', 'hidden');
    const xp = h('div', 'xpbar'); this.xpFill = h('i', 'fill'); xp.appendChild(this.xpFill);
    deck.append(this.spBar, row, xp);
    this.buffs = h('div', 'buffs');
    deck.appendChild(this.buffs);
    belt.append(hv, deck, mv);
    this.fpsEl = h('div', 'fps');
    el.append(this.lowhp, compass, this.tracker, this.mmBox, this.notes, this.boss, this.eye, this.crosshair, this.prompt, this.channel, belt, this.fpsEl);
  }

  private mark(i: number): HTMLElement {
    let m = this.markPool[i];
    if (!m) { m = h('i', 'cm'); this.marks.appendChild(m); this.markPool.push(m); }
    return m;
  }

  update(o: HudData): void {
    const s = this.host.state, p = s.progress;
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, Math.max(0, now - this.lastT)); this.lastT = now;
    const maxHp = o.maxHp ?? p.maxHp, maxMp = o.maxMp ?? p.maxMp, maxSp = o.maxSp ?? p.maxSp;
    const hpF = Math.max(0, Math.min(1, s.hp / maxHp)), mpF = Math.max(0, Math.min(1, s.mp / maxMp)), spF = Math.max(0, Math.min(1, s.sp / maxSp));

    // ---- vials (repainted about 14 times a second)
    this.hpLag = Math.max(hpF, this.hpLag - dt * 0.45); this.mpLag = Math.max(mpF, this.mpLag - dt * 0.6);
    if (now - this.lastVial > 0.07) {
      this.lastVial = now;
      drawVial(this.hpC, 'hp', hpF, this.hpLag, now); drawVial(this.mpC, 'mp', mpF, this.mpLag, now);
    }
    setText(this.hpNum, String(Math.ceil(s.hp))); setText(this.mpNum, String(Math.ceil(s.mp)));
    const low = hpF < 0.28 && s.hp > 0;
    setOn(this.hpVial, 'low', low); setOn(this.lowhp, 'on', low);
    setCss(this.spFill, 'width', Math.round(spF * 100) + '%'); setOn(this.spBar, 'out', spF < 0.12);
    setCss(this.xpFill, 'width', Math.round(Math.min(1, p.charXp / charXpToNext(p.charLevel)) * 100) + '%');
    setText(this.lvl, String(p.charLevel));
    setOn(this.pip, 'hidden', p.perkPoints + p.attrPoints <= 0);

    // ---- hotbar (icons at twice the size, except on short screens where the belt is the small one)
    const big = uiSize().h >= 440;
    const gs = big ? { scale: 2 } : {};
    const cdH = big ? 34 : 18;
    for (let i = 0; i < 4; i++) {
      const sl = this.slots[i], sid = s.hotbar[i], sp = sid ? SPELLS[sid] : null;
      setHtml(sl.icon, sp ? glyph(iconId(sp.icon, sp.id), gs) : '');
      const left = sp ? (o.cooldowns[sid!] ?? 0) : 0;
      const cd = sp ? Math.min(1, left / Math.max(0.01, sp.cooldown)) : 0;
      setCss(sl.cd, 'height', Math.round(cd * cdH) + 'px'); setCss(sl.cd, 'display', cd > 0 ? 'block' : 'none');
      setText(sl.cdn, left > 0.95 ? String(Math.ceil(left)) : '');
      setOn(sl.el, 'nomana', !!sp && s.mp < sp.manaCost);
      setOn(sl.el, 'empty', !sp);
    }
    let potions = 0;
    for (const it of s.inventory.items) if (it.kind === 'consumable' && it.potency?.hp) potions += it.stack ?? 1;
    const ps = this.slots[4];
    setHtml(ps.icon, glyph('potion_hp', gs)); setText(ps.cnt, String(potions)); setOn(ps.el, 'empty', potions === 0);
    setHtml(this.slots[5].icon, glyph(o.weaponMode === 'bow' ? 'bow' : o.weaponMode === 'staff' ? 'staff' : 'sword', gs));
    setOn(this.senseSlot.el, 'hidden', o.senseCd === undefined);
    if (o.senseCd !== undefined) {
      setHtml(this.senseSlot.icon, glyph('sense', gs));
      const sc = Math.max(0, Math.min(1, o.senseCd));
      setCss(this.senseSlot.cd, 'height', Math.round(sc * cdH) + 'px'); setCss(this.senseSlot.cd, 'display', sc > 0 ? 'block' : 'none');
    }
    const bf = o.buffs ?? [];
    // what clings to the wanderer (fire, cold, webs) is marked in red with its name; boons are plain gold-rimmed icons
    const left = (t?: number) => (t !== undefined && t > 0 ? `<b class="bt">${Math.ceil(t)}</b>` : '');
    setHtml(this.buffs, bf.map((b) => (HARM.has(b.icon)
      ? `<span class="buff bad">${glyph(iconId(b.icon))}<em>${esc(b.label)}</em>${left(b.t)}</span>`
      : `<span class="buff">${glyph(iconId(b.icon))}${left(b.t)}</span>`)).join(''));

    // ---- compass
    const camB = -o.camYaw;
    const TAU = Math.PI * 2;
    const xs = ((camB / TAU) * STRIP % STRIP + STRIP) % STRIP;
    setCss(this.strip, 'transform', `translateX(${-Math.round(((xs - BAND / 2) % STRIP + STRIP) % STRIP)}px)`);
    const toX = (bearing: number): number | null => {
      let d = bearing - camB;
      while (d > Math.PI) d -= TAU;
      while (d < -Math.PI) d += TAU;
      const x = Math.round(BAND / 2 + (d / TAU) * STRIP);
      return x < 8 || x > BAND - 8 ? null : x;
    };
    const bearingTo = (x: number, z: number) => Math.atan2(x - o.px, -(z - o.pz));
    let used = 0;
    const put = (x: number | null, cls: string, html: string) => {
      if (x === null) return;
      const m = this.mark(used++);
      setCss(m, 'display', 'block'); setCss(m, 'left', x + 'px');
      const key = cls + '|' + html; const a = m as HTMLElement & { _k?: string };
      if (a._k !== key) { a._k = key; m.className = 'cm ' + cls; m.innerHTML = html; }
    };
    for (const id of s.discovered) {
      const l = LOC[id]; if (!l) continue;
      const gl = placeGlyph(id); if (!gl) continue;
      const d = Math.hypot(l.x - o.px, l.z - o.pz); if (d < 15 || d > 500) continue;
      put(toX(bearingTo(l.x, l.z)), 'loc', glyph(gl));
    }
    for (const e of o.enemies) put(toX(bearingTo(e.x, e.z)), e.elite ? 'foe elite' : 'foe', '');
    if (o.questTarget) {
      put(toX(bearingTo(o.questTarget.x, o.questTarget.z)), 'quest', glyph('quest'));
      const d = Math.hypot(o.questTarget.x - o.px, o.questTarget.z - o.pz);
      setText(this.cdist, d > 12 ? UIS.metres(Math.round(d)) : '');
    } else setText(this.cdist, '');
    for (let i = used; i < this.markPool.length; i++) setCss(this.markPool[i], 'display', 'none');

    // ---- quest tracker
    setText(this.tqTitle, o.questText ? o.questText.title : '');
    setText(this.tqText, o.questText ? o.questText.text : UIS.noQuest);
    setOn(this.tracker, 'idle', !o.questText);
    const shards = o.shards ?? ((s.flags.shard1 ? 1 : 0) + (s.flags.shard2 ? 1 : 0) + (s.flags.shard3 ? 1 : 0));
    setHtml(this.socks, [0, 1, 2].map((i) => `<span class="sock ${i < shards ? 'full' : ''}">${glyph(i < shards ? 'shard' : 'sock')}</span>`).join('') + `<span class="sock-l">${UIS.shards} ${shards}/3</span>`);

    // ---- minimap
    const [regionName] = o.region.split(' · ');
    setText(this.mmRegion, o.indoor ? o.indoor : regionName);
    setText(this.mmClock, o.clock);
    const night = timeInfo(s.dayTime).isNight;
    setHtml(this.mmSky, glyph(night ? 'moon' : 'sun') + (WEATHER_GLYPH[s.weather] ? glyph(WEATHER_GLYPH[s.weather]) : ''));
    setOn(this.mmIndoor, 'hidden', !o.indoor);
    if (o.indoor) setHtml(this.mmIndoor, `${glyph('stairs')}<span>${UIS.underground}</span>`);
    if (now - this.lastMini > 0.05) { this.lastMini = now; this.paintMini(o, now); }

    // ---- boss
    setOn(this.boss, 'hidden', !o.boss);
    if (o.boss) {
      const f = Math.max(0, Math.min(1, o.boss.frac));
      this.bossLagV = Math.max(f, Math.min(this.bossLagV, 1) - dt * 0.25);
      setText(this.bossName, o.boss.name);
      setCss(this.bossFill, 'width', Math.round(f * 100) + '%'); setCss(this.bossLag, 'width', Math.round(this.bossLagV * 100) + '%');
    } else this.bossLagV = 1;

    // ---- centre
    setOn(this.crosshair, 'bow', o.bow);
    setOn(this.eye, 'hidden', !o.crouching);
    if (o.crouching) {
      const st = o.awareness >= 1 ? 2 : o.awareness > 0.3 ? 1 : 0;
      setHtml(this.eyeIcon, glyph(['eye_closed', 'eye_half', 'eye_open'][st]));
      setText(this.eyeLbl, [STR.hidden, STR.caution, STR.detected][st]);
      setCss(this.eye, '--aw', String(st));
      this.eye.dataset.st = String(st);
    }
    setOn(this.prompt, 'hidden', !o.prompt);
    if (o.prompt) setHtml(this.prompt, `<div class="pbox">${o.prompt}</div>`);
    setOn(this.channel, 'hidden', !o.channel);
    if (o.channel) { setText(this.chLabel, o.channel.label); setCss(this.chFill, 'width', Math.round(Math.max(0, Math.min(1, o.channel.frac)) * 100) + '%'); }
    setText(this.fpsEl, this.host.settings.showFps ? `${Math.round(o.fps)} fps` : '');
  }

  private pois(): { x: number; z: number; g: string }[] {
    const s = this.host.state;
    const key = s.secrets.length + '|' + s.discovered.length + '|' + POIS.length;
    if (this.poiCache.key === key) return this.poiCache.list;
    const list: { x: number; z: number; g: string }[] = [];
    for (const id of s.discovered) { const l = LOC[id], g = placeGlyph(id); if (l && g) list.push({ x: l.x, z: l.z, g }); }
    for (const id of CAMPS) { const l = LOC[id]; if (l && !s.discovered.includes(id)) list.push({ x: l.x, z: l.z, g: 'campfire' }); }
    const found = new Set(s.secrets);
    for (const p of POIS) if (found.has('poi:' + p.id)) list.push({ x: p.x, z: p.z, g: 'poi_' + p.type });
    this.poiCache = { key, list };
    return list;
  }

  private paintMini(o: HudData, now: number): void {
    const g = this.mmCtx;
    if (o.indoor) { g.fillStyle = '#0c0a10'; g.fillRect(0, 0, MM, MM); return; }
    const to = this.mini.draw(g, MM, o.px, o.pz);
    const inView = (x: number, y: number, pad = 0) => x >= pad && y >= pad && x < MM - pad && y < MM - pad;
    for (const p of this.pois()) { const [x, y] = to(p.x, p.z); if (inView(x, y, -8)) stamp(g, p.g, x, y); }
    for (const hd of o.hidden ?? []) {
      const [x, y] = to(hd.x, hd.z); if (!inView(x, y)) continue;
      const on = Math.floor(now * 4 + x) % 3;
      g.fillStyle = on === 0 ? '#fff6c8' : '#e0c068';
      g.fillRect(x, y, 1, 1);
      if (on === 0) { g.fillRect(x - 1, y, 3, 1); g.fillRect(x, y - 1, 1, 3); }
    }
    for (const e of o.enemies) { const [x, y] = to(e.x, e.z); if (inView(x, y, 1)) pixelDot(g, x, y, 1, '#e85242', e.elite ? '#e0c068' : '#050408'); }
    if (o.questTarget) {
      let [x, y] = to(o.questTarget.x, o.questTarget.z);
      const out = !inView(x, y, 4);
      if (out) { // slide along the rim towards it
        const dx = x - MM / 2, dy = y - MM / 2, k = (MM / 2 - 5) / Math.max(Math.abs(dx), Math.abs(dy));
        x = Math.round(MM / 2 + dx * k); y = Math.round(MM / 2 + dy * k);
      }
      if (!out || Math.floor(now * 2) % 2 === 0) pixelDiamond(g, x, y, out ? 2 : 3, '#e0c068');
    }
    pixelArrow(g, MM / 2, MM / 2, -o.camYaw, 5, '#f6eed6');
  }
}
