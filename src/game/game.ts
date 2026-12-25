import * as THREE from 'three';
import { Engine } from '../core/engine';
import { Input } from '../core/input';
import { ThirdPersonCamera } from './camera';
import { UI, type UIActions } from '../ui/ui';
import { SkySystem } from '../world/sky';
import { createTerrain } from '../world/terrain';
import { createWater } from '../world/water';
import { Vegetation } from '../world/vegetation';
import { GrassSystem } from '../world/grass';
import { buildSettlements, type Settlements } from '../world/settlements';
import { FX } from '../fx/particles';
import { bodyFxWarmup } from '../fx/bodyfx';
import { Portraits } from './portrait';
import { Dungeons } from './dungeon';
import { Exploring, plainExploreKit } from './explore';
import { createDigMound, createDugHole, createLoreStone } from '../models/props';
import { createCryptKit } from '../models/cryptkit';
import { relicStats } from '../logic/secrets';
import { AIL_TEXT, AIL_NAMES, ELITE_TEXT, SPLIT_TEXT } from '../data/barks';
import { rollElite, splitStats, elitesById } from '../logic/elites';
import type { Touch } from './combat';
import { SHRINES } from '../data/secrets';
import { gainSurveyXp, SURVEY_NAME, SURVEY_XP } from '../logic/survey';
import { RELIC_MAP, type RelicMods } from '../data/relics';
import { Player } from '../entities/player';
import { Npc, NPCS } from '../entities/npc';
import { Enemy } from '../entities/enemy';
import { createState, DEFAULT_SETTINGS, type GameState, type Settings } from './state';
import { LOC, LOCATIONS, regionAt, groundHeight, CAMPS, regionMasks } from '../logic/world';
import { createRng, type Rng } from '../logic/rng';
import { gainSkillXp, spendAttr, SKILL_NAMES, type SkillId } from '../logic/progression';
import { takePerk, perkMods, getPerk, type PerkMods } from '../logic/perks';
import { aggregateStats, makeItem, generateItem, rollLoot, type Item, type Stats, type Rarity, RARITY_NAMES, itemValue } from '../logic/items';
import { addItem, equip, unequip, removeItem, equippedItems, findItem, countOf, isEquipped } from '../logic/inventory';
import { weatherEffects, nextWeather, timeInfo, clockString, WEATHER_INTERVAL, WEATHER_NAMES } from '../logic/weather';
import { staminaCost, STAMINA_REGEN, MANA_REGEN } from '../logic/combat';
import { audio } from '../audio/audio';
import { SPELLS } from '../data/spells';
import { ENEMIES } from '../data/enemies';
import { SPAWNS, BOSSES, type SpawnPoint } from './spawns';
import { Combat } from './combat';
import { updateAI, HABITS } from './ai';
import { Interactions } from './interact';
import { FireSystem } from './fire';
import { Pickups } from './pickups';
import { saveGame, loadGame, hasSave, deleteSave } from './persistence';
import { questApi } from './quests';
import { shardCount } from '../logic/quests';
import { queryNear } from './collision';
import { setSurfaceDetail, updateSurfaceLighting } from '../models/materials';
import { LightPool } from '../world/lightpool';

export type Mode = 'loading' | 'title' | 'story' | 'play' | 'dialogue' | 'menu' | 'shop' | 'reader' | 'dead' | 'ending';

const DAY_SECONDS = 720; // 12 real minutes per in-game day

/** The colour each keeper underground is lit by. */
const KEEPER_GLOW: Record<string, number> = { cryptGuardian: 0xff8a3a, lampKeeper: 0xffb24a, tombWarden: 0x9fd8ff };

/** Spawn tags that never rise with a name. */
const NO_ELITE_TAGS = new Set(['summon', 'opening', 'split', 'den_pup']);

export class Game {
  engine: Engine;
  input: Input;
  cam: ThirdPersonCamera;
  ui: UI;
  sky!: SkySystem;
  water!: ReturnType<typeof createWater>;
  veg!: Vegetation;
  grass!: GrassSystem;
  settle!: Settlements;
  fx!: FX;
  player!: Player;
  npcs: Npc[] = [];
  enemies: Enemy[] = [];
  state: GameState = createState();
  settings: Settings = { ...DEFAULT_SETTINGS };
  rng: Rng = createRng(Date.now() & 0xffff);
  mode: Mode = 'loading';
  combat!: Combat;
  interact!: Interactions;
  fire!: FireSystem;
  pickups!: Pickups;
  stats!: Stats;
  mods!: PerkMods;
  cooldowns: Record<string, number> = {};
  spawnState = new Map<string, { alive: Enemy[]; deadAt: number }>();
  time = 0;
  weatherFx = { rain: 0, fog: 0, wind: 0.3 };
  shardObjs: Partial<Record<1 | 2 | 3, THREE.Object3D>> = {};
  maxAwareness = 0;
  inCombat = 0;
  lastRegion = '';
  autosaveT = 0;
  titleOrbit = 0;
  hints = new Set<string>();
  bossTarget: Enemy | null = null;
  wardT = 0;
  ward = 0;
  slowMo = 1;
  /** seconds (real time) the world still stands almost still after a landed hit */
  hitstopT = 0;
  /** a deed that takes time and holds the wanderer in place (digging, praying); moving or being struck breaks it */
  channel: Channel | null = null;
  private musicMood = '';
  lantern = new THREE.PointLight(0xffb070, 0, 16, 1.4);
  /** One light that stands with whatever keeps a place underground, so it is seen by its own glow (always in the scene: no shader rebuilds). */
  keeperLight = new THREE.PointLight(0xff8a3a, 0, 10, 1.6);
  lightPool!: LightPool;
  portraits!: Portraits;
  dungeons!: Dungeons;
  explore!: Exploring;
  private terrain!: THREE.Object3D;
  private fading = false;
  private surfRad = new THREE.Color();
  private surfRim = new THREE.Color();

  constructor() {
    const app = document.getElementById('app')!;
    this.engine = new Engine(app);
    this.input = new Input(this.engine.renderer.domElement);
    this.input.isTouch = matchMedia('(pointer: coarse)').matches;
    this.cam = new ThirdPersonCamera(this.engine.camera);
    this.ui = new UI();
    (window as any).__game = this;
    (window as any).__engine = this.engine;
    (window as any).__debug = { queryNear, makeItem, generateItem, rollLoot, HABITS, ENEMIES, elitesById };
  }

  // ===================================================================== setup
  async init(progress: (f: number, label: string) => Promise<void>) {
    const scene = this.engine.scene;
    await progress(0.05, '대지를 빚는 중');
    this.terrain = createTerrain();
    scene.add(this.terrain);
    this.sky = new SkySystem(scene);
    this.water = createWater();
    scene.add(this.water.mesh);
    await progress(0.3, '숲을 키우는 중');
    this.veg = new Vegetation();
    scene.add(this.veg.group);
    this.grass = new GrassSystem();
    scene.add(this.grass.group);
    await progress(0.55, '마을을 세우는 중');
    this.settle = buildSettlements();
    scene.add(this.settle.group);
    this.fx = new FX();
    scene.add(this.fx.group);
    await progress(0.75, '사람들을 깨우는 중');
    this.player = new Player();
    scene.add(this.player.root);
    scene.add(this.lantern);
    scene.add(this.keeperLight);
    this.lightPool = new LightPool(scene, 6);
    this.portraits = new Portraits(this.engine, this.sky);
    for (const d of NPCS) { const n = new Npc(d); this.npcs.push(n); scene.add(n.root); }
    this.combat = new Combat(this);
    this.interact = new Interactions(this);
    this.fire = new FireSystem(this);
    this.pickups = new Pickups(this);
    this.dungeons = new Dungeons(this, createCryptKit);
    await progress(0.85, '옛 자리를 세우는 중');
    // the prop set's own mound, hole and carved stone; the places themselves still use plain stand-ins
    this.explore = new Exploring(this, { ...plainExploreKit, digMound: createDigMound, dugHole: createDugHole, loreStone: createLoreStone });
    scene.add(this.explore.group);
    this.ui.bind(this.state, this.settings, this.uiActions());
    this.ui.statsSummary = () => this.statsSummary();
    this.loadSettings();
    this.applySettings();
    await progress(0.95, '불을 지피는 중');
    this.engine.onUpdate((dt, t) => this.update(dt, t));
    this.player.placeAt(LOC.ashford.x, LOC.ashford.z + 60);
    const warm = bodyFxWarmup();
    scene.add(warm);
    await this.warmShaders();
    scene.remove(warm);
  }

