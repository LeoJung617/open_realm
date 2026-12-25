// Exploring: the small places between the big ones, and what lies hidden at them.
// Stands every point of interest in the world (data/pois.ts), finds it when the wanderer walks in,
// and runs the four ways of uncovering what was left behind (data/secrets.ts): the survey pulse (V),
// the spade, the old inscriptions and the shrines. The rules themselves are pure (logic/secrets.ts,
// logic/survey.ts, logic/explore.ts); this file is the part that touches the scene.
import * as THREE from 'three';
import type { Game } from './game';
import type { ExtTarget } from './interact';
import type { Built } from '../models/structures';
import type { Item } from '../logic/items';
import { POIS, type PoiDef, type PoiType } from '../data/pois';
import { DIG_SITES, LORE_STONES, SHRINES, type DigSite, type LoreStone, type ShrineDef, type BoonDef } from '../data/secrets';
import { EXPLORE_TEXT } from '../data/barks';
import {
  SHOVEL_ITEM, DIG_REACH, siteVisible, digDuration, resolveDig, discoverPois, resolvePulse, passiveReveal,
  readStone, readMap, takeBoon, shrineUsed, type Found,
} from '../logic/secrets';
import { surveyMods, SENSE_REVEAL_SECONDS } from '../logic/survey';
import { revealAround } from '../logic/explore';
import { groundHeight } from '../logic/world';
import { countOf } from '../logic/inventory';
import { addCircle, resolveCircle } from './collision';
import { colored, mergeColored, matStandard, matEmissive } from '../models/materials';
import { rng } from '../models/util';
import { audio } from '../audio/audio';

/** A point-of-interest set: a small scene with its solid parts, its fires and its named spots. */
export type PoiBuilt = Built & {
  colliders: { x: number; z: number; r: number }[];
  fires: { x: number; y: number; z: number; scale: number }[];
  anchors: Record<string, THREE.Object3D>;
};
/** The models this system stands in the world (the prop set supplies them). */
export interface ExploreKit {
  poi(type: PoiType, seed: number): PoiBuilt;
  digMound(seed: number): Built;
  dugHole(seed: number): Built;
  loreStone(seed: number): Built & { glow?: THREE.Object3D };
}

type MarkKind = 'dig' | 'stone' | 'chest' | 'door';
interface Mark { kind: MarkKind; x: number; y: number; z: number; t: number; delay: number; danger: boolean; rung: boolean; beam: THREE.Mesh | null }
interface PoiRt { def: PoiDef; built: PoiBuilt; y: number; door?: { x: number; z: number } }
interface DigRt { def: DigSite; y: number; mound: Built | null; hole: Built | null; rise: number; seed: number; shown: boolean | null }
interface StoneRt { def: LoreStone; y: number; glow?: THREE.Object3D }
interface ShrineRt { def: ShrineDef; x: number; z: number; y: number }

const FOG_RADIUS = 85;
/** how fast the pulse runs outward, m/s */
const PULSE_SPEED = 30;
const MARK_COLOR: Record<MarkKind, number> = { dig: 0xffd27a, stone: 0x9fd0ff, chest: 0xffb347, door: 0xb48cff };
const DANGER_COLOR = 0xff5a4a;
/** the pulse is drawn as three thin rings that hug the ground: a bright front and two fading wakes */
const RING_SEG = 96, RING_WAKES = [0, 0.9, 1.9], RING_SHADE = [1, 0.5, 0.22];
const beamGeo = new THREE.CylinderGeometry(0.05, 0.11, 5.5, 5, 1, true).translate(0, 2.75, 0);

export class Exploring {
  g: Game;
  /** everything this system stands in the open world; put away underground */
  group = new THREE.Group();
  /** seconds until the next pulse is ready, and the full wait (for the HUD) */
  senseCd = 0;
  private senseCdMax = 1;
  private kit: ExploreKit;
  private pois: PoiRt[] = [];
  private digs: DigRt[] = [];
  private stones: StoneRt[] = [];
  private shrines: ShrineRt[] = [];
  private marks: Mark[] = [];
  private pulse: { x: number; z: number; r: number; max: number; indoor: boolean } | null = null;
  private later: { t: number; run: () => void }[] = [];
  private scanT = 0;
  private hinted = new Set<string>();
  private v = new THREE.Vector3();
  private d = new THREE.Vector3();
  private ring: THREE.LineSegments;
  private beams: THREE.Mesh[] = [];

