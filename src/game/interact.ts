import * as THREE from 'three';
import type { Game } from './game';
import type { Npc } from '../entities/npc';
import type { Enemy } from '../entities/enemy';
import { Enemy as EnemyClass } from '../entities/enemy';
import { createHumanoid } from '../models/humanoid';
import { DIALOGUES } from '../data/dialogues';
import { SHOPS } from '../data/shops';
import { LORE } from '../data/lore';
import { BARKS, CAMP_TEXT, SHARD_TEXT, MISC_TEXT } from '../data/barks';
import { LOOT_TABLES } from '../data/items';
import { startNode, nodeEffects, visibleChoices, choiceLabel, chooseOption, applyDialogueEffects, type Dialogue, type DialogueCtx, type Effect } from '../logic/dialogue';
import { questStageOf, shardCount, castleUnlocked, endingSummary, syncMainQuest } from '../logic/quests';
import { buildShopStock } from '../logic/shop';
import { buyPrice, sellPrice, rollLoot, makeItem, RARITY_NAMES, type Item } from '../logic/items';
import { countOf, removeItem, addItem, isEquipped } from '../logic/inventory';
import { LOC, CAMPS, groundHeight, isWalkable } from '../logic/world';
import { XP_REWARDS } from '../logic/progression';
import { msg } from '../data/strings';
import { removeCollider } from './collision';
import * as S from '../models/structures';
import { structureMaterials } from '../models/structures';
import { matEmissive } from '../models/materials';
import { audio } from '../audio/audio';
import { questApi } from './quests';
import { deleteSave } from './persistence';

type Target =
  | { kind: 'npc'; npc: Npc; d: number }
  | { kind: 'boss'; enemy: Enemy; d: number }
  | { kind: 'chest'; idx: number; d: number }
  | { kind: 'shard'; n: 1 | 2 | 3; d: number }
  | { kind: 'note'; idx: number; d: number }
  | { kind: 'camp'; id: string; d: number }
  | { kind: 'barrier'; d: number }
  | { kind: 'ext'; ext: ExtTarget; d: number };

/** Something another system (digging, stones, shrines, doors) offers to the E key. */
export interface ExtTarget {
  /** distance from the wanderer, m: the nearest target of any kind wins */
  d: number;
  /** what follows the key cap in the prompt (HTML) */
  prompt: string;
  activate: () => void;
}
export type TargetProvider = (p: THREE.Vector3, add: (t: ExtTarget) => void) => void;

const NOTE_POS: Record<string, [number, number]> = {
  decree: [-5, 315], hunter: [-305, 205], herbalist_note: [305, 265], knight_journal: [423, -461],
  bandit_ledger: [-223, -127], watchtower: [-375, -374], mothers_prayer: [-16, 346], royal_physician: [7, -432],
};
const CHEST_TABLE: Record<string, string> = { chest_low: 'chest_common', chest_mid: 'chest_common', chest_high: 'chest_rare' };
const BOSS_DIALOGUE: Record<string, string> = { boss_witch: 'morga', boss_knight: 'malrec', boss_king: 'king' };

/** Everything the player activates with E: people, bosses who talk first, chests, shards, notes, campfires, the castle barrier. */
export class Interactions {
  g: Game;
  target: Target | null = null;
  promptHtml: string | null = null;
  private notes: { id: string; x: number; z: number; obj: THREE.Object3D }[] = [];
  private openLids = new Map<number, number>();
  private dlg: { d: Dialogue; node: string; npc?: Npc; boss?: Enemy; pendingFight?: string; choices: number } | null = null;
  private shop: { id: string; stock: Item[] } | null = null;
  private keyHandler: (e: KeyboardEvent) => void;
  private portcullisY0 = 0;
  private portcullisOpen = 0;
  private barrierFade = 1;
  private barkT = new Map<string, number>();
  /** other systems add their own E-key targets here */
  providers: TargetProvider[] = [];
  private asking: ((i: number) => void) | null = null;