  /**
   * Compiles every shader the scene needs before it is first drawn, in parallel where the browser
   * supports it. Programs depend on the render target (the scene is drawn into a linear HDR target,
   * not the canvas), so the compile must run with that target bound or it builds unused variants.
   */
  warmShaders(): Promise<void> {
    const r = this.engine.renderer;
    const prev = r.getRenderTarget();
    r.setRenderTarget(this.engine.sceneAO.sceneRT);
    const done = r.compileAsync(this.engine.scene, this.engine.camera);
    r.setRenderTarget(prev);
    return done.then(() => undefined, () => undefined);
  }

  start() { this.engine.start(); }

  // ===================================================================== state helpers
  recalcStats() {
    this.stats = aggregateStats(equippedItems(this.state.inventory));
    this.mods = perkMods(this.state.progress.perks);
    const p = this.state.progress;
    // relics and shrine boons sit on top of what is worn; a boon's price may pull a number down, never below a floor
    const rl = this.relic = relicStats(this.state.relics, this.state.boons);
    for (const k of ['armor', 'moveSpeed', 'critChance', 'lifeSteal', 'spellPower', 'stealth', 'manaRegen'] as const) this.stats[k] = (this.stats[k] ?? 0) + rl[k];
    this.stats.armor = Math.max(0, this.stats.armor);
    this.stats.critChance = Math.max(0, this.stats.critChance);
    this.stats.lifeSteal = Math.max(0, this.stats.lifeSteal);
    this.maxHp = Math.max(30, p.maxHp + (this.stats.maxHp ?? 0) + rl.maxHp);
    this.maxMp = Math.max(10, p.maxMp + (this.stats.maxMp ?? 0) + rl.maxMp);
    this.maxSp = Math.max(30, p.maxSp + (this.stats.maxSp ?? 0) + rl.maxSp);
    this.player.rollBonus = Math.max(0, rl.rollIFrames);
    const w = this.stats.weapon;
    this.player.weaponMode = w === 'bow' ? 'bow' : w === 'staff' ? 'staff' : 'melee';
    this.baseSpeed = 1 + (this.stats.moveSpeed ?? 0) / 100;
    this.player.speedMult = this.baseSpeed;
    // visuals
    const inv = this.state.inventory;
    const wItem = inv.equipped.weapon ? findItem(inv, inv.equipped.weapon) : null;
    this.player.rig.setWeapon((w ?? 'none') as any, wItem?.tint);
    const sh = inv.equipped.offhand ? findItem(inv, inv.equipped.offhand) : null;
    this.player.rig.setShield(!!sh, sh?.tint);
    const body = inv.equipped.body ? findItem(inv, inv.equipped.body) : null;
    const head = inv.equipped.head ? findItem(inv, inv.equipped.head) : null;
    this.player.rig.setColors({
      armor: body?.baseId === 'plate_armor' ? 'plate' : body ? 'leather' : 'cloth',
      helmet: head ? (head.baseId === 'iron_helm' ? 'helm' : 'hood') : 'none',
      tunic: body?.tint ?? (body ? 0x5a4632 : 0x6b4a2e),
    });
    this.state.hp = Math.min(this.state.hp, this.maxHp);
    this.state.mp = Math.min(this.state.mp, this.maxMp);
    this.state.sp = Math.min(this.state.sp, this.maxSp);
  }
  maxHp = 100; maxMp = 60; maxSp = 100;
  /** the lasting effects of the relics held and the shrine boons taken, summed */
  relic: Required<RelicMods> = relicStats([], []);

  gainXp(skill: SkillId, amount: number) {
    const r = gainSkillXp(this.state.progress, skill, amount);
    for (const su of r.skillUps) {
      this.ui.notify(`<b>${SKILL_NAMES[su.skill]}</b> 숙련이 <b>${su.level}</b>(으)로 올랐다`, 'skill');
      audio.play('skillUp', { volume: 0.7 });
    }
    if (r.levelUps > 0) {
      this.ui.banner('레벨 업', `레벨 ${this.state.progress.charLevel}`);
      this.ui.notify(`특성을 고를 수 있다 — <b>K</b>`, 'level', 6);
      audio.play('levelUp');
      audio.duck(2);
      this.fx.heal(this.player.pos.x, this.player.pos.y, this.player.pos.z);
    }
    if (r.skillUps.length || r.levelUps) this.recalcStats();
  }

  giveItem(item: Item, silent = false) {
    addItem(this.state.inventory, item);
    this.state.stats.itemsFound++;
    if (!silent) {
      const cls = item.kind === 'equip' ? `loot ${item.rarity}` : 'loot';
      this.ui.notify(`<span class="r-${item.rarity}">${item.name}</span>${(item.stack ?? 1) > 1 ? ' ×' + item.stack : ''} 획득`, cls);
      audio.play('pickup', { volume: 0.6 });
    }
    questApi.onItem(this, item.baseId);
  }
  /** Gold found in the world (drops, chests, holes): relics and boons may make the wanderer find more of it. */
  giveGold(n: number) {
    n = Math.max(1, Math.round(n * Math.max(0.2, 1 + this.relic.goldFind / 100)));
    this.state.inventory.gold += n;
    this.state.stats.goldEarned += n;
    this.ui.notify(`금화 <span class="gold">${n}</span>`, 'loot', 2.5);
    audio.play('gold', { volume: 0.6 });
  }

  /** Starts a timed deed. The wanderer stands still until it ends; `tick` runs every frame with progress 0..1. */
  startChannel(label: string, dur: number, onDone: () => void, o: { onCancel?: () => void; tick?: (dt: number, frac: number) => void; anim?: 'interact' | 'dig' } = {}) {
    this.cancelChannel();
    this.channel = { label, t: 0, dur: Math.max(0.1, dur), onDone, onCancel: o.onCancel, tick: o.tick, anim: o.anim ?? 'interact' };
    this.player.crouching = false;
  }
  cancelChannel() {
    const c = this.channel;
    if (!c) return;
    this.channel = null;
    if (this.player.action === 'interact' || this.player.action === 'dig') this.player.action = 'none';
    c.onCancel?.();
  }
  private updateChannel(dt: number, controls: boolean) {
    const c = this.channel;
    if (!c) return;
    const inp = this.input, pl = this.player;
    const moved = inp.isDown('forward') || inp.isDown('back') || inp.isDown('left') || inp.isDown('right') || Math.hypot(inp.touchMove.x, inp.touchMove.y) > 0.3;
    if (!controls || moved || pl.dead || pl.action === 'hit' || pl.action === 'roll' || inp.wasPressed('attack') || inp.wasPressed('menu')) { this.cancelChannel(); return; }
    // the working motion, over and over
    if (pl.action === 'none') pl.startAction(c.anim);
    c.t += dt;
    c.tick?.(dt, Math.min(1, c.t / c.dur));
    if (c.t >= c.dur) {
      this.channel = null;
      if (pl.action === 'interact') pl.action = 'none';
      c.onDone();
    }
  }

  /** Fades to black, runs `mid` in the dark (a change of place), then fades back in. The world waits meanwhile. */
  fadeThrough(mid: () => void, out = 0.45, hold = 0.3, back = 0.7) {
    if (this.fading) return;
    this.fading = true;
    this.cancelChannel();
    this.mode = 'reader'; // holds input and the simulation, as resting does
    const fade = (this.engine.grade.uniforms as any).uFade;
    const start = performance.now();
    let done = false;
    const step = () => {
      const el = (performance.now() - start) / 1000;
      fade.value = el < out ? el / out : el < out + hold ? 1 : Math.max(0, 1 - (el - out - hold) / back);
      if (el >= out && !done) { done = true; mid(); }
      if (el < out + hold + back) requestAnimationFrame(step);
      else { fade.value = 0; this.fading = false; if (this.mode === 'reader') { this.mode = 'play'; this.input.requestLock(); } }
    };
    requestAnimationFrame(step);
  }

  /** Underground the open world is put away: only the dungeon, its fires and the dark remain. */
  setIndoor(on: boolean) {
    this.sky.indoor = on ? 1 : 0;
    this.terrain.visible = !on;
    this.veg.group.visible = !on;
    this.settle.group.visible = !on;
    this.explore.group.visible = !on;
  }

