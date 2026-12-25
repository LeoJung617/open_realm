import * as THREE from 'three';
import { createHumanoid, createGhoul, createWraith, createCultist, createCryptGuardian, type HumanoidRig, type HumanAction } from '../models/humanoid';
import { createDeer, createBoar, createTroll, type BeastRig, type BeastAction } from '../models/creatures';
import { createWolf } from '../models/creatures-wolf';
import type { EnemyDef } from '../data/enemies';
import type { EliteMod } from '../data/elites';
import { eliteStats, eliteEpithet, eliteXpMult, eliteLootBoost, eliteResist, eliteSplit, eliteColor } from '../logic/elites';
import { groundHeight, isWalkable } from '../logic/world';
import { createSpider } from '../models/creatures-spider';
import { createHound } from '../models/creatures-hound';
import { createLurker } from '../models/creatures-lurker';
import { createBat } from '../models/creatures-bat';
import { resolveCircle } from '../game/collision';
import { lerpAngle } from './player';
import { BodyFx } from '../fx/bodyfx';

export type AIState = 'idle' | 'wander' | 'alert' | 'chase' | 'attack' | 'flee' | 'stagger' | 'dead' | 'return' | 'parley' | 'sleep';
export type AttackKind = 'melee' | 'heavy' | 'ranged' | 'slam' | 'pounce' | 'bolt' | 'volley';

let ENEMY_UID = 1;
const FOUR_LEGGED = new Set<string>(['spider', 'bat', 'lurker', 'hound']);

export class Enemy {
  id = ENEMY_UID++;
  def: EnemyDef;
  root = new THREE.Group();
  human?: HumanoidRig;
  beast?: BeastRig;
  pos = new THREE.Vector3();
  home = new THREE.Vector3();
  vel = new THREE.Vector3();
  facing = Math.random() * Math.PI * 2;
  hp: number;
  maxHp: number;
  level: number;
  state: AIState = 'wander';
  stateT = 0;
  awareness = 0; // 0..1
  hostile = true;
  attackCd = 1;
  attack: AttackKind = 'melee';
  attackT = 0;
  attackDur = 0.9;
  strikeAt = 0.55;
  struck = false;
  phase = 0;
  burning = 0;
  burnDps = 0;
  slowed = 0;
  frozen = 0;
  bleed = 0;
  staggerResist = 0;
  wanderTarget = new THREE.Vector3();
  deadT = 0;
  tag = ''; // quest tag (e.g. 'boss_wolf', 'bandit_camp')
  radius: number;
  height: number;
  lastHitBySneak = false;
  hitFlash = 0;
  telegraph = 0; // 0..1 shown as ring for slams
  bossIntroDone = false;
  ally = false; // fights for the player
  target: Enemy | null = null;
  lootDropped = false;
  /** seconds this one stays shown through walls (the survey pulse with 숨은 기척) */
  sensedT = 0;
  /** seconds this one notices nothing (dug up by someone who knows the rites) */
  dazeT = 0;
  /** lying in wait, unseen (bog lurkers) */
  hidden = false;
  /** seconds until it can slip away again (wraiths) */
  blinkCd = 0;
  /** seconds it keeps its distance after a strike (bats) */
  retreatT = 0;
  /** 정예 수식어: named twists on this one (empty for ordinary monsters) */
  elite: EliteMod[] = [];
  /** the names above its bar ('불타는 · 재빠른'); empty for an ordinary one */
  epithet = '';
  eliteSpeed = 1;
  eliteDamage = 1;
  eliteResist = 0;
  eliteXp = 1;
  eliteLoot = 0;
  eliteSplit = 0;
  private aura: THREE.Mesh | null = null;
  /** white blink when struck, ash when dead */
  bodyFx = new BodyFx(this.root);
  private animAction: string = 'idle';
  private animT = 0;

