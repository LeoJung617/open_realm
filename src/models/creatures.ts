// Procedural animals and monsters: wolves (incl. corrupted "hollow" wolves), deer, boar, troll.
// Rigid-skinned meshes over bone hierarchies with code-driven gait and action poses.
import * as THREE from 'three';
import { matEmissive, matMetal } from './materials';
import { RigBuilder, damp, sampleKeys, type Pose } from './rig';
import { rng, range, smoothstep, taperBox, type V3 } from './util';

export type BeastAction = 'idle' | 'bite' | 'pounce' | 'howl' | 'hit' | 'dead' | 'roar' | 'slam';
export interface BeastAnim {
  speed: number;
  action: BeastAction;
  actionT: number;
}
export interface BeastRig {
  root: THREE.Group;
  height: number;
  length: number;
  update(dt: number, anim: BeastAnim): void;
  dispose(): void;
}

function shade(hex: number, f: number): number {
  return new THREE.Color(hex).multiplyScalar(f).getHex();
}

/** Box running along +z from z=0 (back dims w×h) to z=len (front dims wf×hf), centered in x/y. */
function zbox(w: number, h: number, wf: number, hf: number, len: number, oy = 0): THREE.BufferGeometry {
  const g = taperBox(w, h, wf, hf, len, 0, -oy);
  g.rotateX(Math.PI / 2);
  return g;
}
/** Limb hanging down from its joint (top dims at y=0). */
function limb(wt: number, dt: number, wb: number, db: number, h: number): THREE.BufferGeometry {
  const g = taperBox(wb, db, wt, dt, h);
  g.translate(0, -h, 0);
  return g;
}

// ------------------------------------------------------------------ quadruped core

interface QuadDims {
  H: number; // shoulder (body bone) height
  L: number; // body bone → hip/chest offset
  legW: number; // half distance between left/right legs
  ul: number; // upper leg
  ll: number; // lower leg
  paw: number; // paw/hoof height
  neck: V3; // neck bone offset from chest
  neckPitch: number; // rest pitch of neck (neg = up)
  neckLen: number;
  tailPitch: number;
  stride: number;
  halfWidth: number;
}

interface QuadBones {
  body: THREE.Bone; hip: THREE.Bone; chest: THREE.Bone; neck: THREE.Bone; head: THREE.Bone; jaw: THREE.Bone;
  tail0: THREE.Bone; tail1: THREE.Bone;
  legs: { up: THREE.Bone; lo: THREE.Bone; paw: THREE.Bone; front: boolean; side: number }[];
}

const FRONT_REST = { up: 0.08, lo: -0.12, paw: 0.04 };
const REAR_REST = { up: -0.32, lo: 0.62, paw: -0.3 };

function reach(d: QuadDims, rest: { up: number; lo: number; paw: number }): number {
  return d.ul * Math.cos(rest.up) + d.ll * Math.cos(rest.up + rest.lo) + d.paw;
}

function makeQuadBones(rb: RigBuilder, d: QuadDims): QuadBones {
  const legDrop = 0.06;
  const frontReach = reach(d, FRONT_REST);
  const rearReach = reach(d, REAR_REST);
  const body = rb.bone('body', null, [0, frontReach + legDrop, 0]);
  const hip = rb.bone('hip', body, [0, rearReach - frontReach, -d.L]);
  const chest = rb.bone('chest', body, [0, 0, d.L]);
  const neck = rb.bone('neck', chest, d.neck);
  const head = rb.bone('head', neck, [0, -Math.sin(d.neckPitch) * d.neckLen, Math.cos(d.neckPitch) * d.neckLen]);
  const jaw = rb.bone('jaw', head, [0, -0.045 * d.H, 0.06 * d.H]);
  const tail0 = rb.bone('tail0', hip, [0, 0.06 * d.H, -0.24 * d.H]);
  const tail1 = rb.bone('tail1', tail0, [0, 0, -0.3 * d.H]);
  const legs: QuadBones['legs'] = [];
  for (const front of [true, false]) {
    for (const side of [1, -1]) {
      const parent = front ? chest : hip;
      const up = rb.bone(`up${front ? 'F' : 'R'}${side}`, parent, [side * d.legW, -legDrop, front ? 0.02 : 0]);
      const lo = rb.bone(`lo${front ? 'F' : 'R'}${side}`, up, [0, -d.ul, 0]);
      const paw = rb.bone(`paw${front ? 'F' : 'R'}${side}`, lo, [0, -d.ll, 0]);
      legs.push({ up, lo, paw, front, side });
    }
  }
  return { body, hip, chest, neck, head, jaw, tail0, tail1, legs };
}

