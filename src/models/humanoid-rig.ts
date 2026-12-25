// Assembles a humanoid rig: resolves the look, builds bones and body, hangs weapon and shield on
// the hands and drives everything through the animator. The body is rebuilt only when something
// that is part of it changes (colours, armour, headwear, or gear that depends on the weapon such
// as a quiver or a scabbard); swapping a weapon alone just swaps the hand-held model.
import * as THREE from 'three';
import { RigBuilder } from './rig';
import { disposeObject } from './util';
import { Kit, makeBones, type Bones, type HumanoidOptions, type HumanoidRig, type WeaponKind } from './humanoid-kit';
import { gearKey, propFor, resolveLook, type Creature, type Look } from './humanoid-body';
import { buildShield, buildWeapon, type WeaponModel } from './humanoid-gear';
import { buildHuman } from './humanoid-outfit';
import { Animator, type Hold } from './humanoid-anim';

export type BodyBuilder = (K: Kit, L: Look) => void;

export interface RigSpec {
  creature?: Creature;
  variant?: Look['variant'];
  /** builds the body parts; default: the clothed human */
  body?: BodyBuilder;
  /** eye height etc. are derived from this standing height at scale 1 */
  height?: number;
  /** style of the shield this figure carries */
  shield?: 'round' | 'kite';
  /** what the 'heavy' action is: the spinning cut (default) or an overhead slam */
  heavy?: 'spin' | 'slam';
}

export function makeRig(opts: HumanoidOptions, spec: RigSpec = {}): HumanoidRig {
  let o: HumanoidOptions = { ...opts };
  const creature = spec.creature ?? 'human';
  const body = spec.body ?? buildHuman;
  const tall = spec.height ?? 1.82;
  const root = new THREE.Group();
  root.name = 'humanoid';
  const scaler = new THREE.Group();
  root.add(scaler);

  const hold: Hold = { weapon: 'none', model: null, shield: false };
  const anim = new Animator(root, hold);
  let weaponTint: number | undefined;
  let shield: THREE.Group | null = null;
  let shieldTint = 0x6a2a22;
  let B: Bones | null = null;
  let handK = 1;
  let meshes: THREE.SkinnedMesh[] = [];
  let skeleton: THREE.Skeleton | null = null;
  const look = (w: WeaponKind): Look => {
    const l = resolveLook(o, w, creature, spec.variant);
    l.slam = spec.heavy === 'slam';
    return l;
  };
  let L: Look = look('none');
  let key = '';
  // while digging, a shovel takes the place of whatever is held
  let stash: { weapon: WeaponKind; model: WeaponModel | null } | null = null;
  let disposed = false;
  let shovel: WeaponModel | null = null;

  function attach(): void {
    if (!B) return;
    const m = hold.model;
    if (m) {
      m.group.position.set(0, -0.065 * handK, 0);
      (m.left ? B.hdL : B.hdR).add(m.group);
    }
    if (shield) {
      shield.position.set(0.1, -0.13, 0.01);
      shield.visible = !stash;
      B.faL.add(shield);
    }
  }

  function build(): void {
    hold.model?.group.removeFromParent();
    shield?.removeFromParent();
    if (skeleton && B) {
      for (const m of meshes) {
        scaler.remove(m);
        m.geometry.dispose();
      }
      scaler.remove(B.hips);
      skeleton.dispose();
    }
    L = look(stash ? stash.weapon : hold.weapon);
    key = gearKey(L);
    const rb = new RigBuilder();
    const Pr = propFor(L);
    const made = makeBones(rb, Pr, L.bulk);
    B = made.B;
    handK = Pr.handK;
    body(new Kit(rb, made.B, made.J, Pr), L);
    const res = rb.build([0, 0.95, 0], 2.5);
    meshes = res.meshes;
    skeleton = res.skeleton;
    scaler.add(res.root);
    for (const m of meshes) scaler.add(m);
    scaler.scale.setScalar(L.scale);
    anim.bind(made.B, made.J, Pr, L);
    attach();
  }
  function ensure(): void {
    if (!B) build();
  }

  function digging(on: boolean): void {
    if (on === !!stash) return;
    hold.model?.group.removeFromParent();
    if (on) {
      stash = { weapon: hold.weapon, model: hold.model };
      shovel ??= buildWeapon('shovel');
      hold.weapon = 'shovel';
      hold.model = shovel;
    } else {
      hold.weapon = stash!.weapon;
      hold.model = stash!.model;
      stash = null;
    }
    attach();
  }

  const rig: HumanoidRig = {
    root,
    height: tall * (o.scale ?? 1),
    setWeapon(kind, tint) {
      if (stash) digging(false);
      if (hold.model) {
        hold.model.group.removeFromParent();
        disposeObject(hold.model.group);
      }
      hold.weapon = kind;
      weaponTint = tint;
      hold.model = buildWeapon(kind, weaponTint, L.glow ?? undefined);
      // a quiver or a scabbard is part of the body: rebuild only if that changes
      if (!B || gearKey(look(kind)) !== key) build();
      else {
        L.weapon = kind;
        attach();
      }
    },
    setShield(on, tint) {
      if (shield) {
        shield.removeFromParent();
        disposeObject(shield);
        shield = null;
      }
      if (tint != null) shieldTint = tint;
      hold.shield = on;
      if (on) shield = buildShield(shieldTint, spec.shield ?? 'round');
      ensure();
      attach();
    },
    setColors(p) {
      o = { ...o, ...p };
      build();
      rig.height = tall * (o.scale ?? 1);
    },
    update(dt, a) {
      ensure();
      digging(a.action === 'dig');
      anim.update(dt, a);
    },
    weaponTip() {
      ensure();
      const out = new THREE.Vector3();
      root.updateMatrixWorld(true);
      if (hold.model) return hold.model.group.localToWorld(out.copy(hold.model.tip));
      return B!.hdR.localToWorld(out.set(0, -0.1, 0));
    },
    dispose() {
      disposed = true;
      for (const m of meshes) m.geometry.dispose();
      if (stash?.model) disposeObject(stash.model.group);
      if (hold.model) disposeObject(hold.model.group);
      if (shovel && shovel !== hold.model) disposeObject(shovel.group);
      if (shield) disposeObject(shield);
      skeleton?.dispose();
      root.removeFromParent();
    },
  };
  // The body is built at the first call that needs it (usually the setWeapon that follows the
  // creation, so gear that depends on the weapon costs no second build), and in any case before
  // the next frame is drawn.
  queueMicrotask(() => {
    if (!B && !disposed) {
      build();
      anim.update(0.016, { speed: 0, action: 'idle', actionT: 0, crouch: false });
    }
  });
  return rig;
}