  constructor(g: Game) {
    this.g = g;
    // readable notes: a small lectern with a glowing parchment
    for (const n of LORE) {
      const p = NOTE_POS[n.id] ?? [LOC[n.location]?.x ?? 0, LOC[n.location]?.z ?? 0];
      let [x, z] = p;
      for (let k = 0; k < 12 && !isWalkable(x, z); k++) { x += 1.5; z += 1; }
      const obj = makeLectern();
      obj.position.set(x, groundHeight(x, z), z);
      obj.rotation.y = Math.atan2(LOC.ashford.x - x, LOC.ashford.z - z);
      g.engine.scene.add(obj);
      this.notes.push({ id: n.id, x, z, obj });
    }
    if (g.settle.portcullis) this.portcullisY0 = g.settle.portcullis.position.y;
    this.keyHandler = (e) => {
      if (this.g.mode !== 'dialogue' || !this.dlg) return;
      const m = /^Digit([1-9])$/.exec(e.code);
      if (m) { e.preventDefault(); this.choose(Number(m[1]) - 1); }
    };
    window.addEventListener('keydown', this.keyHandler);
  }

  // ------------------------------------------------------------------ world objects
  placeShard(n: 1 | 2 | 3) {
    const spot = this.g.settle.shardSpots[n];
    const s = S.createShard();
    s.object.position.set(spot.x, spot.y - 0.9, spot.z);
    this.g.engine.scene.add(s.object);
    this.g.shardObjs[n] = s.object;
  }

  removeShardObj(n: 1 | 2 | 3) {
    const o = this.g.shardObjs[n];
    if (o) { this.g.engine.scene.remove(o); delete this.g.shardObjs[n]; }
  }

  syncCastle() {
    const open = castleUnlocked(this.g.state.flags);
    const st = this.g.settle;
    if (open) {
      if (st.barrierCollider) removeCollider(st.barrierCollider);
      this.portcullisOpen = Math.max(this.portcullisOpen, this.g.mode === 'play' ? this.portcullisOpen : 1);
      if (this.g.mode !== 'play') { this.barrierFade = 0; if (st.barrier) st.barrier.visible = false; }
    } else {
      this.portcullisOpen = 0; this.barrierFade = 1;
      if (st.barrier) st.barrier.visible = true;
    }
  }

  /** Bosses that fall in battle still leave the shard: it is handed over directly. */
  grantShardAt(n: 2 | 3) {
    if (this.g.flag(`shard${n}`)) return;
    this.applyEffects([{ giveShard: n }]);
  }

  // ------------------------------------------------------------------ per-frame
  update(_dt: number) {
    const g = this.g, p = g.player.pos;
    let best: Target | null = null;
    const consider = (t: Target) => { if (!best || t.d < best.d) best = t; };
    for (const n of g.npcs) { const d = n.pos.distanceTo(p); if (d < 3) consider({ kind: 'npc', npc: n, d }); }
    for (const e of g.enemies) {
      if (!e.alive || e.state !== 'parley' || e.ally) continue;
      const d = e.pos.distanceTo(p);
      if (d < 5 + e.radius) consider({ kind: 'boss', enemy: e, d: d - 1 });
    }
    g.settle.chests.forEach((c, idx) => {
      if (g.state.openedChests.includes(c.id)) return;
      const d = Math.hypot(c.x - p.x, c.z - p.z); if (d < 2.2) consider({ kind: 'chest', idx, d });
    });
    for (const n of [1, 2, 3] as const) {
      if (!g.shardObjs[n]) continue;
      const s = g.settle.shardSpots[n]; const d = Math.hypot(s.x - p.x, s.z - p.z); if (d < 3.2) consider({ kind: 'shard', n, d });
    }
    this.notes.forEach((n, idx) => { const d = Math.hypot(n.x - p.x, n.z - p.z); if (d < 2.2) consider({ kind: 'note', idx, d }); });
    for (const id of CAMPS) { const l = LOC[id]; const d = Math.hypot(l.x - p.x, l.z - p.z); if (d < 3.6) consider({ kind: 'camp', id, d }); }
    const gate = LOC.castle_gate;
    if (!castleUnlocked(g.state.flags) && Math.hypot(gate.x - p.x, gate.z - 1 - p.z) < 6) consider({ kind: 'barrier', d: 5 });
    for (const provide of this.providers) provide(p, (ext) => consider({ kind: 'ext', ext, d: ext.d }));
    this.target = best;
    this.promptHtml = best ? this.promptFor(best) : null;
  }

