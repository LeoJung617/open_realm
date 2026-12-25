import * as THREE from 'three';
import type { Game } from './game';
import type { Enemy } from '../entities/enemy';
import { detectionRange, updateAwareness } from '../logic/stealth';
import { segmentBlocked } from './collision';
import { audio } from '../audio/audio';
import { groundHeight, isWalkable } from '../logic/world';
import { resolveCircle } from './collision';
import type { Touch } from './combat';
import type { AttackKind } from '../entities/enemy';
import type { SfxName } from '../audio/types';
import { LURK_TEXT } from '../data/barks';

const tmp = new THREE.Vector3();

/**
 * How a kind of monster fights beyond walking up and swinging. Keyed by model; a kind without an entry
 * keeps the plain rules. Each habit asks something different of the player: roll out of a web, strike a
 * wraith twice before it slips away, catch a bat on its way in, watch the water.
 */
export interface Habit {
  /** the next attack, given the distance and a roll of the dice (`ranged`: it fights from afar) */
  pick?: (dist: number, r: number, ranged: boolean) => AttackKind;
  /** its cry when it notices the wanderer */
  cry?: SfxName;
  /** what its blows leave on the wanderer, and what its bolts leave */
  touch?: Touch; boltTouch?: Touch;
  bolt?: 'bolt' | 'darkBolt' | 'ghostBolt';
  /** seconds it wheels away after each strike (hit and run) */
  retreat?: number;
  /** metres it weaves from side to side while closing in */
  flutter?: number;
  /** struck, it vanishes and stands somewhere else; seconds before it can do so again */
  blink?: number;
  /** lies unseen until the wanderer is within this many metres */
  lurk?: number;
  /** how hard it is to stagger, 0..1 */
  poise?: number;
}
const leap = (d: number, r: number): AttackKind => (d > 3 && r < 0.5 ? 'pounce' : 'melee');
export const HABITS: Record<string, Habit> = {
  ghoul: { pick: (d, r) => (d > 3 && r < 0.55 ? 'pounce' : r < 0.15 ? 'heavy' : 'melee'), cry: 'ghoulSnarl' },
  wraith: { pick: (_d, r, far) => (!far ? 'melee' : r < 0.25 ? 'volley' : 'bolt'), cry: 'wraithWail', touch: 'chill', boltTouch: 'chill', bolt: 'ghostBolt', blink: 5 },
  cultist: { pick: (d, r, far) => (!far ? (r < 0.3 ? 'slam' : 'melee') : d < 5 && r < 0.45 ? 'slam' : r < 0.3 ? 'volley' : 'bolt'), bolt: 'darkBolt', boltTouch: 'shock' },
  guardian: { pick: (_d, r) => (r < 0.3 ? 'slam' : r < 0.65 ? 'heavy' : 'melee'), cry: 'skeletonRattle', poise: 0.75 },
  skeletonArcher: { pick: (_d, r, far) => (far ? 'ranged' : r < 0.2 ? 'heavy' : 'melee'), cry: 'skeletonRattle' },
  skeletonChampion: { pick: (_d, r) => (r < 0.45 ? 'heavy' : 'melee'), cry: 'skeletonRattle', poise: 0.45 },
  spider: { pick: leap, cry: 'spiderHiss', touch: 'web' },
  bat: { pick: () => 'pounce', cry: 'batScreech', retreat: 1.2, flutter: 1.8 },
  lurker: { pick: (_d, r) => (r < 0.4 ? 'heavy' : 'melee'), lurk: 5, poise: 0.4 },
  hound: { pick: leap, cry: 'houndBark' },
};

/** What this one's blows (or bolts) leave behind: its kind's own touch plus those of its elite names. */
function touchOf(e: Enemy, bolt = false): Touch[] | undefined {
  const h = HABITS[e.def.model];
  const t = bolt ? h?.boltTouch : h?.touch;
  const out: Touch[] = t ? [t] : [];
  for (const m of e.elite) if (m.onHit && !out.includes(m.onHit)) out.push(m.onHit);
  return out.length ? out : undefined;
}

