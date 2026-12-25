// Motion of the humanoid rigs. Poses are sets of named channels (bone angles and a few offsets)
// built every frame from: the way the figure carries what it holds, the walk/run cycle, the
// current action, and small living motion (breath, weight shift, glances). The result is eased,
// written to the bones, and finished with what cannot be keyed: feet kept level on the ground,
// the hips lowered until the supporting foot stands, the second hand brought to a two-handed
// grip, the bowstring, and the swing of cloak, skirt and scabbard.
//
// Drawn for a figure 60-110 pixels tall: wind-ups and follow-throughs are large, the walk has a
// clear contact pose, and the breath moves the shoulder line by a whole pixel.
import * as THREE from 'three';
import { damp, easeInOut } from './rig';
import { smoothstep } from './util';
import { TAU, clamp, lerp, type Bones, type HumanAnim, type Joints, type Prop, type WeaponKind } from './humanoid-kit';
import type { Look } from './humanoid-body';
import type { WeaponModel } from './humanoid-gear';

type P = Record<string, number>;
type Key = [number, P];

const KEYS = [
  'px', 'py', 'pz', 'hp', 'hyaw', 'hr', 'sx', 'sy', 'sz', 'cx', 'cy', 'cz', 'chy', 'nx', 'hdx', 'hdy', 'hdz', 'jaw',
  'aLx', 'aLy', 'aLz', 'eL', 'tL', 'wLx', 'wLy', 'wLz', 'aRx', 'aRy', 'aRz', 'eR', 'tR', 'wRx', 'wRy', 'wRz',
  'lLx', 'lLy', 'lLz', 'kL', 'fL', 'gL', 'lRx', 'lRy', 'lRz', 'kR', 'fR', 'gR',
  // weights: gw = hips follow the supporting foot, fw = feet kept level, w2 = second hand on the grip
  'gw', 'fw', 'w2',
] as const;
const WRAP = new Set<string>(['hyaw', 'hp']);
/** channels that keys add to the running pose (the walk goes on under an attack); all others are set */
const ADDITIVE = new Set<string>(['px', 'py', 'pz', 'lLx', 'lRx', 'kL', 'kR', 'lLz', 'lRz', 'chy']);

function put(t: P, k: string, a: number | undefined, b: number | undefined, f: number): void {
  if (ADDITIVE.has(k)) t[k] += lerp(a ?? 0, b ?? 0, f);
  else t[k] = lerp(a ?? t[k], b ?? t[k], f);
}
/** key poses: a missing channel means "whatever the pose is without this action" */
function sample(keys: Key[], at: number, t: P): void {
  let i = 0;
  while (i < keys.length - 2 && at > keys[i + 1][0]) i++;
  const [t0, p0] = keys[i], [t1, p1] = keys[i + 1];
  const f = t1 > t0 ? easeInOut((at - t0) / (t1 - t0)) : 0;
  for (const k in p0) if (!(k in p1)) put(t, k, p0[k], undefined, f);
  for (const k in p1) put(t, k, p0[k], p1[k], f);
}

const SWAP: Record<string, string> = {};
for (const [a, b] of [['aLx', 'aRx'], ['aLy', 'aRy'], ['aLz', 'aRz'], ['eL', 'eR'], ['tL', 'tR'], ['wLx', 'wRx'], ['wLy', 'wRy'], ['wLz', 'wRz'], ['lLx', 'lRx'], ['lLy', 'lRy'], ['lLz', 'lRz'], ['kL', 'kR'], ['fL', 'fR']]) { SWAP[a] = b; SWAP[b] = a; }
const NEGATE = /^(a[LR][yz]|t[LR]|w[LR][yz]|l[LR][yz]|hyaw|hr|sy|sz|cy|cz|px|hdy|hdz)$/;
/** the same motion with left and right exchanged */
function mirror(keys: Key[]): Key[] {
  return keys.map(([t, p]) => {
    const q: P = {};
    for (const k in p) q[SWAP[k] ?? k] = NEGATE.test(k) ? -p[k] : p[k];
    return [t, q] as Key;
  });
}

// ---------------------------------------------------------------- key poses (right-handed)