  private promptFor(t: Target): string {
    const k = this.g.input.isTouch ? '' : '<span class="key">E</span> ';
    switch (t.kind) {
      case 'npc': return `${k}대화 — <b>${t.npc.def.name}</b>${t.npc.def.shop ? ' <span class="dim">(거래)</span>' : ''}`;
      case 'boss': return `${k}말을 건다 — <b>${t.enemy.def.name}</b>`;
      case 'chest': return `${k}상자 열기`;
      case 'shard': return `${k}<b style="color:#c89cff">왕관 조각</b> 집기`;
      case 'note': { const n = LORE.find((l) => l.id === this.notes[t.idx].id)!; return `${k}읽기 — ${n.title}`; }
      case 'camp': return `${k}모닥불에서 쉬기`;
      case 'barrier': return `${k}결계를 살핀다`;
      case 'ext': return `${k}${t.ext.prompt}`;
    }
  }

  updateVisuals(dt: number, t: number) {
    const g = this.g;
    // windows glow at night
    const night = g.sky ? g.sky.night : 1;
    structureMaterials.windowGlow.emissiveIntensity = 0.15 + night * 2.2;
    // shard bob
    for (const n of [1, 2, 3] as const) {
      const o = g.shardObjs[n]; if (!o) continue;
      const s = g.settle.shardSpots[n];
      o.position.y = s.y - 0.9 + Math.sin(t * 1.6 + n) * 0.12;
      o.rotation.y += dt * 0.8;
      if (Math.random() < dt * 6) g.fx.hollowWisp(s.x, s.y - 0.4, s.z);
    }
    // chest lids
    for (const [idx, a] of this.openLids) {
      const c = g.settle.chests[idx];
      const na = Math.min(1, a + dt * 2.5);
      this.openLids.set(idx, na);
      if (c.lid) c.lid.rotation.x = -na * 1.9;
    }
    // castle
    const st = g.settle;
    const open = castleUnlocked(g.state.flags);
    if (open) {
      this.portcullisOpen = Math.min(1, this.portcullisOpen + dt * 0.25);
      this.barrierFade = Math.max(0, this.barrierFade - dt * 0.6);
    }
    if (st.portcullis) st.portcullis.position.y = this.portcullisY0 + this.portcullisOpen * 5.2;
    if (st.barrier) {
      st.barrier.visible = this.barrierFade > 0.01;
      st.barrier.scale.setScalar(1 + (1 - this.barrierFade) * 0.3);
      st.barrier.traverse((o) => {
        const m = (o as THREE.Mesh).material as THREE.Material & { opacity?: number; emissiveIntensity?: number };
        if (m && 'opacity' in m) { m.transparent = true; m.opacity = (0.45 + Math.sin(t * 2) * 0.1) * this.barrierFade; }
      });
    }
    // lectern glow pulse
    for (const n of this.notes) {
      const read = g.state.readNotes.includes(n.id);
      const glow = n.obj.userData.glow as THREE.MeshStandardMaterial | undefined;
      if (glow) glow.emissiveIntensity = read ? 0.25 : 0.9 + Math.sin(t * 3) * 0.4;
    }
  }

  // ------------------------------------------------------------------ activation
  activate() {
    const t = this.target;
    if (!t) return;
    const g = this.g;
    switch (t.kind) {
      case 'npc': return this.talkNpc(t.npc);
      case 'boss': return this.talkBoss(t.enemy);
      case 'chest': return this.openChest(t.idx);
      case 'shard': return this.takeShard(t.n);
      case 'note': return this.readNote(t.idx);
      case 'camp': return this.camp(t.id);
      case 'barrier': g.ui.notify(MISC_TEXT.barrier, 'warn', 4); audio.play('error'); return;
      case 'ext': return t.ext.activate();
    }
  }

  private talkNpc(n: Npc) {
    const d = DIALOGUES[n.def.dialogue];
    if (!d) return this.bark(n);
    this.startDialogue(d, { npc: n });
  }

  private bark(n: Npc) {
    const set = BARKS[n.def.dialogue];
    if (!set) return;
    const g = this.g;
    const sc = shardCount(g.state.flags);
    const pool = sc >= 2 ? set.late : g.flag('knows_shards') ? set.mid : set.early;
    const i = ((this.barkT.get(n.def.id) ?? Math.floor(Math.random() * 10)) + 1) % pool.length;
    this.barkT.set(n.def.id, i);
    n.talking = true;
    setTimeout(() => (n.talking = false), 2500);
    g.ui.notify(`<b>${n.def.name}</b>: “${pool[i]}”`, 'speech', 5);
    audio.play('pageTurn', { volume: 0.4 });
  }