/** Called when a blow lands on a monster that lives through it. */
export function onStruck(g: Game, e: Enemy) {
  const h = HABITS[e.def.model];
  if (!h?.blink || e.blinkCd > 0 || e.frozen > 0 || e.ally) return;
  const pl = g.player.pos;
  for (let i = 0; i < 8; i++) {
    const a = Math.random() * Math.PI * 2, d = 6 + Math.random() * 4;
    const x = pl.x + Math.cos(a) * d, z = pl.z + Math.sin(a) * d;
    if (!isWalkable(x, z) || resolveCircle(x, z, e.radius).hit || segmentBlocked(pl.x, pl.z, x, z)) continue;
    const col = 0x9fe8ff;
    g.fx.burst(e.pos.x, e.pos.y + e.height * 0.5, e.pos.z, col, 18, 3, 0.22, 0.5);
    e.pos.set(x, groundHeight(x, z), z);
    e.vel.set(0, 0, 0);
    e.root.position.copy(e.pos);
    e.facing = Math.atan2(pl.x - x, pl.z - z);
    g.fx.burst(x, e.pos.y + e.height * 0.5, z, col, 18, 3, 0.22, 0.5);
    audio.play(h.cry ?? 'whoosh', { volume: 0.5, pitch: 1.3, distance: d });
    e.blinkCd = h.blink;
    e.attackCd = Math.max(e.attackCd, 0.9);
    if (e.state === 'stagger' || e.state === 'attack') e.setState('chase');
    return;
  }
}