const QUAD_ACT: Partial<Record<BeastAction, [number, Pose][]>> = {
  bite: [
    [0, {}],
    [0.3, { bz: -0.08, nx: -0.25, hx: -0.2, jaw: 0.2, ru: -0.15, rl: 0.2 }],
    [0.5, { bz: 0.22, by: -0.04, bx: 0.1, nx: 0.45, hx: 0.25, jaw: 0.8, fu: -0.4, fl: 0.2, ru: 0.25 }],
    [0.66, { bz: 0.18, nx: 0.35, hx: 0.15, jaw: 0.1, fu: -0.3, ru: 0.2 }],
    [1, {}],
  ],
  pounce: [
    [0, {}],
    [0.2, { by: -0.14, bx: 0.12, fu: 0.35, fl: -0.4, ru: -0.4, rl: 0.6, nx: 0.1 }],
    [0.45, { by: 0.6, bx: -0.25, fu: -1.15, fl: -0.1, ru: 0.9, rl: -0.4, jaw: 0.8, nx: -0.15, t0: 0.4 }],
    [0.7, { by: 0.25, bx: 0.25, fu: -0.7, fl: 0.2, ru: 0.4, jaw: 0.5, nx: 0.25 }],
    [1, {}],
  ],
  howl: [
    [0, {}],
    [0.25, { by: -0.16, bx: -0.42, ru: -0.95, rl: 1.45, rp: -0.4, fu: 0.38, fl: -0.05, nx: -0.75, hx: -0.55, jaw: 0.45, t0: -0.4 }],
    [0.85, { by: -0.16, bx: -0.42, ru: -0.95, rl: 1.45, rp: -0.4, fu: 0.38, fl: -0.05, nx: -0.8, hx: -0.6, jaw: 0.5, t0: -0.4 }],
    [1, {}],
  ],
  roar: [
    [0, {}],
    [0.3, { bx: -0.15, bz: -0.06, nx: -0.4, hx: -0.25, jaw: 0.95, fu: -0.15 }],
    [0.8, { bx: -0.15, bz: -0.06, nx: -0.45, hx: -0.3, jaw: 0.95, fu: -0.15 }],
    [1, {}],
  ],
  hit: [
    [0, {}],
    [0.2, { bz: -0.12, broll: 0.18, by: -0.04, nx: -0.3, hx: 0.3, jaw: 0.35 }],
    [1, {}],
  ],
};
QUAD_ACT.slam = QUAD_ACT.bite;

const QUAD_KEYS = ['by', 'bz', 'bx', 'broll', 'nx', 'hx', 'jaw', 'fu', 'fl', 'ru', 'rl', 'rp', 't0', 'tw'] as const;

function quadAnimator(B: QuadBones, d: QuadDims): (dt: number, a: BeastAnim) => void {
  const cur: Pose = {};
  for (const k of QUAD_KEYS) cur[k] = 0;
  let phase = Math.random();
  let time = Math.random() * 10;
  const legCur = B.legs.map(() => ({ up: 0, lo: 0, paw: 0 }));
  const bodyY0 = B.body.position.y;
  return (dt, a) => {
    dt = Math.min(dt, 0.1);
    time += dt;
    const s = Math.max(0, a.speed);
    const g = smoothstep(3.5, 6, s); // gallop blend
    const on = Math.min(1, s / 0.6);
    const stride = d.stride * (1 + g * 0.7);
    phase = (phase + (dt * s) / stride) % 1;
    const act = a.action;
    const at = Math.min(1, Math.max(0, a.actionT));
    const full = act === 'pounce' || act === 'howl' || act === 'dead' || act === 'roar';
    const legW = full ? 0 : act === 'bite' || act === 'slam' ? 0.5 : 1;
    const t: Pose = {};
    for (const k of QUAD_KEYS) t[k] = 0;
    const keys = QUAD_ACT[act];
    if (keys) sampleKeys(keys, at, t);
    if (act === 'dead') {
      const k1 = smoothstep(0, 0.35, at), k2 = smoothstep(0.25, 1, at);
      t.by = -0.25 * d.H * k1 * (1 - k2) + (d.halfWidth - bodyY0) * k2;
      t.broll = 1.5 * k2;
      t.fu = 0.4 * k1 * (1 - k2) - 0.5 * k2; t.ru = -0.4 * k1 * (1 - k2) + 0.5 * k2;
      t.fl = 0.2 * k2; t.rl = -0.3 * k2; t.nx = 0.35 * k2; t.hx = 0.2 * k2; t.jaw = 0.3 * k2; t.t0 = 0.3 * k2;
    }
    // gait body motion
    const P2 = phase * Math.PI * 2;
    t.by += (-Math.abs(Math.sin(P2 * 2)) * 0.03 * (1 - g) - Math.abs(Math.sin(P2)) * 0.06 * g) * on * legW * d.H;
    t.bx += Math.sin(P2) * 0.1 * g * on * legW;
    t.nx += (Math.sin(P2 * 2) * 0.06 * (1 - g) - Math.sin(P2) * 0.12 * g) * on * legW + 0.15 * g * legW;
    // idle breathing / looking around
    const idle = (1 - on) * (act === 'idle' ? 1 : 0);
    t.nx += Math.sin(time * 0.4) * 0.08 * idle;
    t.hx += Math.sin(time * 0.31 + 1) * 0.08 * idle;
    t.tw = Math.sin(time * (3 + s * 1.5)) * (0.18 + s * 0.04) * (act === 'dead' ? 0 : 1);
    const rate = act === 'idle' ? 14 : act === 'dead' ? 10 : 26;
    for (const k of QUAD_KEYS) cur[k] = damp(cur[k], t[k], rate, dt);

    B.body.position.set(0, bodyY0 + cur.by, cur.bz);
    B.body.rotation.set(cur.bx, 0, cur.broll);
    B.neck.rotation.set(cur.nx, 0, 0);
    B.head.rotation.set(cur.hx, Math.sin(time * 0.23) * 0.2 * idle, 0);
    B.jaw.rotation.set(Math.max(0, cur.jaw) * 0.6, 0, 0);
    B.tail0.rotation.set(d.tailPitch + cur.t0 + s * 0.04, cur.tw, 0);
    B.tail1.rotation.set(0.15 + cur.t0 * 0.4, cur.tw * 1.3, 0);
    B.legs.forEach((L, i) => {
      // trot: diagonal pairs; gallop: front pair then rear pair
      const trotOff = (L.front ? 0 : 0.5) + (L.side > 0 ? 0 : 0.5);
      const galOff = (L.front ? 0 : 0.55) + (L.side > 0 ? 0 : 0.1);
      const off = trotOff * (1 - g) + galOff * g;
      const p = (phase + off) * Math.PI * 2;
      const A = (0.42 + 0.35 * g) * on * legW;
      const lift = Math.max(0, Math.cos(p));
      const rest = L.front ? FRONT_REST : REAR_REST;
      let up = rest.up - Math.sin(p) * A;
      let lo = rest.lo + (L.front ? lift * 1.1 : lift * 0.55) * on * legW;
      let paw = rest.paw + (L.front ? lift * 0.4 : -lift * 0.3) * on * legW;
      if (L.front) { up += cur.fu; lo += cur.fl; } else { up += cur.ru; lo += cur.rl; paw += cur.rp; }
      // keep paws planted against body pitch
      up -= cur.bx;
      const lc = legCur[i];
      lc.up = up; lc.lo = lo; lc.paw = paw;
      L.up.rotation.set(lc.up, 0, 0);
      L.lo.rotation.set(lc.lo, 0, 0);
      L.paw.rotation.set(lc.paw, 0, 0);
    });
  };
}

