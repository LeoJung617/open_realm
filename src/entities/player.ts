import * as THREE from 'three';
import { createHumanoid, type HumanoidRig, type HumanAction } from '../models/humanoid';
import { groundHeight, isWalkable, PLAYABLE_HALF, regionAt, zoneAt } from '../logic/world';
import { resolveCircle } from '../game/collision';
import type { Input } from '../core/input';
import type { ThirdPersonCamera } from '../game/camera';

export type PlayerAction = 'none' | 'attack1' | 'attack2' | 'attack3' | 'heavy' | 'cast' | 'bow' | 'roll' | 'hit' | 'dead' | 'interact' | 'dig';
export type WeaponMode = 'melee' | 'bow' | 'staff';

const ACTION_TIME: Record<string, number> = { attack1: 0.5, attack2: 0.5, attack3: 0.65, heavy: 0.95, cast: 0.55, roll: 0.62, hit: 0.38, interact: 0.6, dig: 1.1 };
const STRIKE_AT: Record<string, number> = { attack1: 0.42, attack2: 0.42, attack3: 0.5, heavy: 0.55, cast: 0.45 };

export interface PlayerHooks {
  onStrike?: (kind: 'attack1' | 'attack2' | 'attack3' | 'heavy') => void;
  onCast?: () => void;
  onBowRelease?: (charge: number) => void;
  onFootstep?: (surface: 'grass' | 'stone' | 'snow' | 'water') => void;
  onRoll?: () => void;
  staminaFor?: (what: 'attack' | 'heavy' | 'roll' | 'sprint' | 'block', dt?: number) => boolean;
  canCast?: () => boolean;
  /** where a melee swing should turn to: the nearest foe within reach, or null to swing where the camera looks */
  meleeTarget?: () => { x: number; z: number } | null;
}

export class Player {
  rig: HumanoidRig;
  root = new THREE.Group();
  pos = new THREE.Vector3();
  vel = new THREE.Vector3();
  facing = 0; // radians, 0 = facing +z in model space; we store world yaw
  action: PlayerAction = 'none';
  actionT = 0; // seconds into action
  private struck = false;
  private comboQueued = false;
  blocking = false;
  crouching = false;
  sprinting = false;
  aiming = false;
  bowCharge = 0;
  iframes = 0;
  /** seconds added to the roll's invulnerability (relics, boons) */
  rollBonus = 0;
  weaponMode: WeaponMode = 'melee';
  hooks: PlayerHooks = {};
  speedMult = 1;
  slowed = 0;
  dead = false;
  private stepPhase = 0;
  moveSpeed = 0;
  inWater = false;
  heavyHold = 0;

  constructor() {
    this.rig = createHumanoid({ skin: 0xd9a77e, hair: 0x3b2618, hairStyle: 'short', tunic: 0x6b4a2e, pants: 0x3a3226, boots: 0x2a1d14, belt: 0x4a3018, cape: 0x6e1f1f, armor: 'leather', helmet: 'none', beard: true });
    this.rig.setWeapon('sword');
    this.root.add(this.rig.root);
    this.root.name = 'player';
  }

  placeAt(x: number, z: number) {
    this.pos.set(x, groundHeight(x, z), z);
    this.root.position.copy(this.pos);
  }

  get busy() { return this.action !== 'none' && this.action !== 'bow'; }

  /** true only while the cast motion is a staff's own attack (a hotbar spell plays the same motion but is already cast) */
  private staffCast = false;

  startAction(a: PlayerAction) {
    this.action = a; this.actionT = 0; this.struck = false; this.comboQueued = false; this.staffCast = false;
  }

  takeHit(knock: THREE.Vector3, stagger: boolean) {
    if (this.dead) return;
    this.vel.addScaledVector(knock, 1);
    if (stagger && this.action !== 'roll') this.startAction('hit');
  }

  die() { this.dead = true; this.startAction('dead'); }
  revive() { this.dead = false; this.action = 'none'; this.actionT = 0; }