/** cut from the right shoulder across to the left */
const SLASH: Key[] = [
  [0, {}],
  [0.3, { hyaw: -0.3, sy: -0.25, cy: -0.6, sx: 0.04, aRx: -1.3, aRy: -1.35, aRz: 0, eR: -0.9, tR: 0, wRx: 0.9, wRy: -0.8, wRz: 0, pz: -0.05, lRx: 0.12, kR: 0.2, lLx: -0.1 }],
  [0.45, { hyaw: 0.12, sy: 0.12, cy: 0.3, sx: 0.12, aRx: -1.42, aRy: 0.15, aRz: 0, eR: -0.12, tR: 0, wRx: 1.3, wRy: 0.1, wRz: 0, pz: 0.08, lLx: -0.4, kL: 0.4, lRx: 0.25 }],
  [0.58, { hyaw: 0.32, sy: 0.3, cy: 0.65, sx: 0.14, aRx: -1.1, aRy: 1.3, aRz: 0, eR: -0.55, tR: 0, wRx: 1.3, wRy: 0.7, wRz: 0, pz: 0.09, lLx: -0.4, kL: 0.4, lRx: 0.25 }],
  [0.76, { hyaw: 0.25, sy: 0.22, cy: 0.5, sx: 0.1, aRx: -0.9, aRy: 1.1, aRz: 0, eR: -0.7, tR: 0, wRx: 1.2, wRy: 0.5, wRz: 0, pz: 0.06, lLx: -0.3, kL: 0.3, lRx: 0.2 }],
  [1, {}],
];
/** backhand from the left shoulder out to the right */
const BACKHAND: Key[] = [
  [0, {}],
  [0.3, { hyaw: 0.25, sy: 0.25, cy: 0.6, sx: 0.04, aRx: -1.25, aRy: 1.25, aRz: 0, eR: -1.2, tR: 0, wRx: 0.9, wRy: 0.8, wRz: 0, pz: -0.04, lLx: 0.1, kL: 0.15 }],
  [0.45, { hyaw: -0.1, sy: -0.1, cy: -0.25, sx: 0.1, aRx: -1.42, aRy: -0.2, aRz: 0, eR: -0.15, tR: 0, wRx: 1.3, wRy: -0.1, wRz: 0, pz: 0.08, lRx: -0.4, kR: 0.4, lLx: 0.25 }],
  [0.58, { hyaw: -0.3, sy: -0.3, cy: -0.65, sx: 0.12, aRx: -1.15, aRy: -1.3, aRz: 0, eR: -0.35, tR: 0, wRx: 1.3, wRy: -0.7, wRz: 0, pz: 0.09, lRx: -0.4, kR: 0.4, lLx: 0.25 }],
  [0.76, { hyaw: -0.22, sy: -0.2, cy: -0.5, sx: 0.08, aRx: -0.95, aRy: -1.1, aRz: 0, eR: -0.5, tR: 0, wRx: 1.2, wRy: -0.5, wRz: 0, pz: 0.06, lRx: -0.3, kR: 0.3, lLx: 0.2 }],
  [1, {}],
];
/** overhead chop with a lunge */
const CHOP: Key[] = [
  [0, {}],
  [0.3, { hyaw: 0, sy: 0, cy: 0, sx: -0.22, cx: -0.15, aRx: -2.75, aRy: 0, aRz: -0.15, eR: -1.0, tR: 0, wRx: 0.2, wRy: 0, wRz: 0, pz: -0.05, lLx: 0.05, chy: 0.02 }],
  [0.46, { hyaw: 0, sy: 0.05, cy: 0.1, sx: 0.3, cx: 0.2, aRx: -1.25, aRy: 0.1, aRz: 0, eR: -0.1, tR: 0, wRx: 1.25, wRy: 0, wRz: 0, pz: 0.1, lLx: -0.55, kL: 0.6, lRx: 0.3, kR: 0.3 }],
  [0.6, { hyaw: 0, sy: 0.05, cy: 0.1, sx: 0.42, cx: 0.25, aRx: -0.75, aRy: 0.15, aRz: 0, eR: -0.15, tR: 0, wRx: 1.15, wRy: 0, wRz: 0, pz: 0.11, lLx: -0.6, kL: 0.7, lRx: 0.3, kR: 0.35 }],
  [0.78, { hyaw: 0, sx: 0.35, cx: 0.2, aRx: -0.7, aRy: 0.1, aRz: 0, eR: -0.25, tR: 0, wRx: 1.1, wRy: 0, wRz: 0, pz: 0.09, lLx: -0.5, kL: 0.6, lRx: 0.25, kR: 0.3 }],
  [1, {}],
];
/** straight thrust (spears, daggers) */
const THRUST: Key[] = [
  [0, {}],
  [0.3, { hyaw: -0.35, sy: -0.2, cy: -0.4, sx: 0.05, aRx: 0.35, aRy: 0, aRz: -0.25, eR: -1.75, tR: 0, wRx: 1.4, wRy: 0, wRz: 0, pz: -0.07, lRx: 0.15, kR: 0.25 }],
  [0.45, { hyaw: 0.2, sy: 0.15, cy: 0.35, sx: 0.22, aRx: -1.42, aRy: 0.1, aRz: 0, eR: -0.08, tR: 0, wRx: 1.5, wRy: 0, wRz: 0, pz: 0.14, lLx: -0.55, kL: 0.55, lRx: 0.35 }],
  [0.64, { hyaw: 0.2, sy: 0.15, cy: 0.35, sx: 0.22, aRx: -1.4, aRy: 0.1, aRz: 0, eR: -0.1, tR: 0, wRx: 1.5, wRy: 0, wRz: 0, pz: 0.13, lLx: -0.55, kL: 0.55, lRx: 0.35 }],
  [1, {}],
];
const HIT: Key[] = [
  [0, {}],
  [0.16, { sx: -0.4, cx: -0.2, cy: 0.3, hdx: -0.35, hdz: 0.2, aLz: 0.7, aRz: -0.6, aLx: -0.35, aRx: -0.3, eL: -0.8, eR: -0.7, pz: -0.1, lLx: -0.25, kL: 0.4, kR: 0.25, lRx: 0.1, jaw: 0.5 }],
  [0.45, { sx: -0.12, cx: -0.06, cy: 0.1, hdx: -0.1, pz: -0.05, kL: 0.2, kR: 0.15 }],
  [1, {}],
];
/** spell: the staff (or the open hand) is drawn back and up, then driven forward */
const CAST: Key[] = [
  [0, {}],
  [0.3, { hyaw: -0.2, cy: -0.35, sx: -0.14, cx: -0.08, aRx: -2.35, aRy: -0.2, aRz: -0.2, eR: -0.7, tR: 0, wRx: -0.9, wRy: 0, wRz: 0, aLx: -1.1, aLy: 0, aLz: 0.2, eL: -0.5, tL: 0, wLx: -0.9, pz: -0.05, lRx: 0.1, kR: 0.15, chy: 0.02 }],
  [0.47, { hyaw: 0.1, cy: 0.25, sx: 0.22, cx: 0.1, aRx: -1.5, aRy: 0.1, aRz: 0, eR: -0.1, tR: 0, wRx: -0.35, wRy: 0, wRz: 0, aLx: -0.4, aLy: 0, aLz: 0.5, eL: -0.3, tL: 0, wLx: 0, pz: 0.08, lLx: -0.4, kL: 0.4, lRx: 0.2 }],
  [0.8, { hyaw: 0.1, cy: 0.22, sx: 0.2, cx: 0.1, aRx: -1.45, aRy: 0.1, aRz: 0, eR: -0.15, tR: 0, wRx: -0.35, wRy: 0, wRz: 0, aLx: -0.35, aLy: 0, aLz: 0.5, eL: -0.35, tL: 0, wLx: 0, pz: 0.07, lLx: -0.4, kL: 0.4, lRx: 0.2 }],
  [1, {}],
];
/** bend and reach with the free hand (keyed for the right hand; mirrored when it is full) */
const INTERACT: Key[] = [
  [0, {}],
  [0.35, { sx: 0.5, cx: 0.15, cy: 0.2, aRx: -1.15, aRy: 0.2, aRz: -0.1, eR: -0.15, tR: 0, wRx: 0.2, wRy: 0, wRz: 0, hdx: 0.15, lLx: -0.35, lRx: -0.3, kL: 0.55, kR: 0.5 }],
  [0.7, { sx: 0.52, cx: 0.15, cy: 0.25, aRx: -1.25, aRy: 0.25, aRz: -0.1, eR: -0.3, tR: 0, wRx: 0.3, wRy: 0, wRz: 0, hdx: 0.15, lLx: -0.35, lRx: -0.3, kL: 0.55, kR: 0.5 }],
  [1, {}],
];
/** shovel: drive it in, lever, throw the earth aside (the right hand leads, the left follows the handle) */
const DIG: Key[] = [
  [0, { sx: 0.2, cy: -0.2, aRx: -1.0, aRy: -0.2, aRz: -0.1, eR: -1.0, tR: 0.2, wRx: 1.9, wRy: 0, wRz: 0, lLx: -0.3, kL: 0.35, lRx: 0.15, kR: 0.2 }],
  [0.28, { sx: 0.62, cx: 0.15, cy: 0.1, aRx: -0.55, aRy: 0.1, aRz: -0.1, eR: -0.35, tR: 0.2, wRx: 1.5, wRy: 0, wRz: 0, lLx: -0.5, kL: 0.7, lRx: 0.2, kR: 0.4 }],
  [0.5, { sx: 0.5, cx: 0.1, cy: 0.0, aRx: -0.5, aRy: 0.1, aRz: -0.1, eR: -0.9, tR: 0.2, wRx: 1.15, wRy: 0, wRz: 0, lLx: -0.45, kL: 0.6, lRx: 0.2, kR: 0.35 }],
  [0.78, { sx: 0.1, cx: 0, cy: 0.75, sy: 0.3, aRx: -1.3, aRy: 0.8, aRz: 0, eR: -1.0, tR: 0.2, wRx: 0.9, wRy: 0, wRz: 0, lLx: -0.2, kL: 0.25, lRx: 0.1, kR: 0.15 }],
  [1, { sx: 0.2, cy: -0.2, aRx: -1.0, aRy: -0.2, aRz: -0.1, eR: -1.0, tR: 0.2, wRx: 1.9, wRy: 0, wRz: 0, lLx: -0.3, kL: 0.35, lRx: 0.15, kR: 0.2 }],
];
/** claw rake: the arm is thrown up and out behind the shoulder, then torn down across the body */
const CLAW: Key[] = [
  [0, {}],
  [0.3, { hyaw: -0.3, sy: -0.2, cy: -0.5, sx: -0.25, cx: -0.15, aRx: -2.4, aRy: -0.3, aRz: -0.75, eR: -1.0, tR: 0, wRx: -0.4, wRy: 0, wRz: 0, aLx: -0.9, aLz: 0.5, eL: -1.0, pz: -0.07, lRx: 0.15, kR: 0.25, jaw: 0.6 }],
  [0.45, { hyaw: 0.15, sy: 0.15, cy: 0.4, sx: 0.35, cx: 0.2, aRx: -1.35, aRy: 0.4, aRz: 0, eR: -0.25, tR: 0, wRx: 0.3, wRy: 0, wRz: 0, pz: 0.12, lLx: -0.45, kL: 0.45, lRx: 0.25, jaw: 0.7 }],
  [0.6, { hyaw: 0.3, sy: 0.25, cy: 0.65, sx: 0.45, cx: 0.25, aRx: -0.6, aRy: 0.9, aRz: 0, eR: -0.45, tR: 0, wRx: 0.3, wRy: 0, wRz: 0, pz: 0.12, lLx: -0.45, kL: 0.5, lRx: 0.25, jaw: 0.4 }],
  [1, {}],
];
const CLAW_L = mirror(CLAW);
/** overhead slam: a dip, the weapon heaved straight up with the back arched, then driven into the ground */
const SLAM: Key[] = [
  [0, {}],
  [0.14, { sx: 0.16, cx: 0.1, aRx: -0.6, aRy: 0, aRz: -0.1, eR: -1.2, tR: 0, wRx: 0.6, wRy: 0, wRz: 0, kL: 0.25, kR: 0.25, py: -0.05 }],
  [0.34, { sx: -0.32, cx: -0.24, aRx: -2.9, aRy: 0, aRz: -0.08, eR: -0.6, tR: 0, wRx: 0.15, wRy: 0, wRz: 0, pz: -0.06, py: 0.03, chy: 0.03, lLx: 0.05 }],
  [0.5, { sx: 0.55, cx: 0.32, aRx: -0.95, aRy: 0.05, aRz: 0, eR: -0.1, tR: 0, wRx: 1.2, wRy: 0, wRz: 0, pz: 0.14, py: -0.06, lLx: -0.6, kL: 0.75, lRx: 0.3, kR: 0.4 }],
  [0.7, { sx: 0.6, cx: 0.34, aRx: -0.8, aRy: 0.05, aRz: 0, eR: -0.15, tR: 0, wRx: 1.15, wRy: 0, wRz: 0, pz: 0.14, py: -0.07, lLx: -0.6, kL: 0.8, lRx: 0.3, kR: 0.4 }],
  [1, {}],
];
const INTERACT_L = mirror(INTERACT);
/** two-armed pounce of the clawed things */
const POUNCE: Key[] = [
  [0, {}],
  // gathers itself low with the arms drawn back, then rears with both claws high
  [0.15, { sx: 0.5, cx: 0.3, py: -0.16, kL: 0.5, kR: 0.5, lLx: -0.35, lRx: -0.35, aRx: 0.5, aRz: -0.4, eR: -0.9, aLx: 0.5, aLz: 0.4, eL: -0.9, jaw: 0.2 }],
  [0.3, { sx: -0.3, cx: -0.2, aRx: -2.6, aRz: -0.5, eR: -1.1, aLx: -2.6, aLz: 0.5, eL: -1.1, pz: -0.08, kL: 0.3, kR: 0.3, jaw: 0.7 }],
  [0.46, { sx: 0.45, cx: 0.25, aRx: -1.3, aRz: -0.1, eR: -0.2, aLx: -1.3, aLz: 0.1, eL: -0.2, pz: 0.16, lLx: -0.6, kL: 0.6, lRx: 0.3, kR: 0.3, jaw: 0.7 }],
  [0.62, { sx: 0.55, cx: 0.3, aRx: -0.7, aRz: -0.1, eR: -0.3, aLx: -0.7, aLz: 0.1, eL: -0.3, pz: 0.16, lLx: -0.6, kL: 0.65, lRx: 0.3, kR: 0.3, jaw: 0.4 }],
  [1, {}],
];