function finishRig(rb: RigBuilder, scale: number, height: number, length: number, animate: (dt: number, a: BeastAnim) => void, name: string): BeastRig {
  const root = new THREE.Group();
  root.name = name;
  const scaler = new THREE.Group();
  scaler.scale.setScalar(scale);
  root.add(scaler);
  const res = rb.build([0, height * 0.5, 0], Math.max(height, length) * 0.9);
  scaler.add(res.root);
  for (const m of res.meshes) scaler.add(m);
  const rig: BeastRig = {
    root,
    height: height * scale,
    length: length * scale,
    update: animate,
    dispose() {
      for (const m of res.meshes) m.geometry.dispose();
      res.skeleton.dispose();
      root.removeFromParent();
    },
  };
  rig.update(0.016, { speed: 0, action: 'idle', actionT: 0 });
  return rig;
}

function addLegs(rb: RigBuilder, B: QuadBones, d: QuadDims, fur: number, pawCol: number, thick: number, hoof: boolean): void {
  for (const L of B.legs) {
    const k = L.front ? 1 : 1.25;
    rb.add(L.up, limb(0.11 * thick * k, 0.15 * thick * k, 0.07 * thick, 0.08 * thick, d.ul + 0.02), fur, { p: [0, 0.03, 0] });
    rb.add(L.lo, limb(0.07 * thick, 0.075 * thick, 0.05 * thick, 0.055 * thick, d.ll + 0.01), shade(fur, 0.92), {});
    if (hoof) {
      rb.add(L.paw, taperBox(0.06 * thick, 0.08 * thick, 0.05 * thick, 0.06 * thick, d.paw), pawCol, { p: [0, -d.paw, 0.01] });
    } else {
      rb.add(L.paw, taperBox(0.08 * thick, 0.13 * thick, 0.065 * thick, 0.08 * thick, d.paw), pawCol, { p: [0, -d.paw, 0.03] });
    }
  }
}

// ------------------------------------------------------------------ wolf

