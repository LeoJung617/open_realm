// Procedurally built and animated humanoid (player, villagers, bandits, skeletons, knights).
// Rigid-skinned single mesh per material over a bone hierarchy, posed every frame by code.
import * as THREE from 'three';
import { matEmissive, matMetal, matStandard } from './materials';
import { RigBuilder, damp, easeInOut, sampleKeys, type Pose } from './rig';
import { ModelBuilder, disposeObject, smoothstep, taperBox } from './util';

export type HumanAction = 'idle' | 'attack1' | 'attack2' | 'attack3' | 'heavy' | 'block' | 'cast' | 'bowDraw' | 'roll' | 'hit' | 'dead' | 'talk' | 'interact';
export interface HumanAnim {
  speed: number; /* horizontal m/s, 0..8 */
  action: HumanAction;
  actionT: number; /* 0..1 progress of action */
  crouch: boolean;
  airborne?: boolean;
}
export interface HumanoidOptions {
  skin?: number;
  hair?: number;
  hairStyle?: 'short' | 'long' | 'bald' | 'hood';
  beard?: boolean;
  tunic?: number;
  pants?: number;
  boots?: number;
  belt?: number;
  cape?: number | null;
  armor?: 'cloth' | 'leather' | 'plate';
  helmet?: 'none' | 'hood' | 'helm' | 'crown';
  robe?: boolean;
  skeleton?: boolean;
  glowEyes?: number | null;
  scale?: number;
  bulk?: number /* 0.8..1.4 width */;
}
export type WeaponKind = 'none' | 'sword' | 'axe' | 'greatsword' | 'bow' | 'staff' | 'torch' | 'dagger';
export interface HumanoidRig {
  root: THREE.Group;
  height: number;
  setWeapon(kind: WeaponKind, tint?: number): void;
  setShield(on: boolean, tint?: number): void;
  setColors(opts: Partial<HumanoidOptions>): void;
  update(dt: number, anim: HumanAnim): void;
  weaponTip(): THREE.Vector3 /* world pos of weapon/staff tip for VFX */;
  dispose(): void;
}

const DEFAULTS: Required<Omit<HumanoidOptions, 'cape' | 'glowEyes'>> & { cape: number | null; glowEyes: number | null } = {
  skin: 0xc69c7e,
  hair: 0x3b2a1d,
  hairStyle: 'short',
  beard: false,
  tunic: 0x6e3a2c,
  pants: 0x4a4036,
  boots: 0x3a2a1f,
  belt: 0x2b1e16,
  cape: null,
  armor: 'cloth',
  helmet: 'none',
  robe: false,
  skeleton: false,
  glowEyes: null,
  scale: 1,
  bulk: 1,
};
type Opts = typeof DEFAULTS;

const HIP_Y = 0.94;
const BONE_COL = 0xd6cdb4;
const METAL = 0xa9aeb3;
const GOLD = 0xc9a03e;

function shade(hex: number, f: number): number {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return c.getHex();
}

// ---------------------------------------------------------------- body geometry

interface Bones {
  hips: THREE.Bone; spine: THREE.Bone; chest: THREE.Bone; neck: THREE.Bone; head: THREE.Bone;
  uaL: THREE.Bone; faL: THREE.Bone; hdL: THREE.Bone; uaR: THREE.Bone; faR: THREE.Bone; hdR: THREE.Bone;
  thL: THREE.Bone; snL: THREE.Bone; ftL: THREE.Bone; thR: THREE.Bone; snR: THREE.Bone; ftR: THREE.Bone;
  cape0: THREE.Bone; cape1: THREE.Bone; cape2: THREE.Bone;
}

function makeBones(rb: RigBuilder, bw: number): Bones {
  const hips = rb.bone('hips', null, [0, HIP_Y, 0]);
  const spine = rb.bone('spine', hips, [0, 0.1, 0]);
  const chest = rb.bone('chest', spine, [0, 0.2, 0]);
  const neck = rb.bone('neck', chest, [0, 0.26, 0]);
  const head = rb.bone('head', neck, [0, 0.07, 0]);
  const sx = 0.205 * bw;
  const uaL = rb.bone('uaL', chest, [sx, 0.2, 0]);
  const faL = rb.bone('faL', uaL, [0, -0.28, 0]);
  const hdL = rb.bone('hdL', faL, [0, -0.25, 0]);
  const uaR = rb.bone('uaR', chest, [-sx, 0.2, 0]);
  const faR = rb.bone('faR', uaR, [0, -0.28, 0]);
  const hdR = rb.bone('hdR', faR, [0, -0.25, 0]);
  const lx = 0.095 * bw;
  const thL = rb.bone('thL', hips, [lx, -0.04, 0]);
  const snL = rb.bone('snL', thL, [0, -0.42, 0]);
  const ftL = rb.bone('ftL', snL, [0, -0.4, 0]);
  const thR = rb.bone('thR', hips, [-lx, -0.04, 0]);
  const snR = rb.bone('snR', thR, [0, -0.42, 0]);
  const ftR = rb.bone('ftR', snR, [0, -0.4, 0]);
  const cape0 = rb.bone('cape0', chest, [0, 0.21, -0.135]);
  const cape1 = rb.bone('cape1', cape0, [0, -0.36, 0]);
  const cape2 = rb.bone('cape2', cape1, [0, -0.36, 0]);
  for (const b of [hips, spine, chest, uaL, uaR]) b.rotation.order = 'YXZ';
  for (const b of [faL, faR]) b.rotation.order = 'XYZ';
  return { hips, spine, chest, neck, head, uaL, faL, hdL, uaR, faR, hdR, thL, snL, ftL, thR, snR, ftR, cape0, cape1, cape2 };
}

/** limb segment hanging down from the joint: top dims at y=0, bottom at y=-h */
function limb(wTop: number, dTop: number, wBot: number, dBot: number, h: number): THREE.BufferGeometry {
  const g = taperBox(wBot, dBot, wTop, dTop, h);
  g.translate(0, -h, 0);
  return g;
}