// ---------------------------------------------------------------- how things are carried

type Carry = 'none' | 'low' | 'high' | 'shoulder' | 'port' | 'upright' | 'torch' | 'bow';
const CARRY: Record<WeaponKind, Carry> = {
  none: 'none', sword: 'low', dagger: 'low', axe: 'high', mace: 'high', club: 'high', hammer: 'high',
  greatsword: 'shoulder', scythe: 'shoulder', greataxe: 'port', shovel: 'port', spear: 'upright', staff: 'upright', torch: 'torch', bow: 'bow',
};
/** where the second hand takes a two-handed weapon, along its length from the first hand */
const GRIP2: Partial<Record<WeaponKind, number>> = { greatsword: -0.2, greataxe: 0.46, scythe: 0.5, shovel: -0.44, spear: 0.5 };

export interface Hold {
  weapon: WeaponKind;
  model: WeaponModel | null;
  shield: boolean;
}

const _m = new THREE.Matrix4();
const _mat = new THREE.Matrix4();
const _t = new THREE.Vector3();
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();
const _u = new THREE.Vector3();
const _e = new THREE.Vector3();
const _f = new THREE.Vector3();
const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _v = new THREE.Vector3();
const POLE_L = new THREE.Vector3(0.7, -0.7, -0.25);
const POLE_DRAW = new THREE.Vector3(-0.5, 0.25, -0.8);
const Z_AXIS = new THREE.Vector3(0, 0, 1);