export function createWolf(opts: { fur?: number; scale?: number; glowEyes?: number | null; hollow?: boolean } = {}): BeastRig {
  const hollow = !!opts.hollow;
  const fur = opts.fur ?? (hollow ? 0x2a2630 : 0x6b6259);
  const belly = hollow ? shade(fur, 0.75) : 0xb3a796;
  const dark = shade(fur, 0.6);
  const d: QuadDims = {
    H: 0.8, L: 0.3, legW: 0.11, ul: 0.27, ll: 0.27, paw: 0.07,
    neck: [0, 0.1, 0.15], neckPitch: -0.65, neckLen: 0.24, tailPitch: -0.75, stride: 1.25, halfWidth: 0.15,
  };
  const rb = new RigBuilder();
  const B = makeQuadBones(rb, d);
  const bellyFn = (_c: THREE.Vector3, n: THREE.Vector3, _f: number, out: THREE.Color) => { if (n.y < -0.45) out.set(belly); else if (n.y > 0.7) out.multiplyScalar(0.82); };
  // torso: deep chest with a ruff, slim waist, rump
  rb.add(B.chest, zbox(0.25, 0.3, 0.29, 0.38, 0.42, 0.02), fur, { p: [0, 0, -0.32], faceColor: bellyFn });
  rb.add(B.chest, zbox(0.33, 0.42, 0.3, 0.36, 0.17), hollow ? dark : shade(fur, 1.15), { p: [0, 0.04, 0.02], bumpy: 0.02, faceColor: bellyFn });
  rb.add(B.hip, zbox(0.22, 0.26, 0.24, 0.27, 0.46), fur, { p: [0, 0, -0.18], faceColor: bellyFn });
  // neck + head
  rb.add(B.neck, zbox(0.22, 0.26, 0.17, 0.19, 0.3), shade(fur, 1.05), { r: [d.neckPitch, 0, 0], p: [0, -0.02, -0.02], faceColor: bellyFn });
  rb.add(B.head, zbox(0.19, 0.17, 0.17, 0.15, 0.16), fur, { p: [0, 0.02, -0.07] });
  rb.add(B.head, zbox(0.12, 0.09, 0.07, 0.06, 0.19, 0.01), shade(fur, 1.08), { p: [0, -0.015, 0.08], faceColor: bellyFn });
  rb.box(B.head, 0.045, 0.035, 0.03, 0x161210, { p: [0, 0.0, 0.27] });
  for (const s of [-1, 1]) {
    rb.add(B.head, new THREE.ConeGeometry(0.04, 0.11, 4), dark, { p: [s * 0.06, 0.13, -0.04], r: [-0.15, Math.PI / 4, s * -0.2], s: [1, 1, 0.6] });
    if (opts.glowEyes != null) rb.box(B.head, 0.035, 0.02, 0.02, 0xffffff, { p: [s * 0.065, 0.05, 0.08], r: [0, s * 0.4, 0], mat: matEmissive(opts.glowEyes, 2.6) });
    else rb.box(B.head, 0.03, 0.02, 0.015, 0xd09a3a, { p: [s * 0.068, 0.05, 0.085], r: [0, s * 0.4, 0] });
  }
  rb.add(B.jaw, zbox(0.08, 0.035, 0.055, 0.025, 0.17), shade(belly, 0.95), { p: [0, -0.01, 0.0] });
  for (const s of [-1, 1]) rb.add(B.jaw, new THREE.ConeGeometry(0.008, 0.03, 3), 0xeeeadc, { p: [s * 0.022, 0.018, 0.15] });
  // tail
  rb.add(B.tail0, zbox(0.11, 0.11, 0.07, 0.07, 0.32), fur, { r: [0, Math.PI, 0] });
  rb.add(B.tail1, zbox(0.13, 0.13, 0.05, 0.05, 0.3), hollow ? dark : shade(fur, 1.2), { r: [0, Math.PI, 0], faceColor: (c, _n, _f, out) => { if (c.z < -0.2 && !hollow) out.set(0x2a2622); } });
  addLegs(rb, B, d, fur, dark, 1, false);
  if (hollow) {
    const glow = matEmissive(opts.glowEyes ?? 0xa060ff, 2.2);
    // spikes along the spine with glowing tips
    for (let i = 0; i < 5; i++) {
      const bone = i < 3 ? B.chest : B.hip;
      const z = i < 3 ? 0.0 - i * 0.12 : -0.0 - (i - 3) * 0.16;
      rb.add(bone, new THREE.ConeGeometry(0.035, 0.18 - i * 0.015, 4), 0x18151d, { p: [0, 0.2, z], r: [-0.5, 0, 0] });
      rb.add(bone, new THREE.ConeGeometry(0.014, 0.05, 4), 0xffffff, { p: [0, 0.29 - i * 0.008, z - 0.05], r: [-0.5, 0, 0], mat: glow });
    }
    // glowing cracks on the flanks and shoulders
    for (const s of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        rb.box(B.chest, 0.01, 0.16, 0.025, 0xffffff, { p: [s * 0.15, 0.0, -0.05 - i * 0.09], r: [0.5 - i * 0.4, 0, 0], mat: glow });
      }
      rb.box(B.hip, 0.01, 0.12, 0.025, 0xffffff, { p: [s * 0.125, 0.02, -0.06], r: [0.8, 0, 0], mat: glow });
      rb.box(B.legs[s > 0 ? 0 : 1].up, 0.01, 0.12, 0.02, 0xffffff, { p: [s * 0.055, -0.12, 0.0], r: [0.2, 0, 0], mat: glow });
    }
  }
  return finishRig(rb, opts.scale ?? 1, 1.05, 1.5, quadAnimator(B, d), hollow ? 'hollow-wolf' : 'wolf');
}

// ------------------------------------------------------------------ deer

export function createDeer(opts: { scale?: number } = {}): BeastRig {
  const fur = 0x8a5a36;
  const belly = 0xd9c9a8;
  const dark = 0x2a1f18;
  const d: QuadDims = {
    H: 1.05, L: 0.33, legW: 0.1, ul: 0.4, ll: 0.42, paw: 0.08,
    neck: [0, 0.12, 0.16], neckPitch: -1.05, neckLen: 0.42, tailPitch: 0.3, stride: 1.6, halfWidth: 0.16,
  };
  const rb = new RigBuilder();
  const B = makeQuadBones(rb, d);
  const bellyFn = (_c: THREE.Vector3, n: THREE.Vector3, _f: number, out: THREE.Color) => { if (n.y < -0.45) out.set(belly); };
  rb.add(B.chest, zbox(0.25, 0.32, 0.25, 0.34, 0.42), fur, { p: [0, 0, -0.3], faceColor: bellyFn });
  rb.add(B.hip, zbox(0.22, 0.28, 0.25, 0.32, 0.45), fur, { p: [0, 0, -0.2], faceColor: bellyFn });
  rb.box(B.hip, 0.18, 0.2, 0.05, 0xe8e0cc, { p: [0, 0.0, -0.215] }); // white rump
  rb.add(B.neck, zbox(0.17, 0.2, 0.12, 0.14, 0.46), fur, { r: [d.neckPitch, 0, 0], p: [0, -0.02, -0.03], faceColor: (_c, n, _f, out) => { if (n.z > 0.3 && n.y < 0.2) out.set(belly); } });
  rb.add(B.head, zbox(0.15, 0.14, 0.12, 0.11, 0.13), fur, { p: [0, 0.02, -0.06] });
  rb.add(B.head, zbox(0.1, 0.1, 0.06, 0.07, 0.17), shade(fur, 1.05), { p: [0, -0.01, 0.07] });
  rb.box(B.head, 0.045, 0.035, 0.03, dark, { p: [0, 0.0, 0.24] });
  for (const s of [-1, 1]) {
    rb.add(B.head, new THREE.ConeGeometry(0.04, 0.14, 4), shade(fur, 0.9), { p: [s * 0.09, 0.09, -0.04], r: [0, 0, s * -1.0], s: [1, 1, 0.5] });
    rb.box(B.head, 0.03, 0.025, 0.02, 0x15100c, { p: [s * 0.06, 0.04, 0.05] });
    // antlers
    const base = new THREE.Vector3(s * 0.04, 0.1, -0.02);
    const tines: [V3, number, number][] = [[[s * 0.1, 0.18, -0.04], 0.24, 0.015], [[s * 0.08, 0.2, 0.06], 0.13, 0.01], [[s * 0.18, 0.32, -0.02], 0.14, 0.01], [[s * 0.06, 0.34, 0.02], 0.12, 0.009]];
    for (const [p, len, rad] of tines) {
      const dir = new THREE.Vector3(p[0], p[1], p[2]).normalize();
      const geo = new THREE.CylinderGeometry(rad * 0.6, rad, len, 4);
      geo.translate(0, len / 2, 0);
      geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir));
      const start = p === tines[0][0] ? base : base.clone().add(new THREE.Vector3(s * 0.06, 0.13, -0.02));
      geo.translate(start.x, start.y, start.z);
      rb.add(B.head, geo, 0xd8c8a0, {});
    }
  }
  rb.add(B.jaw, zbox(0.07, 0.03, 0.05, 0.025, 0.15), shade(fur, 0.95), {});
  rb.add(B.tail0, zbox(0.08, 0.05, 0.05, 0.03, 0.12), 0xeee6d4, { r: [0, Math.PI, 0] });
  addLegs(rb, B, d, fur, dark, 0.85, true);
  return finishRig(rb, opts.scale ?? 1, 1.75, 1.4, quadAnimator(B, d), 'deer');
}