function buildHead(rb: RigBuilder, B: Bones, o: Opts): void {
  const h = B.head;
  if (o.skeleton) {
    rb.add(h, taperBox(0.19, 0.22, 0.22, 0.24, 0.2), BONE_COL, { p: [0, 0.06, -0.005] });
    rb.add(h, taperBox(0.15, 0.13, 0.17, 0.17, 0.08), shade(BONE_COL, 0.9), { p: [0, -0.02, 0.025] }); // jaw
    rb.box(h, 0.12, 0.02, 0.02, 0xe8e2cc, { p: [0, 0.035, 0.105] }); // teeth
    rb.box(h, 0.012, 0.03, 0.012, 0x221d18, { p: [0, 0.03, 0.115] });
    for (const sx of [-1, 1]) rb.box(h, 0.065, 0.055, 0.03, 0x15110e, { p: [sx * 0.05, 0.13, 0.112] });
    rb.add(h, new THREE.ConeGeometry(0.018, 0.03, 3), 0x15110e, { p: [0, 0.09, 0.118], r: [0, 0, Math.PI] });
    if (o.glowEyes != null) {
      for (const sx of [-1, 1]) rb.add(h, new THREE.IcosahedronGeometry(0.018, 0), 0xffffff, { p: [sx * 0.05, 0.13, 0.115], mat: matEmissive(o.glowEyes, 2.4) });
    }
    return;
  }
  // skull shape: slightly wider at the cheekbones, chunky jaw
  rb.add(h, taperBox(0.2, 0.22, 0.235, 0.25, 0.17), o.skin, { p: [0, -0.02, 0] });
  rb.add(h, taperBox(0.235, 0.25, 0.215, 0.235, 0.1), o.skin, { p: [0, 0.15, -0.005] });
  // ears
  for (const sx of [-1, 1]) rb.box(h, 0.03, 0.06, 0.05, shade(o.skin, 0.92), { p: [sx * 0.122, 0.11, -0.01] });
  // nose
  rb.add(h, taperBox(0.045, 0.05, 0.03, 0.02, 0.07), shade(o.skin, 1.04), { p: [0, 0.065, 0.12], r: [-0.25, 0, 0] });
  // eyes
  if (o.glowEyes != null) {
    for (const sx of [-1, 1]) rb.box(h, 0.045, 0.025, 0.02, 0xffffff, { p: [sx * 0.052, 0.125, 0.118], mat: matEmissive(o.glowEyes, 2.4) });
  } else {
    for (const sx of [-1, 1]) {
      rb.box(h, 0.046, 0.03, 0.012, 0xe6e0d4, { p: [sx * 0.052, 0.125, 0.122], jitter: 0 });
      rb.box(h, 0.022, 0.03, 0.012, 0x221a14, { p: [sx * 0.05, 0.125, 0.128], jitter: 0 });
    }
  }
  for (const sx of [-1, 1]) rb.box(h, 0.06, 0.018, 0.025, shade(o.hair, 0.9), { p: [sx * 0.053, 0.155, 0.122], r: [0, 0, sx * -0.12] });
  rb.box(h, 0.06, 0.012, 0.012, shade(o.skin, 0.7), { p: [0, 0.025, 0.122] }); // mouth
  // hair
  const hs = o.hairStyle;
  if (hs !== 'bald' && hs !== 'hood' && o.helmet !== 'helm') {
    rb.add(h, taperBox(0.25, 0.265, 0.21, 0.22, 0.07), o.hair, { p: [0, 0.225, -0.008], jitter: 0.08 });
    rb.box(h, 0.245, 0.17, 0.05, o.hair, { p: [0, 0.15, -0.115], jitter: 0.08 });
    for (const sx of [-1, 1]) rb.box(h, 0.03, 0.09, 0.15, o.hair, { p: [sx * 0.118, 0.19, -0.035], jitter: 0.08 });
    rb.box(h, 0.2, 0.035, 0.04, o.hair, { p: [0.02, 0.225, 0.112], r: [0, 0, -0.08], jitter: 0.08 }); // fringe
    if (hs === 'long') {
      rb.add(h, taperBox(0.24, 0.06, 0.25, 0.06, 0.3), o.hair, { p: [0, -0.12, -0.12], jitter: 0.08 });
      for (const sx of [-1, 1]) rb.box(h, 0.035, 0.22, 0.09, o.hair, { p: [sx * 0.12, 0.03, -0.07], jitter: 0.08 });
    }
  } else if (hs === 'bald' && o.helmet === 'none') {
    rb.box(h, 0.245, 0.06, 0.05, shade(o.hair, 1), { p: [0, 0.1, -0.115] });
  }
  if (o.beard) {
    rb.add(h, taperBox(0.15, 0.06, 0.22, 0.09, 0.11), o.hair, { p: [0, -0.06, 0.085], jitter: 0.08 });
    rb.add(h, new THREE.ConeGeometry(0.06, 0.08, 4), o.hair, { p: [0, -0.09, 0.11], r: [Math.PI, Math.PI / 4, 0] });
    rb.box(h, 0.1, 0.025, 0.03, shade(o.hair, 0.9), { p: [0, 0.042, 0.128] });
  }
}

function buildHeadwear(rb: RigBuilder, B: Bones, o: Opts): void {
  const h = B.head;
  const hood = o.helmet === 'hood' || o.hairStyle === 'hood';
  if (hood) {
    const c = o.cape ?? shade(o.tunic, 0.8);
    rb.add(h, taperBox(0.29, 0.3, 0.25, 0.27, 0.07), c, { p: [0, 0.25, -0.02] });
    for (const sx of [-1, 1]) rb.add(h, taperBox(0.04, 0.26, 0.04, 0.3, 0.3), c, { p: [sx * 0.137, -0.04, -0.02] });
    rb.box(h, 0.3, 0.33, 0.05, c, { p: [0, 0.12, -0.155] });
    rb.box(h, 0.3, 0.05, 0.05, shade(c, 0.85), { p: [0, 0.27, 0.12] }); // brim
    rb.add(h, taperBox(0.34, 0.12, 0.3, 0.06, 0.18), c, { p: [0, -0.18, -0.12] }); // drape
    rb.add(h, new THREE.ConeGeometry(0.06, 0.16, 4), c, { p: [0, 0.22, -0.2], r: [-2.2, Math.PI / 4, 0] });
  }
  if (o.helmet === 'helm') {
    rb.add(h, new THREE.CylinderGeometry(0.14, 0.145, 0.13, 8), METAL, { p: [0, 0.2, -0.005], mat: matMetal });
    rb.add(h, new THREE.SphereGeometry(0.14, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2), METAL, { p: [0, 0.265, -0.005], s: [1, 0.75, 1], mat: matMetal });
    rb.add(h, new THREE.CylinderGeometry(0.155, 0.155, 0.03, 8), shade(METAL, 0.8), { p: [0, 0.14, -0.005], mat: matMetal });
    rb.box(h, 0.03, 0.12, 0.03, shade(METAL, 0.9), { p: [0, 0.1, 0.14], mat: matMetal }); // nasal
    for (const sx of [-1, 1]) rb.box(h, 0.03, 0.14, 0.12, METAL, { p: [sx * 0.13, 0.06, 0.04], mat: matMetal });
    rb.box(h, 0.24, 0.12, 0.04, METAL, { p: [0, 0.1, -0.13], mat: matMetal });
    rb.add(h, new THREE.ConeGeometry(0.02, 0.06, 4), GOLD, { p: [0, 0.37, -0.005], mat: matMetal });
  } else if (o.helmet === 'crown') {
    rb.add(h, new THREE.CylinderGeometry(0.135, 0.13, 0.05, 8, 1, true), GOLD, { p: [0, 0.25, 0], mat: matMetal });
    rb.add(h, new THREE.CylinderGeometry(0.125, 0.125, 0.051, 8, 1, true), shade(GOLD, 0.6), { p: [0, 0.25, 0], r: [0, 0, Math.PI], mat: matMetal });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const tall = i % 2 === 0 ? 0.09 : 0.055;
      rb.add(h, new THREE.ConeGeometry(0.025, tall, 4), GOLD, { p: [Math.sin(a) * 0.13, 0.27 + tall / 2, Math.cos(a) * 0.13], mat: matMetal });
    }
    rb.box(h, 0.03, 0.03, 0.02, 0xb02a3a, { p: [0, 0.25, 0.136], mat: matEmissive(0xb02a3a, 0.6) });
  }
}

