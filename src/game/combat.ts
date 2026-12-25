import * as THREE from 'three';
import type { Game } from './game';
import type { Enemy } from '../entities/enemy';
import { onStruck } from './ai';
import { computeDamage, staminaCost } from '../logic/combat';
import { XP_REWARDS } from '../logic/progression';
import { spellCost, spellDamage, healAmount } from '../logic/spells';
import { SPELLS } from '../data/spells';
import { findItem, equip } from '../logic/inventory';
import { rollLoot, generateItem } from '../logic/items';
import { groundHeight } from '../logic/world';
import { audio } from '../audio/audio';
import { queryNear } from './collision';
import { questApi } from './quests';
import { matEmissive } from '../models/materials';

/** What a blow or a bolt can leave on the wanderer besides the wound. */
export type Touch = 'burn' | 'chill' | 'web' | 'shock' | 'leech';

const BOLT_COL: Record<string, number> = { firebolt: 0xff7a2a, darkBolt: 0xa050ff, bolt: 0x7aff6a, ghostBolt: 0x9fe8ff };

interface Projectile {
  kind: 'arrow' | 'firebolt' | 'enemyArrow' | 'bolt' | 'darkBolt' | 'ghostBolt';
  touch?: Touch[];
  pos: THREE.Vector3; vel: THREE.Vector3; life: number; damage: number; fromPlayer: boolean;
  mesh: THREE.Object3D; pierce: number; hit: Set<number>; gravity: number; source?: Enemy; charge?: number; sneak?: boolean;
}

const arrowGeo = new THREE.CylinderGeometry(0.02, 0.02, 0.8, 4).rotateX(Math.PI / 2);
const arrowMat = new THREE.MeshStandardMaterial({ color: 0x6a5030, roughness: 0.8 });
const orbGeo = new THREE.IcosahedronGeometry(0.22, 1);

export class Combat {
  g: Game;
  projectiles: Projectile[] = [];
  hurtFlash = 0;
  private riposteReady = 0;
  private blockStart = -1;
  private lastMelee = 'sword';

  constructor(g: Game) { this.g = g; this.bindPlayerHooks(); }

  bindPlayerHooks() {
    const g = this.g;
    const p = () => g.player;
    g.player.hooks = {
      staminaFor: (what, dt) => {
        const st = g.state;
        if (what === 'sprint') return st.sp > 1;
        if (what === 'block') { if (st.sp > 1) return true; return false; }
        const cost = what === 'attack' ? staminaCost('attack1') : what === 'heavy' ? staminaCost('heavy') : staminaCost('roll');
        if (st.sp < cost * 0.5) { audio.play('error', { volume: 0.3 }); return false; }
        st.sp -= cost * (what === 'roll' ? 1 : 1);
        if (what === 'roll') { g.gainXp('athletics', 1.5); }
        void dt;
        return true;
      },
      onStrike: (kind) => this.playerStrike(kind),
      onCast: () => this.castSlot(0, true),
      onBowRelease: (charge) => this.fireArrow(charge),
      onFootstep: (surface) => {
        const map = { grass: 'footstepGrass', stone: 'footstepStone', snow: 'footstepSnow', water: 'footstepWater' } as const;
        audio.play(map[surface], { volume: p().crouching ? 0.15 : p().sprinting ? 0.55 : 0.35 });
      },
      onRoll: () => { audio.play('roll', { volume: 0.5 }); g.fx.dust(p().pos.x, p().pos.y, p().pos.z, 6); },
      canCast: () => true,
      meleeTarget: () => {
        // the closest foe within a long arm's reach, wherever it stands; ones ahead of the camera win ties
        const pl = p(), f = g.cam.forward();
        let best: Enemy | null = null, bestScore = Infinity;
        for (const e of g.enemies) {
          if (!e.alive || e.ally || e.hostile === false || e.hidden) continue;
          const dx = e.pos.x - pl.pos.x, dz = e.pos.z - pl.pos.z, d = Math.hypot(dx, dz);
          const reach = 3.2 + e.radius;
          if (d > reach) continue;
          const ahead = d > 0.01 ? (dx * f.x + dz * f.z) / d : 1;
          const score = d - ahead * 0.6;
          if (score < bestScore) { bestScore = score; best = e; }
        }
        return best ? { x: best.pos.x, z: best.pos.z } : null;
      },
    };
  }