// ------------------------------------------------------------------ boar

export function createBoar(opts: { scale?: number } = {}): BeastRig {
  const fur = 0x4d3c30;
  const mane = 0x2a211a;
  const d: QuadDims = {
    H: 0.62, L: 0.3, legW: 0.12, ul: 0.19, ll: 0.2, paw: 0.06,
    neck: [0, 0.02, 0.2], neckPitch: 0.15, neckLen: 0.12, tailPitch: -0.3, stride: 0.95, halfWidth: 0.22,
  };
  const rb = new RigBuilder();
  const B = makeQuadBones(rb, d);
  const bellyFn = (_c: THREE.Vector3, n: THREE.Vector3, _f: number, out: THREE.Color) => { if (n.y < -0.45) out.multiplyScalar(0.75); };
  rb.add(B.chest, zbox(0.38, 0.42, 0.4, 0.48, 0.45), fur, { p: [0, 0.03, -0.3], faceColor: bellyFn, bumpy: 0.02 });
  rb.add(B.hip, zbox(0.3, 0.34, 0.38, 0.42, 0.42), fur, { p: [0, 0.02, -0.2], faceColor: bellyFn, bumpy: 0.02 });
  // bristle ridge
  for (let i = 0; i < 7; i++) {
    const bone = i < 4 ? B.chest : B.hip;
    const z = i < 4 ? 0.12 - i * 0.12 : 0.1 - (i - 4) * 0.12;
    rb.add(bone, new THREE.ConeGeometry(0.06, 0.13, 4), mane, { p: [0, (i < 4 ? 0.26 : 0.21), z], r: [-0.6, 0, 0], s: [0.6, 1, 1] });
  }
  rb.add(B.neck, zbox(0.32, 0.36, 0.26, 0.3, 0.18), shade(fur, 0.95), { p: [0, 0, -0.06] });
  rb.add(B.head, zbox(0.24, 0.24, 0.16, 0.16, 0.22), fur, { p: [0, -0.02, -0.08] });
  rb.add(B.head, zbox(0.14, 0.13, 0.12, 0.11, 0.12), shade(fur, 1.1), { p: [0, -0.05, 0.13] });
  rb.add(B.head, new THREE.CylinderGeometry(0.065, 0.065, 0.03, 7), 0x8a6a5e, { p: [0, -0.05, 0.255], r: [Math.PI / 2, 0, 0] });
  for (const s of [-1, 1]) {
    rb.box(B.head, 0.015, 0.015, 0.01, 0x2a1e1a, { p: [s * 0.022, -0.05, 0.272] });
    rb.add(B.head, new THREE.ConeGeometry(0.05, 0.1, 4), mane, { p: [s * 0.09, 0.11, -0.06], r: [-0.4, 0, s * -0.5], s: [1, 1, 0.5] });
    rb.box(B.head, 0.025, 0.02, 0.015, 0x1a120e, { p: [s * 0.09, 0.03, 0.06], r: [0, s * 0.4, 0] });
    rb.add(B.head, new THREE.ConeGeometry(0.018, 0.13, 4), 0xeee6cc, { p: [s * 0.07, -0.04, 0.2], r: [-0.4, 0, s * -0.7] });
  }
  rb.add(B.jaw, zbox(0.11, 0.04, 0.09, 0.03, 0.15), shade(fur, 0.85), { p: [0, -0.02, 0] });
  rb.add(B.tail0, zbox(0.03, 0.03, 0.02, 0.02, 0.14), fur, { r: [0, Math.PI, 0] });
  rb.add(B.tail1, new THREE.ConeGeometry(0.03, 0.08, 4), mane, { r: [-Math.PI / 2, 0, 0], p: [0, 0, 0.12] });
  addLegs(rb, B, d, fur, 0x1e1814, 1.3, true);
  return finishRig(rb, opts.scale ?? 1, 0.85, 1.35, quadAnimator(B, d), 'boar');
}