function buildTorso(rb: RigBuilder, B: Bones, o: Opts): void {
  const bw = o.bulk;
  if (o.skeleton) {
    rb.add(B.hips, taperBox(0.2, 0.1, 0.26, 0.12, 0.1), BONE_COL, { p: [0, -0.07, 0] });
    rb.add(B.hips, new THREE.CylinderGeometry(0.025, 0.025, 0.12, 5), BONE_COL, { p: [0, 0.06, -0.03] });
    rb.add(B.spine, new THREE.CylinderGeometry(0.025, 0.028, 0.22, 5), BONE_COL, { p: [0, 0.1, -0.04] });
    rb.add(B.chest, new THREE.CylinderGeometry(0.022, 0.025, 0.28, 5), BONE_COL, { p: [0, 0.13, -0.07] });
    for (let i = 0; i < 4; i++) {
      const r = 0.15 - i * 0.012;
      rb.add(B.chest, new THREE.TorusGeometry(r * bw, 0.016, 3, 9), shade(BONE_COL, 1 - i * 0.03), {
        p: [0, 0.2 - i * 0.055, -0.01], r: [Math.PI / 2 + 0.25, 0, 0], s: [1, 0.72, 1],
      });
    }
    rb.box(B.chest, 0.035, 0.18, 0.03, BONE_COL, { p: [0, 0.13, 0.095] });
    rb.box(B.chest, 0.42 * bw, 0.035, 0.04, BONE_COL, { p: [0, 0.22, -0.01] }); // clavicles
    rb.add(B.neck, new THREE.CylinderGeometry(0.025, 0.025, 0.1, 5), BONE_COL, { p: [0, 0.04, -0.02] });
    // tattered loincloth
    rb.add(B.hips, taperBox(0.24, 0.03, 0.27, 0.03, 0.26), o.pants, { p: [0, -0.32, 0.075], bumpy: 0.015 });
    rb.add(B.hips, taperBox(0.22, 0.03, 0.27, 0.03, 0.22), shade(o.pants, 0.85), { p: [0, -0.28, -0.075], bumpy: 0.015 });
    rb.box(B.hips, 0.3, 0.05, 0.17, o.belt, { p: [0, 0.0, 0] });
  } else {
    // pelvis + belt
    rb.add(B.hips, taperBox(0.31 * bw, 0.2, 0.33 * bw, 0.21, 0.17), o.robe ? o.tunic : o.pants, { p: [0, -0.11, 0] });
    rb.add(B.spine, taperBox(0.31 * bw, 0.19, 0.345 * bw, 0.205, 0.22), o.tunic, { p: [0, -0.02, 0] });
    rb.add(B.chest, taperBox(0.345 * bw, 0.205, 0.43 * bw, 0.235, 0.25), o.tunic, { p: [0, 0, 0] });
    rb.add(B.chest, taperBox(0.43 * bw, 0.235, 0.3 * bw, 0.2, 0.05), o.tunic, { p: [0, 0.25, 0] });
    // shoulder caps
    for (const sx of [-1, 1]) rb.add(B.chest, new THREE.IcosahedronGeometry(0.075 * bw, 0), o.tunic, { p: [sx * 0.2 * bw, 0.21, 0], s: [1.05, 0.9, 1] });
    rb.add(B.neck, new THREE.CylinderGeometry(0.052, 0.06, 0.12, 6), o.skin, { p: [0, 0.03, 0] });
    // collar/neckline
    rb.add(B.chest, new THREE.CylinderGeometry(0.075, 0.085, 0.04, 6), shade(o.tunic, 0.82), { p: [0, 0.29, 0] });
    // tunic skirt
    if (!o.robe) {
      rb.add(B.hips, taperBox(0.43 * bw, 0.27, 0.35 * bw, 0.22, 0.24), shade(o.tunic, 0.96), { p: [0, -0.27, 0] });
    }
    rb.add(B.hips, taperBox(0.355 * bw, 0.225, 0.355 * bw, 0.225, 0.06), o.belt, { p: [0, -0.02, 0], jitter: 0.03 });
    rb.box(B.hips, 0.06, 0.05, 0.02, GOLD, { p: [0, 0.01, 0.116], mat: matMetal });
    rb.box(B.hips, 0.08, 0.1, 0.05, shade(o.belt, 1.2), { p: [0.13 * bw, -0.06, 0.08], r: [0, -0.5, 0] }); // pouch

    if (o.robe) {
      rb.add(B.hips, taperBox(0.6 * bw, 0.5, 0.37 * bw, 0.23, 0.78), o.tunic, { p: [0, -0.84, 0] });
      rb.add(B.hips, taperBox(0.61 * bw, 0.51, 0.6 * bw, 0.5, 0.05), shade(o.tunic, 0.75), { p: [0, -0.86, 0] }); // hem
      rb.box(B.chest, 0.06, 0.26, 0.01, shade(o.tunic, 0.7), { p: [0, 0.13, 0.115] }); // front seam
      rb.add(B.spine, taperBox(0.07, 0.01, 0.07, 0.01, 0.4), shade(o.tunic, 0.7), { p: [0, -0.5, 0.123] });
    }

    if (o.armor === 'leather') {
      const L = 0x5a3b26;
      rb.add(B.chest, taperBox(0.36 * bw, 0.22, 0.44 * bw, 0.25, 0.25), L, { p: [0, 0.005, 0] });
      rb.add(B.spine, taperBox(0.33 * bw, 0.21, 0.36 * bw, 0.22, 0.2), shade(L, 0.9), { p: [0, 0, 0] });
      for (const sx of [-1, 1]) {
        rb.box(B.chest, 0.06, 0.04, 0.25, shade(L, 0.75), { p: [sx * 0.11 * bw, 0.25, 0] }); // straps
      }
      rb.box(B.chest, 0.36 * bw, 0.02, 0.255, shade(L, 0.7), { p: [0, 0.12, 0] });
      for (const sx of [-1, 1]) rb.add(B.chest, new THREE.SphereGeometry(0.095 * bw, 6, 2, 0, Math.PI * 2, 0, Math.PI / 2), shade(L, 1.1), { p: [sx * 0.215 * bw, 0.2, 0], s: [1, 0.7, 1] });
    } else if (o.armor === 'plate') {
      rb.add(B.chest, taperBox(0.37 * bw, 0.235, 0.45 * bw, 0.27, 0.26), METAL, { p: [0, -0.005, 0.005], mat: matMetal });
      rb.add(B.chest, taperBox(0.05, 0.02, 0.04, 0.02, 0.24), shade(METAL, 1.15), { p: [0, 0.0, 0.14], mat: matMetal }); // ridge
      rb.add(B.spine, taperBox(0.33 * bw, 0.215, 0.37 * bw, 0.235, 0.1), shade(METAL, 0.9), { p: [0, 0.1, 0], mat: matMetal });
      rb.add(B.spine, taperBox(0.33 * bw, 0.215, 0.35 * bw, 0.225, 0.09), shade(METAL, 0.85), { p: [0, 0.0, 0], mat: matMetal });
      // tabard
      rb.add(B.hips, taperBox(0.2 * bw, 0.02, 0.18 * bw, 0.02, 0.42), o.tunic, { p: [0, -0.44, 0.13] });
      rb.add(B.hips, taperBox(0.2 * bw, 0.02, 0.18 * bw, 0.02, 0.4), shade(o.tunic, 0.9), { p: [0, -0.42, -0.125] });
      // gorget
      rb.add(B.chest, new THREE.CylinderGeometry(0.09, 0.13, 0.07, 8), shade(METAL, 0.95), { p: [0, 0.285, 0], mat: matMetal });
    }
  }
  // cape
  if (o.cape != null) {
    const c = o.cape;
    rb.add(B.cape0, taperBox(0.42 * bw, 0.035, 0.36 * bw, 0.04, 0.38), c, { p: [0, -0.38, 0] });
    rb.add(B.cape1, taperBox(0.48 * bw, 0.03, 0.42 * bw, 0.035, 0.37), shade(c, 0.95), { p: [0, -0.37, 0] });
    rb.add(B.cape2, taperBox(0.52 * bw, 0.03, 0.48 * bw, 0.03, 0.34), shade(c, 0.9), { p: [0, -0.34, 0], bumpy: [0, 0.02, 0] });
    rb.add(B.chest, new THREE.CylinderGeometry(0.03, 0.03, 0.02, 6), GOLD, { p: [0.13 * bw, 0.25, 0.1], r: [Math.PI / 2, 0, 0], mat: matMetal });
    rb.box(B.chest, 0.44 * bw, 0.06, 0.06, shade(c, 0.85), { p: [0, 0.255, -0.11] });
  }
}