  constructor(g: Game, kit: ExploreKit = plainExploreKit) {
    this.g = g; this.kit = kit;
    this.group.name = 'explore';
    // the pulse ring and the mark beams live outside the group: they are also seen underground
    const rg = new THREE.BufferGeometry();
    const verts = RING_SEG * 2 * RING_WAKES.length;
    const col = new Float32Array(verts * 3);
    for (let w = 0; w < RING_WAKES.length; w++) for (let i = 0; i < RING_SEG * 2; i++) col.fill(RING_SHADE[w], (w * RING_SEG * 2 + i) * 3, (w * RING_SEG * 2 + i) * 3 + 3);
    rg.setAttribute('position', new THREE.BufferAttribute(new Float32Array(verts * 3), 3));
    rg.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.ring = new THREE.LineSegments(rg, new THREE.LineBasicMaterial({ color: 0xcdf5e4, vertexColors: true, transparent: true, depthWrite: false, toneMapped: false }));
    this.ring.frustumCulled = false;
    this.ring.visible = false;
    this.ring.renderOrder = 3;
    g.engine.scene.add(this.ring);
    for (const def of POIS) this.addPoi(def);
    for (const def of DIG_SITES) this.addDig(def);
    for (const def of LORE_STONES) this.addStone(def);
    for (const def of SHRINES) this.addShrine(def);
    g.interact.providers.push((p, add) => this.targets(p, add));
  }

  // ------------------------------------------------------------------ standing things in the world
  /** Stands one place in the world. Also used by tests to add a place while the game runs. */
  addPoi(def: PoiDef): void {
    const g = this.g;
    const built = this.kit.poi(def.type, hashStr(def.id));
    const y = groundHeight(def.x, def.z), rot = def.rot ?? 0;
    built.object.position.set(def.x, y, def.z);
    built.object.rotation.y = rot;
    this.group.add(built.object);
    built.object.updateMatrixWorld(true);
    const c = Math.cos(rot), s = Math.sin(rot);
    const world = (lx: number, lz: number) => ({ x: def.x + lx * c + lz * s, z: def.z - lx * s + lz * c });
    for (const col of built.colliders) { const w = world(col.x, col.z); addCircle(w.x, w.z, col.r, 'poi'); }
    for (const f of built.fires) { const w = world(f.x, f.z); g.settle.fires.push({ x: w.x, y: y + f.y, z: w.z, scale: f.scale, lit: true }); }
    const rt: PoiRt = { def, built, y };
    if (def.dungeon) {
      // the threshold, and the spot a few steps out of it where the wanderer stands after climbing back up
      const a = built.anchors.door;
      let dx = s, dz = c, px = def.x + s * 2.4, pz = def.z + c * 2.4;
      if (a) { a.getWorldPosition(this.v); a.getWorldDirection(this.d); px = this.v.x; pz = this.v.z; const l = Math.hypot(this.d.x, this.d.z) || 1; dx = this.d.x / l; dz = this.d.z / l; }
      rt.door = { x: px, z: pz };
      g.dungeons.doors.set(def.dungeon, { x: px + dx * 2.2, z: pz + dz * 2.2, facing: Math.atan2(dx, dz) });
    }
    // nothing here moves: spare the per-frame matrix work
    built.object.traverse((o) => { o.matrixAutoUpdate = false; });
    this.pois.push(rt);
  }

  addDig(def: DigSite): void {
    // a buried thing cannot lie inside a wall: settle the spot on open ground (the data follows, so every rule agrees)
    const fix = resolveCircle(def.x, def.z, 0.9);
    if (fix.hit) { def.x = fix.x; def.z = fix.z; }
    this.digs.push({ def, y: groundHeight(def.x, def.z), mound: null, hole: null, rise: 1, seed: hashStr(def.id), shown: null });
  }