export class Animator {
  private cur: P = {};
  private tgt: P = {};
  private phase = 0;
  private time = Math.random() * 10;
  private fresh = true;
  private cape = [0.15, 0.05, 0.05];
  private capeRoll = 0;
  private scab = 0;
  private lastYaw: number | null = null;
  private lastY = 0;
  private turn = 0;
  private vy = 0;
  private nock = new THREE.Vector3();
  private B!: Bones;
  private J!: Joints;
  private Pr!: Prop;
  private L!: Look;

  constructor(private readonly root: THREE.Object3D, readonly hold: Hold) {
    for (const k of KEYS) { this.cur[k] = 0; this.tgt[k] = 0; }
  }

  /** (re)attach to a freshly built skeleton; the motion state carries over */
  bind(B: Bones, J: Joints, Pr: Prop, L: Look): void {
    this.B = B; this.J = J; this.Pr = Pr; this.L = L;
  }

  // ------------------------------------------------------------ pose building

  /** standing pose: build, posture and what the hands hold */
  private base(t: P, on: number): void {
    const L = this.L, hold = this.hold;
    const carry = CARRY[hold.weapon];
    t.gw = 1; t.fw = 1;
    t.aLz = 0.13; t.aRz = -0.13; t.eL = -0.22; t.eR = -0.22;
    t.lLz = 0.045; t.lRz = -0.045; t.lLy = 0.14; t.lRy = -0.14;
    const still = 1 - on;
    // fighters stand side-on with the left foot leading; it melts away as they walk
    const melee = carry === 'low' || carry === 'high' || carry === 'shoulder' || carry === 'port';
    const guard = (melee || hold.shield ? 1 : 0) * still * (L.creature === 'wraith' ? 0 : 1);
    if (guard) {
      t.hyaw = -0.3 * guard; t.sy = 0.06 * guard; t.cy = 0.06 * guard;
      t.lLx += -0.2 * guard; t.lRx += 0.16 * guard; t.kL += 0.2 * guard; t.kR += 0.3 * guard;
      t.lLy += 0.2 * guard; t.sx += 0.06 * guard;
    }
    switch (carry) {
      case 'low': t.aRz = -0.3; t.aRx = 0.1; t.eR = -0.42; t.tR = -0.85; t.wRx = 0.72; break;
      case 'high': t.aRz = -0.24; t.aRx = -0.05; t.eR = -1.05; t.tR = -0.55; t.wRx = -0.2; break;
      case 'shoulder': t.aRx = -0.2; t.aRz = -0.14; t.eR = -1.95; t.tR = 0.22; t.wRx = 0.05; break;
      case 'port': t.aRx = -0.12; t.aRz = -0.12; t.eR = -0.95; t.tR = 0.95; t.wRx = -0.55; t.w2 = 1; break;
      case 'upright': t.aRx = -0.3; t.aRz = -0.2; t.eR = -0.75; t.wRx = -0.5; break;
      case 'torch': t.aRx = -0.75; t.aRz = -0.35; t.eR = -1.0; t.wRx = -0.1; break;
      case 'bow': t.aLz = 0.22; t.eL = -0.35; t.wLx = 1.3; break;
      default:
    }
    if (hold.shield) { t.aLy = -0.55; t.aLx = -0.2; t.aLz = 0.22; t.eL = -1.2; }
    // posture
    const st = L.stoop;
    if (st) { t.sx += 0.34 * st; t.cx += 0.3 * st; t.kL += 0.16 * st; t.kR += 0.16 * st; t.lLx += -0.1 * st; t.lRx += -0.06 * st; t.aLx += -0.12 * st; t.aRx += -0.12 * st; }
    switch (L.creature) {
      case 'skeleton':
        t.sx += 0.1; t.cx += 0.12; t.kL += 0.12; t.kR += 0.12; t.lLx += -0.06; t.lRx += -0.06;
        t.aLz += 0.1; t.aRz -= 0.1; t.eL += -0.2; t.hdz = 0.06;
        break;
      case 'ghoul':
        t.sx += 0.55; t.cx += 0.4; t.lLx += -0.7; t.lRx += -0.55; t.kL += 1.15; t.kR += 1.0; t.lLz = 0.16; t.lRz = -0.16; t.lLy = 0.3; t.lRy = -0.3;
        t.aLx = -0.5; t.aRx = -0.62; t.aLz = 0.3; t.aRz = -0.26; t.eL = -0.5; t.eR = -0.4; t.wLx = -0.5; t.wRx = -0.5; t.jaw = 0.25;
        break;
      case 'wraith':
        t.gw = 0; t.fw = 0; t.py = 0.24; t.sx += 0.2; t.cx += 0.12;
        t.aLx = -0.95; t.aRx = -0.8; t.aLz = 0.25; t.aRz = -0.3; t.eL = -0.6; t.eR = -0.75; t.wLx = -0.3; t.wRx = -0.3;
        t.lLx = 0.2; t.lRx = 0.3; t.kL = 0.3; t.kR = 0.25;
        break;
      default:
    }
    if (L.variant === 'guardian') { t.lLz += 0.07; t.lRz -= 0.07; t.sx += 0.05; }
    if (L.regal) { t.lLz += 0.04; t.lRz -= 0.04; t.cx += -0.06; }
  }