function buildArms(rb: RigBuilder, B: Bones, o: Opts): void {
  const bw = o.bulk;
  for (const side of [1, -1]) {
    const ua = side > 0 ? B.uaL : B.uaR;
    const fa = side > 0 ? B.faL : B.faR;
    const hd = side > 0 ? B.hdL : B.hdR;
    if (o.skeleton) {
      rb.add(ua, new THREE.CylinderGeometry(0.022, 0.026, 0.28, 5), BONE_COL, { p: [0, -0.14, 0] });
      rb.add(ua, new THREE.IcosahedronGeometry(0.035, 0), BONE_COL, { p: [0, 0, 0] });
      rb.add(fa, new THREE.IcosahedronGeometry(0.03, 0), BONE_COL, { p: [0, 0, 0] });
      for (const dx of [-0.015, 0.015]) rb.add(fa, new THREE.CylinderGeometry(0.012, 0.015, 0.25, 4), BONE_COL, { p: [dx, -0.125, 0] });
      rb.box(hd, 0.06, 0.05, 0.035, BONE_COL, { p: [0, -0.03, 0] });
      for (let f = 0; f < 3; f++) rb.box(hd, 0.014, 0.06, 0.014, BONE_COL, { p: [-0.02 + f * 0.02, -0.08, 0.005] });
      rb.box(hd, 0.014, 0.05, 0.014, BONE_COL, { p: [side * -0.03, -0.05, 0.02], r: [0.4, 0, 0] });
    } else {
      const sleeve = o.robe ? o.tunic : o.tunic;
      rb.add(ua, limb(0.11 * bw, 0.11, 0.095 * bw, 0.095, 0.28), sleeve, {});
      if (o.robe) {
        rb.add(fa, limb(0.1, 0.1, 0.16, 0.15, 0.22), shade(o.tunic, 0.95), {});
        rb.add(fa, limb(0.07, 0.07, 0.065, 0.065, 0.24), o.skin, { p: [0, -0.01, 0] });
      } else {
        rb.add(fa, limb(0.09 * bw, 0.09, 0.075, 0.075, 0.25), o.skin, {});
        // cuff / bracer
        const bracer = o.armor === 'leather' ? 0x4e3322 : o.armor === 'plate' ? METAL : shade(o.tunic, 0.85);
        rb.add(fa, limb(0.098 * bw, 0.098, 0.088, 0.088, 0.15), bracer, { p: [0, -0.08, 0], mat: o.armor === 'plate' ? matMetal : matStandard });
      }
      // hand: palm + thumb
      const glove = o.armor === 'plate' ? 0x5a5550 : o.skin;
      rb.box(hd, 0.075, 0.085, 0.085, glove, { p: [0, -0.04, 0.005] });
      rb.box(hd, 0.07, 0.04, 0.07, shade(glove, 0.95), { p: [0, -0.095, 0.02], r: [0.5, 0, 0] });
      rb.box(hd, 0.025, 0.05, 0.03, glove, { p: [side * -0.035, -0.04, 0.045], r: [0.3, 0, side * 0.3] });
      if (o.armor === 'plate') {
        rb.add(ua, new THREE.SphereGeometry(0.105 * bw, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2), METAL, { p: [side * 0.01, 0.0, 0], s: [1.1, 0.95, 1.05], r: [0, 0, side * -0.25], mat: matMetal });
        rb.add(ua, new THREE.CylinderGeometry(0.11 * bw, 0.1 * bw, 0.05, 7), shade(METAL, 0.85), { p: [side * 0.01, -0.07, 0], r: [0, 0, side * -0.25], mat: matMetal });
        rb.add(fa, new THREE.IcosahedronGeometry(0.055, 0), METAL, { p: [0, 0, -0.02], mat: matMetal });
      }
    }
  }
}

function buildLegs(rb: RigBuilder, B: Bones, o: Opts): void {
  const bw = o.bulk;
  for (const side of [1, -1]) {
    const th = side > 0 ? B.thL : B.thR;
    const sn = side > 0 ? B.snL : B.snR;
    const ft = side > 0 ? B.ftL : B.ftR;
    if (o.skeleton) {
      rb.add(th, new THREE.CylinderGeometry(0.024, 0.03, 0.42, 5), BONE_COL, { p: [0, -0.21, 0] });
      rb.add(sn, new THREE.IcosahedronGeometry(0.035, 0), BONE_COL, {});
      rb.add(sn, new THREE.CylinderGeometry(0.02, 0.025, 0.4, 5), BONE_COL, { p: [0, -0.2, 0] });
      rb.box(ft, 0.07, 0.04, 0.17, BONE_COL, { p: [0, -0.05, 0.04] });
    } else {
      rb.add(th, limb(0.15 * bw, 0.16, 0.12 * bw, 0.13, 0.43), o.pants, { p: [0, 0.01, 0] });
      rb.add(sn, limb(0.12 * bw, 0.13, 0.1, 0.11, 0.4), o.pants, {});
      // boot shaft + cuff
      rb.add(sn, limb(0.125, 0.135, 0.115, 0.125, 0.24), o.boots, { p: [0, -0.16, 0] });
      rb.add(sn, limb(0.14, 0.15, 0.135, 0.145, 0.05), shade(o.boots, 1.15), { p: [0, -0.14, 0] });
      // foot
      rb.add(ft, taperBox(0.12, 0.25, 0.11, 0.18, 0.09), o.boots, { p: [0, -0.085, 0.05], r: [0, 0, 0] });
      rb.box(ft, 0.125, 0.02, 0.26, shade(o.boots, 0.7), { p: [0, -0.08, 0.05] }); // sole
      if (o.armor === 'plate') {
        rb.add(sn, limb(0.135, 0.145, 0.12, 0.13, 0.3), METAL, { p: [0, -0.04, 0.005], mat: matMetal });
        rb.add(sn, new THREE.IcosahedronGeometry(0.07, 0), shade(METAL, 1.1), { p: [0, 0, 0.04], s: [1, 1, 0.8], mat: matMetal });
      } else if (o.armor === 'leather') {
        rb.add(sn, limb(0.13, 0.14, 0.12, 0.13, 0.08), 0x4e3322, { p: [0, -0.06, 0] });
      }
    }
  }
}

// ---------------------------------------------------------------- weapons

interface WeaponModel {
  group: THREE.Group;
  tip: THREE.Vector3;
  string?: { a: THREE.Mesh; b: THREE.Mesh; top: THREE.Vector3; bottom: THREE.Vector3; rest: THREE.Vector3 };
}