// ------------------------------------------------------------------ troll

const TROLL_KEYS = ['hy', 'hz', 'hx', 'hroll', 'hyaw', 'sx', 'sy', 'cx', 'cy', 'nx', 'hdx', 'jaw', 'aLx', 'aLy', 'aLz', 'eL', 'aRx', 'aRy', 'aRz', 'eR', 'wR', 'lLx', 'kL', 'lRx', 'kR', 'fL', 'fR'] as const;

const TROLL_ACT: Partial<Record<BeastAction, [number, Pose][]>> = {
  slam: [
    [0, {}],
    [0.38, { aLx: -2.5, aRx: -2.7, aLz: -0.3, aRz: 0.3, eL: -0.7, eR: -0.7, wR: -0.6, sx: -0.35, cx: -0.15, hy: 0.06, hdx: -0.2, jaw: 0.5 }],
    [0.55, { aLx: -0.7, aRx: -0.6, eL: 0.1, eR: 0.1, wR: 0.4, sx: 0.65, cx: 0.25, hy: -0.32, kL: 0.8, kR: 0.8, lLx: -0.6, lRx: -0.6, fL: -0.2, fR: -0.2, hdx: 0.25, jaw: 0.9 }],
    [0.78, { aLx: -0.6, aRx: -0.55, eL: 0.1, eR: 0.1, wR: 0.4, sx: 0.6, cx: 0.2, hy: -0.3, kL: 0.75, kR: 0.75, lLx: -0.55, lRx: -0.55, fL: -0.2, fR: -0.2, jaw: 0.4 }],
    [1, {}],
  ],
  bite: [
    [0, {}],
    [0.3, { cy: -0.7, sy: -0.3, aRx: -1.6, aRy: -1.0, eR: -0.4, wR: 0.6, jaw: 0.3 }],
    [0.5, { cy: 0.6, sy: 0.3, aRx: -1.5, aRy: 1.0, eR: -0.1, wR: 0.8, jaw: 0.8, lLx: -0.3, kL: 0.3 }],
    [0.66, { cy: 0.7, sy: 0.3, aRx: -1.0, aRy: 1.2, eR: -0.1, wR: 0.8, jaw: 0.3 }],
    [1, {}],
  ],
  roar: [
    [0, {}],
    [0.3, { sx: -0.35, cx: -0.2, hdx: -0.4, jaw: 1, aLz: 0.9, aRz: -0.9, aLx: -0.5, aRx: -0.5, eL: -0.9, eR: -0.9, hy: 0.04 }],
    [0.8, { sx: -0.35, cx: -0.2, hdx: -0.45, jaw: 1, aLz: 0.95, aRz: -0.95, aLx: -0.5, aRx: -0.5, eL: -1.0, eR: -1.0, hy: 0.04 }],
    [1, {}],
  ],
  hit: [
    [0, {}],
    [0.2, { sx: -0.3, hz: -0.1, hdx: -0.3, aLz: 0.4, aRz: -0.4, jaw: 0.5, kL: 0.2 }],
    [1, {}],
  ],
};
TROLL_ACT.pounce = TROLL_ACT.slam;
TROLL_ACT.howl = TROLL_ACT.roar;