export function updateAI(g: Game, e: Enemy, dt: number) {
  const pl = g.player;
  e.stateT += dt;
  if (e.hitFlash > 0) e.hitFlash -= dt;
  if (e.state === 'dead') { if (e.hidden) { e.hidden = false; e.root.visible = true; } e.vel.multiplyScalar(Math.exp(-dt * 6)); e.integrate(dt); e.animate(dt); return; }
  if (e.blinkCd > 0) e.blinkCd -= dt;

  // far away: freeze to save CPU
  const dist = Math.hypot(e.pos.x - pl.pos.x, e.pos.z - pl.pos.z);
  if (dist > 140 && !e.isBoss) { e.root.visible = false; return; }
  e.root.visible = true;
  if (dist > 90 && e.state !== 'chase') { e.animate(dt * 0.5); return; }
  const habit = HABITS[e.def.model] as Habit | undefined;

  // ---------- lying in wait: unseen until the wanderer comes close (or something hurts it)
  if (e.hidden) {
    e.root.visible = false;
    // (a survey pulse can still show it: its bar and its dot appear, the body stays down)
    const near = dist < (habit?.lurk ?? 5) * (pl.crouching ? 0.6 : 1) && !pl.dead;
    if (!near && e.hp >= e.maxHp) return;
    e.hidden = false;
    e.root.visible = true;
    e.awareness = 1;
    e.facing = Math.atan2(pl.pos.x - e.pos.x, pl.pos.z - e.pos.z);
    g.fx.dust(e.pos.x, e.pos.y + 0.2, e.pos.z, 14);
    g.fx.burst(e.pos.x, e.pos.y + 0.6, e.pos.z, 0x6c7044, 26, 4.5, 0.3, 0.7, 6);
    audio.play('footstepWater', { volume: 1, pitch: 0.6, distance: dist });
    audio.play(habit?.cry ?? 'ghoulSnarl', { volume: 0.8, pitch: 0.7, distance: dist });
    g.cam.addShake(0.3);
    g.ui.notify(LURK_TEXT, 'warn', 2.5);
    g.inCombat = 6;
    // it comes up swinging: a slow, heavy grab the wanderer can still roll away from
    e.beginAttack('heavy');
  }

  // ---------- status effects
  if (e.burning > 0) {
    e.burning -= dt;
    e.hp -= e.burnDps * dt;
    if (Math.random() < dt * 25) g.fx.fire(e.pos.x, e.pos.y + e.height * 0.4, e.pos.z, 0.6);
    if (g.weatherFx.rain > 0.5) e.burning = 0;
    if (e.hp <= 0) { if (e.ally) e.hp = 1; else { g.combat.killEnemy(e, 'destruction', false); return; } }
  }
  if (e.bleed > 0) { e.bleed -= dt; e.hp -= 3 * dt; if (Math.random() < dt * 6) g.fx.blood(e.pos.x, e.pos.y + e.height * 0.5, e.pos.z, 2); if (e.hp <= 0) { if (e.ally) e.hp = 1; else { g.combat.killEnemy(e, 'blade', false); return; } } }
  if (e.slowed > 0) e.slowed -= dt;
  if (e.frozen > 0) { e.frozen -= dt; if (Math.random() < dt * 10) g.fx.trail(e.pos.x, e.pos.y + e.height * Math.random(), e.pos.z, 0xbfefff, 0.25); }
  if (g.fire.burningAt(e.pos.x, e.pos.z) && e.burning <= 0) { e.burning = 3; e.burnDps = 6; }

  // ---------- allies (Malrec in the final fight)
  if (e.ally) { allyAI(g, e, dt); return; }

  const def = e.def;
  const night = g.isNight();
  const st = g.state;

  // ---------- perception
  if (e.dazeT > 0) { e.dazeT -= dt; e.awareness = 0; }
  else if (e.hostile && e.state !== 'parley' && !pl.dead) {
    const sleeping = e.state === 'sleep';
    const range = detectionRange({
      base: def.aggroRange * (sleeping ? 0.3 : 1) * (e.state === 'chase' || e.state === 'attack' ? 2.5 : 1),
      crouching: pl.crouching, night, raining: g.weatherFx.rain > 0.4, stealthSkill: st.progress.skills.stealth.level,
      crouchDetectMult: g.mods.crouchDetectMult, stealthBonus: g.stats.stealth ?? 0,
      moving: pl.moveSpeed > 0.5, sprinting: pl.sprinting, extraMult: 1 - g.weatherFx.fog * 0.3,
    });
    // facing matters: behind the enemy is harder to notice
    const toP = tmp.set(pl.pos.x - e.pos.x, 0, pl.pos.z - e.pos.z).normalize();
    const fwd = new THREE.Vector3(Math.sin(e.facing), 0, Math.cos(e.facing));
    const facingMult = sleeping ? 1 : 0.55 + 0.45 * Math.max(0, toP.dot(fwd)) + 0.0;
    const los = dist < range * 1.2 ? !segmentBlocked(e.pos.x, e.pos.z, pl.pos.x, pl.pos.z) : false;
    const before = e.awareness;
    e.awareness = updateAwareness(e.awareness, dt * (sleeping ? 0.35 : 1), dist / facingMult, range, los);
    // stealth xp: near an unaware enemy while sneaking
    if (pl.crouching && dist < range * 1.6 && e.awareness < 1 && pl.moveSpeed > 0.4) g.gainXp('stealth', 0.5 * dt);
    if (e.awareness >= 1 && before < 1) {
      if (e.state === 'sleep' || e.state === 'wander' || e.state === 'idle' || e.state === 'alert') {
        e.setState('chase');
        if (habit?.cry) audio.play(habit.cry, { distance: dist });
        else if (def.model.includes('olf')) audio.play('wolfGrowl', { distance: dist });
        else if (def.model === 'skeleton') audio.play('skeletonRattle', { distance: dist });
        else if (def.model === 'troll') audio.play('trollRoar', { distance: dist });
        else if (e.human) audio.play('humanGrunt', { distance: dist });
        if (e.isBoss) { g.bossTarget = e; audio.play('bossRoar'); g.cam.addShake(0.4); }
      }
    } else if (e.awareness > 0.3 && (e.state === 'wander' || e.state === 'idle')) e.setState('alert');
  }

  // beast-speech perk: plain wolves are neutral
  if (g.mods.beastSpeech && def.id === 'wolf' && e.hp >= e.maxHp) { e.hostile = false; }
  if (!e.hostile && def.passive && e.awareness > 0.6 && e.state !== 'flee') e.setState('flee');

  const speed = def.speed * e.speedMult();
  switch (e.state) {
    case 'idle': case 'wander': {
      if (e.wanderTarget.distanceTo(e.pos) < 1 || e.stateT > 12) {
        const a = Math.random() * Math.PI * 2, r = 4 + Math.random() * 10;
        e.wanderTarget.set(e.home.x + Math.cos(a) * r, 0, e.home.z + Math.sin(a) * r);
        e.stateT = 0;
      }
      if (e.stateT > 3 || def.passive) e.moveToward(e.wanderTarget.x, e.wanderTarget.z, speed * 0.25, dt, 0.5);
      else e.vel.multiplyScalar(Math.exp(-dt * 5));
      // wolf mother sleeps at night in her den
      if (e.tag === 'boss_wolf' && night && e.awareness < 0.5) { e.setState('sleep'); }
      break;
    }
    case 'sleep': {
      e.vel.multiplyScalar(Math.exp(-dt * 8));
      if (e.tag === 'boss_wolf') { e.moveToward(e.home.x, e.home.z, 2, dt, 0.5); if (!night) e.setState('wander'); }
      break;
    }
    case 'alert': {
      e.vel.multiplyScalar(Math.exp(-dt * 6));
      e.facePoint(pl.pos.x, pl.pos.z, dt, 3);
      if (e.awareness < 0.15) e.setState('wander');
      break;
    }
    case 'parley': {
      e.vel.multiplyScalar(Math.exp(-dt * 6));
      if (dist < 14) e.facePoint(pl.pos.x, pl.pos.z, dt, 3);
      break;
    }
    case 'flee': {
      const away = tmp.set(e.pos.x - pl.pos.x, 0, e.pos.z - pl.pos.z).normalize().multiplyScalar(20);
      e.moveToward(e.pos.x + away.x, e.pos.z + away.z, speed, dt);
      if (dist > 45 || e.stateT > 8) { e.awareness = 0; e.setState('wander'); e.home.copy(e.pos); }
      break;
    }
    case 'return': {
      const d = e.moveToward(e.home.x, e.home.z, speed * 0.7, dt, 1);
      if (e.isBoss) e.hp = Math.min(e.maxHp, e.hp + e.maxHp * 0.2 * dt);
      if (d < 1.5) { e.setState('wander'); e.awareness = 0; if (habit?.lurk) { e.hidden = true; e.hp = e.maxHp; g.fx.dust(e.pos.x, e.pos.y + 0.2, e.pos.z, 8); } }
      break;
    }
    case 'stagger': {
      e.vel.multiplyScalar(Math.exp(-dt * 6));
      if (e.stateT > 0.45) e.setState('chase');
      break;
    }
    case 'chase': {
      if (pl.dead) { e.setState('return'); break; }
      if (def.fleeAt && e.hp / e.maxHp < def.fleeAt) { e.setState('flee'); break; }
      // leash
      const homeD = e.pos.distanceTo(e.home);
      if ((homeD > (e.isBoss ? 45 : 70) && dist > 12) || dist > 80) { e.setState('return'); e.awareness = 0; break; }
      checkPhase(g, e);
      e.attackCd -= dt;
      const ranged = def.ranged;
      const want = ranged ? Math.min(def.attackRange * 0.7, 14) : def.attackRange * 0.85 + e.radius;
      if (e.retreatT > 0) {
        // hit and run: wheel away in an arc, then come in again
        e.retreatT -= dt;
        const away = tmp.set(e.pos.x - pl.pos.x, 0, e.pos.z - pl.pos.z).normalize();
        const side = e.id % 2 ? 0.8 : -0.8;
        e.moveToward(e.pos.x + (away.x - away.z * side) * 6, e.pos.z + (away.z + away.x * side) * 6, speed, dt);
        break;
      }
      if (ranged && dist < 6 && !e.isBoss) {
        // back off
        const away = tmp.set(e.pos.x - pl.pos.x, 0, e.pos.z - pl.pos.z).normalize();
        e.moveToward(e.pos.x + away.x * 5, e.pos.z + away.z * 5, speed * 0.8, dt);
      } else if (dist > want) {
        // surround: offset by id so packs fan out
        const ang = ((e.id * 2.39996) % (Math.PI * 2));
        const off = dist < 7 && !e.isBoss ? 1.6 : 0;
        // some never fly straight: they weave across the line to the wanderer
        const weave = habit?.flutter ? Math.sin(g.time * 5 + e.id * 1.7) * habit.flutter * Math.min(1, dist / 4) / Math.max(1, dist) : 0;
        const wx = -(pl.pos.z - e.pos.z) * weave, wz = (pl.pos.x - e.pos.x) * weave;
        e.moveToward(pl.pos.x + Math.cos(ang) * off + wx, pl.pos.z + Math.sin(ang) * off + wz, speed, dt, want * 0.8);
      } else {
        e.vel.multiplyScalar(Math.exp(-dt * 8));
        e.facePoint(pl.pos.x, pl.pos.z, dt, 8);
      }
      if (e.attackCd <= 0 && dist < (ranged ? def.attackRange : def.attackRange + e.radius + 0.6)) chooseAttack(g, e, dist);
      break;
    }
    case 'attack': {
      e.attackT += dt * e.speedMult();
      const t = e.attackT / e.attackDur;
      // track during windup
      if (t < e.strikeAt * 0.8) e.facePoint(pl.pos.x, pl.pos.z, dt, e.attack === 'pounce' ? 10 : 6);
      if (e.attack === 'pounce' && t > 0.3 && t < 0.6) {
        const f = new THREE.Vector3(Math.sin(e.facing), 0, Math.cos(e.facing));
        e.vel.copy(f.multiplyScalar(def.speed * 2.2));
      } else e.vel.multiplyScalar(Math.exp(-dt * 8));
      if (e.attack === 'slam') e.telegraph = Math.min(1, t / e.strikeAt);
      if (!e.struck && t >= e.strikeAt) { e.struck = true; e.telegraph = 0; resolveAttack(g, e, dist); }
      if (t >= 1) { e.setState('chase'); e.attackCd = (def.attackCooldown ?? 1.5) * (0.7 + Math.random() * 0.6); if (habit?.retreat) e.retreatT = habit.retreat; }
      break;
    }
  }
  e.integrate(dt);
  // a struck body swells a touch (the white blink itself is done in Game.cleanupEnemies)
  const s = e.hitFlash > 0 ? 1 + e.hitFlash * 0.4 : 1;
  e.root.scale.setScalar(s * 1);
  e.animate(dt);
}