  private locomotion(t: P, a: HumanAnim, s: number, on: number, armW: number, legW: number, dt: number): void {
    const L = this.L, hold = this.hold, time = this.time;
    const carry = CARRY[hold.weapon];
    const rf = smoothstep(2.8, 5.6, s);
    const legLen = (this.Pr.th + this.Pr.sn) / 0.79;
    const stride = lerp(1.3, 2.9, rf) * legLen;
    if (a.phase != null) this.phase = a.phase;
    else this.phase = (this.phase + dt * (s / stride) * TAU) % (TAU * 64);
    const p = this.phase, sp = Math.sin(p), cp = Math.cos(p);
    const wraith = L.creature === 'wraith';
    if (!wraith) {
      const robe = L.robe ? 0.72 : 1;
      const sneak = a.crouch ? 0.7 : 1;
      const A = lerp(0.5, 0.86, rf) * on * robe * sneak * legW;
      const bias = -lerp(0.05, 0.3, rf) * on * legW;
      t.lLx += -sp * A + bias;
      t.lRx += sp * A + bias;
      // the knee folds early in the swing and is straight again for the heel strike
      const K = lerp(1.0, 1.75, rf) * on * legW * robe;
      const sw = Math.cos(p + 0.4);
      const stance = (0.1 + 0.25 * rf) * on * legW;
      t.kL += K * Math.pow(Math.max(0, sw), 0.8) + stance;
      t.kR += K * Math.pow(Math.max(0, -sw), 0.8) + stance;
      // foot against the ground: toes up at the strike, flat under the body, heel up at the push
      const gk = (0.8 + 0.4 * rf) * on * legW;
      t.gL = (-0.5 * sp + 0.2 * sp * sp) * gk;
      t.gR = (0.5 * sp + 0.2 * sp * sp) * gk;
      t.hyaw += -sp * lerp(0.1, 0.16, rf) * on * legW;
      t.cy += sp * lerp(0.2, 0.34, rf) * on * legW;
      t.hr += -cp * 0.045 * on * legW;
      t.px += -cp * 0.018 * on * legW;
      t.cz += cp * 0.03 * on * legW;
      t.sx += (0.05 * on + rf * 0.24) * legW;
      t.py += (0.055 * (0.5 - 0.5 * Math.cos(2 * p + 0.8)) - 0.02) * rf * legW;
    } else {
      // no legs: the shroud trails and the whole figure leans into its drift
      t.sx += 0.2 * on; t.lLx += 0.3 * on + 0.1 * Math.sin(time * 1.3); t.lRx += 0.38 * on + 0.1 * Math.sin(time * 1.1 + 2);
      t.kL += 0.3 * on + 0.12 * Math.sin(time * 1.7 + 1); t.kR += 0.25 * on + 0.12 * Math.sin(time * 1.5);
      t.py += 0.05 * Math.sin(time * 1.7) + 0.02 * Math.sin(time * 0.7);
      t.hr += 0.04 * Math.sin(time * 0.9);
    }
    // arms swing against the legs; an arm that carries something keeps it steady
    const wR = carry === 'none' ? 1 : carry === 'low' || carry === 'high' ? 0.35 : 0.12;
    const wL = hold.shield ? 0.15 : carry === 'bow' ? 0.4 : carry === 'port' ? 0 : 1;
    const armA = lerp(0.5, 0.95, rf) * on * armW * (wraith ? 0 : 1);
    t.aLx += sp * armA * wL;
    t.aRx += -sp * armA * wR;
    t.eL += -((0.1 + 1.15 * rf) + 0.25 * Math.max(0, -sp)) * on * armW * wL;
    t.eR += -((0.1 + 1.15 * rf) + 0.25 * Math.max(0, sp)) * on * armW * wR;
    // living stillness: breath lifts the shoulder line, the weight shifts, the head looks about
    const idle = 1 - on;
    const br = Math.sin(time * 1.9 + L.seed);
    const calm = L.creature === 'skeleton' ? 0.35 : 1;
    t.chy += 0.012 * br * calm * (0.4 + 0.6 * idle);
    t.cx += -0.035 * br * idle * calm;
    t.aLz += 0.035 * br * idle * calm * (hold.shield ? 0.3 : 1);
    t.aRz -= 0.035 * br * idle * calm;
    const sway = Math.sin(time * 0.43 + L.seed * 2.1);
    t.hr += 0.03 * sway * idle; t.px += 0.012 * sway * idle; t.sz += -0.025 * sway * idle;
    t.hdy += (Math.sin(time * 0.37 + L.seed * 3) * 0.2 + Math.sin(time * 0.13 + 1) * 0.12) * idle * armW;
    t.hdx += Math.sin(time * 0.23) * 0.04 * idle;
    if (L.creature === 'skeleton') {
      // bones never rest: a twitch of the head, a rattle of the jaw
      const tw = Math.max(0, Math.sin(time * 0.9 + L.seed) - 0.75) * 4;
      t.hdz += 0.14 * tw * Math.sin(time * 31); t.jaw += 0.3 * tw * (0.5 + 0.5 * Math.sin(time * 27));
      t.aRz += -0.04 * tw * Math.sin(time * 23);
    }
    if (L.creature === 'ghoul') { t.hdz += 0.12 * Math.sin(time * 1.3); t.hdy += 0.2 * Math.sin(time * 0.8 + 2) * idle; t.sy += 0.06 * Math.sin(time * 0.6); }
    if (a.crouch && !wraith) {
      t.lLx += -0.85; t.lRx += -0.85; t.kL += 1.5; t.kR += 1.5; t.sx += 0.42; t.cx += 0.05;
      t.aLx += -0.3; t.aRx += -0.3; t.lLz += 0.09; t.lRz -= 0.09;
    }
    if (a.airborne) {
      t.gw = 0; t.fw = 0;
      t.lLx += -0.55; t.lRx += 0.2; t.kL += 0.95; t.kR += 0.55; t.aLz += 0.4; t.aRz -= 0.3; t.aLx += -0.3; t.aRx += -0.2; t.fL += 0.3; t.fR += 0.4;
    }
  }

  private set(t: P, k: string, v: number, w: number): void { t[k] += (v - t[k]) * w; }

  private block(t: P, at: number): void {
    const w = smoothstep(0, 0.15, at);
    if (this.hold.shield) {
      this.set(t, 'aLx', -0.75, w); this.set(t, 'aLy', -1.2, w); this.set(t, 'aLz', 0.1, w); this.set(t, 'eL', -1.5, w); this.set(t, 'tL', 0.25, w);
      t.aRx += 0.25 * w; t.eR += -0.4 * w;
      t.hyaw += -0.25 * w;
    } else {
      // the weapon held across the body, point up
      this.set(t, 'aRx', -1.15, w); this.set(t, 'aRy', 0.6, w); this.set(t, 'aRz', 0, w); this.set(t, 'eR', -1.35, w); this.set(t, 'tR', 0.9, w); this.set(t, 'wRx', -0.25, w); this.set(t, 'wRy', 0, w);
      this.set(t, 'aLx', -1.0, w); this.set(t, 'aLy', -0.55, w); this.set(t, 'eL', -1.3, w);
      t.w2 = Math.max(t.w2, w);
    }
    t.sx += 0.1 * w; t.kL += 0.3 * w; t.kR += 0.3 * w; t.lLx += -0.3 * w; t.lRx += 0.12 * w;
  }