  /** 탐사: the eighth skill, grown by digging, finding and reading (logic/survey.ts). */
  gainSurvey(amount: number) {
    const r = gainSurveyXp(this.state.progress, amount);
    for (const lv of r.ups) { this.ui.notify(`<b>${SURVEY_NAME}</b> 숙련이 <b>${lv}</b>(으)로 올랐다`, 'skill'); audio.play('skillUp', { volume: 0.7 }); }
    if (r.levelUps > 0) {
      this.ui.banner('레벨 업', `레벨 ${this.state.progress.charLevel}`);
      this.ui.notify(`특성을 고를 수 있다 — <b>K</b>`, 'level', 6);
      audio.play('levelUp');
      this.fx.heal(this.player.pos.x, this.player.pos.y, this.player.pos.z);
    }
    if (r.ups.length || r.levelUps) this.recalcStats();
  }

  /** A relic joins the collection: its lasting effect applies from now on. Returns false if already owned or unknown. */
  giveRelic(id: string): boolean {
    const def = RELIC_MAP[id];
    if (!def || this.state.relics.includes(id)) return false;
    this.state.relics.push(id);
    audio.play('relic');
    this.ui.toastRelic(def);
    this.gainSurvey(SURVEY_XP.relic);
    this.recalcStats();
    return true;
  }

  /** What clings to the wanderer and what the shrines gave, as small icons over the belt (built again only when the set changes). */
  private boonList: { icon: string; label: string; t?: number }[] = [];
  private buffKey = '';
  private boonBuffs() {
    const a = this.ail;
    const key = this.state.boons.join(',');
    if (key !== this.buffKey) {
      this.buffKey = key;
      const all = SHRINES.flatMap((sh) => sh.boons);
      this.boonList = this.state.boons.map((id) => { const b = all.find((x) => x.id === id); return { icon: 'poi_shrine', label: b ? `${b.name} — ${b.desc}` : id }; });
    }
    if (a.burn <= 0 && a.chill <= 0 && a.web <= 0) return this.boonList;
    // what clings to the wanderer, with the seconds it has left
    const out = this.boonList.slice();
    if (a.burn > 0) out.push({ icon: 'fire', label: AIL_NAMES.burn, t: a.burn });
    if (a.chill > 0) out.push({ icon: 'frost', label: AIL_NAMES.chill, t: a.chill });
    if (a.web > 0) out.push({ icon: 'chain', label: AIL_NAMES.web, t: a.web });
    return out;
  }

  /** seconds left of what clings to the wanderer */
  ail = { burn: 0, chill: 0, web: 0 };
  private ailTold: Record<string, boolean> = {};
  private baseSpeed = 1;
  /** A blow or a bolt leaves something behind (see Touch). `dealt`: the wound it came with. */
  afflict(kind: Touch, dealt = 0, source?: Enemy) {
    const a = this.ail, p = this.player.pos;
    switch (kind) {
      case 'burn': a.burn = Math.max(a.burn, this.weatherFx.rain > 0.5 ? 1.6 : 3.2); break;
      case 'chill': a.chill = Math.max(a.chill, 3); break;
      case 'web': a.web = Math.max(a.web, 2.4); break;
      case 'shock':
        this.state.sp = Math.max(0, this.state.sp - 18);
        this.state.mp = Math.max(0, this.state.mp - 10);
        this.fx.burst(p.x, p.y + 1.1, p.z, 0xb070ff, 14, 3.5, 0.2, 0.4);
        break;
      case 'leech':
        if (source?.alive) {
          source.hp = Math.min(source.maxHp, source.hp + dealt * 0.6);
          this.fx.burst(source.pos.x, source.pos.y + source.height * 0.6, source.pos.z, 0xc01830, 10, 2, 0.2, 0.6);
        }
        return;
    }
    if (!this.ailTold[kind]) { this.ailTold[kind] = true; this.ui.notify(AIL_TEXT[kind], 'warn', 6); }
  }
  private updateAilments(dt: number) {
    const a = this.ail, pl = this.player, p = pl.pos;
    if (pl.dead) a.burn = a.chill = a.web = 0;
    // rolling smothers flames and tears webbing; water puts fire out
    if (pl.action === 'roll' && (a.burn > 0 || a.web > 0)) { a.burn = 0; a.web = 0; this.fx.dust(p.x, p.y + 0.2, p.z, 8); }
    if (pl.inWater) a.burn = 0;
    if (a.burn > 0) {
      a.burn -= dt;
      this.state.hp -= Math.max(2, this.maxHp * 0.025) * dt;
      this.inCombat = Math.max(this.inCombat, 2);
      if (Math.random() < dt * 22) this.fx.fire(p.x + (Math.random() - 0.5) * 0.5, p.y + 0.4 + Math.random() * 1.0, p.z + (Math.random() - 0.5) * 0.5, 0.5);
      if (this.state.hp <= 0) { this.state.hp = 0; a.burn = 0; this.onPlayerDeath(); }
    }
    if (a.chill > 0) { a.chill -= dt; if (Math.random() < dt * 9) this.fx.trail(p.x, p.y + Math.random() * 1.6, p.z, 0xbfefff, 0.25); }
    if (a.web > 0) { a.web -= dt; if (Math.random() < dt * 7) this.fx.trail(p.x + (Math.random() - 0.5) * 0.6, p.y + Math.random() * 1.2, p.z + (Math.random() - 0.5) * 0.6, 0xe8e8e0, 0.18); }
    pl.speedMult = this.baseSpeed * (a.web > 0 ? 0.45 : 1) * (a.chill > 0 ? 0.7 : 1);
  }

  flag(f: string) { return !!this.state.flags[f]; }
  setFlag(f: string, v = true) { this.state.flags[f] = v; questApi.onFlag(this, f); }

  isNight() { return timeInfo(this.state.dayTime).isNight; }

  private _fv = new THREE.Vector3();
  /** Floating combat text at a world position. */
  floatAt(pos: THREE.Vector3, text: string, cls = '') {
    const v = this._fv.copy(pos);
    if (cls === 'heal' || cls === 'player') v.y += 0;
    v.project(this.engine.camera);
    if (v.z > 1) return;
    const W = this.engine.viewW, H = this.engine.viewH;
    this.ui.floatText((v.x * 0.5 + 0.5) * W + (Math.random() - 0.5) * 24, (-v.y * 0.5 + 0.5) * H, text, cls);
  }

  // ===================================================================== new / continue
  newGame() {
    deleteSave();
    this.state = createState();
    this.ui.bind(this.state, this.settings, this.uiActions());
    const inv = this.state.inventory;
    const sword = makeItem('rusty_sword'); addItem(inv, sword); equip(inv, sword.uid);
    addItem(inv, makeItem('padded_armor')); equip(inv, inv.items[inv.items.length - 1].uid);
    addItem(inv, makeItem('hunting_bow'));
    addItem(inv, makeItem('potion_hp', { count: 3 }));
    addItem(inv, makeItem('bread', { count: 2 }));
    this.resetWorld();
    this.recalcStats();
    this.state.hp = this.maxHp; this.state.mp = this.maxMp; this.state.sp = this.maxSp;
    this.player.placeAt(this.state.player.x, this.state.player.z);
    this.player.facing = Math.PI;
    this.cam.yaw = 0; this.cam.pitch = 0.25; this.cam.targetDistance = 6.5; this.cam.distance = 6.5;
    questApi.start(this, 'main');
    this.state.started = true;
    this.spawnOpeningWolves();
    void this.warmShaders(); // the opening's creatures are new to the shader cache
  }

  continueGame(): boolean {
    const s = loadGame();
    if (!s) return false;
    this.state = s;
    this.ui.bind(this.state, this.settings, this.uiActions());
    this.resetWorld();
    this.spawnOpeningWolves(); // saved mid-opening: the attack resumes (no-op once opening_done)
    void this.warmShaders();
    this.recalcStats();
    this.player.placeAt(s.player.x, s.player.z);
    this.player.facing = s.player.facing;
    this.cam.yaw = -s.player.facing + Math.PI;
    this.dungeons.restore(); // saved underground: back into the same dark
    // restore shard pedestals / bosses
    return true;
  }