  // ---------------------------------------------------------------- player melee
  playerStrike(kind: 'attack1' | 'attack2' | 'attack3' | 'heavy') {
    const g = this.g, pl = g.player;
    const heavy = kind === 'heavy';
    const whirl = heavy && g.mods.whirlwind;
    const range = (g.stats.weapon === 'greatsword' ? 3.0 : g.stats.weapon === 'dagger' ? 2.0 : 2.5) + (heavy ? 0.4 : 0);
    const arc = whirl ? Math.PI * 2 : heavy ? 2.4 : 1.9;
    audio.play(heavy ? 'swingHeavy' : 'swing', { volume: 0.6 });
    const fwd = pl.forward();
    let hits = 0;
    for (const e of g.enemies) {
      if (!e.alive || e.ally) continue;
      const dx = e.pos.x - pl.pos.x, dz = e.pos.z - pl.pos.z;
      const d = Math.hypot(dx, dz) - e.radius;
      if (d > range) continue;
      const ang = Math.acos(THREE.MathUtils.clamp((dx * fwd.x + dz * fwd.z) / Math.max(0.001, Math.hypot(dx, dz)), -1, 1));
      if (ang > arc / 2) continue;
      hits++;
      const w = g.state.inventory.equipped.weapon ? findItem(g.state.inventory, g.state.inventory.equipped.weapon) : null;
      const base = (w?.damage ?? 3) + (g.stats.damage ?? 0) - (w?.damage ?? 0) * 0; // stats.damage includes weapon? use weapon + affix
      const mult = (kind === 'attack3' ? 1.35 : heavy ? (whirl ? 1.6 : 2.0) : 1) * (this.riposteReady > 0 ? 2 : 1);
      this.damageEnemy(e, base, { skill: 'blade', mult, element: g.stats.fireDmg ? 'fire' : undefined, knock: heavy ? 5 : 2, stagger: heavy || kind === 'attack3' });
    }
    if (hits) { this.riposteReady = 0; g.cam.addShake(heavy ? 0.5 : 0.25); this.hitstop(heavy ? 0.09 : 0.05); }
    if (whirl) g.fx.ring(pl.pos.x, pl.pos.y + 0.6, pl.pos.z, 0xd8d0c0, 1.2, 30);
  }

  /** Freezes the fight for a blink so a hit lands with weight. Counted in real time by the game loop. */
  hitstop(s: number) {
    this.g.hitstopT = Math.max(this.g.hitstopT, s);
  }