  constructor(def: EnemyDef, x: number, z: number, levelBonus = 0) {
    this.def = def;
    this.level = def.level + levelBonus;
    const hpScale = 1 + levelBonus * 0.18;
    this.maxHp = Math.round(def.hp * hpScale);
    this.hp = this.maxHp;
    this.hostile = !def.passive;
    const s = def.scale ?? 1;
    switch (def.model) {
      case 'wolf': this.beast = createWolf({ fur: 0x5b5148, scale: s }); break;
      case 'hollowWolf': this.beast = createWolf({ hollow: true, glowEyes: 0xa060ff, scale: s }); break;
      case 'wolfMother': this.beast = createWolf({ fur: 0x8a8580, hollow: true, glowEyes: 0xff9a3a, scale: s }); break;
      case 'deer': this.beast = createDeer({ scale: s }); break;
      case 'boar': this.beast = createBoar({ scale: s }); break;
      case 'troll': this.beast = createTroll({ scale: s }); break;
      case 'bandit': this.human = createHumanoid({ tunic: 0x4a3a2a, pants: 0x2e2a24, hairStyle: 'hood', helmet: 'hood', armor: 'leather', cape: null, skin: 0xc8956c, beard: Math.random() < 0.5, bulk: 1.1 }); this.human.setWeapon(Math.random() < 0.5 ? 'axe' : 'sword'); break;
      case 'banditArcher': this.human = createHumanoid({ tunic: 0x3a4a2a, pants: 0x2e2a24, helmet: 'hood', armor: 'leather', cape: null, skin: 0xd1a07a }); this.human.setWeapon('bow'); break;
      case 'skeleton': this.human = createHumanoid({ skeleton: true, glowEyes: 0x6ad0ff }); this.human.setWeapon('sword', 0x7a7a70); this.human.setShield(true, 0x4a3a2a); break;
      case 'skeletonArcher': this.human = createHumanoid({ skeleton: true, variant: 'archer', glowEyes: 0x6ad0ff, scale: s }); this.human.setWeapon('bow'); break;
      case 'skeletonChampion': this.human = createHumanoid({ skeleton: true, variant: 'champion', glowEyes: 0xff6a3a, scale: s }); this.human.setWeapon('greatsword', 0x7a7a70); break;
      case 'ghoul': this.human = createGhoul({ scale: s, seed: (Math.random() * 1e6) | 0 }); break;
      // the lamp keeper is a wraith that carries its own light: warm where the others are cold
      case 'wraith': this.human = def.id === 'lampKeeper' ? createWraith({ scale: s, tint: 0x5a4a3a, glow: 0xffb24a, lamp: true }) : createWraith({ scale: s, seed: (Math.random() * 1e6) | 0 }); break;
      case 'cultist': this.human = createCultist({ scale: s, seed: (Math.random() * 1e6) | 0 }); break;
      // the tomb warden stands in the frost: pale plate and a cold light, with a shield the crypt's keeper lacks
      case 'guardian':
        if (def.id === 'tombWarden') { this.human = createCryptGuardian({ scale: s, tint: 0x4a5a6c, glow: 0x9fd8ff }); this.human.setShield(true, 0x3a4a5c); }
        else this.human = createCryptGuardian({ scale: s });
        break;
      case 'spider': this.beast = createSpider({ scale: s }); break;
      case 'hound': this.beast = createHound({ scale: s }); break;
      case 'lurker': this.beast = createLurker({ scale: s }); break;
      case 'bat': this.beast = createBat({ scale: s }); break;
      case 'witch': this.human = createHumanoid({ robe: true, tunic: 0x2f3a24, helmet: 'hood', hairStyle: 'long', hair: 0x8a8a7a, skin: 0x9aa58a, glowEyes: 0x7aff6a, scale: s }); this.human.setWeapon('staff', 0x3a2a1a); break;
      case 'knight': this.human = createHumanoid({ armor: 'plate', helmet: 'helm', cape: 0x241a30, tunic: 0x2a2a34, glowEyes: 0xa060ff, scale: s, bulk: 1.2 }); this.human.setWeapon('greatsword', 0x9090a0); break;
      case 'king': this.human = createHumanoid({ armor: 'plate', helmet: 'crown', cape: 0x3a1050, tunic: 0x1a1020, glowEyes: 0xb070ff, skin: 0x8a8090, scale: s, bulk: 1.3, beard: true, hair: 0xbababa }); this.human.setWeapon('greatsword', 0x504060); break;
    }
    if (!this.human && !this.beast) {
      // a kind whose own body is not made yet: a stand-in, so the game never stops on it
      const kind: string = def.model;
      if (FOUR_LEGGED.has(kind)) this.beast = createWolf({ hollow: true, glowEyes: 0xff5a3a, scale: s * (kind === 'bat' ? 0.6 : 1) });
      else { this.human = createHumanoid({ skeleton: true, glowEyes: kind === 'wraith' ? 0x9fe8ff : 0xb070ff, scale: s }); if (def.ranged) this.human.setWeapon(kind === 'skeletonArcher' ? 'bow' : 'staff', 0x4a4a52); else this.human.setWeapon('sword', 0x7a7a70); }
    }
    const rig = (this.human?.root ?? this.beast!.root);
    this.root.add(rig);
    this.radius = this.beast ? Math.max(0.5, (this.beast.length ?? 1.4) * 0.35) : 0.45 * s;
    this.height = this.human ? this.human.height : this.beast!.height;
    this.pos.set(x, groundHeight(x, z), z);
    this.home.copy(this.pos);
    this.wanderTarget.copy(this.pos);
    this.root.position.copy(this.pos);
    this.staggerResist = def.boss ? 0.85 : def.model === 'troll' ? 0.6 : 0;
    this.root.traverse((o) => { if ((o as THREE.Mesh).isMesh) { o.castShadow = true; } });
  }