  addStone(def: LoreStone): void {
    const fix = resolveCircle(def.x, def.z, 0.7);
    if (fix.hit) { def.x = fix.x; def.z = fix.z; }
    const seed = hashStr(def.id);
    const b = this.kit.loreStone(seed);
    const y = groundHeight(def.x, def.z);
    b.object.position.set(def.x, y, def.z);
    b.object.rotation.y = (seed % 628) / 100;
    this.group.add(b.object);
    b.object.updateMatrixWorld(true);
    b.object.traverse((o) => { o.matrixAutoUpdate = false; });
    addCircle(def.x, def.z, 0.45, 'poi');
    this.stones.push({ def, y, glow: b.glow });
  }

  addShrine(def: ShrineDef): void {
    // the wanderer prays at the altar of the place the shrine belongs to, if that place has one
    let x = def.x, z = def.z;
    const at = this.pois.find((p) => p.def.id === def.poi)?.built.anchors.altar;
    if (at) { at.getWorldPosition(this.v); x = this.v.x; z = this.v.z; }
    this.shrines.push({ def, x, z, y: groundHeight(x, z) });
  }

  // ------------------------------------------------------------------ per frame
  update(dt: number, t: number): void {
    const g = this.g, st = g.state, p = g.player.pos;
    const indoor = !!st.dungeon;
    this.group.visible = !indoor;
    if (this.senseCd > 0) this.senseCd = Math.max(0, this.senseCd - dt);
    for (let i = this.later.length - 1; i >= 0; i--) { const l = this.later[i]; l.t -= dt; if (l.t <= 0) { this.later.splice(i, 1); l.run(); } }
    for (const e of g.enemies) if (e.sensedT > 0) e.sensedT -= dt;
    this.updatePulse(dt);
    this.updateMarks(dt, t);
    if (indoor) return;
    this.scanT -= dt;
    if (this.scanT <= 0) { this.scanT = 0.3; this.scan(p); }
    // fresh earth rising where a hidden thing has just been found out
    for (const r of this.digs) {
      if (r.rise >= 1 || !r.mound) continue;
      r.rise = Math.min(1, r.rise + dt * 1.6);
      r.mound.object.scale.setScalar(0.25 + 0.75 * r.rise);
      if (Math.random() < dt * 30) g.fx.dust(r.def.x, r.y, r.def.z, 1);
    }
    // an inscription nobody has read yet breathes a little light
    for (const s of this.stones) {
      if (!s.glow || !s.glow.visible) continue;
      const d = Math.hypot(s.def.x - p.x, s.def.z - p.z);
      if (d < 26 && Math.random() < dt * 2.2) g.fx.trail(s.def.x + (Math.random() - 0.5) * 0.5, s.y + 0.5 + Math.random() * 1.1, s.def.z + (Math.random() - 0.5) * 0.5, 0x9a7cff, 0.12);
    }
  }

  /** Takes what a deed found into the save: its keys, and the 탐사 it is worth. */
  private take(f: Found): void {
    const st = this.g.state;
    for (const k of f.add) if (!st.secrets.includes(k)) st.secrets.push(k);
    if (f.xp > 0) this.g.gainSurvey(f.xp);
  }

  /** Three times a second: the map's fog, places found, and which buried things show. */
  private scan(p: THREE.Vector3): void {
    const g = this.g, st = g.state;
    revealAround(st.explored, p.x, p.z, FOG_RADIUS);
    const found = discoverPois(p.x, p.z, st);
    if (found.pois.length) {
      this.take(found);
      for (const def of found.pois) this.announce(def);
    }
    // 보물 감각: what lies close shows by itself
    const mods = surveyMods(st.progress);
    if (mods.passiveSense > 0) { const pr = passiveReveal(p.x, p.z, st, mods); if (pr.add.length) this.take(pr); }
    for (const r of this.pois) r.built.object.visible = Math.hypot(r.def.x - p.x, r.def.z - p.z) < 340;
    for (const r of this.digs) {
      const d = Math.hypot(r.def.x - p.x, r.def.z - p.z);
      const dug = st.dug.includes(r.def.id);
      const shown = !dug && siteVisible(r.def, st);
      // found out while the wanderer is near: the earth is seen to stir
      if (shown && r.shown === false && d < 60) r.rise = 0;
      r.shown = shown;
      if (d > 260) { if (r.mound) r.mound.object.visible = false; if (r.hole) r.hole.object.visible = false; continue; }
      if (shown && !r.mound) r.mound = this.place(this.kit.digMound(r.seed), r);
      if (dug && !r.hole) r.hole = this.place(this.kit.dugHole(r.seed), r);
      if (r.mound) r.mound.object.visible = shown;
      if (r.hole) r.hole.object.visible = dug;
      if (shown && d < 14 && !this.hinted.has('spade') && countOf(st.inventory, SHOVEL_ITEM) <= 0) { this.hinted.add('spade'); g.ui.notify(EXPLORE_TEXT.needSpadeHint, '', 6); }
    }
    for (const s of this.stones) if (s.glow) s.glow.visible = !st.secrets.includes(`stone:${s.def.id}`);
  }