  private talkBoss(e: Enemy) {
    const id = BOSS_DIALOGUE[e.tag];
    const d = id ? DIALOGUES[id] : undefined;
    if (!d) return;
    this.startDialogue(d, { boss: e });
  }

  private ctx(): DialogueCtx {
    const g = this.g;
    return {
      flags: g.state.flags,
      gold: g.state.inventory.gold,
      items: (b) => countOf(g.state.inventory, b),
      questStage: (q) => questStageOf(g.state.quests as any, q),
      skill: (id) => g.state.progress.skills[id].level,
      perks: g.state.progress.perks,
    };
  }

  private startDialogue(d: Dialogue, who: { npc?: Npc; boss?: Enemy }) {
    const g = this.g;
    const node = startNode(d, this.ctx());
    this.dlg = { d, node, npc: who.npc, boss: who.boss, choices: 0 };
    g.mode = 'dialogue';
    g.input.exitLock();
    if (who.npc) who.npc.talking = true;
    audio.play('uiOpen', { volume: 0.5 });
    audio.duck(2);
    // look at the speaker
    const sp = (who.npc?.pos ?? who.boss?.pos)!;
    g.player.facing = Math.atan2(sp.x - g.player.pos.x, sp.z - g.player.pos.z);
    this.applyEffects(nodeEffects(d, node));
    this.render();
  }

  private render() {
    const dl = this.dlg; if (!dl) return;
    const node = dl.d.nodes[dl.node];
    const ctx = this.ctx();
    const vis = visibleChoices(node, ctx);
    const choices = vis.map((c) => {
      const bribeShort = c.check?.kind === 'bribe' && ctx.gold < (c.check.cost ?? 0);
      return { label: choiceLabel(c, ctx), enabled: !bribeShort, cls: c.check ? 'check' : '' };
    });
    if (!choices.length) choices.push({ label: dl.pendingFight ? '(무기를 든다)' : '(대화를 마친다)', enabled: true, cls: '' });
    dl.choices = vis.length;
    // the portrait is the dialogue box's optional fifth argument (the pixel UI shows it; the old UI ignores it)
    (this.g.ui.showDialogue as (...a: unknown[]) => void).call(this.g.ui, node.speaker, node.text, choices, (i: number) => this.choose(i), this.portraitOf(dl));
  }

  /** The speaker's face for the dialogue box (the model itself, drawn small). */
  private portraitOf(dl: { npc?: Npc; boss?: Enemy }): string | null {
    const g = this.g;
    if (dl.npc) {
      const def = dl.npc.def;
      return g.portraits.get(`npc:${def.id}`, () => { const r = createHumanoid(def.look); r.setWeapon('none'); return r; });
    }
    if (dl.boss?.human) {
      const def = dl.boss.def;
      // a second body of the same kind, made only to sit for the picture
      return g.portraits.get(`enemy:${def.id}`, () => { const e = new EnemyClass(def, 0, 0); e.human!.setWeapon('none'); return e.human!; });
    }
    return null;
  }

  private choose(i: number) {
    const g = this.g, dl = this.dlg; if (!dl) return;
    if (dl.choices === 0) { this.endDialogue(); return; }
    const node = dl.d.nodes[dl.node];
    const vis = visibleChoices(node, this.ctx());
    const choice = vis[i];
    if (!choice) return;
    if (choice.check?.kind === 'bribe' && g.state.inventory.gold < (choice.check.cost ?? 0)) { audio.play('error'); return; }
    const r = chooseOption(dl.d, dl.node, i, this.ctx(), g.rng);
    if (r.success === true) { g.state.stats.persuaded++; g.ui.notify('<b>성공</b>', 'skill', 2); audio.play('questUpdate', { volume: 0.6 }); }
    else if (r.success === false) { g.ui.notify('<b>실패</b>', 'warn', 2); audio.play('error'); }
    else audio.play('uiClick', { volume: 0.5 });
    const out = this.applyEffects(r.effects);
    if (out.shop) { const id = out.shop; this.endDialogue(true); this.openShop(id); return; }
    if (r.next) {
      dl.node = r.next;
      if (out.fight) dl.pendingFight = out.fight;
      this.render();
    } else {
      if (out.fight) dl.pendingFight = out.fight;
      this.endDialogue();
    }
  }