function chooseAttack(g: Game, e: Enemy, dist: number) {
  const def = e.def;
  const r = Math.random();
  switch (def.model) {
    case 'wolf': case 'hollowWolf': e.beginAttack(dist > 3 && r < 0.4 ? 'pounce' : 'melee'); break;
    case 'wolfMother': e.beginAttack(dist > 4 ? 'pounce' : r < 0.25 ? 'volley' : 'melee'); break;
    case 'banditArcher': e.beginAttack('ranged'); break;
    case 'troll': e.beginAttack(r < 0.35 ? 'slam' : 'heavy'); break;
    case 'witch': e.beginAttack(r < 0.3 && dist < 7 ? 'slam' : r < 0.55 ? 'volley' : 'bolt'); break;
    case 'knight': e.beginAttack(r < 0.3 ? 'slam' : r < 0.6 ? 'heavy' : 'melee'); break;
    case 'king': e.beginAttack(dist > 8 ? (r < 0.5 ? 'volley' : 'bolt') : r < 0.3 ? 'slam' : r < 0.6 ? 'heavy' : 'melee'); break;
    default: {
      const h = HABITS[def.model];
      e.beginAttack(h?.pick ? h.pick(dist, r, !!def.ranged) : def.ranged ? 'ranged' : r < 0.2 ? 'heavy' : 'melee');
    }
  }
  if (e.attack === 'slam' || e.attack === 'volley') { if (e.isBoss || def.model === 'troll') audio.play(def.model === 'witch' ? 'witchCackle' : def.model === 'troll' ? 'trollRoar' : 'bossRoar', { volume: 0.6 }); }
  if (e.attack === 'ranged') audio.play('bowDraw', { distance: dist });
}