  resetWorld() {
    for (const e of this.enemies) { this.engine.scene.remove(e.root); e.dispose(); }
    this.enemies = [];
    this.spawnState.clear();
    this.pickups.clear();
    this.fire.clear();
    this.player.revive();
    this.dungeons.depart({ x: this.state.player.x, z: this.state.player.z });
    this.setIndoor(false);
    // bosses (unless resolved)
    for (const b of BOSSES) {
      if (this.state.defeated.includes(b.id)) continue;
      if (b.id === 'boss_witch' && this.flag('shard2')) continue;
      if (b.id === 'boss_knight' && this.flag('shard3')) continue;
      if (b.id === 'boss_wolf' && this.flag('shard1')) continue;
      const e = this.spawnEnemy(b.enemy, b.x, b.z, 0, b.tag);
      if (b.parley) { e.hostile = false; e.state = 'parley'; }
      if (b.id === 'boss_king') { e.state = 'parley'; e.hostile = false; }
      if (b.id === 'boss_wolf') e.home.set(b.x, groundHeight(b.x, b.z), b.z);
    }
    // Malrec sworn to the player comes back as an ally after a reload
    if (this.flag('malrec_ally') && !this.state.defeated.includes('boss_knight')) {
      const m = this.spawnEnemy('malrec', this.state.player.x + 2.5, this.state.player.z + 2, 0, 'boss_knight');
      m.ally = true; m.hostile = false; m.setState('wander');
    }
    // shards on altars
    for (const n of [1, 2, 3] as const) {
      if (this.shardObjs[n]) { this.engine.scene.remove(this.shardObjs[n]!); delete this.shardObjs[n]; }
      if (!this.flag(`shard${n}`)) this.interact.placeShard(n);
    }
    this.interact.syncCastle();
  }

  /** A monster placed by something other than the spawn table (a dungeon pack, an ambush). Null for an unknown id. */
  spawnFoe(id: string, x: number, z: number, o: { level?: number; tag?: string; dungeon?: boolean; alert?: boolean } = {}): Enemy | null {
    const def = ENEMIES[id];
    if (!def) return null;
    const e = this.spawnEnemy(id, x, z, o.level !== undefined ? Math.max(0, o.level - def.level) : 0, o.tag ?? '');
    if (o.alert) { e.awareness = 1; e.setState('chase'); }
    return e;
  }

  private eliteTold = false;

  spawnEnemy(id: string, x: number, z: number, levelBonus = 0, tag = ''): Enemy {
    const def = ENEMIES[id];
    const e = new Enemy(def, x, z, levelBonus);
    e.tag = tag;
    const habit = HABITS[def.model];
    if (habit?.lurk) e.hidden = true;
    if (habit?.poise) e.staggerResist = Math.max(e.staggerResist, habit.poise);
    const shells = this.settings.quality !== 'low';
    e.root.traverse((o) => {
      if (!(o as THREE.Mesh).isMesh) return;
      // fur shells are a see-through overlay: never in the shadow map, and off on low quality
      if (o.name === 'fur-shells') { o.visible = shells; return; }
      if (def.boss) o.castShadow = true;
    });
    // some rise with a name: never bosses, harmless animals, summoned things, or the first wolves on the road
    if (!NO_ELITE_TAGS.has(tag) && e.hostile) {
      const mods = rollElite(this.rng, { level: e.level, night: this.isNight(), dungeon: x > 1500, boss: !!def.boss, passive: !!def.passive });
      if (mods.length) e.makeElite(mods);
    }
    this.enemies.push(e);
    this.engine.scene.add(e.root);
    return e;
  }

  /** A splitting elite falls apart into lesser ones of its own kind: weaker, quicker, and with nothing in their pockets. */
  splitElite(e: Enemy) {
    const st = splitStats({ hp: e.def.hp * (1 + (e.level - e.def.level) * 0.18), damage: 1, speed: 1 });
    for (let i = 0; i < e.eliteSplit; i++) {
      const a = Math.random() * Math.PI * 2;
      const m = this.spawnEnemy(e.def.id, e.pos.x + Math.cos(a) * 1.1, e.pos.z + Math.sin(a) * 1.1, e.level - e.def.level, 'split');
      m.maxHp = m.hp = st.hp; m.eliteDamage = st.damage; m.eliteSpeed = st.speed;
      m.root.scale.multiplyScalar(0.72);
      m.lootDropped = true;
      m.awareness = 1; m.hidden = false;
      this.dungeons.adopt(m);
      this.fx.burst(m.pos.x, m.pos.y + 0.5, m.pos.z, e.elite[0]?.color ?? 0x8fd66a, 12, 3, 0.2, 0.5);
    }
    this.ui.notify(SPLIT_TEXT, 'warn', 3);
  }

  spawnOpeningWolves() {
    if (this.flag('opening_done')) return;
    const pts: [number, number][] = [[-6, 352], [8, 356], [0, 345]];
    for (const [x, z] of pts) {
      const e = this.spawnEnemy('hollowWolf', x, z, -1, 'opening');
      e.maxHp = Math.round(e.maxHp * 0.6); e.hp = e.maxHp;
      e.awareness = 1; e.setState('chase');
    }
  }

  // ===================================================================== settings
  loadSettings() {
    try { const s = JSON.parse(localStorage.getItem('openrealm.settings') || 'null'); if (s && typeof s === 'object') Object.assign(this.settings, s); } catch { /* ignore */ }
  }
  applySettings() {
    const q = this.settings.quality;
    this.engine.configure(q, this.settings.pixel ?? 'mid');
    this.sky.setShadowQuality(q);
    setSurfaceDetail(q === 'low' ? 0 : 1);
    for (const e of this.enemies) e.root.traverse((o) => { if (o.name === 'fur-shells') o.visible = q !== 'low'; });
    this.grass.setDensity(q === 'high' ? 1 : q === 'medium' ? 0.55 : 0);
    audio.setVolumes({ master: this.settings.master, music: this.settings.music, sfx: this.settings.sfx, ambient: this.settings.sfx });
    this.cam.sensitivity = 0.0024 * this.settings.sensitivity;
    // brightness: 0.5 leaves the picture as designed; the ends lift or deepen the dark half
    (this.engine.grade.uniforms as any).uGamma.value = 1.3 - 0.6 * Math.min(1, Math.max(0, this.settings.brightness ?? 0.5));
    localStorage.setItem('openrealm.settings', JSON.stringify(this.settings));
  }

  // ===================================================================== UI bridge
  uiActions(): UIActions {
    return {
      equip: (uid) => { equip(this.state.inventory, uid); audio.play('equip'); this.recalcStats(); this.ui.renderMenu(); },
      unequip: (slot) => { unequip(this.state.inventory, slot); audio.play('equip'); this.recalcStats(); this.ui.renderMenu(); },
      useItem: (uid) => { this.useItem(uid); this.ui.renderMenu(); },
      dropItem: (uid) => { removeItem(this.state.inventory, uid); this.ui.renderMenu(); },
      takePerk: (id) => {
        if (takePerk(this.state.progress, id)) { const pk = getPerk(id); audio.play('levelUp', { volume: 0.5 }); this.ui.notify(`특성 습득: <b>${pk?.name}</b>`, 'level'); this.recalcStats(); }
        this.ui.renderMenu();
      },
      spendAttr: (k) => { spendAttr(this.state.progress, k); this.recalcStats(); if (k === 'hp') this.state.hp = this.maxHp; if (k === 'mp') this.state.mp = this.maxMp; if (k === 'sp') this.state.sp = this.maxSp; audio.play('uiClick'); this.ui.renderMenu(); },
      setHotbar: (slot, spell) => { const hb = this.state.hotbar; for (let i = 0; i < 4; i++) if (hb[i] === spell) hb[i] = null; hb[slot] = spell; this.ui.renderMenu(); },
      track: (id) => { this.state.quests.tracked = id; },
      setSetting: (k, v) => { (this.settings as any)[k] = v; this.applySettings(); },
      closeMenu: () => this.closeMenu(),
      saveGame: () => { this.save(); },
      quitToTitle: () => { this.save(); location.reload(); },
      itemStatsLines: (it) => this.itemStatsLines(it),
      questView: () => questApi.view(this),
      playerMapPos: () => ({ x: this.player.pos.x, z: this.player.pos.z, facing: this.player.facing }),
      questTarget: () => questApi.target(this),
    };
  }