  /** Close any conversation without applying effects (e.g. the player died mid-dialogue). */
  cancelDialogue() {
    const dl = this.dlg;
    this.g.ui.hideDialogue();
    if (dl?.npc) dl.npc.talking = false;
    this.dlg = null;
    this.asking = null;
  }

  /**
   * A plain question with choices, outside the conversation trees (a shrine's offer).
   * `onChoose` gets the index picked, or -1 when the wanderer walks away (Esc).
   */
  ask(speaker: string, text: string, choices: { label: string; enabled?: boolean; cls?: string }[], onChoose: (i: number) => void) {
    const g = this.g;
    this.cancelDialogue();
    g.mode = 'dialogue';
    g.input.exitLock();
    audio.play('uiOpen', { volume: 0.5 });
    this.asking = onChoose;
    const list = choices.map((c) => ({ label: c.label, enabled: c.enabled ?? true, cls: c.cls ?? '' }));
    (g.ui.showDialogue as (...a: unknown[]) => void).call(g.ui, speaker, text, list, (i: number) => {
      const cb = this.asking;
      this.asking = null;
      audio.play('uiClick', { volume: 0.5 });
      this.endDialogue();
      cb?.(i);
    }, null);
  }

  dialogueKeys() {
    const inp = this.g.input;
    if (inp.uiPressed('menu')) {
      // Esc ends a conversation unless a fight is pending (then it starts the fight)
      this.endDialogue();
    }
  }

  private endDialogue(toShop = false) {
    const g = this.g, dl = this.dlg;
    g.ui.hideDialogue();
    if (dl?.npc) dl.npc.talking = false;
    this.dlg = null;
    // a question left unanswered (Esc) counts as walking away
    const walked = this.asking;
    this.asking = null;
    walked?.(-1);
    g.input.endFrame(); // the number/Esc key that closed the dialogue must not also cast a spell or open the menu
    if (!toShop) { g.mode = 'play'; g.input.requestLock(); }
    
    if (dl?.pendingFight) this.startFight(dl.pendingFight);
  }

  private startFight(enemyId: string) {
    const g = this.g;
    const e = g.enemies.find((x) => x.alive && x.def.id === enemyId);
    if (!e) return;
    e.hostile = true; e.ally = false;
    if (e.def.id === 'hollowKing' && !(e as any).peaceScaled) {
      (e as any).peaceScaled = true;
      const peaceful = ['shard1_stealth', 'shard2_peace', 'malrec_ally'].filter((f) => g.flag(f)).length;
      e.maxHp = Math.round(e.maxHp * (1 - 0.12 * peaceful)); e.hp = e.maxHp;
      if (peaceful) g.ui.notify(`피 흘리지 않고 얻은 조각 ${peaceful}개 — 공허왕의 힘이 약해졌다`, 'quest', 5);
    }
    e.awareness = 1;
    e.setState('chase');
    g.bossTarget = e;
    g.ui.banner(e.def.title ?? '결투', e.def.name);
    audio.play('bossRoar');
  }