  get alive() { return this.state !== 'dead'; }
  get isBoss() { return !!this.def.boss; }

  setState(s: AIState) { this.state = s; this.stateT = 0; }

  beginAttack(kind: AttackKind) {
    this.attack = kind;
    this.attackT = 0;
    this.struck = false;
    const map: Record<AttackKind, [number, number]> = {
      melee: [0.95, 0.55], heavy: [1.4, 0.62], ranged: [1.3, 0.7], slam: [1.8, 0.7], pounce: [1.1, 0.5], bolt: [1.0, 0.6], volley: [1.6, 0.6],
    };
    let [d, s] = map[kind];
    // the blow lands where the body shows it: claws rake down early, and the overhead slam meets the ground at half
    const m: string = this.def.model;
    if (kind === 'melee' && (m === 'ghoul' || m === 'wraith')) s = 0.47;
    if (kind === 'heavy' && (m === 'cultist' || m === 'guardian')) s = 0.52;
    const spd = this.speedMult();
    this.attackDur = d / Math.max(0.6, spd);
    this.strikeAt = s;
    this.setState('attack');
  }

  speedMult() {
    let m = 1;
    if (this.slowed > 0) m *= 0.5;
    if (this.frozen > 0) m = 0;
    const ph = this.def.phases?.[this.phase - 1];
    if (ph) m *= ph.speedMult;
    return m * this.eliteSpeed;
  }

  damageMult() {
    const ph = this.def.phases?.[this.phase - 1];
    return (ph ? ph.damageMult : 1) * this.eliteDamage;
  }