  /** Central damage function for player → enemy */
  damageEnemy(e: Enemy, base: number, o: { skill: 'blade' | 'archery' | 'destruction' | 'restoration'; mult?: number; element?: 'fire' | 'frost' | 'shock' | 'holy'; knock?: number; stagger?: boolean; dirFrom?: THREE.Vector3; flat?: boolean }) {
    const g = this.g;
    if (!e.alive) return 0;
    const unaware = e.awareness < 1 && e.state !== 'chase' && e.state !== 'attack';
    const sneak = unaware && (g.player.crouching || o.skill === 'archery') && e.hostile !== false || (e.state === 'sleep');
    const skillLevel = g.state.progress.skills[o.skill].level;
    let resist = 0;
    if (o.element === 'fire') resist = e.def.resist?.fire ?? 0;
    if (o.element === 'frost') resist = e.def.resist?.frost ?? 0;
    // things with no flesh give way to steel and arrows less than to spells
    if (!o.element) resist = e.def.resist?.physical ?? 0;
    // a named one shrugs off a share of every wound, on top of what its kind does
    if (e.eliteResist) resist = 1 - (1 - resist) * (1 - e.eliteResist);
    const daggerBonus = g.stats.weapon === 'dagger' ? 1.5 : 1;
    const uniqueSneak = g.stats.uniques.includes('sneakDouble') ? 2 : 1;
    const r = computeDamage({
      base, skillLevel: o.flat ? 0 : skillLevel, mult: (o.mult ?? 1), critChance: (g.stats.critChance ?? 0) / 100, critMult: 1.6,
      armor: e.def.armor, sneak, sneakMult: g.mods.sneakMult * daggerBonus * uniqueSneak, resist, rng: g.rng,
    });
    let amount = r.amount;
    // elemental extra from gear
    if (o.skill === 'blade' || o.skill === 'archery') amount += Math.round((g.stats.fireDmg ?? 0) * (1 - (e.def.resist?.fire ?? 0)) + (g.stats.frostDmg ?? 0) * (1 - (e.def.resist?.frost ?? 0)));
    if (o.element === 'holy' && e.def.undead) amount = Math.round(amount * 1.6);
    e.hp -= amount;
    e.hitFlash = 0.15;
    e.awareness = 1;
    if (e.state === 'parley' || e.state === 'sleep') { e.hostile = true; e.setState('chase'); }
    if (!e.hostile && !e.def.passive) e.hostile = true;
    // effects
    if (o.element === 'fire' || g.stats.uniques.includes('igniteOnHit') && o.skill === 'blade') { e.burning = 4; e.burnDps = 4 + skillLevel * 0.08; }
    if (o.element === 'frost') { e.slowed = 3; if (g.mods.frostFreeze) e.frozen = 1.6; }
    if (g.mods.bleed && o.skill === 'blade') e.bleed = 4;
    if (g.stats.lifeSteal && (o.skill === 'blade' || o.skill === 'archery')) g.state.hp = Math.min(g.maxHp, g.state.hp + amount * g.stats.lifeSteal / 100);
    // knockback & stagger
    const from = o.dirFrom ?? g.player.pos;
    const dir = new THREE.Vector3(e.pos.x - from.x, 0, e.pos.z - from.z).normalize();
    const kb = (o.knock ?? 1.5) * (1 - e.staggerResist);
    e.vel.addScaledVector(dir, kb);
    if ((o.stagger || amount > e.maxHp * 0.25) && Math.random() > e.staggerResist && e.state !== 'dead') e.setState('stagger');
    // feedback
    const hitPos = new THREE.Vector3(e.pos.x, e.pos.y + e.height * 0.6, e.pos.z);
    if (e.def.undead) { audio.play('hitArmor', { volume: 0.6 }); g.fx.sparks(hitPos.x, hitPos.y, hitPos.z, 10); }
    else if (e.def.armor > 18) { audio.play('hitArmor', { volume: 0.6 }); g.fx.sparks(hitPos.x, hitPos.y, hitPos.z, 8); g.fx.blood(hitPos.x, hitPos.y, hitPos.z, 4, e.def.faction === 'hollow' ? 0x3a1060 : 0x6a0a0a); }
    else { audio.play('hitFlesh', { volume: 0.7 }); g.fx.blood(hitPos.x, hitPos.y, hitPos.z, 10, e.def.faction === 'hollow' ? 0x3a1060 : 0x6a0a0a); }
    g.floatAt(hitPos, String(amount), sneak ? 'sneak' : r.crit ? 'crit' : '');
    if (r.crit || sneak) {
      // a critical hit must be felt, not read: longer freeze, harder shake, a star of shards, a ringing blade
      g.fx.crit(hitPos.x, hitPos.y, hitPos.z);
      this.hitstop(0.11);
      g.cam.addShake(0.45);
      audio.play('crit', { volume: 0.8 });
    }
    if (sneak) { g.ui.notify(`은신 공격! ×${(g.mods.sneakMult * daggerBonus * uniqueSneak).toFixed(1)}`, '', 2); g.gainXp('stealth', XP_REWARDS.sneakAttack ?? 15); }
    // skill xp
    g.gainXp(o.skill, (o.skill === 'destruction' ? (XP_REWARDS.spellHit ?? 4) : XP_REWARDS.hit) * (1 + e.level * 0.15));
    g.inCombat = 6;
    if (e.isBoss) g.bossTarget = e;
    if (e.hp <= 0) this.killEnemy(e, o.skill, sneak);
    else onStruck(g, e);
    return amount;
  }

  killEnemy(e: Enemy, skill: string, sneak: boolean) {
    const g = this.g;
    e.hp = 0;
    e.setState('dead');
    e.vel.set(0, 0, 0);
    g.state.stats.kills++;
    g.state.kills[e.def.id] = (g.state.kills[e.def.id] ?? 0) + 1;
    if (sneak) g.state.stats.sneakKills++;
    // the killing blow: one long frozen white frame
    e.hitFlash = Math.max(e.hitFlash, 0.2);
    this.hitstop(e.isBoss ? 0.28 : 0.1);
    g.cam.addShake(e.isBoss ? 0.9 : 0.3);
    g.gainXp(skill as any, Math.round((XP_REWARDS.kill ?? 10) * e.eliteXp));
    if (g.stats.uniques.includes('killMana')) g.state.mp = Math.min(g.maxMp, g.state.mp + 15);
    audio.play(e.def.model.includes('olf') ? 'wolfYelp' : e.human ? 'humanDeath' : e.def.model === 'troll' ? 'trollRoar' : 'wolfYelp', { volume: 0.8 });
    if (!e.lootDropped) {
      e.lootDropped = true;
      const items = rollLoot(g.rng, e.def.lootTable, e.level);
      // a named one always leaves one piece of gear, and a better one than its kin would
      if (e.eliteLoot > 0) items.push(generateItem(g.rng, { level: e.level, rarityBoost: e.eliteLoot }));
      g.pickups.drop(e.pos.x, e.pos.z, items, e.def.boss ? 'boss' : e.elite.length ? 'chest' : 'normal');
    }
    g.onEnemyKilled(e);
    if (e.eliteSplit > 0) g.splitElite(e);
    questApi.onKill(g, e);
    if (e.isBoss && g.bossTarget === e) { setTimeout(() => { if (g.bossTarget === e) g.bossTarget = null; }, 2500); }
  }