function resolveAttack(g: Game, e: Enemy, dist: number) {
  const def = e.def, pl = g.player;
  const dmg = def.damage * e.damageMult() * (1 + (e.level - def.level) * 0.12);
  const origin = new THREE.Vector3(e.pos.x, e.pos.y + e.height * 0.6, e.pos.z);
  const targetPos = new THREE.Vector3(pl.pos.x, pl.pos.y + 1.1, pl.pos.z);
  switch (e.attack) {
    case 'melee': case 'heavy': case 'pounce': {
      const reach = def.attackRange + e.radius + (e.attack === 'heavy' ? 0.6 : 0.3);
      const f = new THREE.Vector3(Math.sin(e.facing), 0, Math.cos(e.facing));
      const to = new THREE.Vector3(pl.pos.x - e.pos.x, 0, pl.pos.z - e.pos.z);
      const inArc = to.length() < 0.5 || to.normalize().dot(f) > 0.35;
      audio.play(e.beast ? 'wolfBite' : 'swing', { distance: dist, volume: 0.6 });
      if (dist < reach && inArc) g.combat.damagePlayer(dmg * (e.attack === 'heavy' ? 1.5 : 1), e.pos, { melee: true, source: e, knock: e.attack === 'heavy' ? 6 : 3, touch: touchOf(e) });
      break;
    }
    case 'slam': {
      const r = def.boss ? 5.5 : 4;
      g.fx.ring(e.pos.x, e.pos.y, e.pos.z, def.model === 'witch' ? 0x7aff6a : 0xa050ff, r / 2.2, 70);
      g.fx.dust(e.pos.x, e.pos.y, e.pos.z, 20);
      g.cam.addShake(0.6);
      audio.play('fireImpact', { volume: 0.6, distance: dist });
      if (dist < r) g.combat.damagePlayer(dmg * 1.4, e.pos, { knock: 8, source: e, unblockable: def.model === 'king', touch: touchOf(e) });
      break;
    }
    case 'ranged': {
      const dir = targetPos.clone().sub(origin);
      const flight = dir.length() / 32;
      dir.y += 0.5 * 9.8 * 0.5 * flight * flight / Math.max(0.1, flight) ;
      g.combat.spawnProjectile('enemyArrow', origin, dir.normalize().multiplyScalar(32), dmg, false, e).touch = touchOf(e, true);
      audio.play('bowRelease', { distance: dist });
      break;
    }
    case 'bolt': {
      const kind = def.model === 'witch' ? 'bolt' : HABITS[def.model]?.bolt ?? 'darkBolt';
      const lead = targetPos.clone().addScaledVector(pl.vel, dist / 16 * 0.5);
      g.combat.spawnProjectile(kind, origin.clone().setY(origin.y + 0.4), lead.sub(origin).normalize().multiplyScalar(16), dmg, false, e).touch = touchOf(e, true);
      audio.play('fireCast', { distance: dist, pitch: 0.7 });
      break;
    }
    case 'volley': {
      if (def.model === 'wolfMother') {
        // howl: call wolves
        audio.play('wolfHowl');
        const alive = g.enemies.filter((x) => x.alive && x.tag === 'den_pup').length;
        for (let i = alive; i < 2; i++) {
          const a = Math.random() * Math.PI * 2;
          const w = g.spawnEnemy('hollowWolf', e.pos.x + Math.cos(a) * 8, e.pos.z + Math.sin(a) * 8, 0, 'den_pup');
          w.awareness = 1; w.setState('chase');
        }
        break;
      }
      const kind = def.model === 'witch' ? 'bolt' : HABITS[def.model]?.bolt ?? 'darkBolt';
      // a fan of five from the great ones, of three from the lesser
      const n = e.isBoss ? 2 : 1;
      for (let i = -n; i <= n; i++) {
        const dir = targetPos.clone().sub(origin).normalize().applyAxisAngle(new THREE.Vector3(0, 1, 0), i * 0.18);
        g.combat.spawnProjectile(kind, origin.clone().setY(origin.y + 0.4), dir.multiplyScalar(13), dmg * 0.7, false, e).touch = touchOf(e, true);
      }
      audio.play('fireCast', { distance: dist, pitch: 0.6 });
      break;
    }
  }
}