  /** Give this one its names: harder, faster, a ring of its colour on the ground, and a little larger than its kin. */
  makeElite(mods: EliteMod[]) {
    if (!mods.length || this.elite.length) return;
    this.elite = mods;
    // damage and speed go in as 100 so the rule's rounding keeps two places
    const st = eliteStats({ hp: this.maxHp, damage: 100, speed: 100 }, mods);
    this.maxHp = Math.round(st.hp); this.hp = this.maxHp;
    this.eliteDamage = st.damage / 100; this.eliteSpeed = st.speed / 100;
    this.eliteResist = eliteResist(mods); this.eliteXp = eliteXpMult(mods);
    this.eliteLoot = eliteLootBoost(mods); this.eliteSplit = eliteSplit(mods);
    this.epithet = eliteEpithet(mods);
    this.root.scale.multiplyScalar(1.12);
    const col = eliteColor(mods) ?? 0xffd34f;
    const r = Math.max(0.6, this.radius * 1.5);
    const ring = new THREE.Mesh(new THREE.RingGeometry(r * 0.78, r, 8),
      new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.07; ring.name = 'elite-aura';
    this.root.add(ring); this.aura = ring;
  }

  /** Move toward a point with collision and walkability. */
  moveToward(tx: number, tz: number, speed: number, dt: number, stopDist = 0) {
    const dx = tx - this.pos.x, dz = tz - this.pos.z;
    const d = Math.hypot(dx, dz);
    if (d <= stopDist + 0.01) { this.vel.multiplyScalar(Math.exp(-dt * 10)); return d; }
    const vx = (dx / d) * speed, vz = (dz / d) * speed;
    this.vel.x += (vx - this.vel.x) * (1 - Math.exp(-dt * 8));
    this.vel.z += (vz - this.vel.z) * (1 - Math.exp(-dt * 8));
    this.facing = lerpAngle(this.facing, Math.atan2(dx, dz), 1 - Math.exp(-dt * 8));
    return d;
  }

  integrate(dt: number) {
    let nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
    const r = resolveCircle(nx, nz, this.radius * 0.8);
    nx = r.x; nz = r.z;
    if (isWalkable(nx, nz)) { this.pos.x = nx; this.pos.z = nz; }
    else { this.vel.multiplyScalar(-0.3); }
    const gy = Math.max(groundHeight(this.pos.x, this.pos.z), -0.9);
    this.pos.y += (gy - this.pos.y) * (1 - Math.exp(-dt * 15));
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.facing;
  }

  facePoint(x: number, z: number, dt: number, rate = 10) {
    this.facing = lerpAngle(this.facing, Math.atan2(x - this.pos.x, z - this.pos.z), Math.min(1, dt * rate));
  }

  animate(dt: number) {
    if (this.aura) {
      this.aura.visible = this.alive && !this.hidden;
      this.aura.rotation.z += dt * 0.8;
      (this.aura.material as THREE.MeshBasicMaterial).opacity = 0.45 + 0.2 * Math.sin(performance.now() * 0.004);
    }
    const speed = Math.hypot(this.vel.x, this.vel.z);
    let action = 'idle';
    let t = 0;
    if (this.state === 'dead') { action = 'dead'; t = Math.min(1, this.deadT / 1.0); }
    else if (this.state === 'stagger') { action = 'hit'; t = Math.min(1, this.stateT / 0.4); }
    else if (this.state === 'attack') {
      t = Math.min(1, this.attackT / this.attackDur);
      if (this.beast) action = this.attack === 'pounce' ? 'pounce' : this.attack === 'slam' ? 'slam' : this.attack === 'volley' ? 'howl' : 'bite';
      else action = this.attack === 'heavy' || this.attack === 'slam' ? 'heavy' : this.attack === 'pounce' ? 'attack3' : this.attack === 'ranged' ? 'bowDraw' : this.attack === 'bolt' || this.attack === 'volley' ? 'cast' : (['attack1', 'attack2', 'attack3'][this.id % 3]);
    } else if (this.state === 'parley') { action = this.human ? 'talk' : 'idle'; t = (this.stateT % 2) / 2; }
    else if (this.state === 'alert' && this.beast && this.def.model.includes('olf') && this.stateT < 1.2 && this.awareness > 0.5) { action = 'idle'; }
    this.animAction = action; this.animT = t;
    const frozenScale = this.frozen > 0 ? 0 : 1;
    if (this.human) this.human.update(dt * frozenScale, { speed, action: action as HumanAction, actionT: t, crouch: this.state === 'sleep' });
    else if (this.beast) this.beast.update(dt * frozenScale, { speed, action: (this.state === 'sleep' ? 'dead' : action) as BeastAction, actionT: this.state === 'sleep' ? 0.15 : t });
  }

  dispose() { this.bodyFx.dispose(); this.human?.dispose(); this.beast?.dispose(); }
}