  private place(b: Built, r: DigRt): Built {
    b.object.position.set(r.def.x, r.y, r.def.z);
    b.object.rotation.y = (r.seed % 628) / 100;
    this.group.add(b.object);
    return b;
  }

  private announce(def: PoiDef): void {
    const g = this.g;
    revealAround(g.state.explored, def.x, def.z, FOG_RADIUS);
    g.ui.banner(EXPLORE_TEXT.found, def.name);
    if (def.desc) g.ui.notify(def.desc, '', 8);
    audio.play('discover', { volume: 0.8 });
    if (!this.hinted.has('sense')) { this.hinted.add('sense'); g.ui.notify(g.input.isTouch ? EXPLORE_TEXT.senseHintTouch : EXPLORE_TEXT.senseHint, '', 7); }
  }

  // ------------------------------------------------------------------ the E key
  private targets(p: THREE.Vector3, add: (t: ExtTarget) => void): void {
    const g = this.g, st = g.state;
    if (st.dungeon) return;
    for (const r of this.pois) {
      if (!r.door || !r.def.dungeon) continue;
      const d = Math.hypot(r.door.x - p.x, r.door.z - p.z);
      if (d > 3) continue;
      const name = g.dungeons.nameOf(r.def.dungeon);
      if (name) add({ d, prompt: `<b>${name}</b> — ${EXPLORE_TEXT.goDown}`, activate: () => g.dungeons.enter(r.def.dungeon!) });
    }
    for (const r of this.digs) {
      const d = Math.hypot(r.def.x - p.x, r.def.z - p.z);
      if (d > DIG_REACH || st.dug.includes(r.def.id) || !siteVisible(r.def, st)) continue;
      const spade = countOf(st.inventory, SHOVEL_ITEM) > 0;
      add({ d, prompt: spade ? `<b>${EXPLORE_TEXT.dig}</b>` : `${EXPLORE_TEXT.dig} <span class="dim">${EXPLORE_TEXT.needSpade}</span>`, activate: () => this.dig(r) });
    }
    for (const s of this.stones) {
      const d = Math.hypot(s.def.x - p.x, s.def.z - p.z);
      if (d < 2.5) add({ d, prompt: `${EXPLORE_TEXT.read} — <b>${s.def.title}</b>`, activate: () => this.read(s) });
    }
    for (const s of this.shrines) {
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d < 3.2 && !shrineUsed(s.def.id, st)) add({ d: Math.max(0.5, d - 0.6), prompt: `<b>${s.def.name}</b> — ${EXPLORE_TEXT.pray}`, activate: () => this.pray(s) });
    }
  }

  // ------------------------------------------------------------------ the spade
  private dig(r: DigRt): void {
    const g = this.g, st = g.state, p = g.player.pos;
    if (countOf(st.inventory, SHOVEL_ITEM) <= 0) { g.ui.notify(EXPLORE_TEXT.noSpade, 'warn', 4); audio.play('error'); return; }
    if (g.inCombat > 0 && g.enemies.some((e) => e.alive && e.hostile && e.awareness >= 1 && e.pos.distanceTo(p) < 18)) { g.ui.notify(EXPLORE_TEXT.notNow, 'warn', 3); audio.play('error'); return; }
    g.player.facing = Math.atan2(r.def.x - p.x, r.def.z - p.z);
    // one bite of the spade per stroke of the digging motion (it drives in a third of the way through)
    let beat = 0.3;
    g.startChannel(EXPLORE_TEXT.digging, digDuration(r.def, surveyMods(st.progress)), () => this.finishDig(r), {
      anim: 'dig',
      tick: (dt, frac) => {
        beat -= dt;
        if (beat > 0) return;
        beat = 1.1;
        audio.play('dig', { volume: 0.75 });
        g.fx.dust(r.def.x, r.y + 0.1, r.def.z, 6);
        if (r.mound) r.mound.object.scale.y = 1 - frac * 0.6;
      },
      onCancel: () => { if (r.mound) r.mound.object.scale.y = 1; },
    });
  }

  private finishDig(r: DigRt): void {
    const g = this.g, st = g.state, site = r.def;
    if (st.dug.includes(site.id)) return;
    const mods = surveyMods(st.progress);
    const out = resolveDig(site, g.rng, mods, st.relics, st.progress.charLevel);
    st.dug.push(site.id);
    if (r.mound) { r.mound.object.visible = false; r.mound.object.scale.setScalar(1); }
    if (!r.hole) r.hole = this.place(this.kit.dugHole(r.seed), r);
    r.hole.object.visible = true;
    audio.play('digFind');
    g.fx.dust(site.x, r.y + 0.1, site.z, 14);
    g.fx.burst(site.x, r.y + 0.5, site.z, 0xffd27a, 14, 2.4, 0.14, 0.7, 4);
    if (out.note) g.ui.notify(out.note, 'quest', 8);
    for (const it of out.items) g.giveItem(it);
    if (out.gold > 0) g.giveGold(out.gold);
    if (out.relic) g.giveRelic(out.relic);
    if (!out.items.length && out.gold <= 0 && !out.relic) g.ui.notify(EXPLORE_TEXT.digEmpty, '', 3);
    if (out.flag) g.setFlag(out.flag);
    g.gainSurvey(out.xp);
    if (out.ambush) {
      const id = out.ambush;
      this.later.push({ t: 0.55, run: () => this.ambush(site, r.y, id, mods.ambushDaze) });
    }
    g.save(true);
  }

  /** Something was lying on what the spade found. */
  private ambush(site: DigSite, y: number, id: string, daze: number): void {
    const g = this.g, p = g.player.pos;
    // it comes up on the far side of the hole from the wanderer
    const a = Math.atan2(site.x - p.x, site.z - p.z);
    const x = site.x + Math.sin(a) * 1.3, z = site.z + Math.cos(a) * 1.3;
    const e = g.spawnFoe(id, x, z, { tag: 'ambush', alert: daze <= 0 });
    if (!e) return;
    g.fx.dust(x, y + 0.2, z, 16);
    g.cam.addShake(0.3);
    audio.play('ambush');
    if (daze > 0) { e.dazeT = daze; e.facing = a; g.ui.notify(EXPLORE_TEXT.ambushDazed, 'warn', 4); }
    else { e.facing = a + Math.PI; g.ui.notify(EXPLORE_TEXT.ambush, 'warn', 4); g.inCombat = 4; }
  }

  // ------------------------------------------------------------------ inscriptions and shrines
  private read(s: StoneRt): void {
    const g = this.g;
    const r = readStone(s.def.id, g.state);
    if (r?.first) {
      audio.play('stoneRead');
      this.take(r);
      if (r.reveals) g.ui.notify(EXPLORE_TEXT.stonePoints, 'quest', 6);
      if (s.glow) s.glow.visible = false;
      g.save(true);
    }
    g.openReader(s.def.title, s.def.text);
  }

  private pray(s: ShrineRt): void {
    const g = this.g, p = g.player.pos;
    g.player.facing = Math.atan2(s.x - p.x, s.z - p.z);
    const boons = s.def.boons;
    g.interact.ask(s.def.name, s.def.text, [...boons.map((b) => ({ label: `<b>${b.name}</b> — ${b.desc}` })), { label: EXPLORE_TEXT.leaveShrine }], (i) => {
      const b = boons[i];
      if (b) this.boon(s, b);
    });
  }

  private boon(s: ShrineRt, b: BoonDef): void {
    const g = this.g, st = g.state;
    const r = takeBoon(s.def.id, b.id, st);
    if (!r) return;
    st.boons.push(b.id);
    this.take(r);
    audio.play('shrine');
    audio.duck(1.5);
    g.fx.heal(g.player.pos.x, g.player.pos.y, g.player.pos.z);
    g.fx.ring(s.x, s.y + 0.6, s.z, 0xffd9a0, 3.2, 50);
    g.ui.banner(EXPLORE_TEXT.boonTaken, b.name);
    g.ui.notify(b.desc, 'quest', 8);
    g.recalcStats();
    g.save(true);
  }

  // ------------------------------------------------------------------ treasure maps
  /** Reading a treasure map from the pack. False when the item is not a map. */
  useMap(it: Item): boolean {
    const g = this.g;
    const r = readMap(it.baseId, g.state);
    if (!r) return false;
    const m = r.map;
    this.take(r);
    if (r.first && !r.spent) g.ui.notify(EXPLORE_TEXT.mapMarked, 'quest', 6);
    const text = (m.intro ? `${m.intro}\n\n${m.hint}` : m.hint) + (r.spent ? `\n\n${EXPLORE_TEXT.mapSpent}` : '');
    const show = (g.ui as unknown as { showTreasureMap?: (title: string, hint: string, target: { x: number; z: number }, onClose: () => void) => void }).showTreasureMap;
    if (show) {
      const prev = g.mode;
      g.mode = 'reader';
      g.input.exitLock();
      audio.play('pageTurn');
      show.call(g.ui, m.name, text, { x: r.site.x, z: r.site.z }, () => { g.mode = prev === 'reader' ? 'play' : prev; if (g.mode === 'play') g.input.requestLock(); });
    } else g.openReader(m.name, text);
    return true;
  }

  // ------------------------------------------------------------------ the survey pulse (V)
  sense(): void {
    const g = this.g, st = g.state, p = g.player.pos;
    if (this.senseCd > 0 || g.player.dead) return;
    const mods = surveyMods(st.progress);
    const indoor = !!st.dungeon;
    // underground there is nothing buried to answer: the pulse still shows shut chests (and, with 숨은 기척, the living)
    const res = indoor ? null : resolvePulse(p.x, p.z, st, mods, g.relic.senseRadius);
    const radius = res ? res.radius : Math.max(6, mods.senseRadius * (1 + g.relic.senseRadius / 100));
    this.senseCd = this.senseCdMax = mods.senseCooldown;
    this.pulse = { x: p.x, z: p.z, r: 0.5, max: radius, indoor };
    audio.play('sense');
    let hits = 0, danger = false;
    const mark = (kind: MarkKind, x: number, z: number, isDanger = false) => {
      this.marks.push({ kind, x, y: groundHeight(x, z), z, t: SENSE_REVEAL_SECONDS, delay: Math.hypot(x - p.x, z - p.z) / PULSE_SPEED, danger: isDanger, rung: false, beam: null });
      hits++;
    };
    if (res) {
      for (const f of res.targets) {
        if (f.kind === 'door') { const door = this.pois.find((r) => r.def.id === f.id)?.door; mark('door', door?.x ?? f.x, door?.z ?? f.z); continue; }
        danger = danger || !!f.ambush;
        mark(f.kind === 'shrine' ? 'stone' : f.kind, f.x, f.z, !!f.ambush);
      }
      // what the pulse found out counts when the ring has run its course
      if (res.add.length || res.xp > 0) this.later.push({ t: Math.min(0.9, radius / PULSE_SPEED), run: () => this.take(res) });
    }
    const chests = indoor ? g.dungeons.unopened() : g.settle.chests.filter((c) => !st.openedChests.includes(c.id));
    for (const c of chests) if (Math.hypot(c.x - p.x, c.z - p.z) < radius) mark('chest', c.x, c.z);
    // 숨은 기척: what breathes inside the ring shows through walls for a while
    let foes = 0;
    if (mods.senseEnemies) for (const e of g.enemies) if (e.alive && e.hostile && Math.hypot(e.pos.x - p.x, e.pos.z - p.z) < radius) { e.sensedT = mods.senseEnemySeconds; foes++; }
    this.later.push({ t: Math.min(0.9, radius / PULSE_SPEED), run: () => {
      if (danger) g.ui.notify(EXPLORE_TEXT.senseDanger, 'warn', 5);
      else if (!hits && !foes) g.ui.notify(EXPLORE_TEXT.senseNothing, '', 2.5);
    } });
  }

  private updatePulse(dt: number): void {
    const pu = this.pulse;
    if (!pu) { this.ring.visible = false; return; }
    pu.r += PULSE_SPEED * dt;
    if (pu.r >= pu.max + RING_WAKES[RING_WAKES.length - 1]) { this.pulse = null; this.ring.visible = false; return; }
    // thin rings running outward over the lie of the land
    const pos = this.ring.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pos.array as Float32Array;
    let k = 0;
    for (const wake of RING_WAKES) {
      const r = Math.min(pu.max, Math.max(0.05, pu.r - wake));
      let px = pu.x + r, pz = pu.z, py = groundHeight(px, pz) + 0.22;
      for (let i = 1; i <= RING_SEG; i++) {
        const a = (i / RING_SEG) * Math.PI * 2;
        const x = pu.x + Math.cos(a) * r, z = pu.z + Math.sin(a) * r, y = groundHeight(x, z) + 0.22;
        arr[k++] = px; arr[k++] = py; arr[k++] = pz;
        arr[k++] = x; arr[k++] = y; arr[k++] = z;
        px = x; py = y; pz = z;
      }
    }
    pos.needsUpdate = true;
    (this.ring.material as THREE.LineBasicMaterial).opacity = Math.min(1, 1.25 * (1 - Math.min(1, pu.r / pu.max)) + 0.15);
    this.ring.visible = true;
  }

  private beamFor(m: Mark): THREE.Mesh {
    let b = this.beams.find((x) => !x.visible);
    if (!b) {
      b = new THREE.Mesh(beamGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
      b.renderOrder = 3;
      this.beams.push(b);
      this.g.engine.scene.add(b);
    }
    (b.material as THREE.MeshBasicMaterial).color.setHex(m.danger ? DANGER_COLOR : MARK_COLOR[m.kind]);
    b.position.set(m.x, m.y, m.z);
    b.visible = true;
    return b;
  }

  private updateMarks(dt: number, t: number): void {
    const g = this.g;
    for (let i = this.marks.length - 1; i >= 0; i--) {
      const m = this.marks[i];
      if (m.delay > 0) { m.delay -= dt; continue; }
      const hex = m.danger ? DANGER_COLOR : MARK_COLOR[m.kind];
      if (!m.rung) { m.rung = true; m.beam = this.beamFor(m); audio.play('senseHit', { volume: 0.55, distance: Math.hypot(m.x - g.player.pos.x, m.z - g.player.pos.z) }); g.fx.burst(m.x, m.y + 0.4, m.z, hex, 10, 1.8, 0.13, 0.5); }
      m.t -= dt;
      if (m.t <= 0) { if (m.beam) m.beam.visible = false; this.marks.splice(i, 1); continue; }
      // a thin shaft of light stands over the spot while the mark lasts, with motes climbing it
      if (m.beam) {
        const age = SENSE_REVEAL_SECONDS - m.t;
        (m.beam.material as THREE.MeshBasicMaterial).opacity = Math.min(1, age * 5) * Math.min(1, m.t / 1.5) * (0.5 + 0.12 * Math.sin(t * 5 + i));
        m.beam.scale.y = Math.min(1, age * 4);
      }
      if (Math.random() < dt * 9) g.fx.trail(m.x + Math.sin(t * 3 + i) * 0.12, m.y + 0.2 + Math.random() * 2.2, m.z + Math.cos(t * 3 + i) * 0.12, hex, 0.12);
    }
  }

  // ------------------------------------------------------------------ for the HUD
  /** 0..1 of the wait until the next pulse. */
  get senseWait(): number { return this.senseCdMax > 0 ? this.senseCd / this.senseCdMax : 0; }

  /** Marks standing right now, for the world overlay. */
  get liveMarks(): readonly Mark[] { return this.marks; }

  /** What the minimap may show as glints right now: the marks standing after a pulse. */
  hidden(): { x: number; z: number }[] {
    const out: { x: number; z: number }[] = [];
    for (const m of this.marks) if (m.delay <= 0) out.push({ x: m.x, z: m.z });
    return out;
  }
}