function checkPhase(g: Game, e: Enemy) {
  const phases = e.def.phases;
  if (!phases) return;
  const frac = e.hp / e.maxHp;
  while (e.phase < phases.length && frac <= phases[e.phase].hpFrac) {
    const ph = phases[e.phase];
    e.phase++;
    if (ph.line) g.ui.banner(e.def.name, ph.line);
    audio.play('bossRoar');
    g.cam.addShake(0.7);
    g.fx.ring(e.pos.x, e.pos.y, e.pos.z, 0xa050ff, 3, 90);
    if (ph.summon) {
      for (let i = 0; i < (ph.summonCount ?? 2); i++) {
        const a = (i / (ph.summonCount ?? 2)) * Math.PI * 2;
        const x = e.pos.x + Math.cos(a) * 7, z = e.pos.z + Math.sin(a) * 7;
        const m = g.spawnEnemy(ph.summon, x, z, Math.max(0, e.level - 4), 'summon');
        m.awareness = 1; m.setState('chase');
        g.fx.burst(x, groundHeight(x, z) + 1, z, 0x9a4dff, 30, 4);
      }
    }
  }
}

function allyAI(g: Game, e: Enemy, dt: number) {
  // find nearest hostile enemy near the player
  let target: Enemy | null = null, bd = 30;
  for (const o of g.enemies) {
    if (!o.alive || o.ally || !o.hostile || o.state === 'parley') continue;
    const d = o.pos.distanceTo(e.pos);
    if (d < bd) { bd = d; target = o; }
  }
  e.attackCd -= dt;
  if (e.state === 'attack') {
    e.attackT += dt;
    const t = e.attackT / e.attackDur;
    if (!e.struck && t > e.strikeAt && e.target) {
      e.struck = true;
      if (e.target.alive && e.target.pos.distanceTo(e.pos) < 3.5) {
        e.target.hp -= e.def.damage * 0.8;
        g.fx.sparks(e.target.pos.x, e.target.pos.y + 1.2, e.target.pos.z, 10);
        audio.play('hitArmor', { volume: 0.5 });
        if (e.target.hp <= 0) g.combat.killEnemy(e.target, 'blade', false);
      }
    }
    if (t >= 1) e.setState('chase');
  } else if (target) {
    e.target = target;
    const d = e.moveToward(target.pos.x, target.pos.z, e.def.speed, dt, 2.2);
    if (d < 3 && e.attackCd <= 0) { e.beginAttack('heavy'); e.attackCd = 1.8; }
  } else {
    const pl = g.player.pos;
    const d = Math.hypot(pl.x - e.pos.x, pl.z - e.pos.z);
    if (d > 5) e.moveToward(pl.x, pl.z, e.def.speed * 0.9, dt, 4); else e.vel.multiplyScalar(Math.exp(-dt * 6));
  }
  if (e.hp <= 0) { e.hp = 1; } // the knight doesn't die; he kneels
  e.integrate(dt);
  e.animate(dt);
}