function buildWeapon(kind: WeaponKind, tint?: number): WeaponModel | null {
  if (kind === 'none') return null;
  const b = new ModelBuilder();
  b.aoHeight = 0;
  const wood = 0x5a3e28;
  const leather = 0x3b2618;
  let tip = new THREE.Vector3(0, 0, 1);
  let string: WeaponModel['string'];
  const blade = tint ?? 0xc3c7cb;
  const grip = (len: number, z0: number) => b.add(new THREE.CylinderGeometry(0.018, 0.018, len, 6), leather, { r: [Math.PI / 2, 0, 0], p: [0, 0, z0 + len / 2] });
  switch (kind) {
    case 'sword': {
      grip(0.18, -0.08);
      b.add(new THREE.IcosahedronGeometry(0.03, 0), GOLD, { p: [0, 0, -0.1], mat: matMetal });
      b.box(0.04, 0.24, 0.035, shade(GOLD, 0.8), { p: [0, 0, 0.11], mat: matMetal });
      b.add(taperBox(0.014, 0.06, 0.01, 0.05, 0.78), blade, { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.12], mat: matMetal, jitter: 0.02 });
      b.add(new THREE.ConeGeometry(0.035, 0.12, 4), blade, { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.96], s: [0.3, 1, 1.25], mat: matMetal, jitter: 0.02 });
      b.box(0.016, 0.014, 0.6, shade(blade, 0.75), { p: [0, 0, 0.45], mat: matMetal }); // fuller
      tip = new THREE.Vector3(0, 0, 1.02);
      break;
    }
    case 'dagger': {
      grip(0.11, -0.05);
      b.box(0.03, 0.14, 0.03, shade(GOLD, 0.8), { p: [0, 0, 0.07], mat: matMetal });
      b.add(taperBox(0.012, 0.045, 0.008, 0.03, 0.26), blade, { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.08], mat: matMetal });
      b.add(new THREE.ConeGeometry(0.022, 0.07, 4), blade, { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.37], s: [0.4, 1, 1], mat: matMetal });
      tip = new THREE.Vector3(0, 0, 0.4);
      break;
    }
    case 'greatsword': {
      grip(0.34, -0.22);
      b.add(new THREE.IcosahedronGeometry(0.04, 0), shade(METAL, 0.8), { p: [0, 0, -0.24], mat: matMetal });
      b.box(0.05, 0.4, 0.05, shade(METAL, 0.7), { p: [0, 0, 0.13], mat: matMetal });
      b.add(taperBox(0.02, 0.1, 0.014, 0.085, 1.15), blade, { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.15], mat: matMetal, jitter: 0.02 });
      b.add(new THREE.ConeGeometry(0.06, 0.18, 4), blade, { r: [Math.PI / 2, 0, 0], p: [0, 0, 1.39], s: [0.25, 1, 1.2], mat: matMetal });
      b.box(0.022, 0.02, 0.9, shade(blade, 0.75), { p: [0, 0, 0.62], mat: matMetal });
      tip = new THREE.Vector3(0, 0, 1.48);
      break;
    }
    case 'axe': {
      b.add(new THREE.CylinderGeometry(0.022, 0.026, 0.85, 6), wood, { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.25] });
      b.add(new THREE.CylinderGeometry(0.03, 0.03, 0.12, 6), leather, { r: [Math.PI / 2, 0, 0], p: [0, 0, -0.08] });
      b.add(taperBox(0.05, 0.08, 0.025, 0.26, 0.2), blade, { r: [0, 0, Math.PI], p: [0, 0.02, 0.58], mat: matMetal });
      b.box(0.06, 0.07, 0.09, shade(METAL, 0.7), { p: [0, 0.02, 0.58], mat: matMetal });
      b.add(new THREE.ConeGeometry(0.03, 0.09, 4), shade(METAL, 0.7), { p: [0, 0.09, 0.58], mat: matMetal });
      tip = new THREE.Vector3(0, -0.18, 0.6);
      break;
    }
    case 'staff': {
      b.add(new THREE.CylinderGeometry(0.024, 0.03, 1.75, 6), wood, { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.12], bumpy: 0.006 });
      b.add(new THREE.CylinderGeometry(0.032, 0.032, 0.18, 6), leather, { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.0] });
      // gnarled claw holding a crystal
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * Math.PI * 2;
        b.add(new THREE.ConeGeometry(0.02, 0.2, 4), shade(wood, 0.85), {
          p: [Math.cos(a) * 0.04, Math.sin(a) * 0.04, 1.06], r: [Math.PI / 2 + Math.sin(a) * -0.45, 0, Math.cos(a) * 0.45],
        });
      }
      b.add(new THREE.OctahedronGeometry(0.06, 0), 0xffffff, { p: [0, 0, 1.1], s: [0.8, 0.8, 1.4], mat: matEmissive(tint ?? 0x8f7bff, 2.2) });
      tip = new THREE.Vector3(0, 0, 1.12);
      break;
    }
    case 'torch': {
      b.add(new THREE.CylinderGeometry(0.022, 0.028, 0.6, 6), wood, { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.18] });
      b.add(new THREE.CylinderGeometry(0.045, 0.035, 0.13, 6), 0x2a1f18, { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.5] });
      b.add(new THREE.CylinderGeometry(0.05, 0.05, 0.02, 6), 0x4a4440, { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.44], mat: matMetal });
      b.add(new THREE.IcosahedronGeometry(0.045, 0), 0xffffff, { p: [0, 0, 0.57], s: [1, 1, 0.8], mat: matEmissive(tint ?? 0xff8a2a, 2.5) });
      tip = new THREE.Vector3(0, 0, 0.62);
      break;
    }
    case 'bow': {
      const wood2 = tint ?? 0x6b4a2c;
      const segs = 6;
      const L = 0.72;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= segs; i++) {
        const z = -L + (2 * L * i) / segs;
        const u = z / L;
        pts.push(new THREE.Vector3(0, 0.16 * u * u - 0.02 * Math.abs(u) ** 4 * 0, z));
      }
      for (let i = 0; i < segs; i++) {
        const a = pts[i], c = pts[i + 1];
        const mid = a.clone().add(c).multiplyScalar(0.5);
        const len = a.distanceTo(c);
        const ang = Math.atan2(c.y - a.y, c.z - a.z);
        const th = 0.035 - Math.abs(mid.z / L) * 0.015;
        b.box(0.03, th, len + 0.01, wood2, { p: [mid.x, mid.y, mid.z], r: [-ang, 0, 0] });
      }
      b.box(0.04, 0.05, 0.16, leather, { p: [0, 0, 0] });
      const top = pts[segs].clone().add(new THREE.Vector3(0, 0.005, 0));
      const bottom = pts[0].clone().add(new THREE.Vector3(0, 0.005, 0));
      const rest = new THREE.Vector3(0, top.y, 0);
      const sg = new THREE.BoxGeometry(0.006, 0.006, 1);
      const sa = new THREE.Mesh(sg, matStandard);
      const sb = new THREE.Mesh(sg.clone(), matStandard);
      for (const m of [sa, sb]) {
        const col = new Float32Array(m.geometry.attributes.position.count * 3).fill(0.75);
        m.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
      }
      string = { a: sa, b: sb, top, bottom, rest };
      tip = new THREE.Vector3(0, -0.05, 0);
      break;
    }
  }
  const group = b.build('weapon-' + kind);
  if (string) group.add(string.a, string.b);
  return { group, tip, string };
}

function buildShield(tint: number): THREE.Group {
  const b = new ModelBuilder();
  b.aoHeight = 0;
  const wood = 0x6a4a30;
  const disc = new THREE.CylinderGeometry(0.33, 0.33, 0.035, 12);
  b.add(disc, wood, {
    r: [0, 0, Math.PI / 2],
    faceColor: (c, n, _f, out) => {
      if (Math.abs(n.x) > 0.5) {
        // painted band + planks
        if (Math.abs(c.y) < 0.09) out.set(tint);
        else out.set(Math.floor((c.z + 0.33) / 0.11) % 2 ? wood : 0x5d3f28);
      }
    },
  });
  b.add(new THREE.TorusGeometry(0.33, 0.022, 3, 12), 0x55504b, { r: [0, Math.PI / 2, 0], mat: matMetal });
  b.add(new THREE.SphereGeometry(0.075, 7, 3, 0, Math.PI * 2, 0, Math.PI / 2), 0x8a8780, { r: [0, 0, -Math.PI / 2], p: [0.02, 0, 0], mat: matMetal });
  b.box(0.03, 0.2, 0.05, 0x3b2618, { p: [-0.03, 0, 0] });
  const g = b.build('shield');
  // shield sits on the outside of the left forearm
  g.position.set(0.085, -0.15, 0.0);
  return g;
}

// ---------------------------------------------------------------- animation

type P = Pose;
const ZERO_KEYS = [
  'hy', 'hz', 'hx', 'hyaw', 'hroll', 'sx', 'sy', 'sz', 'cx', 'cy', 'cz', 'nx', 'hdx', 'hdy', 'hdz',
  'aLx', 'aLy', 'aLz', 'eL', 'tL', 'wLx', 'wLz', 'aRx', 'aRy', 'aRz', 'eR', 'tR', 'wRx', 'wRz',
  'lLx', 'lLz', 'kL', 'fL', 'lRx', 'lRz', 'kR', 'fR',
] as const;
const WRAP = new Set(['hyaw', 'hx']);