  private bow(t: P, at: number): void {
    const raise = smoothstep(0, 0.2, at);
    // side-on to the mark: the body turns away and the bow arm points back along the line of the shot
    const yaw = -0.9 * raise;
    t.hyaw += yaw * 0.55; t.sy += yaw * 0.17; t.cy += yaw * 0.28;
    this.set(t, 'aLx', -1.52, raise); this.set(t, 'aLy', 0.9, raise); this.set(t, 'aLz', 0, raise);
    this.set(t, 'eL', -0.06, raise); this.set(t, 'tL', 0, raise); this.set(t, 'wLx', 0, raise);
    t.lLx += -0.12 * raise; t.lRx += 0.14 * raise; t.lLz += 0.06 * raise; t.lRz -= 0.06 * raise; t.kR += 0.1 * raise;
    t.w2 = raise; // the string hand is placed on the nock after the pose
  }

  private roll(t: P, at: number): void {
    const e = easeInOut(at);
    t.hp = e * TAU;
    const tuck = Math.sin(Math.min(1, at * 1.15) * Math.PI);
    t.gw = 0; t.fw = 0;
    t.py += -0.44 * tuck;
    t.sx += 0.6 * tuck; t.cx += 0.35 * tuck; t.hdx += 0.4 * tuck;
    t.lLx = -1.6 * tuck; t.lRx = -1.5 * tuck; t.kL = 2.1 * tuck; t.kR = 2.0 * tuck;
    t.aLx += -0.9 * tuck; t.aRx += -0.9 * tuck; t.eL += -1.2 * tuck; t.eR += -1.2 * tuck;
    t.hyaw = 0;
  }

  /** a full turn with the weapon out at arm's length */
  private heavy(t: P, at: number): void {
    const w = smoothstep(0, 0.2, at) * (1 - smoothstep(0.8, 1, at));
    const pre = 1 - smoothstep(0.2, 0.32, at);
    t.hyaw = -0.75 * (smoothstep(0, 0.2, at) - smoothstep(0.22, 0.4, at)) + easeInOut((at - 0.26) / 0.46) * TAU;
    t.kL += 0.55 * w; t.kR += 0.55 * w; t.lLx += -0.5 * w; t.lRx += -0.1 * w; t.lLz += 0.14 * w; t.lRz -= 0.14 * w;
    t.cy += (-0.7 * pre + 0.35 * (1 - pre)) * w; t.sx += 0.18 * w;
    this.set(t, 'aRx', -1.42, w); this.set(t, 'aRy', lerp(0.35, -1.3, pre), w); this.set(t, 'aRz', 0, w);
    this.set(t, 'eR', -0.15, w); this.set(t, 'tR', 0, w); this.set(t, 'wRx', 1.3, w); this.set(t, 'wRy', lerp(0.4, -0.7, pre), w);
    this.set(t, 'aLx', -0.7, w); this.set(t, 'aLz', 0.65, w); this.set(t, 'eL', -0.8, w);
    t.w2 = Math.max(t.w2, w);
  }

  private dead(t: P, at: number): void {
    const buckle = smoothstep(0, 0.35, at);
    const fall = smoothstep(0.3, 1, at);
    const hk = this.J.hipY / 0.92;
    const k: P = {};
    k.py = -0.3 * buckle * hk; k.lLx = -0.9 * buckle; k.lRx = -0.5 * buckle; k.kL = 1.3 * buckle; k.kR = 1.1 * buckle;
    k.sx = 0.35 * buckle; k.hdx = 0.3 * buckle; k.aLx = -0.2 * buckle; k.aRx = -0.3 * buckle;
    for (const key in k) k[key] *= 1 - fall;
    k.py += -0.78 * fall * hk;
    k.hp = -1.5 * fall;
    k.hr = 0.1 * fall;
    k.lLx += -0.2 * fall; k.lRx += 0.15 * fall; k.kL += 0.35 * fall; k.kR += 0.1 * fall;
    k.lLz = 0.15 * fall; k.lRz = -0.1 * fall;
    k.aLz = 1.1 * fall; k.aRz = -0.9 * fall; k.aLx += -0.4 * fall; k.aRx += -0.9 * fall;
    k.eL = -0.4 * fall; k.eR = -0.2 * fall; k.hdy = 0.6 * fall; k.hdx += -0.15 * fall;
    k.fL = 0.5 * fall; k.fR = 0.6 * fall; k.jaw = 0.6 * fall;
    const m = Math.max(buckle, fall);
    for (const key of KEYS) t[key] *= 1 - m;
    for (const key in k) t[key] += k[key];
    t.gw = 0; t.fw = 0; t.w2 = 0;
  }

  private talk(t: P): void {
    const time = this.time, hold = this.hold;
    const carry = CARRY[hold.weapon];
    if (carry === 'none' || carry === 'bow') {
      t.aRx += -0.4 - 0.25 * Math.sin(time * 2.3); t.eR += -0.9 + 0.35 * Math.sin(time * 3.1); t.tR += 0.6; t.wRx += -0.3;
    }
    if (!hold.shield && carry !== 'bow' && carry !== 'port') {
      t.aLx += -0.2 - 0.18 * Math.sin(time * 1.7 + 1); t.eL += -0.6 - 0.25 * Math.sin(time * 2.1); t.tL += -0.4;
    }
    t.hdx += 0.07 * Math.sin(time * 4.2); t.hdy += 0.12 * Math.sin(time * 0.9); t.cy += 0.07 * Math.sin(time * 1.3);
    t.jaw += 0.2 + 0.2 * Math.sin(time * 9);
  }

  // ------------------------------------------------------------ frame