  itemStatsLines(it: Item): { lines: string[]; compare: string[] } {
    const lines: string[] = [];
    if (it.damage) lines.push(`피해 <b>${it.damage}</b>`);
    if (it.armor) lines.push(`방어 <b>${it.armor}</b>`);
    for (const a of it.affixes) lines.push(`<span class="af">${a.text}</span>`);
    if (it.potency) { const p = it.potency; lines.push([p.hp ? `체력 +${p.hp}` : '', p.mp ? `마나 +${p.mp}` : '', p.sp ? `기력 +${p.sp}` : ''].filter(Boolean).join(' · ')); }
    if (it.spell && SPELLS[it.spell]) lines.push(`주문 「${SPELLS[it.spell].name}」을(를) 배운다`);
    lines.push(`<span style="color:var(--ink-faint)">가치 ${itemValue(it)}금</span>`);
    const compare: string[] = [];
    if (it.slot && it.kind === 'equip' && !isEquipped(this.state.inventory, it.uid)) {
      const cur = this.state.inventory.equipped[it.slot] ? findItem(this.state.inventory, this.state.inventory.equipped[it.slot]!) : null;
      if (cur) {
        if (it.damage !== undefined || cur.damage !== undefined) { const d = (it.damage ?? 0) - (cur.damage ?? 0); if (d) compare.push(`피해 <span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d}</span> (장착 중: ${cur.name})`); }
        if (it.armor !== undefined || cur.armor !== undefined) { const d = (it.armor ?? 0) - (cur.armor ?? 0); if (d) compare.push(`방어 <span class="${d > 0 ? 'up' : 'down'}">${d > 0 ? '+' : ''}${d}</span> (장착 중: ${cur.name})`); }
      }
    }
    return { lines, compare };
  }

  statsSummary(): [string, string][] {
    const s = this.stats;
    const w = this.state.inventory.equipped.weapon ? findItem(this.state.inventory, this.state.inventory.equipped.weapon) : null;
    const out: [string, string][] = [
      ['체력', `${Math.ceil(this.state.hp)} / ${this.maxHp}`], ['마나', `${Math.ceil(this.state.mp)} / ${this.maxMp}`], ['기력', `${Math.ceil(this.state.sp)} / ${this.maxSp}`],
      ['무기 피해', String(w?.damage ?? 3)], ['방어', String(Math.round(s.armor ?? 0))],
    ];
    if (s.fireDmg) out.push(['화염 피해', `+${s.fireDmg}`]);
    if (s.frostDmg) out.push(['냉기 피해', `+${s.frostDmg}`]);
    if (s.critChance) out.push(['치명타', `${s.critChance}%`]);
    if (s.lifeSteal) out.push(['생명력 흡수', `${s.lifeSteal}%`]);
    if (s.stealth) out.push(['은신', `+${s.stealth}`]);
    if (s.moveSpeed) out.push(['이동 속도', `+${s.moveSpeed}%`]);
    if (s.spellPower) out.push(['주문력', `+${s.spellPower}%`]);
    return out;
  }

  useItem(uid: string) {
    const inv = this.state.inventory;
    const it = findItem(inv, uid);
    if (!it) return;
    if (it.kind === 'equip') { equip(inv, uid); this.recalcStats(); return; }
    if (it.kind === 'consumable' && it.potency) {
      const p = it.potency;
      if (p.hp) { this.state.hp = Math.min(this.maxHp, this.state.hp + p.hp); this.floatAt(this.player.pos, `+${p.hp}`, 'heal'); }
      if (p.mp) this.state.mp = Math.min(this.maxMp, this.state.mp + p.mp);
      if (p.sp) this.state.sp = Math.min(this.maxSp, this.state.sp + p.sp);
      removeItem(inv, uid, 1);
      audio.play('potion');
      return;
    }
    if (it.kind === 'tome' && it.spell) {
      if (!this.state.spells.includes(it.spell)) {
        this.state.spells.push(it.spell);
        const slot = this.state.hotbar.indexOf(null);
        if (slot >= 0) this.state.hotbar[slot] = it.spell;
        this.ui.notify(`새 주문을 익혔다: <b>${SPELLS[it.spell].name}</b>`, 'level');
        audio.play('pageTurn');
      }
      removeItem(inv, uid, 1);
      return;
    }
    if (it.kind === 'quest' || it.kind === 'material') {
      if (this.explore.useMap(it)) return;
      if (it.desc) { this.openReader(it.name, it.desc); }
    }
  }

  quickPotion() {
    const inv = this.state.inventory;
    const pots = inv.items.filter((i) => i.kind === 'consumable' && i.potency?.hp).sort((a, b) => (a.potency!.hp! - b.potency!.hp!));
    const need = this.maxHp - this.state.hp;
    const pick = pots.find((p) => p.potency!.hp! >= need * 0.8) ?? pots[pots.length - 1];
    if (!pick) { this.ui.notify('물약이 없다', 'warn', 2); audio.play('error'); return; }
    this.useItem(pick.uid);
  }

  // ===================================================================== menus & modes
  openMenu(tab: 'inventory' | 'skills' | 'map' | 'journal' | 'settings') {
    if (this.mode !== 'play' && this.mode !== 'menu') return;
    this.mode = 'menu';
    this.ui.openMenu(tab);
    this.input.exitLock();
    audio.play('uiOpen');
    audio.setMuffle(0.6);
  }
  closeMenu() {
    this.ui.closeMenu();
    if (this.mode === 'menu' || this.mode === 'shop') { this.mode = 'play'; this.input.requestLock(); }
    audio.play('uiClose');
    audio.setMuffle(0);
  }
  openReader(title: string, text: string) {
    const prev = this.mode;
    this.mode = 'reader';
    this.input.exitLock();
    audio.play('pageTurn');
    this.ui.showReader(title, text, () => { this.mode = prev === 'reader' ? 'play' : prev; if (this.mode === 'play') this.input.requestLock(); });
  }

  /** `quiet`: no note on screen (a save made as part of a deed that already said what happened). */
  save(quiet = false) {
    const s = this.state;
    s.player = { x: this.player.pos.x, z: this.player.pos.z, facing: this.player.facing };
    // what still lies on the ground goes into the save as gathered: quitting right after opening a chest costs nothing
    const lying = this.pickups.lying();
    if (lying.length) {
      const inv = s.inventory;
      s.inventory = { ...inv, items: inv.items.map((i) => ({ ...i })) };
      for (const it of lying) addItem(s.inventory, { ...it });
      saveGame(s);
      s.inventory = inv;
    } else saveGame(s);
    if (!quiet) this.ui.notify('저장했다', '', 2);
  }