  /** Apply dialogue-style effects to game state, then do the scene-side parts (shards, allies, notices). */
  applyEffects(effects: Effect[]) {
    const g = this.g;
    const flags = new Set(Object.keys(g.state.flags).filter((k) => g.state.flags[k]));
    const before = new Set(flags);
    const gold0 = g.state.inventory.gold;
    const out = applyDialogueEffects(effects, { flags, inv: g.state.inventory, quests: g.state.quests as any, progress: g.state.progress });
    for (const f of before) if (!flags.has(f)) delete g.state.flags[f];
    for (const f of flags) g.state.flags[f] = true;
    if (g.state.inventory.gold > gold0) g.state.stats.goldEarned += g.state.inventory.gold - gold0;
    for (const n of out.notices) g.ui.notify(n, n.includes('조각') ? 'quest' : n.includes('의뢰') ? 'quest' : n.includes('숙련') ? 'skill' : 'loot', 4);
    if (out.notices.some((n) => n.includes('의뢰'))) audio.play('questUpdate');
    for (const n of out.shardsGained) this.onShard(n as 1 | 2 | 3);
    for (const a of out.allies) {
      const e = g.enemies.find((x) => x.def.id === a);
      if (e) { e.ally = true; e.hostile = false; e.setState('wander'); g.ui.notify(`<b>${e.def.name}</b>이(가) 당신과 함께한다`, 'quest', 5); }
    }
    for (const f of flags) if (!before.has(f)) questApi.onFlag(g, f);
    // newly-enabled hotbar for tomes etc. is handled by useItem; recompute stats in case gear was given
    g.recalcStats();
    if (out.levelUps) { g.ui.banner('레벨 업', `레벨 ${g.state.progress.charLevel}`); audio.play('levelUp'); }
    // spells from tome items given by dialogue are learned when used
    if (castleUnlocked(g.state.flags) && !g.flag('castle_announced')) {
      g.state.flags.castle_announced = true;
      g.ui.banner('세 조각이 모였다', '북쪽, 발드렌 왕성으로');
      g.ui.notify(MISC_TEXT.barrierOpen, 'quest', 7);
      this.syncCastle();
    }
    syncMainQuest(g.state.quests as any, g.state.flags);
    return out;
  }

  private onShard(n: 1 | 2 | 3) {
    const g = this.g;
    this.removeShardObj(n);
    const s = g.settle.shardSpots[n];
    g.fx.ring(s.x, s.y - 0.5, s.z, 0xa266ff, 3);
    g.fx.burst(s.x, s.y - 0.5, s.z, 0xc89cff, 40);
    audio.play('shardGet');
    g.ui.banner(`왕관 조각 ${shardCount(g.state.flags)}/3`, ['', '잿털의 조각', '늪의 조각', '서리의 조각'][n]);
    g.save();
  }

  // ------------------------------------------------------------------ shards
  private takeShard(n: 1 | 2 | 3) {
    const g = this.g;
    const guardTag = n === 1 ? 'boss_wolf' : n === 2 ? 'boss_witch' : 'boss_knight';
    const guard = g.enemies.find((e) => e.alive && e.tag === guardTag && !e.ally);
    if (guard) {
      if (n === 1) {
        const near = guard.pos.distanceTo(g.player.pos) < 22;
        if (guard.awareness >= 0.6 || (near && guard.state !== 'sleep' && guard.state !== 'wander' && guard.state !== 'idle')) {
          g.ui.notify(SHARD_TEXT.guarded(guard.def.name), 'warn', 4); audio.play('error'); return;
        }
        g.setFlag('shard1_stealth');
        this.applyEffects([{ giveShard: 1 }]);
        g.ui.notify(SHARD_TEXT.stealth, 'quest', 6);
        g.gainXp('stealth', XP_REWARDS.sneakAttack * 2);
        return;
      }
      if (guard.state === 'parley') return this.talkBoss(guard);
      g.ui.notify(SHARD_TEXT.talkFirst(guard.def.name), 'warn', 4); audio.play('error'); return;
    }
    this.applyEffects([{ giveShard: n }]);
    g.ui.notify(SHARD_TEXT.taken, 'quest', 4);
  }

  // ------------------------------------------------------------------ chests, notes, camps
  private openChest(idx: number) {
    const g = this.g;
    const c = g.settle.chests[idx];
    if (g.state.openedChests.includes(c.id)) return;
    g.state.openedChests.push(c.id);
    this.openLids.set(idx, 0);
    const table = LOOT_TABLES[c.table] ? c.table : CHEST_TABLE[c.table] ?? 'chest_common';
    const loot = rollLoot(g.rng, table, Math.max(c.level, g.state.progress.charLevel));
    if (g.player.crouching && g.mods.silentLoot) g.gainXp('stealth', XP_REWARDS.silentLoot);
    audio.play('chestOpen');
    g.ui.notify(MISC_TEXT.chestOpened, '', 2);
    let gold = 0;
    for (const it of loot) { if (it.baseId === 'gold') gold += it.stack ?? 1; else g.giveItem(it); }
    if (gold) g.giveGold(gold);
    if (!loot.length) g.ui.notify(MISC_TEXT.chestEmpty, '', 2);
  }