  update(dt: number, input: Input, cam: ThirdPersonCamera, controlsEnabled: boolean) {
    const h = this.hooks;
    if (this.iframes > 0) this.iframes -= dt;
    if (this.slowed > 0) this.slowed -= dt;

    // ----- intent -----
    let mx = 0, mz = 0;
    if (controlsEnabled && !this.dead) {
      if (input.isDown('forward')) mz += 1;
      if (input.isDown('back')) mz -= 1;
      if (input.isDown('right')) mx += 1;
      if (input.isDown('left')) mx -= 1;
      if (input.touchMove.x || input.touchMove.y) { mx += input.touchMove.x; mz += input.touchMove.y; }
    }
    const fwd = cam.forward(), right = cam.right();
    const wish = new THREE.Vector3().addScaledVector(fwd, mz).addScaledVector(right, mx);
    const wishLen = Math.min(1, wish.length());
    if (wishLen > 0.01) wish.normalize();

    if (controlsEnabled && !this.dead) {
      if (input.wasPressed('crouch')) this.crouching = !this.crouching;
      this.blocking = input.isDown('block') && this.weaponMode === 'melee' && !this.busy && (h.staminaFor?.('block', dt) ?? true);
      this.aiming = input.isDown('block') && this.weaponMode === 'bow' && !this.busy;
      const wantSprint = input.isDown('sprint') && wishLen > 0.1 && !this.blocking && !this.aiming;
      this.sprinting = wantSprint && (h.staminaFor?.('sprint', dt) ?? true);
      if (this.sprinting) this.crouching = false;

      // roll
      if (input.wasPressed('roll') && (this.action === 'none' || this.action === 'bow' || (this.action.startsWith('attack') && this.actionT > 0.25)) && (h.staminaFor?.('roll') ?? true)) {
        this.startAction('roll');
        this.iframes = 0.38 + this.rollBonus;
        if (wishLen > 0.1) this.facing = Math.atan2(wish.x, wish.z);
        h.onRoll?.();
      }

      // attacks
      if (this.weaponMode === 'melee') {
        if (input.isDown('attack') && this.action === 'none') this.heavyHold += dt;
        if (input.wasReleased('attack') && this.action === 'none') {
          if (this.heavyHold > 0.32) { if (h.staminaFor?.('heavy') ?? true) { this.startAction('heavy'); this.faceSwing(cam, h); } }
          else if (h.staminaFor?.('attack') ?? true) { this.startAction('attack1'); this.faceSwing(cam, h); }
          this.heavyHold = 0;
        } else if (input.wasPressed('attack') && this.action.startsWith('attack') && this.actionT > ACTION_TIME[this.action] * 0.35) {
          this.comboQueued = true;
        }
        if (!input.isDown('attack') && this.action !== 'none') this.heavyHold = 0;
      } else if (this.weaponMode === 'staff') {
        if (input.wasPressed('attack') && this.action === 'none' && (h.canCast?.() ?? true)) { this.startAction('cast'); this.staffCast = true; this.faceCamera(cam); }
      } else if (this.weaponMode === 'bow') {
        if (input.isDown('attack') && (this.action === 'none' || this.action === 'bow')) {
          if (this.action === 'none') this.startAction('bow');
          this.bowCharge = Math.min(1, this.bowCharge + dt / 0.9);
          this.faceCamera(cam);
        }
        if (input.wasReleased('attack') && this.action === 'bow') {
          h.onBowRelease?.(this.bowCharge);
          this.bowCharge = 0;
          this.action = 'none';
        }
      }
    }
    if (this.aiming || this.blocking) this.faceCamera(cam, dt * 10);

    // ----- action progression -----
    if (this.action !== 'none' && this.action !== 'bow' && this.action !== 'dead') {
      this.actionT += dt;
      const dur = ACTION_TIME[this.action] ?? 0.5;
      const sAt = STRIKE_AT[this.action];
      if (sAt !== undefined && !this.struck && this.actionT >= dur * sAt) {
        this.struck = true;
        if (this.action === 'cast') { if (this.staffCast) h.onCast?.(); }
        else h.onStrike?.(this.action as 'attack1');
      }
      if (this.actionT >= dur) {
        if (this.comboQueued && (this.action === 'attack1' || this.action === 'attack2') && (h.staminaFor?.('attack') ?? true)) {
          this.startAction(this.action === 'attack1' ? 'attack2' : 'attack3');
          this.faceSwing(cam, h);
        } else this.action = 'none';
      }
    } else if (this.action === 'dead') {
      this.actionT += dt;
    }

    // ----- movement -----
    let speed = this.crouching ? 2.3 : this.sprinting ? 7.6 : 4.4;
    if (this.blocking || this.aiming) speed = 2.2;
    if (this.inWater) speed *= 0.55;
    if (this.slowed > 0) speed *= 0.5;
    speed *= this.speedMult;
    let desired = wish.clone().multiplyScalar(speed * wishLen);
    if (this.action === 'roll') {
      const f = new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
      desired = f.multiplyScalar(9.5 * (1 - this.actionT / 0.62 * 0.5));
    } else if (this.action === 'heavy' || this.action.startsWith('attack')) {
      const f = new THREE.Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
      const lunge = this.actionT < 0.25 ? 2.2 : 0.3;
      desired = f.multiplyScalar(lunge);
    } else if (this.action === 'hit' || this.action === 'dead' || this.action === 'cast' || this.action === 'interact' || this.action === 'dig') {
      desired.set(0, 0, 0);
    }
    const accel = this.action === 'roll' ? 30 : 14;
    this.vel.x += (desired.x - this.vel.x) * (1 - Math.exp(-dt * accel));
    this.vel.z += (desired.z - this.vel.z) * (1 - Math.exp(-dt * accel));

    // facing follows movement when free
    if (this.action === 'none' && !this.aiming && !this.blocking && wishLen > 0.1) {
      const target = Math.atan2(wish.x, wish.z);
      this.facing = lerpAngle(this.facing, target, 1 - Math.exp(-dt * 12));
    }

    // integrate with collisions and walkability
    let nx = this.pos.x + this.vel.x * dt, nz = this.pos.z + this.vel.z * dt;
    const res = resolveCircle(nx, nz, 0.42);
    nx = res.x; nz = res.z;
    const zone = zoneAt(this.pos.x, this.pos.z); // underground: the zone's own floor plan is the limit
    if (!zone) {
      nx = THREE.MathUtils.clamp(nx, -PLAYABLE_HALF, PLAYABLE_HALF);
      nz = THREE.MathUtils.clamp(nz, -PLAYABLE_HALF, PLAYABLE_HALF);
    }
    if (isWalkable(nx, nz)) { this.pos.x = nx; this.pos.z = nz; }
    else if (isWalkable(nx, this.pos.z)) { this.pos.x = nx; }
    else if (isWalkable(this.pos.x, nz)) { this.pos.z = nz; }
    const gy = groundHeight(this.pos.x, this.pos.z);
    this.inWater = gy < -0.35;
    const targetY = this.inWater ? Math.max(gy, -0.95) : gy;
    this.pos.y += (targetY - this.pos.y) * (1 - Math.exp(-dt * 20));
    this.root.position.copy(this.pos);
    this.root.rotation.y = this.facing;

    // footsteps
    this.moveSpeed = Math.hypot(this.vel.x, this.vel.z);
    if (this.moveSpeed > 0.8 && this.action !== 'roll') {
      this.stepPhase += dt * (this.moveSpeed * 0.42 + 0.6);
      if (this.stepPhase > 1) {
        this.stepPhase -= 1;
        const reg = regionAt(this.pos.x, this.pos.z);
        h.onFootstep?.(zone ? 'stone' : this.inWater ? 'water' : reg === 'snow' && gy > 34 ? 'snow' : reg === 'village' || reg === 'castle' ? 'stone' : 'grass');
      }
    }

    // ----- animation -----
    let anim: HumanAction = 'idle';
    let at = 0;
    switch (this.action) {
      case 'attack1': case 'attack2': case 'attack3': case 'heavy': case 'roll': case 'hit': case 'cast': case 'interact':
        anim = this.action; at = Math.min(1, this.actionT / (ACTION_TIME[this.action] ?? 0.5)); break;
      // the spade is part of the body's own digging motion
      case 'dig': anim = 'dig' as HumanAction; at = Math.min(1, this.actionT / ACTION_TIME.dig); break;
      case 'bow': anim = 'bowDraw'; at = this.bowCharge; break;
      case 'dead': anim = 'dead'; at = Math.min(1, this.actionT / 1.2); break;
      default:
        if (this.blocking) { anim = 'block'; at = 1; }
        else if (this.aiming) { anim = 'bowDraw'; at = 0.2; }
    }
    this.rig.update(dt, { speed: this.moveSpeed, action: anim, actionT: at, crouch: this.crouching });
  }

  /** A melee swing turns to the foe in reach, even one between the wanderer and the camera; otherwise where the camera looks. */
  faceSwing(cam: ThirdPersonCamera, h: PlayerHooks) {
    const t = h.meleeTarget?.();
    if (t) this.facing = Math.atan2(t.x - this.pos.x, t.z - this.pos.z);
    else this.faceCamera(cam);
  }

  faceCamera(cam: ThirdPersonCamera, rate?: number) {
    const f = cam.forward();
    const target = Math.atan2(f.x, f.z);
    this.facing = rate ? lerpAngle(this.facing, target, Math.min(1, rate)) : target;
  }

  forward(out = new THREE.Vector3()) { return out.set(Math.sin(this.facing), 0, Math.cos(this.facing)); }
}

export function lerpAngle(a: number, b: number, t: number) {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