  // ---------------------------------------------------------------- player takes damage
  damagePlayer(amount: number, from: THREE.Vector3, o: { melee?: boolean; knock?: number; element?: string; source?: Enemy; unblockable?: boolean; touch?: Touch[] } = {}) {
    const g = this.g, pl = g.player;
    if (pl.dead || g.mode === 'dialogue' || g.mode === 'ending') return;
    if (pl.iframes > 0) { if (o.melee) audio.play('whoosh', { volume: 0.4 }); return; }
    const dir = new THREE.Vector3(pl.pos.x - from.x, 0, pl.pos.z - from.z).normalize();
    const facingDot = -(dir.x * pl.forward().x + dir.z * pl.forward().z);
    let blocked = false;
    // ward absorbs
    if (g.wardT > 0 && facingDot > 0.2) {
      const absorb = Math.min(amount, g.state.mp * 2);
      g.state.mp -= absorb / 2;
      amount -= absorb;
      g.fx.burst(pl.pos.x + pl.forward().x, pl.pos.y + 1.2, pl.pos.z + pl.forward().z, 0xfff0a0, 12, 3);
      audio.play('block', { volume: 0.6 });
      g.gainXp('restoration', 2);
      if (amount <= 0) return;
    }
    if (pl.blocking && facingDot > 0.3 && !o.unblockable) {
      blocked = true;
      const perfect = g.time - (pl as any).blockStartT < 0.25;
      if (perfect && g.mods.riposte && o.source) {
        o.source.setState('stagger');
        this.riposteReady = 2;
        audio.play('parry');
        g.fx.sparks(pl.pos.x + pl.forward().x, pl.pos.y + 1.3, pl.pos.z + pl.forward().z, 20);
        g.ui.notify('완벽한 막기!', '', 1.5);
        if (g.stats.uniques.includes('blockHeal')) g.state.hp = Math.min(g.maxHp, g.state.hp + 10);
        g.gainXp('blade', 6);
        return;
      }
      g.state.sp -= staminaCost('block') + amount * 0.6;
      if (g.state.sp < 0) { g.state.sp = 0; blocked = false; pl.takeHit(dir.clone().multiplyScalar(3), true); }
      else { audio.play('block'); g.fx.sparks(pl.pos.x + pl.forward().x * 0.6, pl.pos.y + 1.2, pl.pos.z + pl.forward().z * 0.6, 10); g.gainXp('blade', 2); }
    }
    const armor = g.stats.armor ?? 0;
    let dmg = amount * (100 / (100 + armor));
    if (blocked) dmg *= 0.3;
    dmg = Math.max(1, Math.round(dmg));
    g.state.hp -= dmg;
    g.inCombat = 6;
    this.hurtFlash = Math.min(1, this.hurtFlash + (blocked ? 0.1 : 0.4));
    g.cam.addShake(blocked ? 0.15 : 0.45);
    g.floatAt(new THREE.Vector3(pl.pos.x, pl.pos.y + 2, pl.pos.z), String(dmg), 'player');
    if (!blocked) { audio.play('playerHurt', { volume: 0.7 }); pl.takeHit(dir.multiplyScalar(o.knock ?? 3), !g.mods.noStagger && dmg > 8); g.fx.blood(pl.pos.x, pl.pos.y + 1.2, pl.pos.z, 6); }
    // a blow that got through leaves its mark (a raised shield keeps fire, frost and webbing off)
    if (o.touch && !blocked) for (const t of o.touch) g.afflict(t, dmg, o.source);
    if (g.state.hp <= 0) { g.state.hp = 0; g.onPlayerDeath(); }
  }