  private readNote(idx: number) {
    const g = this.g;
    const n = LORE.find((l) => l.id === this.notes[idx].id)!;
    if (!g.state.readNotes.includes(n.id)) {
      g.state.readNotes.push(n.id);
      if (n.setsFlag) g.setFlag(n.setsFlag);
    }
    g.openReader(n.title, n.body);
  }

  private camp(id: string) {
    const g = this.g;
    const threat = g.enemies.some((e) => e.alive && e.hostile && !e.ally && e.pos.distanceTo(g.player.pos) < 25 && (e.state === 'chase' || e.state === 'attack' || e.state === 'alert'));
    if (threat) { g.ui.notify(CAMP_TEXT.enemiesNear, 'warn', 3); audio.play('error'); return; }
    g.state.lastCamp = id;
    g.mode = 'dialogue';
    g.input.exitLock();
    const choices = [CAMP_TEXT.rest, CAMP_TEXT.toNight, CAMP_TEXT.toMorning, CAMP_TEXT.leave];
    this.dlg = null;
    const handler = (i: number) => {
      g.ui.hideDialogue();
      window.removeEventListener('keydown', keys);
      g.input.endFrame();
      if (i === 3) { g.mode = 'play'; g.input.requestLock(); return; }
      const target = i === 1 ? 0.8 : i === 2 ? 0.27 : null;
      this.rest(target);
    };
    const keys = (e: KeyboardEvent) => { const m = /^Digit([1-4])$/.exec(e.code); if (m) handler(Number(m[1]) - 1); else if (e.code === 'Escape') handler(3); };
    window.addEventListener('keydown', keys);
    g.ui.showDialogue(CAMP_TEXT.title, `${CAMP_TEXT.body}  (${LOC[id].name})`, choices.map((c) => ({ label: c, enabled: true })), handler);
  }

  private rest(toTime: number | null) {
    const g = this.g;
    g.mode = 'reader'; // freeze input during the fade
    const grade = g.engine.grade.uniforms;
    let f = 0;
    const start = performance.now();
    const step = () => {
      const el = (performance.now() - start) / 1000;
      f = el < 0.8 ? el / 0.8 : el < 1.6 ? 1 : Math.max(0, 1 - (el - 1.6) / 0.8);
      grade.uFade.value = f;
      if (el >= 0.8 && !(step as any).done) {
        (step as any).done = true;
        g.state.hp = g.maxHp; g.state.mp = g.maxMp; g.state.sp = g.maxSp;
        if (toTime !== null) {
          let dt = toTime - g.state.dayTime; if (dt < 0) { dt += 1; g.state.day++; }
          g.state.dayTime = toTime;
        } else {
          g.state.dayTime = (g.state.dayTime + 0.06) % 1;
        }
        
        g.save();
        g.ui.notify(CAMP_TEXT.rested, '', 4);
        audio.play('healCast');
      }
      if (el < 2.4) requestAnimationFrame(step);
      else { grade.uFade.value = 0; g.mode = 'play'; g.input.requestLock(); }
    };
    requestAnimationFrame(step);
  }

  // ------------------------------------------------------------------ shop
  openShop(id: string) {
    const g = this.g;
    const def = SHOPS[id]; if (!def) return;
    const key = `${id}:${g.state.day}`;
    if (!this.shop || this.shop.id !== key) this.shop = { id: key, stock: buildShopStock(def, g.state.day * 31 + id.length) };
    g.mode = 'shop';
    g.input.exitLock();
    audio.play('uiOpen');
    this.renderShop(def.name);
  }