  update(dt: number, a: HumanAnim): void {
    dt = Math.min(dt, 0.1);
    this.time += dt;
    const { L, hold } = this;
    const t = this.tgt;
    for (const k of KEYS) t[k] = 0;
    const act = a.action;
    const at = clamp(a.actionT, 0, 1);
    const s = clamp(a.speed / (L.scale || 1), 0, 8);
    const on = Math.min(1, s / 0.9);
    const attack = act === 'attack1' || act === 'attack2' || act === 'attack3';
    const upper = attack || act === 'cast' || act === 'bowDraw' || act === 'block' || act === 'talk' || act === 'interact' || act === 'dig';
    const full = act === 'roll' || act === 'dead' || act === 'heavy';
    const armW = upper ? 0.1 : full ? 0 : 1;
    const legW = full ? 0 : act === 'hit' ? 0.5 : act === 'dig' ? 0.15 : 1;
    this.base(t, on);
    this.locomotion(t, a, s, on, armW, legW, dt);
    const carry = CARRY[hold.weapon];
    const claws = L.creature === 'ghoul' || (L.creature === 'wraith' && carry === 'none');
    const two = !!hold.model?.twoHanded;
    switch (act) {
      case 'attack1': sample(claws ? CLAW : hold.weapon === 'spear' || hold.weapon === 'dagger' ? THRUST : SLASH, at, t); break;
      case 'attack2': sample(claws ? CLAW_L : hold.weapon === 'spear' ? THRUST : BACKHAND, at, t); break;
      case 'attack3': sample(claws ? POUNCE : CHOP, at, t); break;
      case 'hit': sample(HIT, at, t); break;
      case 'cast': sample(CAST, at, t); break;
      case 'interact': sample(carry === 'none' || carry === 'bow' ? INTERACT : INTERACT_L, at, t); break;
      case 'dig': sample(DIG, at, t); t.w2 = 1; break;
      case 'block': this.block(t, at); break;
      case 'bowDraw': this.bow(t, at); break;
      case 'roll': this.roll(t, at); break;
      case 'heavy':
        if (L.slam) {
          sample(SLAM, at, t);
          if (two) t.w2 = Math.max(t.w2, smoothstep(0, 0.18, at) * (1 - smoothstep(0.86, 1, at)));
        } else this.heavy(t, at);
        break;
      case 'dead': this.dead(t, at); break;
      case 'talk': this.talk(t); break;
      default:
    }
    if (attack) {
      if (two) t.w2 = Math.max(t.w2, smoothstep(0, 0.18, at) * (1 - smoothstep(0.86, 1, at)));
      else if (!hold.shield && !claws && carry !== 'bow') {
        // the empty hand balances the blow
        const w = Math.sin(Math.PI * smoothstep(0.05, 0.95, at));
        t.aLz += 0.45 * w; t.aLx += -0.25 * w; t.eL += -0.6 * w;
      }
      if (L.creature !== 'human') t.jaw += 0.5 * Math.sin(Math.PI * at);
    }
    // the head keeps to the line of sight while the body turns and bends under it
    if (act !== 'dead' && act !== 'roll') {
      const turnY = t.sy + t.cy + (act === 'heavy' ? 0 : Math.atan2(Math.sin(t.hyaw), Math.cos(t.hyaw)));
      t.hdy += clamp(-0.8 * turnY, -1.1, 1.1);
      const bend = t.sx + t.cx;
      t.nx += clamp(-0.3 * bend, -0.4, 0.3);
      t.hdx += clamp(-0.42 * bend, -0.55, 0.4) + (L.creature === 'ghoul' ? -0.2 : 0);
    }

    // ease towards the pose
    const cur = this.cur;
    if (this.fresh) {
      for (const k of KEYS) cur[k] = t[k];
      this.fresh = false;
    } else {
      const rate = act === 'idle' ? 20 : act === 'dead' ? 12 : 32;
      for (const k of KEYS) {
        if (WRAP.has(k)) {
          let d = t[k] - cur[k];
          d = Math.atan2(Math.sin(d), Math.cos(d));
          cur[k] += d * (1 - Math.exp(-rate * 1.6 * dt));
        } else cur[k] = damp(cur[k], t[k], rate, dt);
      }
    }
    this.apply(cur);
    this.hands(a, cur);
    this.secondary(cur, s, dt);
  }

  private apply(c: P): void {
    const B = this.B, J = this.J, Pr = this.Pr;
    // legs first: they decide how high the hips can be
    const a1L = c.hp + c.lLx, a2L = a1L + c.kL, a1R = c.hp + c.lRx, a2R = a1R + c.kR;
    const extL = Math.cos(c.lLz) * (Pr.th * Math.cos(a1L) + Pr.sn * Math.cos(a2L));
    const extR = Math.cos(c.lRz) * (Pr.th * Math.cos(a1R) + Pr.sn * Math.cos(a2R));
    const grounded = Math.max(extL, extR) + J.anY - Pr.legY;
    const hipY = lerp(J.hipY, Math.min(J.hipY, grounded), clamp(c.gw, 0, 1)) + c.py;
    B.hips.position.set(c.px, hipY, c.pz);
    B.hips.rotation.set(c.hp, c.hyaw, c.hr);
    B.spine.rotation.set(c.sx, c.sy, c.sz);
    B.chest.rotation.set(c.cx, c.cy, c.cz);
    B.chest.position.y = Pr.chest + c.chy;
    B.neck.rotation.set(c.nx, 0, 0);
    B.head.rotation.set(c.hdx, c.hdy, c.hdz);
    B.jaw.rotation.set(Math.max(0, c.jaw), 0, 0);
    B.uaL.rotation.set(c.aLx, c.aLy, c.aLz);
    B.faL.rotation.set(Math.min(0, c.eL), c.tL, 0);
    B.hdL.rotation.set(c.wLx, c.wLy, c.wLz);
    B.uaR.rotation.set(c.aRx, c.aRy, c.aRz);
    B.faR.rotation.set(Math.min(0, c.eR), c.tR, 0);
    B.hdR.rotation.set(c.wRx, c.wRy, c.wRz);
    const fw = clamp(c.fw, 0, 1);
    B.thL.rotation.set(c.lLx, c.lLy, c.lLz);
    B.snL.rotation.set(Math.max(0, c.kL), 0, 0);
    B.ftL.rotation.set(c.fL + fw * clamp(c.gL - a2L, -1.1, 1.1), 0, 0);
    B.thR.rotation.set(c.lRx, c.lRy, c.lRz);
    B.snR.rotation.set(Math.max(0, c.kR), 0, 0);
    B.ftR.rotation.set(c.fR + fw * clamp(c.gR - a2R, -1.1, 1.1), 0, 0);
    // skirt panels: the front follows the forward thigh, the back the trailing one
    const kS = this.L.robe ? 0.62 : 0.9;
    B.skirtF.rotation.set(Math.min(0, c.lLx, c.lRx) * kS, 0, 0);
    B.skirtB.rotation.set(Math.max(0, c.lLx, c.lRx) * kS * 0.85, 0, 0);
  }