  // ---------------------------------------------------------------- spells
  castSlot(slot: number, fromStaff = false) {
    const g = this.g, pl = g.player;
    const id = g.state.hotbar[slot];
    if (!id) return;
    const sp = SPELLS[id];
    if (!sp) return;
    if (pl.dead || (pl.busy && !fromStaff)) return;
    if ((g.cooldowns[id] ?? 0) > 0) return;
    const cost = spellCost(sp, g.state.progress.perks, g.stats);
    if (g.state.mp < cost) { g.ui.notify('마나가 부족하다', 'warn', 1.5); audio.play('error', { volume: 0.4 }); return; }
    g.state.mp -= cost;
    g.cooldowns[id] = sp.cooldown;
    g.state.stats.spellsCast++;
    if (!fromStaff) { pl.startAction('cast'); }
    pl.faceCamera(g.cam);
    const staffMult = g.stats.weapon === 'staff' ? 1.25 : 1;
    const origin = new THREE.Vector3(pl.pos.x, pl.pos.y + 1.4, pl.pos.z).addScaledVector(pl.forward(), 0.8);
    const aim = this.aimDir();
    const skill = sp.skill;
    const lvl = g.state.progress.skills[skill].level;
    switch (sp.kind) {
      case 'projectile': {
        audio.play('fireCast');
        const dmg = spellDamage(sp, lvl, g.stats) * staffMult;
        this.spawnProjectile('firebolt', origin, aim.multiplyScalar(sp.speed ?? 26), dmg, true);
        break;
      }
      case 'nova': {
        audio.play('frostCast');
        const r = sp.radius ?? 6;
        g.fx.ring(pl.pos.x, pl.pos.y, pl.pos.z, 0x9fe0ff, r / 2.2, 80);
        g.fx.burst(pl.pos.x, pl.pos.y + 1, pl.pos.z, 0xcff4ff, 40, 5, 0.3, 0.6);
        let any = false;
        for (const e of g.enemies) if (e.alive && !e.ally && e.pos.distanceTo(pl.pos) < r + e.radius) { any = true; this.damageEnemy(e, spellDamage(sp, lvl, g.stats) * staffMult, { skill: 'destruction', element: 'frost', knock: 4, flat: true }); }
        g.fire.extinguishAround(pl.pos.x, pl.pos.z, r);
        if (!any) g.gainXp('destruction', 1);
        break;
      }
      case 'chain': {
        audio.play('lightning');
        const maxT = g.mods.chainLightning ? Math.max(3, g.mods.chainCount) : 1;
        let from = origin.clone();
        const hit = new Set<Enemy>();
        let cur: Enemy | null = this.findTarget(sp.range ?? 18, aim);
        for (let i = 0; i < maxT && cur; i++) {
          hit.add(cur);
          const to = new THREE.Vector3(cur.pos.x, cur.pos.y + cur.height * 0.6, cur.pos.z);
          this.lightningBolt(from, to);
          this.damageEnemy(cur, spellDamage(sp, lvl, g.stats) * staffMult * (i === 0 ? 1 : 0.7), { skill: 'destruction', element: 'shock', stagger: true, flat: true });
          from = to;
          let best: Enemy | null = null, bd = sp.radius ?? 7;
          for (const e of g.enemies) { if (!e.alive || hit.has(e) || e.ally) continue; const d = e.pos.distanceTo(cur.pos); if (d < bd) { bd = d; best = e; } }
          cur = best;
        }
        if (!hit.size) { this.lightningBolt(origin, origin.clone().addScaledVector(aim, 14)); }
        g.cam.addShake(0.2);
        break;
      }
      case 'heal': {
        audio.play('healCast');
        const amt = healAmount(sp, lvl, g.stats);
        g.state.hp = Math.min(g.maxHp, g.state.hp + amt);
        g.fx.heal(pl.pos.x, pl.pos.y, pl.pos.z);
        g.floatAt(new THREE.Vector3(pl.pos.x, pl.pos.y + 2, pl.pos.z), `+${Math.round(amt)}`, 'heal');
        g.gainXp('restoration', (XP_REWARDS.healPer10 ?? 2) * amt / 10 + 1);
        if (g.mods.healAura) {
          const r = sp.radius ?? 6;
          g.fx.ring(pl.pos.x, pl.pos.y, pl.pos.z, 0xfff3a0, r / 2.2, 60);
          for (const e of g.enemies) {
            if (!e.alive) continue;
            const d = e.pos.distanceTo(pl.pos);
            if (d > r) continue;
            if (e.ally) e.hp = Math.min(e.maxHp, e.hp + amt);
            else if (e.def.undead) this.damageEnemy(e, amt * 0.8, { skill: 'restoration', element: 'holy', flat: true });
          }
        }
        break;
      }
      case 'ward': {
        audio.play('wardCast');
        g.wardT = sp.duration ?? 6;
        g.fx.burst(pl.pos.x + pl.forward().x, pl.pos.y + 1.2, pl.pos.z + pl.forward().z, 0xfff0a0, 30, 2);
        g.gainXp('restoration', 2);
        break;
      }
    }
  }