function hashStr(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0) % 1000003;
}

// ---------------------------------------------------------------------------------------------
// Stand-in pieces: plain blocks, used until the prop set is wired in (and in tests of this file).
export const plainExploreKit: ExploreKit = (() => {
  const box = (w: number, h: number, d: number, x: number, y: number, z: number, hex: number, ry = 0, surf: 'stone' | 'wood' | 'dirt' = 'stone') =>
    colored(new THREE.BoxGeometry(w, h, d).rotateY(ry).translate(x, y, z), hex, 0.07, 2, surf);
  const built = (geos: THREE.BufferGeometry[], w = 1, d = 1): Built => {
    const object = new THREE.Group();
    const mesh = new THREE.Mesh(mergeColored(geos), matStandard);
    mesh.castShadow = true; mesh.receiveShadow = true;
    object.add(mesh);
    return { object, footprint: { w, d } };
  };
  const anchor = (b: Built, x: number, y: number, z: number) => { const a = new THREE.Object3D(); a.position.set(x, y, z); b.object.add(a); return a; };
  return {
    poi(type, seed) {
      const r = rng(seed);
      const geos: THREE.BufferGeometry[] = [];
      const n = 4 + Math.floor(r() * 3);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2 + 0.6, d = 3.2 + r() * 1.4, h = 1.4 + r() * 1.6;
        geos.push(box(0.7 + r() * 0.5, h, 0.4 + r() * 0.3, Math.sin(a) * d, h / 2, Math.cos(a) * d - 1.5, 0x5a585c, a));
      }
      geos.push(box(2.2, 1.3, 1.6, 0, 0.65, -1.5, 0x4a484c));
      const b = built(geos, 9, 9) as PoiBuilt;
      b.colliders = [{ x: 0, z: -1.5, r: 1.4 }];
      b.fires = type === 'camp' || type === 'shrine' ? [{ x: 1.6, y: 0.2, z: 0.6, scale: 0.8 }] : [];
      b.anchors = {};
      if (type === 'barrow' || type === 'crypt' || type === 'cave') b.anchors.door = anchor(b, 0, 0, -0.6);
      if (type === 'shrine' || type === 'chapel') b.anchors.altar = anchor(b, 0, 0, 0.2);
      return b;
    },
    digMound: (seed) => { const r = rng(seed); return built([0, 1, 2, 3].map((i) => box(0.7 + r() * 0.5, 0.16 + r() * 0.14, 0.6 + r() * 0.5, (r() - 0.5) * 0.6, 0.1 + i * 0.03, (r() - 0.5) * 0.6, 0x4a3b2a, r() * 3, 'dirt')), 1.6, 1.6); },
    dugHole: (seed) => { const r = rng(seed); return built([box(1.3, 0.05, 1.1, 0, 0.03, 0, 0x0d0b09, r() * 3, 'dirt'), box(0.9, 0.35, 0.7, 1.1, 0.17, 0.2, 0x4a3b2a, r() * 3, 'dirt'), box(0.6, 0.25, 0.6, -0.9, 0.12, -0.5, 0x54432f, r() * 3, 'dirt')], 2.6, 2); },
    loreStone: () => {
      const b = built([box(0.8, 1.7, 0.35, 0, 0.85, 0, 0x5c5a60), box(1.1, 0.25, 0.6, 0, 0.12, 0, 0x4a484c)], 1.1, 0.6);
      const glow = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.9, 0.02).translate(0, 1.0, 0.19), matEmissive(0x9a6cff, 1.8));
      b.object.add(glow);
      return Object.assign(b, { glow });
    },
  };
})();