  /** two-bone reach: puts the grip of the hand `hd` on a world point, elbow towards `pole` (chest space) */
  private reach(ua: THREE.Bone, fa: THREE.Bone, hd: THREE.Bone, target: THREE.Vector3, pole: THREE.Vector3, w: number): void {
    const chest = this.B.chest, Pr = this.Pr;
    chest.updateWorldMatrix(true, false);
    _t.copy(target).applyMatrix4(_m.copy(chest.matrixWorld).invert());
    const l1 = Pr.ua, l2 = Pr.fa + 0.065 * Pr.handK;
    _d.subVectors(_t, ua.position);
    let d = _d.length();
    if (d < 1e-4) return;
    _d.divideScalar(d);
    d = clamp(d, Math.abs(l1 - l2) + 0.02, l1 + l2 - 0.004);
    const A = Math.acos(clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1));
    _n.crossVectors(_d, pole);
    if (_n.lengthSq() < 1e-6) _n.set(1, 0, 0);
    _n.normalize();
    _u.copy(_d).applyAxisAngle(_n, A);
    _e.copy(ua.position).addScaledVector(_u, l1);
    _f.copy(ua.position).addScaledVector(_d, d).sub(_e).normalize();
    // frame of the upper arm: −y along it, +z to the side the forearm folds to
    _z.copy(_f).addScaledVector(_u, -_f.dot(_u));
    if (_z.lengthSq() < 1e-6) _z.crossVectors(_n, _u);
    _z.normalize();
    _y.copy(_u).negate();
    _x.crossVectors(_y, _z);
    _q.setFromRotationMatrix(_mat.makeBasis(_x, _y, _z));
    ua.quaternion.slerp(_q, w);
    const bend = -Math.acos(clamp(_u.dot(_f), -1, 1));
    fa.rotation.set(lerp(fa.rotation.x, bend, w), lerp(fa.rotation.y, 0, w), 0);
    hd.rotation.set(lerp(hd.rotation.x, 0, w), lerp(hd.rotation.y, 0, w), lerp(hd.rotation.z, 0, w));
  }

  private hands(a: HumanAnim, c: P): void {
    const B = this.B, hold = this.hold, model = hold.model;
    if (!model) return;
    const w2 = clamp(c.w2, 0, 1);
    if (model.string) {
      // bow: the string hand goes to the nock and draws it back
      const s = model.string;
      const at = a.action === 'bowDraw' ? clamp(a.actionT, 0, 1) : 0;
      const draw = a.action === 'bowDraw' ? smoothstep(0.15, 0.85, at) * (at > 0.95 ? 1 - smoothstep(0.95, 1, at) : 1) : 0;
      this.nock.copy(s.rest);
      this.nock.y += 0.42 * draw;
      if (w2 > 0.01) {
        model.group.updateWorldMatrix(true, false);
        _v.copy(this.nock).applyMatrix4(model.group.matrixWorld);
        this.reach(B.uaR, B.faR, B.hdR, _v, POLE_DRAW, w2);
      }
      const seg = (m: THREE.Mesh, from: THREE.Vector3) => {
        _v.subVectors(this.nock, from);
        const len = _v.length();
        m.position.copy(from).addScaledVector(_v, 0.5);
        m.scale.set(1, 1, Math.max(0.01, len));
        m.quaternion.setFromUnitVectors(Z_AXIS, _v.divideScalar(len || 1));
      };
      seg(s.a, s.top);
      seg(s.b, s.bottom);
      return;
    }
    const g2 = GRIP2[hold.weapon];
    if (g2 != null && w2 > 0.01 && !hold.shield) {
      model.group.updateWorldMatrix(true, false);
      _v.set(0, 0, g2).applyMatrix4(model.group.matrixWorld);
      this.reach(B.uaL, B.faL, B.hdL, _v, POLE_L, w2);
    }
  }

  private secondary(c: P, s: number, dt: number): void {
    const B = this.B, time = this.time;
    // how the whole figure moves in the world: turning and falling tug at the cloth
    const yaw = this.root.rotation.y, y = this.root.position.y;
    if (this.lastYaw != null && dt > 1e-5) {
      let dy = yaw - this.lastYaw;
      dy = Math.atan2(Math.sin(dy), Math.cos(dy));
      this.turn = damp(this.turn, clamp(dy / dt, -6, 6), 8, dt);
      this.vy = damp(this.vy, clamp((y - this.lastY) / dt, -8, 8), 8, dt);
    }
    this.lastYaw = yaw; this.lastY = y;
    const sway = Math.sin(time * 2.1) * (0.03 + s * 0.012);
    const lean = c.sx + c.cx;
    const lift = Math.max(0, -this.vy) * 0.09;
    const cape = this.cape;
    cape[0] = damp(cape[0], 0.1 + s * 0.085 - lean * 0.9 + sway + lift, 6, dt);
    cape[1] = damp(cape[1], 0.05 + s * 0.04 + sway * 1.4 + lift * 0.8, 5, dt);
    cape[2] = damp(cape[2], 0.04 + s * 0.035 + Math.sin(time * 2.6 + 1) * 0.05 + lift * 0.6, 4, dt);
    this.capeRoll = damp(this.capeRoll, clamp(this.turn * 0.07, -0.5, 0.5), 5, dt);
    // rolling or lying: the cloak clings to the back
    const hug = Math.min(1, Math.abs(Math.atan2(Math.sin(c.hp), Math.cos(c.hp))) / 0.6);
    const c0 = Math.max(cape[0], -lean * 0.5);
    const roll = this.capeRoll * (1 - hug);
    B.cape0.rotation.set(c0 * (1 - hug) - lean * 0.6 * hug, 0, Math.sin(time * 1.3) * 0.03 * (1 - hug) + roll * 0.5);
    B.cape1.rotation.set(cape[1] * (1 - hug) + 0.25 * hug, 0, roll * 0.7);
    B.cape2.rotation.set(cape[2] * (1 - hug) + 0.25 * hug, 0, Math.sin(time * 1.9) * 0.04 * (1 - hug) + roll);
    // scabbard and hanging gear knock against the leg
    const on = Math.min(1, s / 0.9);
    this.scab = damp(this.scab, Math.sin(this.phase * 2 + 0.6) * 0.1 * on + s * 0.03 - c.lLx * 0.25, 9, dt);
    B.scab.rotation.set(this.scab, 0, Math.cos(this.phase) * 0.04 * on - roll * 0.6);
  }
}