  aimDir(): THREE.Vector3 {
    // aim along the camera ray, flattened slightly toward the horizon
    const g = this.g;
    const cam = g.engine.camera;
    const dir = new THREE.Vector3();
    cam.getWorldDirection(dir);
    dir.y = THREE.MathUtils.clamp(dir.y + 0.08, -0.4, 0.5);
    // soft lock-on: snap toward the nearest enemy in a cone
    const t = this.findTarget(30, dir.clone().setY(0).normalize(), 0.35);
    if (t) {
      const o = new THREE.Vector3(g.player.pos.x, g.player.pos.y + 1.4, g.player.pos.z);
      const to = new THREE.Vector3(t.pos.x, t.pos.y + t.height * 0.55, t.pos.z).sub(o).normalize();
      return to;
    }
    return dir.normalize();
  }

  findTarget(range: number, dir: THREE.Vector3, cone = 0.6): Enemy | null {
    const g = this.g, p = g.player.pos;
    let best: Enemy | null = null, bs = -Infinity;
    const flat = dir.clone().setY(0).normalize();
    for (const e of g.enemies) {
      if (!e.alive || e.ally || (e.hidden && e.sensedT <= 0) || (!e.hostile && !e.def.passive && e.state === 'parley')) continue;
      const dx = e.pos.x - p.x, dz = e.pos.z - p.z;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 0.01) continue;
      const dot = (dx * flat.x + dz * flat.z) / d;
      if (dot < 1 - cone) continue;
      const score = dot * 2 - d / range;
      if (score > bs) { bs = score; best = e; }
    }
    return best;
  }

  lightningBolt(a: THREE.Vector3, b: THREE.Vector3) {
    const g = this.g;
    const n = Math.ceil(a.distanceTo(b) / 0.4);
    for (let i = 0; i <= n; i++) {
      const t = i / n;
      const p = a.clone().lerp(b, t);
      p.x += (Math.random() - 0.5) * 0.5; p.y += (Math.random() - 0.5) * 0.5; p.z += (Math.random() - 0.5) * 0.5;
      g.fx.trail(p.x, p.y, p.z, 0xb8d8ff, 0.3);
    }
    g.fx.burst(b.x, b.y, b.z, 0xd8ecff, 16, 4, 0.2, 0.3);
  }

  fireArrow(charge: number) {
    const g = this.g, pl = g.player;
    if (charge < 0.15) return;
    const w = g.state.inventory.equipped.weapon ? findItem(g.state.inventory, g.state.inventory.equipped.weapon) : null;
    const base = (w?.damage ?? 8) * (0.35 + charge * 0.85);
    const origin = new THREE.Vector3(pl.pos.x, pl.pos.y + 1.5, pl.pos.z).addScaledVector(pl.forward(), 0.6);
    const dir = this.aimDir();
    audio.play('bowRelease');
    const speed = 30 + charge * 30;
    const shots = g.mods.multishot && charge > 0.95 ? 3 : 1;
    for (let i = 0; i < shots; i++) {
      const d = dir.clone();
      if (i > 0) d.applyAxisAngle(new THREE.Vector3(0, 1, 0), (i === 1 ? 1 : -1) * 0.12);
      const p = this.spawnProjectile('arrow', origin.clone(), d.multiplyScalar(speed), base, true);
      p.pierce = g.mods.pierce ? 3 : 1;
      p.charge = charge;
    }
  }

  spawnProjectile(kind: Projectile['kind'], pos: THREE.Vector3, vel: THREE.Vector3, damage: number, fromPlayer: boolean, source?: Enemy): Projectile {
    const g = this.g;
    let mesh: THREE.Object3D;
    if (kind === 'arrow' || kind === 'enemyArrow') { mesh = new THREE.Mesh(arrowGeo, arrowMat); }
    else {
      mesh = new THREE.Mesh(orbGeo, matEmissive(BOLT_COL[kind] ?? 0x7aff6a, 3)); // its light comes from the shared pool (update)
    }
    mesh.position.copy(pos);
    g.engine.scene.add(mesh);
    const p: Projectile = { kind, pos: pos.clone(), vel, life: 4, damage, fromPlayer, mesh, pierce: 1, hit: new Set(), gravity: kind.includes('rrow') ? 9.8 * 0.5 : 0, source };
    this.projectiles.push(p);
    return p;
  }

  update(dt: number) {
    const g = this.g;
    if (this.riposteReady > 0) this.riposteReady -= dt;
    // block timing for perfect blocks
    const pl = g.player as any;
    if (pl.blocking && this.blockStart < 0) { this.blockStart = g.time; pl.blockStartT = g.time; }
    if (!pl.blocking) this.blockStart = -1;
    // slow-time aim perk
    if (g.mods?.slowAim && g.player.action === 'bow' && g.player.bowCharge > 0.95) g.slowMo = Math.min(g.slowMo, 0.5);
    else if (g.slowMo === 0.5) g.slowMo = 1;

    for (const p of [...this.projectiles]) {
      p.life -= dt;
      p.vel.y -= p.gravity * dt;
      const prev = p.pos.clone();
      p.pos.addScaledVector(p.vel, dt);
      p.mesh.position.copy(p.pos);
      if (p.kind.includes('rrow')) p.mesh.lookAt(p.pos.clone().add(p.vel));
      else {
        const col = p.kind === 'firebolt' ? 0xff8a3a : p.kind === 'darkBolt' ? 0x9a4dff : p.kind === 'ghostBolt' ? 0xbff2ff : 0x8aff6a;
        g.lightPool.request(p.pos.x, p.pos.y, p.pos.z, BOLT_COL[p.kind] ?? 0x7aff6a, 4, 8, 2);
        g.fx.trail(p.pos.x, p.pos.y, p.pos.z, col, 0.45);
        if (Math.random() < 0.5) g.fx.trail(p.pos.x, p.pos.y, p.pos.z, 0xffe0a0, 0.15);
      }
      let done = p.life <= 0;
      const gy = groundHeight(p.pos.x, p.pos.z);
      if (p.pos.y < gy) { done = true; this.impact(p, null); }
      // static obstacles
      if (!done) for (const c of queryNear(p.pos.x, p.pos.z, 1)) {
        if (c.kind === 'circle' && Math.hypot(p.pos.x - c.x, p.pos.z - c.z) < c.r && p.pos.y < gy + 6) { done = true; this.impact(p, null); break; }
        if (c.kind === 'box' && c.tag !== 'low' && c.tag !== 'barrier') {
          const cos = Math.cos(c.rot), sin = Math.sin(c.rot), dx = p.pos.x - c.x, dz = p.pos.z - c.z;
          const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
          if (Math.abs(lx) < c.hw && Math.abs(lz) < c.hd && p.pos.y < gy + 8) { done = true; this.impact(p, null); break; }
        }
      }
      if (!done && p.fromPlayer) {
        for (const e of g.enemies) {
          if (!e.alive || e.ally || p.hit.has(e.id)) continue;
          const c = new THREE.Vector3(e.pos.x, e.pos.y + e.height * 0.5, e.pos.z);
          if (distToSegment(c, prev, p.pos) < e.radius + 0.35 && Math.abs(c.y - p.pos.y) < e.height * 0.7 + 0.4) {
            p.hit.add(e.id);
            if (p.kind === 'arrow') {
              audio.play('arrowHit', { volume: 0.7 });
              this.damageEnemy(e, p.damage, { skill: 'archery', knock: 1.5 + (p.charge ?? 0) * 2, dirFrom: prev, stagger: (p.charge ?? 0) > 0.9 });
              p.pierce--;
              if (p.pierce <= 0) { done = true; this.stickArrow(p); }
            } else { this.impact(p, e); done = true; }
            break;
          }
        }
      } else if (!done && !p.fromPlayer) {
        const pp = g.player.pos;
        const c = new THREE.Vector3(pp.x, pp.y + 1, pp.z);
        if (distToSegment(c, prev, p.pos) < 0.6) {
          this.damagePlayer(p.damage, prev, { source: p.source, knock: 2, touch: p.touch });
          if (p.kind !== 'enemyArrow') g.fx.burst(p.pos.x, p.pos.y, p.pos.z, BOLT_COL[p.kind] ?? 0x7aff6a, 20, 4);
          done = true;
        }
        // allies can be hit too
        for (const e of g.enemies) if (!done && e.ally && e.alive && e.pos.distanceTo(p.pos) < 1) { e.hp -= p.damage; done = true; }
      }
      if (done) this.removeProjectile(p);
    }
  }

  impact(p: Projectile, e: Enemy | null) {
    const g = this.g;
    if (p.kind === 'firebolt') {
      audio.play('fireImpact', { distance: p.pos.distanceTo(g.player.pos) });
      g.fx.burst(p.pos.x, p.pos.y, p.pos.z, 0xff8a2a, 30, 5, 0.35, 0.5);
      g.fx.burst(p.pos.x, p.pos.y, p.pos.z, 0xffd080, 12, 3, 0.2, 0.3);
      const lvl = g.state.progress.skills.destruction.level;
      if (e) this.damageEnemy(e, p.damage, { skill: 'destruction', element: 'fire', knock: 3, flat: true });
      if (g.mods.fireExplode) {
        const r = SPELLS.firebolt.radius ?? 3.5;
        for (const o of g.enemies) if (o !== e && o.alive && !o.ally && o.pos.distanceTo(p.pos) < r + o.radius) this.damageEnemy(o, p.damage * 0.6, { skill: 'destruction', element: 'fire', knock: 4, dirFrom: p.pos, flat: true });
        g.fx.ring(p.pos.x, p.pos.y - 0.5, p.pos.z, 0xff6a1a, r / 2, 40);
        for (let i = 0; i < 5; i++) g.fire.igniteAt(p.pos.x + (Math.random() - 0.5) * r, p.pos.z + (Math.random() - 0.5) * r);
        g.cam.addShake(0.3);
      }
      g.fire.igniteAt(p.pos.x, p.pos.z);
      void lvl;
    } else if (p.kind === 'arrow') {
      audio.play('arrowHit', { volume: 0.4, distance: p.pos.distanceTo(g.player.pos) });
      this.stickArrow(p);
    } else if (p.kind === 'bolt' || p.kind === 'darkBolt' || p.kind === 'ghostBolt') {
      g.fx.burst(p.pos.x, p.pos.y, p.pos.z, BOLT_COL[p.kind], 20, 4);
    }
  }

  stickArrow(p: Projectile) {
    const g = this.g;
    const m = p.mesh.clone();
    m.children.length = 0;
    g.engine.scene.add(m);
    setTimeout(() => g.engine.scene.remove(m), 8000);
  }

  removeProjectile(p: Projectile) {
    const i = this.projectiles.indexOf(p);
    if (i >= 0) this.projectiles.splice(i, 1);
    this.g.engine.scene.remove(p.mesh);
  }

  switchWeapon() {
    const g = this.g, inv = g.state.inventory;
    const cur = inv.equipped.weapon ? findItem(inv, inv.equipped.weapon) : null;
    const cycle = ['melee', 'bow', 'staff'];
    const curMode = cur?.weapon === 'bow' ? 'bow' : cur?.weapon === 'staff' ? 'staff' : 'melee';
    if (curMode === 'melee' && cur) this.lastMelee = cur.uid;
    for (let k = 1; k <= 3; k++) {
      const mode = cycle[(cycle.indexOf(curMode) + k) % 3];
      let cand = null as typeof cur;
      if (mode === 'melee') cand = (inv.items.find((i) => i.uid === this.lastMelee) ?? inv.items.filter((i) => i.slot === 'weapon' && i.weapon !== 'bow' && i.weapon !== 'staff').sort((a, b) => (b.damage ?? 0) - (a.damage ?? 0))[0]) ?? null;
      else cand = inv.items.filter((i) => i.weapon === mode).sort((a, b) => (b.damage ?? 0) - (a.damage ?? 0))[0] ?? null;
      if (cand && cand.uid !== cur?.uid) {
        equip(inv, cand.uid);
        g.recalcStats();
        audio.play('equip');
        g.ui.notify(`${cand.name} 장착`, '', 1.5);
        if (!g.hints.has('bow') && mode === 'bow') { g.hints.add('bow'); g.ui.notify('활: <b>좌클릭</b>을 누르고 있다가 놓아 쏜다. 은신 상태의 사격은 큰 피해를 준다.', '', 6); }
        return;
      }
    }
  }
}

function distToSegment(p: THREE.Vector3, a: THREE.Vector3, b: THREE.Vector3): number {
  const ab = b.clone().sub(a);
  const t = THREE.MathUtils.clamp(p.clone().sub(a).dot(ab) / Math.max(1e-6, ab.lengthSq()), 0, 1);
  return a.clone().addScaledVector(ab, t).distanceTo(p);
}