  private renderShop(title: string) {
    const g = this.g, st = this.shop!;
    const speech = g.state.progress.skills.speech.level;
    const pm = g.mods.priceMult * g.relic.priceMult;
    const def = SHOPS[st.id.split(':')[0]];
    const stock = st.stock.map((item) => ({ item, price: buyPrice(item, speech, pm) }));
    const bag = g.state.inventory.items
      .filter((it) => !isEquipped(g.state.inventory, it.uid) && it.kind !== 'quest' && (!def.buysKinds || def.buysKinds.includes(it.kind)))
      .map((item) => ({ item, price: sellPrice(item, speech, pm) }));
    g.ui.showShop(title, stock, bag, g.state.inventory.gold,
      (i) => {
        const s = stock[i]; if (!s) return;
        if (g.state.inventory.gold < s.price) { g.ui.notify('금화가 부족하다', 'warn', 2); audio.play('error'); return; }
        g.state.inventory.gold -= s.price;
        let item = s.item;
        if ((item.stack ?? 1) > 1) { item = { ...makeItem(item.baseId), }; s.item.stack = (s.item.stack ?? 1) - 1; }
        else st.stock.splice(st.stock.indexOf(s.item), 1);
        addItem(g.state.inventory, item);
        g.gainXp('speech', XP_REWARDS.trade);
        g.ui.notify(msg.bought(item.name, s.price), 'loot', 2.5);
        audio.play('gold');
        this.renderShop(title);
      },
      (uid) => {
        const b = bag.find((x) => x.item.uid === uid); if (!b) return;
        const one = { ...b.item, stack: 1 };
        removeItem(g.state.inventory, uid, 1);
        g.state.inventory.gold += b.price;
        g.state.stats.goldEarned += b.price;
        if (b.item.kind === 'equip') st.stock.push(one);
        g.gainXp('speech', XP_REWARDS.trade);
        g.ui.notify(msg.sold(b.item.name, b.price), 'loot', 2.5);
        audio.play('gold', { volume: 0.6 });
        this.renderShop(title);
      },
      () => this.closeShop());
  }

  closeShop() {
    const g = this.g;
    g.ui.closeMenu();
    g.mode = 'play';
    g.input.requestLock();
    audio.play('uiClose');
  }

  // ------------------------------------------------------------------ ending
  ending() {
    const g = this.g;
    g.mode = 'ending';
    g.input.exitLock();
    g.ui.hideDialogue();
    this.dlg = null;
    g.bossTarget = null;
    g.state.flags.king_defeated = true;
    syncMainQuest(g.state.quests as any, g.state.flags);
    audio.setMusic('victory');
    const lines = endingSummary(g.state.flags);
    const s = g.state.stats;
    const mins = Math.round(g.state.playTime / 60);
    const top = Object.entries(g.state.progress.skills).sort((a, b) => b[1].level - a[1].level).slice(0, 3);
    const SK: Record<string, string> = { blade: '검술', archery: '궁술', destruction: '파괴 마법', restoration: '회복 마법', stealth: '은신', speech: '말솜씨', athletics: '체력 단련' };
    setTimeout(() => {
      g.ui.showHud(false);
      const el = g.ui.screen('ending-screen', `
        <div class="et">새벽</div>
        <div class="es">발드렌의 긴 밤이 끝났다</div>
        <div class="el">${lines.map((l) => `<p>${l}</p>`).join('')}</div>
        <div class="ending-stats">
          <div><b>${g.state.progress.charLevel}</b>레벨</div>
          <div><b>${mins}분</b>플레이 시간</div>
          <div><b>${s.kills}</b>쓰러뜨린 적 (은신 ${s.sneakKills})</div>
          <div><b>${s.persuaded}</b>설득 성공</div>
          <div><b>${s.spellsCast}</b>시전한 주문</div>
          <div><b>${top.map(([k]) => SK[k] ?? k).slice(0, 2).join(' · ')}</b>당신의 길</div>
        </div>
        <div class="title-menu"><div class="tm interactive" id="end-continue">세계에 남기</div><div class="tm interactive" id="end-title">처음으로</div></div>`);
      (el.querySelector('#end-continue') as HTMLElement).onclick = () => { el.remove(); g.ui.showHud(true); g.mode = 'play'; g.input.requestLock(); g.save(); };
      (el.querySelector('#end-title') as HTMLElement).onclick = () => { g.save(); location.reload(); };
    }, 2600);
    void deleteSave; void RARITY_NAMES;
  }
}

function makeLectern(): THREE.Object3D {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x5a3e26, roughness: 0.9, flatShading: true });
  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.1, 1.0, 6), wood); post.position.y = 0.5; post.castShadow = true;
  const top = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.06, 0.46), wood); top.position.set(0, 1.04, 0); top.rotation.x = -0.45;
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 0.1, 6), wood); base.position.y = 0.05;
  const glowMat = matEmissive(0xffe2a0, 0.9);
  glowMat.color.setHex(0xe8d6a8);
  const paper = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.012, 0.34), glowMat); paper.position.set(0, 1.08, 0.01); paper.rotation.x = -0.45;
  g.add(post, top, base, paper);
  g.userData.glow = glowMat;
  return g;
}