// action key poses (offsets added on top of base+locomotion)
const ACT: Partial<Record<HumanAction, [number, P][]>> = {
  attack1: [
    [0, {}],
    [0.28, { cy: -0.55, sy: -0.25, aRx: -1.35, aRy: -1.05, aRz: -0.2, eR: 0.3, wRx: 1.0, aLx: -0.4, aLz: 0.3, hz: -0.03, lLx: -0.2, kL: 0.2 }],
    [0.48, { cy: 0.55, sy: 0.25, aRx: -1.45, aRy: 1.05, eR: 0.35, wRx: 0.9, aLx: 0.3, aLz: 0.4, hz: 0.06, lLx: -0.35, kL: 0.35, lRx: 0.2 }],
    [0.62, { cy: 0.65, sy: 0.3, aRx: -1.05, aRy: 1.25, eR: 0.15, wRx: 0.8, aLz: 0.35, hz: 0.06, lLx: -0.3, kL: 0.3 }],
    [1, {}],
  ],
  attack2: [
    [0, {}],
    [0.28, { cy: 0.6, sy: 0.25, aRx: -1.3, aRy: 1.15, eR: -0.6, wRx: 0.9, aLz: 0.35, hz: -0.03 }],
    [0.48, { cy: -0.6, sy: -0.25, aRx: -1.4, aRy: -1.1, aRz: -0.3, eR: 0.3, wRx: 1.1, aLz: 0.45, hz: 0.06, lRx: -0.3, kR: 0.35 }],
    [0.62, { cy: -0.7, sy: -0.3, aRx: -1.0, aRy: -1.3, aRz: -0.3, eR: 0.3, wRx: 1.0, aLz: 0.4, hz: 0.06, lRx: -0.3, kR: 0.3 }],
    [1, {}],
  ],
  attack3: [
    [0, {}],
    [0.3, { sx: -0.18, cx: -0.08, aRx: -2.6, aRz: -0.1, eR: -0.7, wRx: 0.2, aLx: -1.0, aLz: 0.2, eL: -0.6, hz: -0.04, hdx: -0.1 }],
    [0.5, { sx: 0.35, cx: 0.15, aRx: -1.0, eR: 0.35, wRx: 0.8, aLx: -0.3, aLz: 0.3, hy: -0.08, hz: 0.08, lLx: -0.6, kL: 0.7, lRx: 0.3, kR: 0.4, hdx: 0.15 }],
    [0.66, { sx: 0.3, cx: 0.12, aRx: -0.8, eR: 0.35, wRx: 0.8, aLz: 0.3, hy: -0.08, hz: 0.08, lLx: -0.6, kL: 0.7, lRx: 0.3, kR: 0.4 }],
    [1, {}],
  ],
  hit: [
    [0, {}],
    [0.18, { sx: -0.35, cx: -0.15, hdx: -0.3, hdz: 0.15, aLz: 0.55, aRz: -0.55, aLx: -0.3, aRx: -0.4, eL: -0.6, eR: -0.6, hz: -0.08, lLx: -0.2, kL: 0.3, kR: 0.15 }],
    [1, {}],
  ],
  interact: [
    [0, {}],
    [0.35, { sx: 0.5, cx: 0.12, aRx: -1.0, aRy: 0.2, eR: 0.0, wRx: -0.2, aLx: -0.3, hdx: 0.2, hy: -0.06, lLx: -0.3, lRx: -0.3, kL: 0.4, kR: 0.4, fL: -0.1, fR: -0.1 }],
    [0.7, { sx: 0.5, cx: 0.12, aRx: -1.1, aRy: 0.25, eR: -0.2, wRx: -0.3, aLx: -0.3, hdx: 0.2, hy: -0.06, lLx: -0.3, lRx: -0.3, kL: 0.4, kR: 0.4, fL: -0.1, fR: -0.1 }],
    [1, {}],
  ],
  cast: [
    [0, {}],
    [0.3, { cy: -0.35, aRx: -0.9, aRy: -0.2, eR: -1.4, wRx: 0.3, aLx: -0.6, eL: -1.0, hz: -0.03, sx: -0.05 }],
    [0.48, { cy: 0.2, sx: 0.15, aRx: -1.55, aRy: 0.15, eR: 0.15, wRx: 0.85, aLx: -1.35, aLy: -0.3, eL: 0.0, wLx: -1.2, hz: 0.06, lLx: -0.35, kL: 0.35 }],
    [0.8, { cy: 0.2, sx: 0.15, aRx: -1.5, aRy: 0.15, eR: 0.1, wRx: 0.85, aLx: -1.3, aLy: -0.3, wLx: -1.2, hz: 0.06, lLx: -0.35, kL: 0.35 }],
    [1, {}],
  ],
};