export function createTroll(opts: { scale?: number; skin?: number } = {}): BeastRig {
  const skin = opts.skin ?? 0x6c7558;
  const dark = shade(skin, 0.75);
  const moss = 0x4e6430;
  const hide = 0x5a4430;
  const rb = new RigBuilder();
  const hips = rb.bone('hips', null, [0, 1.12, 0]);
  const spine = rb.bone('spine', hips, [0, 0.3, 0]);
  const chest = rb.bone('chest', spine, [0, 0.42, 0.05]);
  const neck = rb.bone('neck', chest, [0, 0.42, 0.22]);
  const head = rb.bone('head', neck, [0, 0.1, 0.12]);
  const jaw = rb.bone('jaw', head, [0, -0.08, 0.08]);
  const uaL = rb.bone('uaL', chest, [0.62, 0.36, 0]);
  const faL = rb.bone('faL', uaL, [0, -0.72, 0]);
  const hdL = rb.bone('hdL', faL, [0, -0.66, 0]);
  const uaR = rb.bone('uaR', chest, [-0.62, 0.36, 0]);
  const faR = rb.bone('faR', uaR, [0, -0.72, 0]);
  const hdR = rb.bone('hdR', faR, [0, -0.66, 0]);
  const thL = rb.bone('thL', hips, [0.3, -0.05, 0]);
  const snL = rb.bone('snL', thL, [0, -0.52, 0]);
  const ftL = rb.bone('ftL', snL, [0, -0.47, 0]);
  const thR = rb.bone('thR', hips, [-0.3, -0.05, 0]);
  const snR = rb.bone('snR', thR, [0, -0.52, 0]);
  const ftR = rb.bone('ftR', snR, [0, -0.47, 0]);
  for (const b of [hips, spine, chest, uaL, uaR]) b.rotation.order = 'YXZ';
  const mossFn = (_c: THREE.Vector3, n: THREE.Vector3, _f: number, out: THREE.Color) => { if (n.y > 0.55) out.set(moss); else if (n.y < -0.5) out.multiplyScalar(0.8); };
  // body
  rb.add(hips, taperBox(0.75, 0.55, 0.85, 0.6, 0.35), skin, { p: [0, -0.2, 0] });
  rb.add(spine, new THREE.IcosahedronGeometry(0.55, 1), skin, { p: [0, 0.18, 0.08], s: [1.05, 0.9, 0.95], bumpy: 0.03 });
  rb.add(chest, taperBox(0.9, 0.65, 1.25, 0.8, 0.5), skin, { p: [0, -0.05, 0], faceColor: mossFn, bumpy: 0.03 });
  rb.add(chest, new THREE.IcosahedronGeometry(0.42, 0), skin, { p: [0, 0.42, -0.12], s: [1.4, 0.8, 1], faceColor: mossFn }); // hump
  for (const s of [-1, 1]) rb.add(chest, new THREE.IcosahedronGeometry(0.28, 0), skin, { p: [s * 0.56, 0.36, 0], faceColor: mossFn });
  // stony warts
  const r = rng(77);
  for (let i = 0; i < 8; i++) rb.add(chest, new THREE.DodecahedronGeometry(range(r, 0.05, 0.09), 0), 0x7a7a6c, { p: [range(r, -0.5, 0.5), range(r, 0.1, 0.55), range(r, -0.4, -0.3)] });
  // loincloth + rope belt + bone necklace
  rb.add(hips, taperBox(0.95, 0.68, 0.9, 0.64, 0.12), 0x6a5a3a, { p: [0, -0.05, 0] });
  rb.add(hips, taperBox(0.5, 0.06, 0.45, 0.06, 0.5), hide, { p: [0, -0.62, 0.3], bumpy: 0.02 });
  rb.add(hips, taperBox(0.6, 0.06, 0.5, 0.06, 0.5), shade(hide, 0.85), { p: [0, -0.6, -0.3], bumpy: 0.02 });
  for (let i = 0; i < 7; i++) {
    const a = -0.9 + (i / 6) * 1.8;
    rb.add(chest, new THREE.ConeGeometry(0.03, 0.12, 4), 0xe2d8bc, { p: [Math.sin(a) * 0.4, 0.42 - Math.cos(a) * 0.12, 0.36 + Math.cos(a) * 0.03], r: [Math.PI + 0.3, 0, 0] });
  }
  // head
  rb.add(neck, new THREE.CylinderGeometry(0.2, 0.26, 0.25, 7), skin, { p: [0, 0.05, 0], r: [0.6, 0, 0] });
  rb.add(head, taperBox(0.4, 0.38, 0.36, 0.32, 0.32), skin, { p: [0, -0.06, 0], bumpy: 0.02 });
  rb.box(head, 0.42, 0.08, 0.14, dark, { p: [0, 0.2, 0.13], r: [0.2, 0, 0] }); // heavy brow
  rb.add(head, taperBox(0.14, 0.12, 0.09, 0.08, 0.16), shade(skin, 1.08), { p: [0, 0.0, 0.2], r: [-0.4, 0, 0] }); // nose
  for (const s of [-1, 1]) {
    rb.box(head, 0.05, 0.035, 0.02, 0xffffff, { p: [s * 0.1, 0.13, 0.19], mat: matEmissive(0xffb040, 1.6) });
    rb.add(head, new THREE.ConeGeometry(0.06, 0.18, 4), dark, { p: [s * 0.22, 0.12, -0.04], r: [0, 0, s * -1.3], s: [1, 1, 0.5] });
  }
  rb.add(jaw, taperBox(0.38, 0.3, 0.42, 0.34, 0.14), shade(skin, 0.95), { p: [0, -0.14, 0.02] });
  for (const s of [-1, 1]) rb.add(jaw, new THREE.ConeGeometry(0.03, 0.12, 4), 0xe8dfc4, { p: [s * 0.13, 0.03, 0.17] });
  // arms
  for (const [ua, fa, hd, s] of [[uaL, faL, hdL, 1], [uaR, faR, hdR, -1]] as const) {
    rb.add(ua, limb(0.32, 0.32, 0.24, 0.24, 0.74), skin, { faceColor: mossFn });
    rb.add(fa, limb(0.28, 0.28, 0.24, 0.24, 0.62), shade(skin, 0.95), {});
    rb.add(fa, limb(0.3, 0.3, 0.29, 0.29, 0.14), hide, { p: [0, -0.4, 0] });
    rb.add(hd, new THREE.IcosahedronGeometry(0.17, 0), shade(skin, 1.05), { p: [0, -0.12, 0.03], s: [1, 1.1, 1.1] });
    rb.box(hd, 0.08, 0.1, 0.1, skin, { p: [s * -0.13, -0.08, 0.1] });
  }
  // legs
  for (const [th, sn, ft] of [[thL, snL, ftL], [thR, snR, ftR]] as const) {
    rb.add(th, limb(0.36, 0.38, 0.28, 0.3, 0.54), skin, {});
    rb.add(sn, limb(0.28, 0.3, 0.24, 0.26, 0.48), shade(skin, 0.95), {});
    rb.add(ft, taperBox(0.3, 0.42, 0.26, 0.3, 0.14), dark, { p: [0, -0.12, 0.08] });
    for (let k = -1; k <= 1; k++) rb.add(ft, new THREE.ConeGeometry(0.035, 0.08, 4), 0x2a2620, { p: [k * 0.09, -0.08, 0.3], r: [Math.PI / 2, 0, 0] });
  }
  // club (separate static mesh parented to right hand bone after build)
  const club = rb; void club;
  const clubGeo: [THREE.BufferGeometry, number, Parameters<RigBuilder['add']>[3]][] = [
    [new THREE.CylinderGeometry(0.06, 0.08, 0.5, 6), 0x3e2a1c, { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.0] }],
    [new THREE.CylinderGeometry(0.2, 0.1, 1.1, 7), 0x5a4030, { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.75], bumpy: 0.04 }],
  ];
  for (const [g, c, o] of clubGeo) rb.add(hdR, g, c, { ...o, p: [o?.p?.[0] ?? 0, (o?.p?.[1] ?? 0) - 0.14, (o?.p?.[2] ?? 0) + 0.04] });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    rb.add(hdR, new THREE.ConeGeometry(0.04, 0.14, 4), 0x6a6a64, { p: [Math.cos(a) * 0.19, -0.14 + Math.sin(a) * 0.19, 1.05 + (i % 2) * 0.12], r: [Math.sin(a) * 0 + (Math.PI / 2) * 0, 0, a - Math.PI / 2], mat: matMetal });
  }

  const cur: Pose = {};
  for (const k of TROLL_KEYS) cur[k] = 0;
  let phase = 0;
  let time = Math.random() * 10;
  const animate = (dt: number, a: BeastAnim) => {
    dt = Math.min(dt, 0.1);
    time += dt;
    const s = Math.max(0, a.speed);
    const on = Math.min(1, s / 0.8);
    phase += (dt * s) / 2.4 * Math.PI * 2;
    const p = phase;
    const act = a.action;
    const at = Math.min(1, Math.max(0, a.actionT));
    const t: Pose = {};
    for (const k of TROLL_KEYS) t[k] = 0;
    // base hunched stance
    t.sx = 0.35; t.cx = 0.15; t.nx = -0.25; t.hdx = -0.35;
    t.aLz = 0.25; t.aRz = -0.25; t.eL = -0.35; t.eR = -0.45; t.wR = 0.9; t.aLx = 0.1; t.aRx = 0.05;
    t.lLx = -0.15; t.lRx = -0.15; t.kL = 0.3; t.kR = 0.3; t.fL = -0.15; t.fR = -0.15; t.hy = -0.06;
    const full = act === 'dead';
    const legW = full ? 0 : 1;
    const armW = act === 'idle' || act === 'hit' ? 1 : 0.2;
    const sp = Math.sin(p), cp = Math.cos(p);
    t.lLx += -sp * 0.45 * on * legW; t.lRx += sp * 0.45 * on * legW;
    t.kL += Math.max(0, cp) * 0.7 * on * legW; t.kR += Math.max(0, -cp) * 0.7 * on * legW;
    t.aLx += sp * 0.35 * on * armW; t.aRx += -sp * 0.35 * on * armW;
    t.hroll += sp * 0.07 * on * legW; t.hyaw += sp * 0.1 * on * legW;
    t.hy += (Math.abs(cp) - 0.5) * 0.06 * on * legW;
    // heavy breathing
    t.cx += Math.sin(time * 1.3) * 0.03; t.jaw += 0.1 + Math.sin(time * 1.3) * 0.05;
    const keys = TROLL_ACT[act];
    if (keys) sampleKeys(keys, at, t);
    if (act === 'dead') {
      const k = smoothstep(0, 1, at);
      const kneel = smoothstep(0, 0.4, at) * (1 - smoothstep(0.4, 1, at));
      t.hy += -0.4 * kneel - 0.62 * smoothstep(0.35, 1, at);
      t.kL += 1.2 * kneel; t.kR += 1.2 * kneel; t.lLx += -0.9 * kneel; t.lRx += -0.9 * kneel;
      const fall = smoothstep(0.35, 1, at);
      t.hx = 1.45 * fall; t.lLx += -1.1 * fall + 0.9 * kneel * 0; t.lRx += -1.2 * fall; t.kL += 0.1 * fall; t.kR += 0.2 * fall;
      t.sx -= 0.35 * fall; t.cx -= 0.15 * fall; t.nx += 0.2 * fall; t.hdx += 0.3 * fall;
      t.aLx += -2.6 * fall; t.aRx += -2.4 * fall; t.aLz += 0.4 * fall; t.aRz -= 0.5 * fall; t.jaw += 0.4 * k;
    }
    const rate = act === 'dead' ? 10 : 22;
    for (const k of TROLL_KEYS) cur[k] = damp(cur[k], t[k], rate, dt);
    hips.position.set(0, 1.12 + cur.hy, cur.hz);
    hips.rotation.set(cur.hx, cur.hyaw, cur.hroll);
    spine.rotation.set(cur.sx, cur.sy, 0);
    chest.rotation.set(cur.cx, cur.cy, 0);
    neck.rotation.set(cur.nx, 0, 0);
    head.rotation.set(cur.hdx, Math.sin(time * 0.3) * 0.15 * (1 - on), 0);
    jaw.rotation.set(Math.max(0, cur.jaw) * 0.45, 0, 0);
    uaL.rotation.set(cur.aLx, cur.aLy, cur.aLz);
    faL.rotation.set(cur.eL, 0, 0);
    uaR.rotation.set(cur.aRx, cur.aRy, cur.aRz);
    faR.rotation.set(cur.eR, 0, 0);
    hdR.rotation.set(cur.wR, 0, 0);
    thL.rotation.set(cur.lLx, 0, 0.06);
    snL.rotation.set(cur.kL, 0, 0);
    ftL.rotation.set(cur.fL, 0, 0);
    thR.rotation.set(cur.lRx, 0, -0.06);
    snR.rotation.set(cur.kR, 0, 0);
    ftR.rotation.set(cur.fR, 0, 0);
  };
  return finishRig(rb, opts.scale ?? 1, 2.7, 1.4, animate, 'troll');
}