  // ===================================================================== main update
  update(dt: number, t: number) {
    this.time = t;
    const realDt = dt;
    dt *= this.slowMo;
    if (this.hitstopT > 0) { this.hitstopT -= realDt; dt *= 0.04; }
    const input = this.input;

    if (this.mode === 'title' || this.mode === 'story' || this.mode === 'loading') {
      this.updateTitle(realDt, t);
      input.endFrame();
      return;
    }

    // ---------- UI keys
    if (this.mode === 'play') {
      if (input.uiPressed('inventory')) this.openMenu('inventory');
      else if (input.uiPressed('skills')) this.openMenu('skills');
      else if (input.uiPressed('map')) this.openMenu('map');
      else if (input.uiPressed('journal')) this.openMenu('journal');
      else if (input.uiPressed('menu')) this.openMenu('settings');
    } else if (this.mode === 'menu') {
      const map: [string, any][] = [['inventory', 'inventory'], ['skills', 'skills'], ['map', 'map'], ['journal', 'journal']];
      for (const [a, tab] of map) if (input.uiPressed(a as any)) { if (this.ui.menuTab === tab) this.closeMenu(); else this.ui.openMenu(tab); }
      if (input.uiPressed('menu')) this.closeMenu();
    } else if (this.mode === 'shop') {
      if (input.uiPressed('menu') || input.uiPressed('interact')) { this.interact.closeShop(); }
    } else if (this.mode === 'dialogue') {
      this.interact.dialogueKeys();
    }

    const paused = this.mode === 'menu' || this.mode === 'shop' || this.mode === 'reader';
    const controls = this.mode === 'play' && !this.player.dead;

    if (!paused) {
      // ---------- time & weather
      const st = this.state;
      st.playTime += dt;
      const prevDay = st.dayTime;
      st.dayTime = (st.dayTime + dt / DAY_SECONDS) % 1;
      if (st.dayTime < prevDay) st.day++;
      st.weatherT -= dt;
      if (st.weatherT <= 0) {
        const nw = nextWeather(st.weather, this.rng);
        if (nw !== st.weather && (nw === 'rain' || nw === 'storm' || nw === 'fog')) this.ui.notify(`날씨가 바뀐다 — ${WEATHER_NAMES[nw]}`, '', 3);
        st.weather = nw;
        st.weatherT = WEATHER_INTERVAL * (0.7 + this.rng.next() * 0.8);
      }
      const we = weatherEffects(st.weather);
      const k = 1 - Math.exp(-dt * 0.25);
      this.weatherFx.rain += (we.rain - this.weatherFx.rain) * k;
      this.weatherFx.fog += (we.fog - this.weatherFx.fog) * k;
      this.weatherFx.wind += (we.wind - this.weatherFx.wind) * k;

      // ---------- player
      if (controls) {
        if (input.mouseDX || input.mouseDY) this.cam.rotate(input.mouseDX, input.mouseDY);
        if (input.touchLook.x || input.touchLook.y) this.cam.rotate(input.touchLook.x, input.touchLook.y);
        if (input.wheel) this.cam.zoom(input.wheel);
        if (input.wasPressed('potion')) this.quickPotion();
        for (let i = 0; i < 4; i++) if (input.wasPressed((`spell${i + 1}`) as any)) this.combat.castSlot(i);
        if (input.wasPressed('switchWeapon')) this.combat.switchWeapon();
        if (input.wasPressed('interact') && !this.channel) this.interact.activate();
        if (input.wasPressed('sense') && !this.channel) this.explore.sense();
        if (input.wasPressed('track')) questApi.cycleTrack(this);
      }
      this.updateChannel(dt, controls);
      this.player.update(dt, input, this.cam, controls && !this.channel);
      this.updateVitals(dt);

      // ---------- world simulation
      this.updateSpawns(dt);
      for (const e of this.enemies) updateAI(this, e, dt);
      this.cleanupEnemies(dt);
      this.combat.update(dt);
      this.fire.update(dt);
      this.pickups.update(dt);
      for (const n of this.npcs) {
        const d = n.pos.distanceTo(this.player.pos);
        if (d < 120) { n.root.visible = true; n.update(dt, this.player.pos, this.sky.night); } else n.root.visible = false;
      }
      this.interact.update(dt);
      this.updateDiscovery();
      this.explore.update(dt, t);
      questApi.update(this, dt);
      this.autosaveT += dt;
      if (this.autosaveT > 120 && this.mode === 'play' && this.inCombat <= 0) { this.autosaveT = 0; this.save(); }
    }

    // ---------- visuals
    const ppos = this.player.pos;
    this.cam.update(realDt, ppos, this.player.aiming);
    this.sky.overcast = THREE.MathUtils.clamp(this.weatherFx.rain * 1.1 + (this.state.weather === 'cloudy' ? 0.45 : 0), 0, 1);
    this.sky.extraFog = this.weatherFx.fog * 0.004 + regionFog(ppos.x, ppos.z);
    this.regionHaze(ppos.x, ppos.z);
    this.sky.update(this.state.dayTime, ppos, t, (e) => (this.engine.renderer.toneMappingExposure = e));
    // the wanderer's lantern: a warm pool of light at night and underground, the rest falls into the dark
    // held a little toward the viewer, so the side of the wanderer that the player sees is the lit one
    const cpos = this.engine.camera.position;
    const lk = 0.9 / Math.max(0.5, Math.hypot(cpos.x - ppos.x, cpos.z - ppos.z));
    this.lantern.position.set(ppos.x + (cpos.x - ppos.x) * lk, ppos.y + 2.0, ppos.z + (cpos.z - ppos.z) * lk);
    const dark = Math.max(THREE.MathUtils.smoothstep(this.sky.night, 0.25, 0.85), this.sky.indoor);
    // night sight (a relic, a boon): the same lantern reaches further and burns clearer
    const sight = 1 + Math.max(0, this.relic.nightSight);
    this.lantern.intensity = dark * sight * (8.5 + this.sky.indoor * 3 + Math.sin(t * 9.1) * 0.35 + Math.sin(t * 23.7) * 0.2);
    this.lantern.distance = (16 + this.sky.indoor * 6) * (0.6 + 0.4 * sight);
    // the keeper of a place underground carries its own light: lamp, breast-fire or grave-cold
    let keeper: Enemy | null = null;
    if (this.sky.indoor > 0.5) for (const e of this.enemies) if (e.alive && e.isBoss && e.pos.distanceTo(ppos) < 45) { keeper = e; break; }
    const kl = this.keeperLight;
    if (keeper) {
      kl.color.setHex(KEEPER_GLOW[keeper.def.id] ?? 0xff8a3a);
      kl.position.set(keeper.pos.x + Math.sin(keeper.facing) * 0.9, keeper.pos.y + keeper.height * 0.6, keeper.pos.z + Math.cos(keeper.facing) * 0.9);
      kl.intensity += (7 + Math.sin(t * 5.3) * 0.6 - kl.intensity) * Math.min(1, dt * 3);
    } else kl.intensity += (0 - kl.intensity) * Math.min(1, dt * 2);
    this.engine.scene.environmentIntensity = (0.03 + (1 - this.sky.night) * 0.26) * (1 - this.sky.indoor);
    this.updateSurfaceLights();
    this.water.update(t, this.sky.sunDir, this.sky.sun.color, this.sky.horizonColor, this.sky.night, this.weatherFx.rain, this.sky.zenithColor);
    const camPos = this.engine.camera.position;
    this.veg.update(t, camPos, this.weatherFx.wind);
    // underground there is no grass, water, rain or firefly: only stone, torchlight and the dark
    const indoor = this.sky.indoor > 0.5;
    this.grass.group.visible = !indoor;
    this.water.mesh.visible = !indoor;
    if (!indoor) this.grass.update(t, ppos, ppos, this.weatherFx.wind);
    const ffZone = indoor ? 0 : Math.max(regionMasks(ppos.x, ppos.z).bog, 0.5 * (1 - regionMasks(ppos.x, ppos.z).snow));
    this.fx.setView(this.engine.renderer.domElement.height, this.engine.pixelLines > 0);
    this.fx.update(realDt, t, camPos, indoor ? 0 : this.weatherFx.rain, indoor ? 1 : this.sky.night, ffZone);
    this.updateFires(realDt);
    this.dungeons.update(realDt, t);
    for (const b of this.settle.windmillBlades) b.rotation.z += realDt * (0.4 + this.weatherFx.wind * 0.8);
    // window glow at night
    this.interact.updateVisuals(realDt, t);
    // damage vignette
    const lowHp = 1 - this.state.hp / this.maxHp;
    const gu = this.engine.grade.uniforms as any;
    gu.uDamage.value += ((lowHp > 0.6 ? (lowHp - 0.6) * 1.6 : 0) + this.combat.hurtFlash - gu.uDamage.value) * Math.min(1, realDt * 6);
    this.combat.hurtFlash = Math.max(0, this.combat.hurtFlash - realDt * 2);

    // ---------- audio
    this.updateAudio(realDt);
    // ---------- HUD
    if (this.mode !== 'ending' && this.mode !== 'dead') this.updateHud();
    input.endFrame();
  }

  updateVitals(dt: number) {
    const st = this.state;
    if (this.player.dead) return;
    const p = this.player;
    // stamina
    const using = p.sprinting || p.blocking || p.action === 'roll' || p.busy;
    if (!using) st.sp = Math.min(this.maxSp, st.sp + STAMINA_REGEN * (this.ail.chill > 0 ? 0.5 : 1) * dt);
    this.updateAilments(dt);
    if (p.sprinting) {
      st.sp -= staminaCost('sprint') * this.mods.sprintCostMult * dt;
      this.gainXp('athletics', 0.9 * dt);
    }
    // mana
    st.mp = Math.min(this.maxMp, st.mp + Math.max(0.2, MANA_REGEN * this.mods.manaRegenMult + (this.stats.manaRegen ?? 0)) * dt);
    // out of combat hp regen
    if (this.inCombat <= 0) st.hp = Math.min(this.maxHp, st.hp + 0.6 * dt);
    this.inCombat -= dt;
    for (const k of Object.keys(this.cooldowns)) this.cooldowns[k] = Math.max(0, this.cooldowns[k] - dt);
    if (this.wardT > 0) this.wardT -= dt;
    // hints
    if (st.hp < this.maxHp * 0.45 && !this.hints.has('potion') && countOf(st.inventory, 'potion_hp') > 0) { this.hints.add('potion'); this.ui.notify('<b>Q</b> — 체력 물약 마시기', '', 5); }
    if (p.crouching && !this.hints.has('sneak')) { this.hints.add('sneak'); this.ui.notify('웅크리면 들키기 어렵다. 밤과 비는 은신을 돕는다.', '', 5); }
  }