export function createHumanoid(opts: HumanoidOptions = {}): HumanoidRig {
  let o: Opts = { ...DEFAULTS, ...opts } as Opts;
  const root = new THREE.Group();
  root.name = 'humanoid';
  const scaler = new THREE.Group();
  root.add(scaler);

  let B!: Bones;
  let meshes: THREE.SkinnedMesh[] = [];
  let skeleton: THREE.Skeleton | null = null;
  let weaponKind: WeaponKind = 'none';
  let weaponTint: number | undefined;
  let weapon: WeaponModel | null = null;
  let shield: THREE.Group | null = null;
  let shieldTint = 0x7a2a22;

  function build(): void {
    if (skeleton) {
      for (const m of meshes) {
        scaler.remove(m);
        m.geometry.dispose();
      }
      scaler.remove(B.hips);
      skeleton.dispose();
    }
    const rb = new RigBuilder();
    B = makeBones(rb, o.bulk);
    buildTorso(rb, B, o);
    buildHead(rb, B, o);
    buildHeadwear(rb, B, o);
    buildArms(rb, B, o);
    buildLegs(rb, B, o);
    const res = rb.build([0, 0.8, 0], 2.3);
    meshes = res.meshes;
    skeleton = res.skeleton;
    scaler.add(res.root);
    for (const m of meshes) scaler.add(m);
    scaler.scale.setScalar(o.scale);
  }
  build();

  const cur: P = {};
  for (const k of ZERO_KEYS) cur[k] = 0;
  let phase = 0;
  let time = Math.random() * 10;
  const capeState = { a: 0.15, b: 0.05, c: 0.05 };
  const tmpV = new THREE.Vector3();
  const tmpV2 = new THREE.Vector3();
  const tmpM = new THREE.Matrix4();

  function attachWeapon(): void {
    if (weapon) {
      weapon.group.removeFromParent();
      disposeObject(weapon.group);
    }
    weapon = buildWeapon(weaponKind, weaponTint);
    if (!weapon) return;
    // bows are held in the left hand; everything else in the right
    const hand = weaponKind === 'bow' ? B.hdL : B.hdR;
    weapon.group.position.set(0, -0.06, 0.01);
    hand.add(weapon.group);
  }

  function basePose(t: P): void {
    t.aLz = 0.1;
    t.aRz = -0.1;
    t.eL = -0.18;
    t.eR = -0.18;
    t.lLz = 0.03;
    t.lRz = -0.03;
    switch (weaponKind) {
      case 'sword': case 'axe': case 'dagger':
        t.eR = -0.5; t.wRx = 0.55; t.aRz = -0.14;
        break;
      case 'greatsword':
        t.aRx = -0.55; t.aRy = 0.45; t.eR = -0.85; t.wRx = -0.35; t.tR = 0.2;
        t.aLx = -0.6; t.aLy = -0.5; t.eL = -0.85; t.wLx = 0.1;
        break;
      case 'staff':
        t.eR = -0.55; t.wRx = -1.0; t.aRz = -0.18;
        break;
      case 'torch':
        t.aRx = -0.25; t.eR = -1.1; t.wRx = -0.35; t.aRz = -0.2;
        break;
      case 'bow':
        t.eL = -0.25; t.wLx = 1.35; t.aLz = 0.16;
        break;
    }
    if (shield) {
      t.eL = Math.min(t.eL, -0.55);
      t.aLz = 0.18;
    }
  }

  function poseBlock(t: P, at: number): void {
    const w = smoothstep(0, 0.15, at);
    if (shield) {
      t.aLx += (-1.45 - t.aLx) * w; t.aLy += (-0.55 - t.aLy) * w; t.aLz += (0.1 - t.aLz) * w;
      t.eL += (-1.55 - t.eL) * w; t.tL += 1.57 * w;
      t.aRx += -0.5 * w; t.eR += -0.5 * w;
    } else {
      t.aRx += (-1.05 - t.aRx) * w; t.aRy += (0.55 - t.aRy) * w; t.eR += (-1.25 - t.eR) * w; t.wRx += (-0.2 - t.wRx) * w; t.tR += 1.2 * w;
      t.aLx += (-1.0 - t.aLx) * w; t.aLy += (-0.6 - t.aLy) * w; t.eL += (-1.2 - t.eL) * w;
    }
    t.sx += 0.08 * w; t.hy += -0.05 * w; t.kL += 0.2 * w; t.kR += 0.2 * w; t.lLx += -0.25 * w; t.lRx += 0.15 * w;
  }

  function poseBow(t: P, at: number): void {
    const raise = smoothstep(0, 0.2, at);
    const draw = smoothstep(0.15, 0.85, at) * (at > 0.95 ? 0 : 1);
    const release = at > 0.95 ? smoothstep(0.95, 1, at) : 0;
    t.cy += 0.35 * raise; t.sy += 0.15 * raise; t.hdy += -0.45 * raise;
    t.aLx += (-1.5 - t.aLx) * raise; t.aLy += (-0.35 - t.aLy) * raise; t.aLz += (0 - t.aLz) * raise; t.eL += (-0.05 - t.eL) * raise; t.wLx += (0.0 - t.wLx) * raise;
    t.aRx += (-1.45 - t.aRx) * raise; t.aRy += (-0.1 - t.aRy) * raise;
    t.eR += (-0.4 - 1.9 * draw - t.eR) * raise; t.aRy += -0.25 * draw - 0.3 * release; t.aRz += -0.25 * draw;
    t.wRx += 0.3 * raise;
  }

  function poseRoll(t: P, at: number): void {
    const e = easeInOut(at);
    t.hx = e * Math.PI * 2;
    const tuck = Math.sin(Math.min(1, at * 1.15) * Math.PI);
    t.hy += -0.42 * tuck;
    t.sx += 0.6 * tuck; t.cx += 0.35 * tuck; t.hdx += 0.4 * tuck;
    t.lLx = -1.6 * tuck; t.lRx = -1.5 * tuck; t.kL = 2.1 * tuck; t.kR = 2.0 * tuck;
    t.aLx += -0.9 * tuck; t.aRx += -0.9 * tuck; t.eL += -1.2 * tuck; t.eR += -1.2 * tuck;
  }

  function poseHeavy(t: P, at: number): void {
    const wind = smoothstep(0, 0.25, at) * (1 - smoothstep(0.75, 1, at));
    t.hyaw = easeInOut((at - 0.25) / 0.5) * Math.PI * 2;
    t.hy += -0.12 * wind; t.kL += 0.45 * wind; t.kR += 0.45 * wind; t.lLx += -0.4 * wind; t.lRx += -0.1 * wind; t.lLz += 0.15 * wind; t.lRz -= 0.15 * wind;
    const pre = 1 - smoothstep(0.2, 0.3, at);
    t.cy += -0.8 * wind * pre + 0.2 * wind * (1 - pre);
    t.aRx += (-1.4 - t.aRx) * wind; t.aRy += (-1.0 * pre + 0.2 * (1 - pre) - t.aRy) * wind; t.eR += (0.1 - t.eR) * wind; t.wRx += (1.1 - t.wRx) * wind;
    t.aLx += (-1.3 - t.aLx) * wind; t.aLy += (-1.0 * pre - 0.6 * (1 - pre) - t.aLy) * wind; t.eL += (-0.3 - t.eL) * wind;
    t.sx += 0.2 * wind;
  }

  function poseDead(t: P, at: number): void {
    const buckle = smoothstep(0, 0.35, at);
    const fall = smoothstep(0.3, 1, at);
    const k: P = {};
    // kneel/buckle
    k.hy = -0.32 * buckle; k.lLx = -0.9 * buckle; k.lRx = -0.5 * buckle; k.kL = 1.3 * buckle; k.kR = 1.1 * buckle;
    k.sx = 0.35 * buckle; k.hdx = 0.3 * buckle; k.aLx = -0.2 * buckle; k.aRx = -0.3 * buckle;
    // fall onto the back
    for (const key of Object.keys(k)) k[key] *= 1 - fall;
    k.hy = (k.hy ?? 0) + -0.8 * fall;
    k.hx = -1.5 * fall;
    k.hroll = 0.1 * fall;
    k.lLx = (k.lLx ?? 0) - 0.2 * fall; k.lRx = (k.lRx ?? 0) + 0.15 * fall; k.kL = (k.kL ?? 0) + 0.35 * fall; k.kR = (k.kR ?? 0) + 0.1 * fall;
    k.lLz = 0.15 * fall; k.lRz = -0.1 * fall;
    k.aLz = 1.1 * fall; k.aRz = -0.9 * fall; k.aLx = (k.aLx ?? 0) - 0.4 * fall; k.aRx = (k.aRx ?? 0) - 0.9 * fall;
    k.eL = -0.4 * fall; k.eR = -0.2 * fall; k.hdy = 0.6 * fall; k.hdx = (k.hdx ?? 0) - 0.15 * fall;
    k.fL = 0.5 * fall; k.fR = 0.6 * fall;
    for (const key of Object.keys(k)) t[key] = (t[key] ?? 0) * (1 - Math.max(buckle, fall)) + k[key];
  }

  function locomotion(t: P, a: HumanAnim, armW: number, legW: number, dt: number): void {
    const s = Math.min(8, Math.max(0, a.speed));
    const rf = smoothstep(2.6, 5.5, s);
    const on = Math.min(1, s / 1.0);
    const stride = 1.25 + rf * 1.5;
    phase += dt * (s / stride) * Math.PI * 2;
    if (phase > Math.PI * 200) phase -= Math.PI * 200;
    const p = phase;
    const robe = o.robe ? 0.6 : 1;
    const crouchK = a.crouch ? 0.65 : 1;
    const A = (0.42 + 0.38 * rf) * on * robe * crouchK * legW;
    const kneeA = (0.65 + 0.75 * rf) * on * legW;
    const sp = Math.sin(p), cp = Math.cos(p);
    t.lLx += -sp * A;
    t.lRx += sp * A;
    t.kL += (kneeA * 0.8 * Math.max(0, cp) + rf * 0.9 * Math.max(0, -sp) + 0.05 * on) * legW * robe;
    t.kR += (kneeA * 0.8 * Math.max(0, -cp) + rf * 0.9 * Math.max(0, sp) + 0.05 * on) * legW * robe;
    t.fL += (sp * 0.25 * on - rf * 0.3 * Math.max(0, -sp)) * legW;
    t.fR += (-sp * 0.25 * on - rf * 0.3 * Math.max(0, sp)) * legW;
    const armA = (0.32 + 0.6 * rf) * on;
    t.aLx += sp * armA * armW;
    t.aRx += -sp * armA * armW;
    t.eL += -(0.15 + 1.1 * rf) * on * armW;
    t.eR += -(0.15 + 1.1 * rf) * on * armW;
    const bob = (0.035 + 0.04 * rf) * on;
    t.hy += (bob * (Math.abs(cp) * 2 - 1) * 0.5 - rf * 0.05) * legW;
    t.sx += (rf * 0.22 + s * 0.012) * legW;
    t.hyaw += sp * 0.07 * on * legW;
    t.cy += -sp * 0.1 * on * legW;
    t.hroll += Math.sin(2 * p) * 0.025 * on * legW;
    // idle breathing / glance
    const idle = 1 - on;
    t.cx += Math.sin(time * 1.6) * 0.018 * idle;
    t.aLz += Math.sin(time * 1.6) * 0.015 * idle;
    t.aRz -= Math.sin(time * 1.6) * 0.015 * idle;
    t.hdy += Math.sin(time * 0.37) * 0.18 * idle * armW;
    t.hdx += Math.sin(time * 0.23) * 0.04 * idle;
    if (a.crouch) {
      t.hy += -0.27; t.lLx += -0.95; t.lRx += -0.95; t.kL += 1.55; t.kR += 1.55; t.fL += -0.55; t.fR += -0.55;
      t.sx += 0.4; t.hdx += -0.3; t.aLx += -0.3; t.aRx += -0.3; t.lLz += 0.08; t.lRz -= 0.08;
    }
    if (a.airborne) {
      t.lLx += -0.5; t.lRx += 0.15; t.kL += 0.9; t.kR += 0.5; t.aLz += 0.35; t.aRz -= 0.35; t.aLx += -0.3; t.aRx += -0.3;
    }
  }

  function apply(c: P): void {
    B.hips.position.set(0, HIP_Y + c.hy, c.hz);
    B.hips.rotation.set(c.hx, c.hyaw, c.hroll);
    B.spine.rotation.set(c.sx, c.sy, c.sz);
    B.chest.rotation.set(c.cx, c.cy, c.cz);
    B.neck.rotation.set(c.nx, 0, 0);
    B.head.rotation.set(c.hdx, c.hdy, c.hdz);
    B.uaL.rotation.set(c.aLx, c.aLy, c.aLz);
    B.faL.rotation.set(c.eL, c.tL, 0);
    B.hdL.rotation.set(c.wLx, 0, c.wLz);
    B.uaR.rotation.set(c.aRx, c.aRy, c.aRz);
    B.faR.rotation.set(c.eR, c.tR, 0);
    B.hdR.rotation.set(c.wRx, 0, c.wRz);
    B.thL.rotation.set(c.lLx, 0, c.lLz);
    B.snL.rotation.set(c.kL, 0, 0);
    B.ftL.rotation.set(c.fL, 0, 0);
    B.thR.rotation.set(c.lRx, 0, c.lRz);
    B.snR.rotation.set(c.kR, 0, 0);
    B.ftR.rotation.set(c.fR, 0, 0);
  }

  function updateBowString(a: HumanAnim): void {
    if (!weapon?.string) return;
    const s = weapon.string;
    const nock = s.rest.clone();
    if (a.action === 'bowDraw' && a.actionT > 0.15 && a.actionT < 0.95) {
      // nock follows the right hand (convert to bow local space)
      root.updateMatrixWorld(true);
      B.hdR.getWorldPosition(tmpV);
      tmpM.copy(weapon.group.matrixWorld).invert();
      tmpV.applyMatrix4(tmpM);
      const k = smoothstep(0.15, 0.3, a.actionT);
      nock.lerp(tmpV, k);
    }
    const seg = (m: THREE.Mesh, from: THREE.Vector3, to: THREE.Vector3) => {
      tmpV2.addVectors(from, to).multiplyScalar(0.5);
      m.position.copy(tmpV2);
      m.scale.set(1, 1, Math.max(0.01, from.distanceTo(to)));
      m.lookAt(tmpV.copy(to).applyMatrix4(weapon!.group.matrixWorld));
    };
    weapon.group.updateMatrixWorld(true);
    seg(s.a, s.top, nock);
    seg(s.b, s.bottom, nock);
  }

  const rig: HumanoidRig = {
    root,
    height: 1.82 * o.scale,
    setWeapon(kind, tint) {
      weaponKind = kind;
      weaponTint = tint;
      attachWeapon();
    },
    setShield(on, tint) {
      if (shield) {
        shield.removeFromParent();
        disposeObject(shield);
        shield = null;
      }
      if (tint != null) shieldTint = tint;
      if (on) {
        shield = buildShield(shieldTint);
        B.faL.add(shield);
      }
    },
    setColors(p) {
      o = { ...o, ...p } as Opts;
      const w = weapon, s = shield;
      w?.group.removeFromParent();
      s?.removeFromParent();
      build();
      if (w) (weaponKind === 'bow' ? B.hdL : B.hdR).add(w.group);
      if (s) B.faL.add(s);
      rig.height = 1.82 * o.scale;
    },
    update(dt, a) {
      dt = Math.min(dt, 0.1);
      time += dt;
      const t: P = {};
      for (const k of ZERO_KEYS) t[k] = 0;
      basePose(t);
      const act = a.action;
      const at = Math.min(1, Math.max(0, a.actionT));
      const upper = act === 'attack1' || act === 'attack2' || act === 'attack3' || act === 'cast' || act === 'bowDraw' || act === 'block' || act === 'talk' || act === 'interact';
      const full = act === 'roll' || act === 'dead' || act === 'heavy';
      const armW = upper ? 0.12 : full ? 0 : 1;
      const legW = full ? 0 : act === 'hit' ? 0.5 : 1;
      locomotion(t, a, armW, legW, dt);
      const keys = ACT[act];
      if (keys) sampleKeys(keys, at, t);
      switch (act) {
        case 'block': poseBlock(t, at); break;
        case 'bowDraw': poseBow(t, at); break;
        case 'roll': poseRoll(t, at); break;
        case 'heavy': poseHeavy(t, at); break;
        case 'dead': poseDead(t, at); break;
        case 'talk': {
          t.aRx += -0.35 - 0.25 * Math.sin(time * 2.3); t.eR += -0.8 + 0.35 * Math.sin(time * 3.1); t.tR += 0.6; t.wRx += -0.3;
          t.aLx += -0.15 - 0.15 * Math.sin(time * 1.7 + 1); t.eL += -0.5 - 0.2 * Math.sin(time * 2.1);
          t.hdx += 0.06 * Math.sin(time * 4.2); t.hdy += 0.12 * Math.sin(time * 0.9); t.cy += 0.06 * Math.sin(time * 1.3);
          break;
        }
      }
      const rate = act === 'idle' ? 22 : act === 'dead' ? 12 : 32;
      for (const k of ZERO_KEYS) {
        if (WRAP.has(k)) {
          let d = t[k] - cur[k];
          d = Math.atan2(Math.sin(d), Math.cos(d));
          cur[k] += d * (1 - Math.exp(-rate * 1.6 * dt));
        } else {
          cur[k] = damp(cur[k], t[k], rate, dt);
        }
      }
      apply(cur);
      // cape: trails behind with speed, gentle sway, counteracts body lean
      const s = Math.min(8, a.speed);
      const sway = Math.sin(time * 2.1) * (0.03 + s * 0.01);
      const lean = cur.sx + cur.cx;
      capeState.a = damp(capeState.a, 0.12 + s * 0.085 - lean * 0.9 + sway, 6, dt);
      capeState.b = damp(capeState.b, 0.06 + s * 0.035 + sway * 1.4, 5, dt);
      capeState.c = damp(capeState.c, 0.05 + s * 0.03 + Math.sin(time * 2.6 + 1) * 0.05, 4, dt);
      // while rolling or lying down the cape hugs the back instead of trailing
      const hug = Math.min(1, Math.abs(Math.atan2(Math.sin(cur.hx), Math.cos(cur.hx))) / 0.6);
      const c0 = Math.max(capeState.a, -lean * 0.5);
      B.cape0.rotation.set(c0 * (1 - hug) - lean * 0.6 * hug, 0, Math.sin(time * 1.3) * 0.03 * (1 - hug));
      B.cape1.rotation.set(capeState.b * (1 - hug) + 0.25 * hug, 0, 0);
      B.cape2.rotation.set(capeState.c * (1 - hug) + 0.25 * hug, 0, Math.sin(time * 1.9) * 0.04 * (1 - hug));
      updateBowString(a);
    },
    weaponTip() {
      const out = new THREE.Vector3();
      root.updateMatrixWorld(true);
      if (weapon) return weapon.group.localToWorld(out.copy(weapon.tip));
      return B.hdR.localToWorld(out.set(0, -0.1, 0));
    },
    dispose() {
      for (const m of meshes) m.geometry.dispose();
      if (weapon) disposeObject(weapon.group);
      if (shield) disposeObject(shield);
      skeleton?.dispose();
      root.removeFromParent();
    },
  };
  // neutral initial pose
  rig.update(0.016, { speed: 0, action: 'idle', actionT: 0, crouch: false });
  return rig;
}