  // ---------- spawn management
  updateSpawns(_dt: number) {
    const night = this.isNight();
    const p = this.player.pos;
    for (const sp of SPAWNS) {
      const d = Math.hypot(sp.x - p.x, sp.z - p.z);
      let s = this.spawnState.get(sp.id);
      if (!s) { s = { alive: [], deadAt: -1e9 }; this.spawnState.set(sp.id, s); }
      s.alive = s.alive.filter((e) => this.enemies.includes(e));
      const activeTime = sp.night === 'only' ? night : sp.night === 'never' ? !night : true;
      if (d < 110 && s.alive.length === 0 && activeTime && d > 35) {
        if (this.state.playTime - s.deadAt < sp.respawn) continue;
        if (sp.tag === 'bandits' && this.flag('bandits_cleared')) continue;
        const count = sp.mixed ? sp.mixed.length : sp.count;
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2 + Math.random();
          const r = Math.random() * sp.radius;
          const id = sp.mixed ? sp.mixed[i] : sp.enemy;
          if (!ENEMIES[id]) continue; // a kind the data does not know (yet)
          const e = this.spawnEnemy(id, sp.x + Math.cos(a) * r, sp.z + Math.sin(a) * r, sp.levelBonus ?? 0, sp.tag ?? sp.id);
          s.alive.push(e);
          (e as any).spawnId = sp.id;
        }
      } else if ((d > 170 || (!activeTime && sp.night === 'only' && d > 40)) && s.alive.length) {
        // despawn if far and not engaged
        for (const e of s.alive) if (e.state !== 'chase' && e.state !== 'attack') this.removeEnemy(e);
        s.alive = s.alive.filter((e) => this.enemies.includes(e));
      }
    }
  }

  onEnemyKilled(e: Enemy) {
    const sid = (e as any).spawnId as string | undefined;
    if (sid) { const s = this.spawnState.get(sid); if (s) { s.alive = s.alive.filter((x) => x !== e); if (!s.alive.length) s.deadAt = this.state.playTime; } }
  }

  removeEnemy(e: Enemy) {
    const i = this.enemies.indexOf(e);
    if (i >= 0) this.enemies.splice(i, 1);
    this.engine.scene.remove(e.root);
    e.dispose();
  }

  /** The white blink of a hit, and the dead burning away to ash (the void leaves no bodies). */
  cleanupEnemies(dt: number) {
    for (const e of [...this.enemies]) {
      e.bodyFx.flash(e.hitFlash > 0.07);
      if (e.state !== 'dead') continue;
      e.deadT += dt;
      // fall first, then char and crumble; the great ones take longer
      const start = e.isBoss ? 1.6 : 0.75, dur = e.isBoss ? 3.2 : 1.5;
      if (e.deadT < start) continue;
      const hollow = e.def.faction === 'hollow' || !!e.def.undead;
      const ember = hollow ? 0x9a4dff : 0xff6a1a;
      if (!e.bodyFx.isAsh) e.bodyFx.startAsh(ember);
      const k = Math.min(1, (e.deadT - start) / dur);
      e.bodyFx.setAsh(k * k * (3 - 2 * k));
      if (e.root.visible && k < 0.9) {
        const r = Math.max(e.radius, e.height * 0.45) * (e.isBoss ? 1.3 : 1);
        const n = Math.min(4, Math.ceil(dt * 60 * (e.isBoss ? 1.6 : 0.8) * (0.4 + k)));
        for (let i = 0; i < n; i++) {
          const a = Math.random() * Math.PI * 2, d = Math.sqrt(Math.random()) * r;
          this.fx.ash(e.pos.x + Math.cos(a) * d, e.pos.y + 0.15 + Math.random() * 0.55, e.pos.z + Math.sin(a) * d, 1, ember);
        }
      }
      if (k >= 1) this.removeEnemy(e);
    }
  }

  updateDiscovery() {
    const p = this.player.pos;
    for (const l of LOCATIONS) {
      if (!l.discoverable || this.state.discovered.includes(l.id)) continue;
      const r = Math.min(l.radius, 60);
      if (Math.hypot(l.x - p.x, l.z - p.z) < r) {
        this.state.discovered.push(l.id);
        this.ui.banner('새로운 장소 발견', l.name);
        audio.play('discover');
        this.gainXp('athletics', 6);
        questApi.onDiscover(this, l.id);
      }
    }
    for (const id of CAMPS) {
      const l = LOC[id];
      if (Math.hypot(l.x - p.x, l.z - p.z) < 6 && this.state.lastCamp !== id) { this.state.lastCamp = id; this.ui.notify(`쉼터: ${l.name}`, '', 2.5); }
    }
  }

  updateFires(dt: number) {
    for (const f of this.settle.fires) {
      const d = Math.hypot(f.x - this.player.pos.x, f.z - this.player.pos.z);
      if (d > 140) continue;
      if (f.lit && d < 90) {
        const flicker = (5 + Math.sin(this.time * 13 + f.x) * 0.8 + Math.sin(this.time * 7.3) * 0.6) * f.scale * (0.6 + this.sky.night * 0.8);
        this.lightPool.request(f.x, f.y + 0.6, f.z, 0xff8a3a, flicker, 14 * f.scale);
      }
      if (Math.random() < dt * 60 * (d < 60 ? 1 : 0.3)) this.fx.fire(f.x, f.y, f.z, f.scale);
    }
    // shard altars glow violet
    for (const n of [1, 2, 3] as const) {
      const o = this.shardObjs[n]; if (!o) continue;
      this.lightPool.request(o.position.x, o.position.y + 1, o.position.z, 0xa266ff, 6, 9, 1.8);
    }
    // every light request of the frame (spell bolts were added by combat) gets its slot now
    this.lightPool.flush(this.engine.camera.position);
  }

  updateAudio(dt: number) {
    const p = this.player.pos;
    const region = regionAt(p.x, p.z);
    let nearFire = 0;
    for (const f of this.settle.fires) { const d = Math.hypot(f.x - p.x, f.z - p.z); if (d < 10) nearFire = Math.max(nearFire, 1 - d / 10); }
    const under = !!this.state.dungeon;
    audio.updateAmbient({ dayTime: this.state.dayTime, rain: under ? 0 : this.weatherFx.rain, wind: under ? 0.05 : this.weatherFx.wind, region, nearFire, underground: under }, dt);
    let mood: any = 'explore_day';
    if (this.mode === 'ending') mood = 'victory';
    else if (this.bossTarget && this.bossTarget.alive && this.bossTarget.hostile) mood = 'boss';
    else if (this.inCombat > 0) mood = 'combat';
    else if (region === 'village') mood = this.isNight() ? 'explore_night' : 'village';
    else mood = this.isNight() ? 'explore_night' : 'explore_day';
    if (mood !== this.musicMood) { this.musicMood = mood; audio.setMusic(mood); }
    audio.setMuffle(this.mode === 'menu' || this.mode === 'shop' ? 0.6 : this.player.dead ? 0.8 : Math.max(0, 0.6 - this.state.hp / this.maxHp) );
  }

  updateHud() {
    const p = this.player.pos;
    const reg = regionAt(p.x, p.z);
    const inside = this.dungeons.inside;
    const regionName = inside ? inside.name : ({ meadow: '발드렌 평원', village: '애쉬포드', forest: '늑대숲', bog: '잿빛 늪', snow: '서리봉', castle: '발드렌 왕성' } as Record<string, string>)[reg];
    const enemies = this.enemies.filter((e) => e.alive && e.hostile && (e.awareness > 0.3 || e.sensedT > 0) && e.pos.distanceTo(p) < 50).map((e) => ({ x: e.pos.x, z: e.pos.z, elite: e.elite.length > 0 }));
    let boss: { name: string; frac: number } | null = null;
    const bt = this.bossTarget;
    if (bt && bt.alive && bt.hostile && bt.pos.distanceTo(p) < 60) boss = { name: `${bt.def.name}${bt.def.title ? ' — ' + bt.def.title : ''}`, frac: bt.hp / bt.maxHp };
    const qt = questApi.trackedText(this);
    const ch = this.channel;
    const hud = {
      camYaw: this.cam.yaw, px: p.x, pz: p.z, region: inside ? regionName : `${regionName} · ${WEATHER_NAMES[this.state.weather]}`, clock: `${this.state.day}일째 ${clockString(this.state.dayTime)}`,
      questText: qt, questTarget: inside ? null : questApi.target(this), enemies, crouching: this.player.crouching, awareness: this.maxAwareness,
      bow: this.player.weaponMode === 'bow' && (this.player.aiming || this.player.action === 'bow'), prompt: this.mode === 'play' && !ch ? this.interact.promptHtml : null,
      boss, cooldowns: this.cooldowns, fps: this.engine.fps, weaponMode: this.player.weaponMode,
      // the pixel UI reads these; the old one ignores them
      maxHp: this.maxHp, maxMp: this.maxMp, maxSp: this.maxSp, shards: shardCount(this.state.flags),
      channel: ch ? { label: ch.label, frac: Math.min(1, ch.t / ch.dur) } : null,
      senseCd: this.explore.senseWait, indoor: inside ? inside.name : null, hidden: this.explore.hidden(),
      buffs: this.boonBuffs(),
    };
    this.ui.updateHud(hud);
    // world overlays
    this.ui.beginOverlays();
    const cam = this.engine.camera;
    const v = new THREE.Vector3();
    const W = this.engine.viewW, H = this.engine.viewH;
    for (const e of this.enemies) {
      if (!e.alive || e.isBoss) continue;
      const d = e.pos.distanceTo(p);
      if (d > 30) continue;
      if (e.hp >= e.maxHp && e.awareness < 0.25 && e.sensedT <= 0 && !e.def.passive) continue;
      if (e.def.passive && e.hp >= e.maxHp) continue;
      v.set(e.pos.x, e.pos.y + e.height + 0.5, e.pos.z).project(cam);
      if (v.z > 1) continue;
      this.ui.hpBar((v.x * 0.5 + 0.5) * W, (-v.y * 0.5 + 0.5) * H, e.hp / e.maxHp, e.def.name, e.hostile ? e.awareness : 0, e.level, e.epithet || undefined);
      if (e.epithet && !this.eliteTold && d < 18) { this.eliteTold = true; this.ui.notify(ELITE_TEXT, 'info', 7); }
    }
    for (const n of this.npcs) {
      const d = n.pos.distanceTo(p);
      if (d > 14 || !n.root.visible) continue;
      v.set(n.pos.x, n.pos.y + n.rig.height + 0.45, n.pos.z).project(cam);
      if (v.z > 1) continue;
      this.ui.npcTag((v.x * 0.5 + 0.5) * W, (-v.y * 0.5 + 0.5) * H, n.def.name, n.def.role, questApi.npcHasNews(this, n.def.id));
    }
    // names over the loot lying near
    for (const l of this.pickups.labels()) {
      v.set(l.x, l.y, l.z).project(cam);
      if (v.z > 1) continue;
      this.ui.lootLabel((v.x * 0.5 + 0.5) * W, (-v.y * 0.5 + 0.5) * H, l.name, l.rarity as Rarity);
    }
    // what the survey pulse has shown stays marked for a few seconds
    for (const m of this.explore.liveMarks) {
      if (m.delay > 0) continue;
      v.set(m.x, m.y + 1.9, m.z).project(cam);
      if (v.z > 1) continue;
      this.ui.senseMarker((v.x * 0.5 + 0.5) * W, (-v.y * 0.5 + 0.5) * H, m.kind);
    }
    this.ui.endOverlays();
  }

  private hazeC = new THREE.Color();
  /** Each region lays its own colour over the haze: sick green over the bog, blue-grey on the heights, violet around the castle. */
  private regionHaze(x: number, z: number) {
    const m = regionMasks(x, z);
    const c = this.sky.regionTint.setRGB(0, 0, 0);
    let w = 0;
    for (const [key, hex, k] of HAZE) {
      const a = m[key] * k;
      if (a <= 0) continue;
      this.hazeC.setHex(hex);
      c.r += this.hazeC.r * a; c.g += this.hazeC.g * a; c.b += this.hazeC.b * a;
      w += a;
    }
    if (w > 0) c.multiplyScalar(1 / w);
    this.sky.regionTintAmt = Math.min(0.85, w);
  }

  /** Procedural surfaces: rim light tinted by the sky, back-light translucency from the sun or moon. */
  private updateSurfaceLights() {
    this.surfRad.copy(this.sky.sun.color).multiplyScalar(this.sky.sun.intensity);
    this.surfRim.copy(this.sky.hemi.color).multiplyScalar(0.35 + 0.65 * (1 - this.sky.night));
    updateSurfaceLighting(this.engine.camera, this.sky.lightDir, this.surfRad, this.surfRim, 0.18 + 0.22 * (1 - this.sky.night));
  }

  // ===================================================================== title / story
  updateTitle(dt: number, t: number) {
    this.titleOrbit += dt * 0.025;
    const c = LOC.ashford;
    const r = 70;
    const cx = c.x + Math.cos(this.titleOrbit) * r, cz = c.z + Math.sin(this.titleOrbit) * r;
    const center = new THREE.Vector3(c.x, groundHeight(c.x, c.z), c.z);
    this.engine.camera.position.set(cx, groundHeight(cx, cz) + 26, cz);
    this.engine.camera.lookAt(center.x, center.y + 6, center.z);
    this.sky.update(0.735, center, t, (e) => (this.engine.renderer.toneMappingExposure = e));
    this.engine.scene.environmentIntensity = 0.03 + (1 - this.sky.night) * 0.3;
    this.updateSurfaceLights();
    this.water.update(t, this.sky.sunDir, this.sky.sun.color, this.sky.horizonColor, this.sky.night, 0, this.sky.zenithColor);
    this.veg.update(t, this.engine.camera.position, 0.4);
    this.grass.update(t, center, new THREE.Vector3(1e5, 0, 0), 0.4);
    this.fx.update(dt, t, this.engine.camera.position, 0, this.sky.night, 0.5);
    this.updateFires(dt);
    for (const n of this.npcs) n.update(dt, new THREE.Vector3(1e5, 0, 0), this.sky.night);
    for (const b of this.settle.windmillBlades) b.rotation.z += dt * 0.5;
    this.interact.updateVisuals(dt, t);
  }

  // ===================================================================== death
  onPlayerDeath() {
    if (this.player.dead) return;
    this.interact.cancelDialogue();
    this.player.die();
    this.state.stats.deaths++;
    audio.play('death');
    this.mode = 'dead';
    this.input.exitLock();
    const lost = Math.floor(this.state.inventory.gold * 0.1);
    this.state.inventory.gold -= lost;
    setTimeout(() => {
      const el = this.ui.screen('death-screen', `<div class="dt">쓰러졌다</div><div class="ds">금화 ${lost}닢을 잃었다. 마지막 쉼터의 불빛이 너를 부른다.</div><div class="title-menu"><div class="tm interactive" id="respawn">다시 일어서기</div></div>`);
      (el.querySelector('#respawn') as HTMLElement).onclick = () => { el.remove(); this.respawn(); };
    }, 1600);
  }

  respawn() {
    const camp = LOC[this.state.lastCamp] ?? LOC.camp_ashford;
    this.player.revive();
    this.dungeons.depart({ x: camp.x + 2, z: camp.z + 2 }); // fell underground: carried back up to the fire
    this.player.placeAt(camp.x + 2, camp.z + 2);
    this.recalcStats();
    this.state.hp = this.maxHp; this.state.mp = this.maxMp; this.state.sp = this.maxSp;
    for (const e of this.enemies) { e.awareness = 0; if (e.state === 'chase' || e.state === 'attack') { e.setState('return'); if (e.isBoss) e.hp = e.maxHp; } }
    this.mode = 'play';
    this.bossTarget = null;
    this.input.requestLock();
  }
}

interface Channel { label: string; t: number; dur: number; onDone: () => void; onCancel?: () => void; anim: 'interact' | 'dig'; tick?: (dt: number, frac: number) => void }

const HAZE: [keyof ReturnType<typeof regionMasks>, number, number][] = [
  ['bog', 0x6c7044, 1], ['snow', 0x8494a8, 0.55], ['castle', 0x3a2a52, 1.15], ['forest', 0x4a5644, 0.5],
];

function regionFog(x: number, z: number): number {
  const m = regionMasks(x, z);
  // the castle sits in a violet murk: the void presses hardest there
  return m.bog * 0.0045 + m.snow * 0.0006 + m.forest * 0.0012 + m.castle * 0.0034;
}
