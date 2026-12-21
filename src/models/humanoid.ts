// Procedurally built and animated humanoid (player, villagers, bandits, skeletons, knights).
// Stylized hi-fi forms: lofted torso and limbs, a sculpted head with real eyes, layered clothing
// and armor. Parts are linear-blend skinned across the joints (torso, neck, elbows, knees, skirts,
// cape) or rigidly bound, over a bone hierarchy posed every frame by code. One SkinnedMesh per
// material (standard, metal, cloth, emissive).
import * as THREE from 'three';
import { colored, matCloth, matEmissive, matMetal, matStandard, type SurfaceKind } from './materials';
import { RigBuilder, damp, easeInOut, sampleKeys, type Pose } from './rig';
import { ModelBuilder, disposeObject, lathe, smoothstep, sweep, welded, xform, type V3, type XForm } from './util';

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
const BONE_COL = 0xd9ceb2;
const METAL = 0xa9aeb3;
const GOLD = 0xc9a03e;
const LEATHER = 0x5a3b26;
const TAU = Math.PI * 2;
const IRIS = [0x5b3a1e, 0x3d6a96, 0x4e6b34, 0x6e5428, 0x5c6c7a, 0x3a2614];

// ---------------------------------------------------------------- small helpers

function shade(hex: number, f: number): number {
  const c = new THREE.Color(hex);
  c.multiplyScalar(f);
  return c.getHex();
}
function mix(a: number, b: number, t: number): number {
  return new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
}
function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
function spow(s: number, e: number): number {
  return s < 0 ? -Math.pow(-s, e) : Math.pow(s, e);
}
function g3(x: number, y: number, z: number, cx: number, cy: number, cz: number, w: number): number {
  const dx = x - cx, dy = y - cy, dz = z - cz;
  return Math.exp(-(dx * dx + dy * dy + dz * dz) / (w * w));
}
/** piecewise-linear lookup in a table sorted by x (ascending or descending) */
function interp(tab: [number, number][], x: number): number {
  const asc = tab[tab.length - 1][0] > tab[0][0];
  for (let i = 0; i < tab.length - 1; i++) {
    const [x0, y0] = tab[i], [x1, y1] = tab[i + 1];
    if (asc ? x <= x1 : x >= x1) return y0 + (y1 - y0) * Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
  }
  return tab[tab.length - 1][1];
}

const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _q = new THREE.Vector3();
const _c = new THREE.Color();

function ell(rx: number, ry: number, rz: number, w = 8, h = 6): THREE.BufferGeometry {
  return new THREE.SphereGeometry(1, w, h).scale(rx, ry, rz);
}
/** spherical cap around +z (iris, pupil) */
function capZ(r: number, theta: number, w = 10, h = 2): THREE.BufferGeometry {
  return new THREE.SphereGeometry(r, w, h, 0, TAU, 0, theta).rotateX(Math.PI / 2);
}

/** Ensures triangles face away from `center` (or towards it when inward). Indexed geometry only. */
function orient(g: THREE.BufferGeometry, center?: THREE.Vector3, inward = false): THREE.BufferGeometry {
  g.computeVertexNormals();
  const pos = g.attributes.position, nor = g.attributes.normal;
  let c = center;
  if (!c) {
    g.computeBoundingBox();
    c = g.boundingBox!.getCenter(new THREE.Vector3());
  }
  let s = 0;
  for (let i = 0; i < pos.count; i++) {
    s += (pos.getX(i) - c.x) * nor.getX(i) + (pos.getY(i) - c.y) * nor.getY(i) + (pos.getZ(i) - c.z) * nor.getZ(i);
  }
  if (s < 0 !== inward) {
    const idx = g.index!;
    for (let i = 0; i < idx.count; i += 3) {
      const b = idx.getX(i + 1);
      idx.setX(i + 1, idx.getX(i + 2));
      idx.setX(i + 2, b);
    }
    idx.needsUpdate = true;
    g.computeVertexNormals();
  }
  return g;
}

function indexed(pos: number[], idx: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/** Horizontal ring of a loft: centre (x, y, z), half width rx, front/back depth, superellipse exponent e. */
interface Ring { y: number; rx: number; zf: number; zb?: number; x?: number; z?: number; e?: number }

/** Smooth tube through horizontal rings (a = 0 at the front, +z). */
function loft(rings: Ring[], seg: number, o: { capBot?: boolean; capTop?: boolean; fn?: (p: THREE.Vector3, a: number, i: number) => void; inward?: boolean } = {}): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i], e = r.e ?? 1;
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * TAU, s = Math.sin(a), c = Math.cos(a);
      p.set((r.x ?? 0) + r.rx * spow(s, e), r.y, (r.z ?? 0) + (c >= 0 ? r.zf : r.zb ?? r.zf) * spow(c, e));
      o.fn?.(p, a, i);
      pos.push(p.x, p.y, p.z);
    }
  }
  const n = rings.length;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j, b = i * seg + ((j + 1) % seg), c = a + seg, d = b + seg;
      idx.push(a, b, c, b, d, c);
    }
  }
  const cap = (ri: number, flip: boolean) => {
    const r = rings[ri];
    const ci = pos.length / 3;
    pos.push(r.x ?? 0, r.y, r.z ?? 0);
    for (let j = 0; j < seg; j++) {
      const a = ri * seg + j, b = ri * seg + ((j + 1) % seg);
      if (flip) idx.push(ci, b, a);
      else idx.push(ci, a, b);
    }
  };
  if (o.capBot) cap(0, true);
  if (o.capTop) cap(n - 1, false);
  return orient(indexed(pos, idx), undefined, o.inward);
}

/** Loft along +z (feet, blades): rings in the x-y plane, yt above / yb below the centre. */
interface RingZ { z: number; rx: number; yt: number; yb?: number; x?: number; y?: number; e?: number }
function loftZ(rings: RingZ[], seg: number, o: { capBot?: boolean; capTop?: boolean } = {}): THREE.BufferGeometry {
  const g = loft(rings.map((r) => ({ y: r.z, rx: r.rx, zf: r.yb ?? r.yt, zb: r.yt, x: r.x, z: -(r.y ?? 0), e: r.e })), seg, o);
  return g.rotateX(Math.PI / 2);
}

/** Parametric surface; u wraps when `wrap`. */
function grid(cols: number, rows: number, wrap: boolean, f: (u: number, v: number, out: THREE.Vector3) => void): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const nc = wrap ? cols : cols + 1;
  const p = new THREE.Vector3();
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j < nc; j++) {
      f(j / cols, i / rows, p);
      pos.push(p.x, p.y, p.z);
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      const j1 = wrap ? (j + 1) % cols : j + 1;
      const a = i * nc + j, b = i * nc + j1, c = a + nc, d = (i + 1) * nc + j1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = indexed(pos, idx);
  g.computeVertexNormals();
  return g;
}

/** Closed tube following a horizontal-ish loop (collars, rims, crown bands). */
function hoop(seg: number, radial: number, tube: number, at: (u: number, out: THREE.Vector3) => void, flat: [number, number] = [1, 1]): THREE.BufferGeometry {
  const P: THREE.Vector3[] = [];
  for (let j = 0; j < seg; j++) {
    const v = new THREE.Vector3();
    at(j / seg, v);
    P.push(v);
  }
  const pos: number[] = [], idx: number[] = [];
  const T = new THREE.Vector3(), N = new THREE.Vector3(), Bn = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), q = new THREE.Vector3();
  for (let j = 0; j < seg; j++) {
    T.subVectors(P[(j + 1) % seg], P[(j - 1 + seg) % seg]).normalize();
    N.crossVectors(T, up).normalize();
    Bn.crossVectors(N, T).normalize();
    for (let k = 0; k < radial; k++) {
      const ang = (k / radial) * TAU;
      q.copy(P[j]).addScaledVector(N, Math.cos(ang) * tube * flat[0]).addScaledVector(Bn, Math.sin(ang) * tube * flat[1]);
      pos.push(q.x, q.y, q.z);
    }
  }
  for (let j = 0; j < seg; j++) {
    for (let k = 0; k < radial; k++) {
      const j1 = (j + 1) % seg, k1 = (k + 1) % radial;
      const a = j * radial + k, b = j * radial + k1, c = j1 * radial + k, d = j1 * radial + k1;
      idx.push(a, c, b, b, c, d);
    }
  }
  return orient(indexed(pos, idx));
}

/** Open band (cuffs, belts, boot tops): bottom ring, bulged middle, top ring. */
function band(x: number, z: number, y0: number, y1: number, rx: number, zf: number, zb: number, seg: number, bulge = 0.004): THREE.BufferGeometry {
  return loft([
    { y: y0, x, z, rx, zf, zb },
    { y: (y0 + y1) / 2, x, z, rx: rx + bulge, zf: zf + bulge, zb: zb + bulge },
    { y: y1, x, z, rx, zf, zb },
  ], seg);
}

type Paint = (p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color) => void;
function paint(g: THREE.BufferGeometry, fn: Paint): void {
  const pos = g.attributes.position, nor = g.attributes.normal, col = g.attributes.color as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    _p.fromBufferAttribute(pos, i);
    _n.fromBufferAttribute(nor, i);
    _c.setRGB(col.getX(i), col.getY(i), col.getZ(i));
    fn(_p, _n, _c);
    col.setXYZ(i, _c.r, _c.g, _c.b);
  }
}

// ---------------------------------------------------------------- rig assembly kit

interface Bones {
  hips: THREE.Bone; spine: THREE.Bone; chest: THREE.Bone; neck: THREE.Bone; head: THREE.Bone;
  uaL: THREE.Bone; faL: THREE.Bone; hdL: THREE.Bone; uaR: THREE.Bone; faR: THREE.Bone; hdR: THREE.Bone;
  thL: THREE.Bone; snL: THREE.Bone; ftL: THREE.Bone; thR: THREE.Bone; snR: THREE.Bone; ftR: THREE.Bone;
  cape0: THREE.Bone; cape1: THREE.Bone; cape2: THREE.Bone;
  skirtF: THREE.Bone; skirtB: THREE.Bone;
}

function makeBones(rb: RigBuilder, bw: number, sf: number): Bones {
  const hips = rb.bone('hips', null, [0, HIP_Y, 0]);
  const spine = rb.bone('spine', hips, [0, 0.1, 0]);
  const chest = rb.bone('chest', spine, [0, 0.2, 0]);
  const neck = rb.bone('neck', chest, [0, 0.26, 0]);
  const head = rb.bone('head', neck, [0, 0.07, 0]);
  const sx = 0.205 * bw * (1 - 0.05 * sf);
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
  // secondary bones: front/back skirt panels follow the thighs
  const skirtF = rb.bone('skirtF', hips, [0, -0.03, 0.02]);
  const skirtB = rb.bone('skirtB', hips, [0, -0.03, -0.02]);
  for (const b of [hips, spine, chest, uaL, uaR]) b.rotation.order = 'YXZ';
  for (const b of [faL, faR]) b.rotation.order = 'XYZ';
  return { hips, spine, chest, neck, head, uaL, faL, hdL, uaR, faR, hdR, thL, snL, ftL, thR, snR, ftR, cape0, cape1, cape2, skirtF, skirtB };
}

type WFn = (p: THREE.Vector3) => [THREE.Bone, THREE.Bone, number];
interface AO extends XForm { surf?: SurfaceKind; mat?: THREE.Material; paint?: Paint }

class Kit {
  private readonly inv: THREE.Matrix4;
  private readonly bi = new Map<THREE.Bone, number>();
  readonly bw: number;
  readonly sf: number;
  /** child proportions: bigger head */
  readonly headK: number;
  constructor(readonly rb: RigBuilder, readonly B: Bones, readonly o: Opts) {
    rb.root!.updateMatrixWorld(true);
    this.inv = B.hips.matrixWorld.clone().invert();
    rb.bones.forEach((b, i) => this.bi.set(b, i));
    this.bw = o.bulk;
    this.sf = softness(o);
    this.headK = o.scale < 0.8 ? 1.2 : 1;
  }
  /** rigid part authored in the bone's local space */
  add(bone: THREE.Bone, geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, o: AO = {}): void {
    const g = colored(geo, color, 0, 1, o.surf ?? 'plain');
    xform(g, o);
    if (o.paint) paint(g, o.paint);
    if (bone === this.B.head && this.headK !== 1) g.scale(this.headK, this.headK, this.headK);
    this.rb.addColored(bone, g, o.mat ?? matStandard);
  }
  /** part authored in world rest space, linear-blend skinned between two bones by wf */
  addW(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, wf: WFn, o: AO = {}): void {
    const g = colored(geo, color, 0, 1, o.surf ?? 'plain');
    xform(g, o);
    if (o.paint) paint(g, o.paint);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const n = pos.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      _q.fromBufferAttribute(pos, i);
      const [a, b, w] = wf(_q);
      si[i * 4] = this.bi.get(a)!;
      si[i * 4 + 1] = this.bi.get(b)!;
      sw[i * 4] = 1 - w;
      sw[i * 4 + 1] = w;
    }
    g.applyMatrix4(this.inv);
    this.rb.addColored(this.B.hips, g, o.mat ?? matStandard);
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  }
  wpos(b: THREE.Bone): THREE.Vector3 {
    return new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);
  }
}

function softness(o: Opts): number {
  return !o.skeleton && o.hairStyle === 'long' && !o.beard ? 1 : 0;
}
const rigid = (b: THREE.Bone): WFn => () => [b, b, 0];
const yBlend = (up: THREE.Bone, lo: THREE.Bone, yHi: number, yLo: number): WFn => (p) => [up, lo, smoothstep(yHi, yLo, p.y)];
const torsoW = (B: Bones): WFn => (p) =>
  p.y > 1.12 ? [B.spine, B.chest, smoothstep(1.16, 1.28, p.y)] : [B.hips, B.spine, smoothstep(0.98, 1.08, p.y)];
const neckW = (B: Bones): WFn => (p) =>
  p.y < 1.5 ? [B.chest, B.neck, smoothstep(1.44, 1.5, p.y)] : [B.neck, B.head, smoothstep(1.55, 1.61, p.y)];
const skirtW = (B: Bones, yTop: number, yBot: number): WFn => (p) => {
  const r = Math.hypot(p.x, p.z) || 1;
  const f = p.z / r;
  return [B.hips, f > 0 ? B.skirtF : B.skirtB, smoothstep(yTop, yBot, p.y) * smoothstep(0.15, 0.75, Math.abs(f))];
};
const capeW = (B: Bones): WFn => (p) =>
  p.y >= 1.27 ? [B.cape0, B.chest, smoothstep(1.43, 1.5, p.y)]
    : p.y >= 0.91 ? [B.cape0, B.cape1, smoothstep(1.17, 1.01, p.y)]
      : [B.cape1, B.cape2, smoothstep(0.81, 0.65, p.y)];

// ---------------------------------------------------------------- torso shape

function torsoRings(bw: number, sf: number): Ring[] {
  const T: [number, number, number, number][] = [
    [0.78, 0.1, 0.07, 0.075],
    [0.84, 0.15, 0.095, 0.108],
    [0.92, 0.166, 0.1, 0.118],
    [1.0, 0.16, 0.098, 0.105],
    [1.08, 0.146, 0.095, 0.088],
    [1.17, 0.15, 0.104, 0.09],
    [1.26, 0.16, 0.118, 0.097],
    [1.34, 0.165, 0.124, 0.1],
    [1.41, 0.158, 0.11, 0.098],
    [1.46, 0.135, 0.088, 0.088],
    [1.5, 0.092, 0.062, 0.068],
    [1.525, 0.056, 0.048, 0.052],
  ];
  const belly = Math.max(0, bw - 1.12) * 0.32;
  return T.map(([y, rx, zf, zb]) => {
    const g = Math.exp(-(((y - 1.07) / 0.12) ** 2));
    let wx = rx * (y > 1.48 ? 0.85 + 0.15 * bw : bw);
    if (sf) wx *= y >= 1.2 ? 0.93 : y > 1.03 ? 0.88 : 1.03;
    const bust = sf && y > 1.22 && y < 1.4 ? 0.012 : 0;
    return { y, rx: wx + belly * 0.5 * g, zf: zf * (0.9 + 0.1 * bw) + belly * g + bust, zb: zb * (0.92 + 0.08 * bw), e: 0.85 };
  });
}
function ringAt(R: Ring[], y: number): { rx: number; zf: number; zb: number } {
  let i = 0;
  while (i < R.length - 2 && y > R[i + 1].y) i++;
  const a = R[i], b = R[i + 1];
  const t = Math.min(1, Math.max(0, (y - a.y) / (b.y - a.y)));
  return { rx: lerp(a.rx, b.rx, t), zf: lerp(a.zf, b.zf, t), zb: lerp(a.zb ?? a.zf, b.zb ?? b.zf, t) };
}
function torsoPt(R: Ring[], y: number, a: number, off: number, out: THREE.Vector3): THREE.Vector3 {
  const r = ringAt(R, y), s = Math.sin(a), c = Math.cos(a);
  return out.set((r.rx + off) * spow(s, 0.85), y, ((c >= 0 ? r.zf : r.zb) + off) * spow(c, 0.85));
}
/** z of the torso surface at (x, y), front or back */
function torsoZ(R: Ring[], x: number, y: number, front: boolean, off = 0): number {
  const r = ringAt(R, y);
  const t = Math.min(0.999, Math.abs(x) / (r.rx + off));
  const s = Math.pow(t, 1 / 0.85);
  const z = ((front ? r.zf : r.zb) + off) * Math.pow(Math.sqrt(1 - s * s), 0.85);
  return front ? z : -z;
}

// ---------------------------------------------------------------- head shape

const _hd = new THREE.Vector3();
const _hr = new THREE.Vector3();
class Head {
  readonly c = new THREE.Vector3(0, 0.118, 0.004);
  constructor(readonly rx: number, readonly ry: number, readonly rz: number, readonly soft: number) {}
  /** sculpted skull surface for a unit direction from the head centre */
  point(d: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const low = smoothstep(0.1, -0.95, d.y);
    let x = d.x * this.rx, z = d.z * this.rz;
    const y = d.y * this.ry;
    x *= 1 - (0.3 - 0.05 * this.soft) * Math.pow(low, 1.4); // tapered jaw
    if (d.z > 0) z += 0.012 * low * d.z * (1 - 0.35 * this.soft); // chin forward
    else {
      z *= 1 - 0.3 * low; // tucked under-skull
      z -= 0.013 * smoothstep(-0.25, 0.5, d.y) * -d.z; // occipital bulge
    }
    z -= 0.009 * smoothstep(0.5, 1, d.z) * (1 - low); // flatter face plane
    out.set(this.c.x + x, this.c.y + y, this.c.z + z);
    const ax = Math.abs(d.x);
    let b = 0.006 * g3(ax, d.y, d.z, 0.6, -0.12, 0.76, 0.28); // cheekbones
    b -= 0.007 * g3(ax, d.y, d.z, 0.33, 0.05, 0.94, 0.2); // eye sockets
    b += 0.005 * g3(ax, d.y, d.z, 0.3, 0.26, 0.9, 0.22); // brow ridge
    b -= 0.004 * g3(ax, d.y, d.z, 0.88, 0.3, 0.32, 0.35); // temples
    b -= 0.004 * (1 - 0.5 * this.soft) * g3(ax, d.y, d.z, 0.55, -0.5, 0.65, 0.22); // under the cheekbones
    return out.addScaledVector(d, b);
  }
  dir(phi: number, theta: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(Math.sin(theta) * Math.sin(phi), Math.cos(theta), Math.sin(theta) * Math.cos(phi));
  }
  /** surface point (phi: 0 = front, theta from the top) pushed out radially by off */
  shell(phi: number, theta: number, off: number, out: THREE.Vector3): THREE.Vector3 {
    this.point(this.dir(phi, theta, _hd), out);
    _hr.subVectors(out, this.c).normalize();
    return out.addScaledVector(_hr, off);
  }
  /** z of the face surface at (x, y) */
  faceZ(x: number, y: number): number {
    const d = new THREE.Vector3((x - this.c.x) / this.rx, (y - this.c.y) / this.ry, 0);
    const dn = new THREE.Vector3(), p = new THREE.Vector3();
    for (let k = 0; k < 6; k++) {
      d.z = Math.sqrt(Math.max(0.02, 1 - d.x * d.x - d.y * d.y));
      this.point(dn.copy(d).normalize(), p);
      d.x += (x - p.x) / this.rx;
      d.y += (y - p.y) / this.ry;
    }
    return p.z;
  }
}

/** hairline polar angle by |azimuth| (front 0 .. back PI), with sideburns in front of the ears */
const HAIRLINE: [number, number][] = [[0, 0.95], [0.55, 1.03], [0.95, 1.2], [1.2, 1.42], [1.35, 1.6], [1.5, 1.42], [1.72, 1.33], [1.95, 1.42], [2.3, 1.7], [2.7, 1.88], [Math.PI, 1.95]];
function hairline(phi: number): number {
  let a = Math.abs(Math.atan2(Math.sin(phi), Math.cos(phi)));
  if (a > Math.PI) a = Math.PI;
  return interp(HAIRLINE, a);
}

// ---------------------------------------------------------------- head, face, hair

function buildHead(K: Kit, H: Head): void {
  const { B, o } = K;
  const h = B.head;
  const sf = H.soft;
  if (o.helmet === 'helm') return; // fully enclosed by the helm
  const skin = o.skin;
  const hooded = o.helmet === 'hood' || o.hairStyle === 'hood';

  // skull
  const sph = welded(new THREE.SphereGeometry(1, 18, 12));
  const sp = sph.attributes.position as THREE.BufferAttribute;
  const d = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < sp.count; i++) {
    d.fromBufferAttribute(sp, i).normalize();
    H.point(d, q);
    sp.setXYZ(i, q.x, q.y, q.z);
  }
  sph.computeVertexNormals();
  const blush = new THREE.Color(0xd8705c);
  const stub = new THREE.Color(shade(o.hair, 0.5));
  const stubble = !sf && !o.beard;
  K.add(h, sph, skin, {
    surf: 'skin',
    paint: (p, _nn, c) => {
      const ax = Math.abs(p.x);
      const g = Math.exp(-((ax - 0.05) ** 2 + (p.y - 0.083) ** 2) / 0.0008) * smoothstep(0.03, 0.08, p.z);
      c.lerp(blush, (0.2 + 0.12 * sf) * g);
      c.multiplyScalar(1 - 0.16 * smoothstep(0.03, -0.012, p.y) * smoothstep(0.1, -0.02, p.z)); // under the jaw
      if (stubble) c.lerp(stub, 0.16 * smoothstep(0.062, 0.025, p.y) * smoothstep(-0.03, 0.04, p.z) * smoothstep(0.012, 0.03, Math.hypot(p.x, p.y - 0.033)));
      c.multiplyScalar(1.03 - 0.06 * smoothstep(0.03, -0.06, p.z)); // back of the head a touch darker
    },
  });

  // ears
  if (!hooded && o.hairStyle !== 'long') {
    for (const s of [-1, 1]) {
      const r: V3 = [0.12, s * 0.35, s * 0.1];
      K.add(h, ell(0.0115, 0.03, 0.019, 7, 5), shade(skin, 0.97), { surf: 'skin', p: [s * (H.rx + 0.003), 0.11, -0.014], r });
      K.add(h, ell(0.006, 0.019, 0.011, 5, 3), shade(skin, 0.72), { surf: 'skin', p: [s * (H.rx + 0.0088), 0.108, -0.01], r });
    }
  }

  // eyes: sclera, iris, pupil, catchlight, upper lid with lash line
  const ER = 0.0185 + 0.0008 * sf;
  const glow = o.glowEyes;
  const iris = IRIS[((o.hair >>> 3) ^ (o.skin >>> 5) ^ (o.tunic >>> 7)) % IRIS.length];
  const browCol = shade(o.hair, 0.82);
  for (const s of [-1, 1]) {
    const ex = s * 0.036, ey = 0.121;
    const ec = new THREE.Vector3(ex, ey, H.faceZ(ex, ey) - ER + 0.0075);
    const at: V3 = [ec.x, ec.y, ec.z];
    K.add(h, ell(ER, ER, ER, 9, 6), glow != null ? 0x231d1a : 0xf2ede4, { p: at, paint: (_pp, n, c) => c.multiplyScalar(0.7 + 0.3 * Math.max(0, n.z)) });
    if (glow != null) {
      K.add(h, capZ(ER * 1.015, 0.62, 10, 2), 0xffffff, { p: at, mat: matEmissive(glow, 2.4) });
    } else {
      K.add(h, capZ(ER * 1.012, 0.6, 10, 2), iris, {
        p: at,
        paint: (_pp, n, c) => {
          const t = Math.acos(Math.min(1, n.z)) / 0.6;
          c.multiplyScalar(t > 0.8 ? 0.45 : 1.25 - 0.3 * t);
        },
      });
      K.add(h, capZ(ER * 1.024, 0.27, 8, 1), 0x0b0806, { p: at });
      const cl = new THREE.Vector3(0.34, 0.38, 0.86).normalize().multiplyScalar(ER * 1.03).add(ec);
      K.add(h, ell(0.0032, 0.0032, 0.0016, 5, 3), new THREE.Color(2.6, 2.6, 2.6), { p: [cl.x, cl.y, cl.z] });
    }
    // upper lid
    const lidR = ER * 1.1;
    const lr: V3 = [0.14 - 0.06 * sf, 0, s * -0.1];
    const lidT = 0.98;
    K.add(h, new THREE.SphereGeometry(lidR, 8, 3, 0, TAU, 0, lidT), shade(skin, 0.95), { surf: 'skin', p: at, r: lr });
    const e = new THREE.Euler(...lr);
    const lash: V3[] = [];
    for (let k = 0; k <= 4; k++) {
      const az = -1.8 + (3.6 * k) / 4;
      const v = new THREE.Vector3(Math.sin(lidT) * Math.sin(az), Math.cos(lidT), Math.sin(lidT) * Math.cos(az)).multiplyScalar(lidR * 1.01).applyEuler(e).add(ec);
      lash.push([v.x, v.y, v.z]);
    }
    const lw = 0.0016 + 0.0009 * sf;
    K.add(h, sweep(lash, (t) => 0.0011 + lw * Math.sin(Math.PI * t), 4), 0x24160f);
    // brow
    const bp: V3[] = [];
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      const x = s * (0.013 + 0.047 * t);
      const y = 0.146 + 0.004 * sf + 0.009 * Math.sin(Math.PI * (0.15 + 0.75 * t)) - 0.004 * t;
      bp.push([x, y, H.faceZ(x, y) + 0.003]);
    }
    K.add(h, sweep(bp, (t) => (sf ? 0.0042 : 0.0064) * (1 - 0.55 * t), 4, { flat: [0.5, 1] }), browCol, { surf: 'hair' });
  }

  // nose
  const nk = 1 - 0.15 * sf;
  const noseCol = mix(skin, 0xc86a58, 0.08);
  const ny = [0.126, 0.1, 0.079, 0.068];
  const nz = [0, 0.009, 0.016, 0.018];
  K.add(h, sweep(ny.map((y, i) => [0, y, H.faceZ(0, y) + nz[i] * nk] as V3), [0.0085, 0.0088, 0.0105, 0.011].map((r) => r * nk), 6), noseCol, { surf: 'skin' });
  K.add(h, ell(0.0125 * nk, 0.011 * nk, 0.0115 * nk, 7, 5), noseCol, { surf: 'skin', p: [0, 0.066, H.faceZ(0, 0.066) + 0.017 * nk] });
  for (const s of [-1, 1]) {
    K.add(h, ell(0.0085 * nk, 0.0075 * nk, 0.0085 * nk, 6, 4), noseCol, { surf: 'skin', p: [s * 0.0115 * nk, 0.0625, H.faceZ(s * 0.0115, 0.0625) + 0.0075] });
    K.add(h, ell(0.003, 0.0016, 0.003, 4, 2), 0x3a1e16, { p: [s * 0.0068, 0.0555, H.faceZ(s * 0.0068, 0.0555) + 0.012 * nk] });
  }

  // mouth
  const my = 0.033;
  const lipCol = mix(skin, 0x9c4a42, 0.28 + 0.16 * sf);
  const lipPath = (w: number, yf: (t: number) => number, dz: number): V3[] => {
    const pts: V3[] = [];
    for (let k = 0; k <= 4; k++) {
      const t = k / 4, x = (t - 0.5) * w, y = yf(t);
      pts.push([x, y, H.faceZ(x, y) + dz]);
    }
    return pts;
  };
  K.add(h, sweep(lipPath(0.046, (t) => my + 0.0035 + 0.0012 * (1 - Math.abs(2 * t - 1)) - 0.0022 * (2 * t - 1) ** 2, 0.0012), (t) => 0.0016 + 0.0026 * Math.sin(Math.PI * t), 5), lipCol, { surf: 'skin' });
  K.add(h, sweep(lipPath(0.038, (t) => my - 0.005 + 0.0012 * (2 * t - 1) ** 2, 0.0008), (t) => 0.0018 + (0.0034 + 0.0008 * sf) * Math.sin(Math.PI * t), 5), shade(lipCol, 1.08), { surf: 'skin' });
  K.add(h, sweep(lipPath(0.05, (t) => my - 0.0008 + 0.0022 * (2 * t - 1) ** 2, 0.0026), 0.0011, 3), shade(lipCol, 0.42));

  // hair
  if (!hooded) buildHair(K, H);
  else if (hooded && o.hairStyle === 'long') buildFrontLocks(K, H);
  if (o.beard) buildBeard(K, H);
}

function hairShade(c: THREE.Color, p: THREE.Vector3, H: Head, f = 10): void {
  const phi = Math.atan2(p.x - H.c.x, p.z - H.c.z);
  const ridge = 0.5 + 0.5 * Math.sin(phi * f + (0.25 - p.y) * 18);
  c.multiplyScalar(0.84 + 0.3 * ridge);
}

function buildHair(K: Kit, H: Head): void {
  const { B, o } = K;
  const h = B.head;
  const hs = o.hairStyle;
  const col = o.hair;
  if (hs === 'bald') {
    // horseshoe fringe around the back and sides
    const g = welded(grid(16, 3, false, (u, v, out) => {
      const phi = 1.35 + u * (TAU - 2.7);
      const th = lerp(1.45, 1.9, v);
      const edge = Math.min(u, 1 - u) * 6;
      H.shell(phi, th, (0.002 + 0.007 * Math.sin(Math.PI * v)) * Math.min(1, edge), out);
    }));
    K.add(h, orient(g, H.c), col, { surf: 'hair', paint: (p, _n2, c) => hairShade(c, p, H, 14) });
    return;
  }
  const long = hs === 'long';
  // sculpted cap following the skull, thick on top, thin at the hairline
  const cap = welded(grid(22, 6, true, (u, v, out) => {
    const phi = u * TAU;
    const hl = hairline(phi) + (long ? 0.04 : 0);
    const th = v * hl;
    const front = Math.max(0, Math.cos(phi));
    const ridge = 0.0042 * Math.sin(phi * 10 + v * 2.5) * smoothstep(0.2, 0.7, v) * (1 - v * 0.5);
    const off = 0.0035 + (0.019 + 0.008 * front + (long ? 0.002 : 0)) * (1 - Math.pow(v, 2.2)) + ridge;
    H.shell(phi, th, off, out);
  }));
  K.add(h, orient(cap, H.c), col, { surf: 'hair', paint: (p, _n2, c) => hairShade(c, p, H) });
  // locks over the forehead
  const locks = long ? [[-0.36, -0.45], [0.36, 0.45]] : [[-0.36, 0.22], [0.0, 0.26], [0.36, 0.3]];
  locks.forEach(([phi0, drift], i) => {
    const pts: V3[] = [];
    for (let k = 0; k <= 3; k++) {
      const t = k / 3;
      const phi = phi0 + drift * t;
      const th = lerp(0.35, hairline(phi) + 0.1, t);
      H.shell(phi, th, lerp(0.026, 0.006, t * t), _p);
      pts.push([_p.x, _p.y, _p.z]);
    }
    K.add(h, sweep(pts, (t) => (0.016 - 0.012 * t) * (long ? 0.85 : 1), 4, { flat: [1, 0.42] }), shade(col, 1.04 + 0.05 * (i % 2)), { surf: 'hair' });
  });
  if (long) {
    // curtain falling over the back and shoulders (double-sided)
    const curtain = grid(18, 7, false, (u, v, out) => {
      const phi = 0.95 + u * (TAU - 1.9);
      const bk = -Math.cos(phi);
      if (v <= 0.4) {
        const t = v / 0.4;
        H.shell(phi, lerp(1.15, 2.0, t), lerp(0.01, 0.019, t), out);
      } else {
        const t = (v - 0.4) / 0.6;
        H.shell(phi, 2.0, 0.019, out);
        const len = lerp(0.12, 0.36, (bk + 1) / 2);
        _q.set(out.x - H.c.x, 0, out.z - H.c.z).normalize();
        const flare = (0.012 + 0.05 * Math.abs(Math.sin(phi))) * t + 0.006 * Math.sin(phi * 9) * t;
        out.addScaledVector(_q, flare);
        out.y -= t * len + (v > 0.99 ? 0.025 * (0.5 + 0.5 * Math.sin(phi * 13)) : 0);
        out.z -= 0.035 * t * Math.max(0, bk);
      }
    });
    K.add(h, curtain, col, { surf: 'hair', mat: matCloth, paint: (p, _n2, c) => { hairShade(c, p, H, 9); c.multiplyScalar(lerp(0.95, 0.82, smoothstep(0.05, -0.2, p.y))); } });
    buildFrontLocks(K, H);
  }
}

function buildFrontLocks(K: Kit, H: Head): void {
  for (const s of [-1, 1]) {
    const pts: V3[] = [];
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      if (t <= 0.5) {
        H.shell(s * lerp(1.0, 1.3, t * 2), lerp(1.15, 1.95, t * 2), 0.016, _p);
      } else {
        H.shell(s * 1.3, 1.95, 0.016, _p);
        _p.y -= (t - 0.5) * 2 * 0.17;
        _p.x += s * (t - 0.5) * 0.04;
        _p.z += (t - 0.5) * 0.02;
      }
      pts.push([_p.x, _p.y, _p.z]);
    }
    K.add(K.B.head, sweep(pts, (t) => 0.017 - 0.009 * t, 6, { flat: [1, 0.5] }), shade(K.o.hair, 1.04), { surf: 'hair' });
  }
}

function buildBeard(K: Kit, H: Head): void {
  const h = K.B.head;
  const col = K.o.hair;
  const TOP: [number, number][] = [[0, 2.42], [0.35, 2.3], [0.6, 1.98], [1.1, 1.74], [1.45, 1.5], [1.75, 1.45]];
  const g = grid(14, 4, false, (u, v, out) => {
    const phi = (u - 0.5) * 2 * 1.75;
    const ap = Math.abs(phi);
    const th = lerp(interp(TOP, ap), 3.02, v);
    const chin = Math.cos(Math.min(1.4, ap)) ** 2 * smoothstep(0.35, 1, v);
    const edge = smoothstep(1.75, 1.45, ap);
    const off = (0.004 + 0.015 * v * edge + 0.004 * edge) * (1 + 0.18 * Math.sin(phi * 11 + v * 3));
    H.shell(phi, th, off, out);
    out.y -= 0.036 * chin;
    out.z += 0.012 * chin;
  });
  K.add(h, orient(g, H.c), col, { surf: 'hair', paint: (p, _n2, c) => { hairShade(c, p, H, 12); c.multiplyScalar(lerp(1, 0.86, smoothstep(0.0, -0.05, p.y))); } });
  // mustache
  for (const s of [-1, 1]) {
    const pts: V3[] = [[s * 0.003, 0.045, 0], [s * 0.016, 0.0425, 0], [s * 0.026, 0.033, 0], [s * 0.03, 0.02, 0]].map(([x, y]) => [x, y, H.faceZ(x, y) + 0.008 - Math.abs(x) * 0.12] as V3);
    K.add(h, sweep(pts, (t) => 0.0068 - 0.0035 * t, 4, { flat: [0.75, 1] }), shade(col, 0.96), { surf: 'hair' });
  }
}

// ---------------------------------------------------------------- headwear

function buildHeadwear(K: Kit, H: Head): void {
  const { B, o } = K;
  const h = B.head;
  const hood = o.helmet === 'hood' || o.hairStyle === 'hood';
  if (hood) {
    const c = o.cape ?? shade(o.tunic, 0.8);
    const hoodPt = (inset: number) => (u: number, v: number, out: THREE.Vector3) => {
      const th = v * 2.45;
      const w = 1.18 * smoothstep(0.72, 1.12, th) - 0.2 * smoothstep(2.0, 2.45, th);
      const phi = w + u * (TAU - 2 * w);
      const back = Math.max(0, -Math.cos(phi));
      const front = Math.max(0, Math.cos(phi));
      H.shell(phi, Math.min(th, 2.0), 0.031 - inset, out);
      const lowT = smoothstep(2.0, 2.45, th);
      _q.set(out.x - H.c.x, 0, out.z - H.c.z).normalize();
      out.addScaledVector(_q, lowT * 0.05);
      out.y -= lowT * 0.1;
      const peak = Math.exp(-(((th - 0.62) / 0.36) ** 2)) * back ** 1.5;
      out.y += 0.012 * peak;
      out.z -= 0.05 * peak;
      out.z += 0.016 * Math.exp(-(((th - 0.85) / 0.22) ** 2)) * front ** 4; // brim overhang
    };
    K.add(h, welded(grid(22, 11, false, hoodPt(0))), c, { surf: 'cloth', mat: matCloth, paint: (p, _n2, cc) => cc.multiplyScalar(0.9 + 0.12 * Math.sin(Math.atan2(p.x, p.z) * 6)) });
    K.add(h, orient(welded(grid(14, 8, false, hoodPt(0.005))), H.c, true), shade(c, 0.32), { surf: 'cloth' });
    // rolled rim along the face opening
    const rim: V3[] = [];
    const rows = 11;
    const P = hoodPt(-0.004);
    for (let i = rows; i >= 0; i--) {
      if ((i / rows) * 2.45 < 0.76) break;
      P(0, i / rows, _p);
      rim.push([_p.x, _p.y, _p.z]);
    }
    P(0, 0.72 / 2.45, _p);
    rim.push([_p.x, _p.y, _p.z]);
    for (let i = 0; i <= rows; i++) {
      if ((i / rows) * 2.45 < 0.76) continue;
      P(1, i / rows, _p);
      rim.push([_p.x, _p.y, _p.z]);
    }
    K.add(h, sweep(rim, 0.011, 6, { flat: [1, 0.7] }), shade(c, 0.82), { surf: 'cloth' });
    // cowl / mantle over the shoulders
    const bw = K.bw;
    const mr = K.o.armor === 'plate' ? 1.12 : 1;
    const mantle = loft([
      { y: 0.08, rx: 0.29 * bw * mr, zf: 0.19, zb: 0.19 },
      { y: 0.13, rx: 0.275 * bw * mr, zf: 0.175, zb: 0.18 },
      { y: 0.2, rx: 0.225 * bw * mr, zf: 0.15, zb: 0.16 },
      { y: 0.26, rx: 0.15 * bw, zf: 0.115, zb: 0.125 },
      { y: 0.31, rx: 0.085, zf: 0.08, zb: 0.09 },
    ], 18, { fn: (p, a, i) => { if (i === 0) p.y += 0.022 * Math.sin(a * 9) + 0.01; } });
    K.add(B.chest, mantle, c, { surf: 'cloth', mat: matCloth, paint: (p, _n2, cc) => cc.multiplyScalar(0.88 + 0.12 * smoothstep(0.08, 0.25, p.y)) });
  }
  if (o.helmet === 'helm') buildHelm(K);
  else if (o.helmet === 'crown') buildCrown(K);
}

function buildHelm(K: Kit): void {
  const h = K.B.head;
  const M: AO = { mat: matMetal, surf: 'metal' };
  const col = METAL;
  const r = (y: number) => (y > 0.17 ? 0.128 * Math.sqrt(Math.max(0, 1 - ((y - 0.17) / 0.128) ** 2)) : 0.128 - 0.012 * smoothstep(0.1, -0.04, y));
  const prof = (y0: number, y1: number, n: number, k = 1): [number, number][] => {
    const out: [number, number][] = [];
    for (let i = 0; i <= n; i++) {
      const y = lerp(y0, y1, i / n);
      out.push([r(y) * k, y]);
    }
    return out;
  };
  const S: V3 = [0.94, 1, 1.07];
  const ZO = 0.004;
  K.add(h, lathe(prof(0.132, 0.298, 6), 18), col, { ...M, s: S, p: [0, 0, ZO] });
  K.add(h, lathe(prof(-0.04, 0.106, 4), 18), shade(col, 0.96), { ...M, s: S, p: [0, 0, ZO] });
  K.add(h, lathe(prof(0.104, 0.134, 1), 14, 0.75, TAU - 1.5), col, { ...M, s: S, p: [0, 0, ZO] });
  K.add(h, lathe(prof(0.098, 0.14, 1, 0.9), 8, -0.85, 1.7), 0x0c0b0a, { s: S, p: [0, 0, ZO] });
  // brow band, bottom rim, keel, crest
  const ringAtY = (y: number, off: number) => (u: number, out: THREE.Vector3) => {
    const a = u * TAU;
    out.set(Math.sin(a) * (r(y) + off) * S[0], y, Math.cos(a) * (r(y) + off) * S[2] + ZO);
  };
  K.add(h, hoop(22, 5, 0.009, ringAtY(0.142, 0.002), [0.55, 1]), shade(col, 0.86), M);
  K.add(h, hoop(22, 5, 0.008, ringAtY(-0.04, 0.0), [0.8, 1]), shade(col, 0.8), M);
  const keel: V3[] = [];
  for (let i = 0; i <= 3; i++) {
    const y = lerp(0.1, -0.035, i / 3);
    keel.push([0, y, r(y) * S[2] + ZO + 0.002]);
  }
  K.add(h, sweep(keel, 0.008, 5, { flat: [1, 0.55] }), shade(col, 1.08), M);
  const crest: V3[] = [];
  for (let i = 0; i <= 6; i++) {
    const a = lerp(-1.15, 1.2, i / 6);
    crest.push([0, 0.17 + Math.cos(a) * 0.133, Math.sin(a) * 0.133 * S[2] + ZO]);
  }
  K.add(h, sweep(crest, (t) => 0.008 + 0.012 * Math.sin(Math.PI * Math.min(1, t * 1.1)), 6, { flat: [0.32, 1] }), shade(col, 0.82), M);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU + 0.31;
    K.add(h, ell(0.0055, 0.0055, 0.0055, 5, 3), shade(col, 1.15), { ...M, p: [Math.sin(a) * (r(0.142) + 0.009) * S[0], 0.142, Math.cos(a) * (r(0.142) + 0.009) * S[2] + ZO] });
  }
  // breaths on the right cheek
  for (let i = 0; i < 6; i++) {
    const a = -0.42 - (i % 3) * 0.13, y = 0.035 + Math.floor(i / 3) * 0.028;
    K.add(h, ell(0.0045, 0.0045, 0.003, 5, 3), 0x111010, { p: [Math.sin(a) * r(y) * S[0], y, Math.cos(a) * r(y) * S[2] + ZO + 0.001], r: [0, a, 0] });
  }
  if (K.o.glowEyes != null) {
    for (const s of [-1, 1]) K.add(h, ell(0.013, 0.0055, 0.004, 6, 3), 0xffffff, { p: [s * 0.036, 0.12, r(0.12) * 0.9 * S[2] + ZO + 0.004], mat: matEmissive(K.o.glowEyes, 2.6) });
  }
}

function buildCrown(K: Kit): void {
  const h = K.B.head;
  const M: AO = { mat: matMetal, surf: 'metal' };
  const hairOff = K.o.hairStyle === 'bald' ? 0.006 : 0.016;
  const rx = 0.083 + hairOff, rz = 0.1 + hairOff;
  const y0 = 0.2;
  const at = (dy: number, k = 1) => (u: number, out: THREE.Vector3) => {
    const a = u * TAU;
    out.set(Math.sin(a) * rx * k, y0 + dy - 0.012 * Math.cos(a), Math.cos(a) * rz * k + 0.002);
  };
  K.add(h, hoop(16, 4, 0.017, at(0), [0.32, 1]), GOLD, M);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    const tall = i % 2 === 0 ? 0.07 : 0.045;
    const p: V3 = [Math.sin(a) * rx * 1.01, y0 + 0.012 - 0.012 * Math.cos(a), Math.cos(a) * rz * 1.01 + 0.002];
    K.add(h, lathe([[0.017, 0], [0.009, tall * 0.55], [0.0005, tall]], 4), GOLD, { ...M, p, r: [0.12, a, 0], order: 'YXZ', s: [1, 1, 0.45] });
    if (i % 2 === 0) K.add(h, ell(0.007, 0.007, 0.007, 5, 3), shade(GOLD, 1.1), { ...M, p: [p[0], p[1] + tall + 0.004, p[2]] });
  }
  const gems: [number, number][] = [[0, 0xb0182c], [Math.PI / 2, 0x2a52b0], [-Math.PI / 2, 0x2a52b0]];
  for (const [a, gc] of gems) {
    K.add(h, ell(a === 0 ? 0.012 : 0.008, a === 0 ? 0.014 : 0.009, 0.006, 6, 4), gc, { ...M, p: [Math.sin(a) * (rx + 0.005), y0 - 0.012 * Math.cos(a), Math.cos(a) * (rz + 0.005) + 0.002], r: [0, a, 0], paint: (_pp, n, c) => c.multiplyScalar(0.7 + 0.9 * Math.max(0, n.y)) });
  }
}

// ---------------------------------------------------------------- torso & clothing

function buildTorso(K: Kit, R: Ring[]): void {
  const { B, o } = K;
  const bw = K.bw;
  const plate = o.armor === 'plate', leather = o.armor === 'leather';
  const trim = mix(shade(o.tunic, 0.7), 0xc8a868, 0.35);
  const underCol = plate ? shade(o.tunic, 0.6) : o.tunic;
  const tw = torsoW(B);

  // torso (tunic / robe top)
  K.addW(loft(R, plate ? 12 : 14, { capBot: true, capTop: true }), underCol, tw, { surf: 'cloth', paint: (p, _n2, c) => c.multiplyScalar(0.86 + 0.14 * smoothstep(0.95, 1.35, p.y)) });
  // trapezius slope from neck to shoulders
  if (!plate) for (const s of [-1, 1]) K.add(B.chest, ell(0.085 * bw, 0.038, 0.07, 6, 4), underCol, { surf: 'cloth', p: [s * 0.12 * bw, 0.215, -0.012], r: [0, 0, s * -0.32] });
  // neck
  const nk = 0.9 + 0.1 * bw;
  K.addW(loft([
    { y: 1.44, rx: 0.056 * nk, zf: 0.052, zb: 0.056, z: -0.006 },
    { y: 1.52, rx: 0.05 * nk, zf: 0.048, zb: 0.05, z: -0.004 },
    { y: 1.6, rx: 0.047 * nk, zf: 0.045, zb: 0.048, z: -0.002 },
    { y: 1.66, rx: 0.045 * nk, zf: 0.04, zb: 0.045 },
  ], 10), o.skin, neckW(B), { surf: 'skin', paint: (p, _n2, c) => c.multiplyScalar(0.84 + 0.12 * smoothstep(1.5, 1.6, p.y)) });

  // collar
  if (!plate) {
    const cy0 = o.robe ? 1.462 : 1.494;
    const cr = ringAt(R, cy0 + 0.012);
    K.add(B.chest, band(0, -0.004, cy0 - 1.24, cy0 - 1.24 + 0.03, cr.rx * 0.95, cr.zf * 0.97, cr.zb * 0.95, 16, 0.009), o.robe ? trim : shade(o.tunic, 0.78), { surf: 'cloth' });
  }
  if (o.armor === 'cloth' && !o.robe) {
    // laced slit at the throat
    const z = (y: number) => torsoZ(R, 0, y, true, 0.002);
    K.addW(sweep([[0, 1.48, z(1.48) - 0.004], [0, 1.43, z(1.43)], [0, 1.385, z(1.385)]], 0.0035, 4), shade(o.tunic, 0.35), rigid(B.chest));
    for (let i = 0; i < 3; i++) {
      const y = 1.465 - i * 0.03;
      K.addW(sweep([[-0.012, y + 0.008, z(y + 0.008) + 0.001], [0.012, y - 0.008, z(y - 0.008) + 0.001]], 0.0022, 4), 0xd8cdb0, rigid(B.chest));
    }
  }

  // skirt / robe below the belt
  const skirtCol = plate ? 0x666a6e : o.tunic;
  const long = o.robe;
  const r0 = ringAt(R, 1.02);
  const y1 = long ? 0.05 : plate ? 0.7 : 0.64;
  const r1 = long ? { rx: 0.3 * bw, zf: 0.25, zb: 0.27 } : { rx: 0.205 * bw, zf: 0.142, zb: 0.152 };
  const fold = long ? 0.07 : plate ? 0.02 : 0.045;
  const skirtPt = (a: number, t: number, out: THREE.Vector3, off = 0) => {
    const f = 1 + fold * t * Math.sin(a * 7 + 0.5);
    const s = Math.sin(a), c = Math.cos(a);
    const tt = Math.pow(t, 0.85);
    const rx = lerp(r0.rx + 0.008, r1.rx, tt) * f + off, zf = lerp(r0.zf + 0.008, r1.zf, tt) * f + off, zb = lerp(r0.zb + 0.008, r1.zb, tt) * f + off;
    out.set(rx * spow(s, 0.9), lerp(1.02, y1, t) + (t > 0.99 ? 0.012 * Math.sin(a * 5 + 1) : 0), (c >= 0 ? zf : zb) * spow(c, 0.9));
  };
  const sw = skirtW(B, 1.0, long ? 0.35 : 0.68);
  const foldPaint: Paint = (p, _n2, c) => c.multiplyScalar(0.86 + 0.14 * (0.5 + 0.5 * Math.sin(Math.atan2(p.x, p.z) * 7 + 0.5)) * smoothstep(1.02, 0.85, p.y) + 0.14 * smoothstep(0.85, 1.02, p.y));
  K.addW(grid(plate ? 16 : 18, long ? 7 : plate ? 3 : 4, true, (u, v, out) => skirtPt(u * TAU, v, out)), skirtCol, sw, {
    surf: plate ? 'metal' : 'cloth', mat: plate ? matMetal : matCloth, paint: foldPaint,
  });
  if (!plate) {
    K.addW(grid(18, 1, true, (u, v, out) => skirtPt(u * TAU, lerp(long ? 0.965 : 0.9, 1, v), out, 0.004)), long ? trim : shade(o.tunic, 0.72), sw, { surf: 'cloth', mat: matCloth });
  }
  if (long) {
    // front seam of the robe
    const pts: V3[] = [];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const y = lerp(1.47, 1.05, t);
      pts.push([0, y, torsoZ(R, 0, y, true, 0.004)]);
    }
    K.addW(sweep(pts, 0.012, 4, { flat: [0.35, 1] }), trim, tw, { surf: 'cloth' });
    const lower: V3[] = [];
    for (let i = 0; i <= 5; i++) {
      skirtPt(0, i / 5, _p, 0.005);
      lower.push([_p.x, _p.y, _p.z]);
    }
    K.addW(sweep(lower, 0.016, 4, { flat: [0.3, 1] }), trim, sw, { surf: 'cloth' });
  }

  // belt with buckle and pouch (or a sash for robes)
  const beltCol = o.robe ? mix(o.tunic, 0xd8c090, 0.25) : o.belt;
  K.addW(loft([0.978, 0.988, 1.022, 1.032].map((y, i) => ({ ...ringAtOff(R, y, i === 0 || i === 3 ? 0.006 : 0.012), y })), 16), beltCol, tw, { surf: o.robe ? 'cloth' : 'leather' });
  const bz = torsoZ(R, 0, 1.005, true, 0.018);
  if (o.robe) {
    for (const s of [-1, 1]) K.addW(sweep([[s * 0.04, 1.0, bz], [s * 0.05, 0.9, bz + 0.012], [s * 0.045, 0.78, bz + 0.03]], (t) => 0.014 - 0.004 * t, 4, { flat: [0.35, 1] }), beltCol, sw, { surf: 'cloth' });
  } else {
    const M: AO = { mat: matMetal, surf: 'metal' };
    K.addW(new THREE.BoxGeometry(0.055, 0.048, 0.008), GOLD, rigid(B.hips), { ...M, p: [0, 1.005, bz] });
    K.addW(new THREE.BoxGeometry(0.036, 0.03, 0.01), beltCol, rigid(B.hips), { surf: 'leather', p: [0, 1.005, bz + 0.001] });
    K.addW(new THREE.BoxGeometry(0.008, 0.032, 0.012), shade(GOLD, 0.8), rigid(B.hips), { ...M, p: [0.006, 1.005, bz + 0.002] });
    const px = 0.12 * bw, pz = torsoZ(R, px, 0.95, true, 0.02);
    const pr: XForm = { r: [0, 0.6, 0] };
    K.addW(ell(0.04, 0.045, 0.022, 8, 5), shade(o.belt, 1.25), rigid(B.hips), { surf: 'leather', p: [px, 0.945, pz], ...pr });
    K.addW(ell(0.042, 0.022, 0.024, 8, 4), shade(o.belt, 1.05), rigid(B.hips), { surf: 'leather', p: [px, 0.972, pz + 0.002], ...pr });
    K.addW(ell(0.005, 0.005, 0.004, 4, 3), GOLD, rigid(B.hips), { ...M, p: [px + 0.013, 0.958, pz + 0.02] });
  }

  if (leather) buildJerkin(K, R);
  else if (plate) buildCuirass(K, R);
}

function buildJerkin(K: Kit, R: Ring[]): void {
  const { B, o } = K;
  const bw = K.bw;
  const L = LEATHER;
  const tw = torsoW(B);
  const rings: Ring[] = R.filter((r) => r.y > 1.0 && r.y < 1.49).map((r) => ({ ...r, rx: r.rx + 0.012, zf: r.zf + 0.012, zb: (r.zb ?? r.zf) + 0.012 }));
  rings.unshift({ ...ringAtOff(R, 0.985, 0.014), y: 0.985, e: 0.85 });
  rings.push({ ...ringAtOff(R, 1.485, 0.008), y: 1.485, e: 0.85 });
  K.addW(loft(rings, 16), L, tw, { surf: 'leather', paint: (p, _n2, c) => c.multiplyScalar(0.9 + 0.12 * smoothstep(1.0, 1.35, p.y) - 0.1 * smoothstep(0.05, 0.02, Math.abs(Math.abs(p.x) - 0.075 * bw)) * (p.z > 0 ? 1 : 0)) });
  { const a0 = ringAtOff(R, 0.978, 0.014), a1 = ringAtOff(R, 0.99, 0.021), a2 = ringAtOff(R, 1.0, 0.014); K.addW(loft([{ ...a0, y: 0.978 }, { ...a1, y: 0.99 }, { ...a2, y: 1.0 }], 16), shade(L, 0.7), tw, { surf: 'leather' }); }
  // front lacing
  const z = (x: number, y: number) => torsoZ(R, x, y, true, 0.014);
  const lace: V3[] = [];
  for (let i = 0; i <= 8; i++) {
    const y = lerp(1.44, 1.2, i / 8), x = (i % 2 ? 1 : -1) * 0.014;
    lace.push([x, y, z(x, y) + 0.002]);
  }
  K.addW(sweep(lace, 0.0028, 4), 0xc8b48a, rigid(B.chest), { surf: 'cloth' });
  // panel seams
  for (const s of [-1, 1]) {
    const seam: V3[] = [];
    for (let i = 0; i <= 4; i++) {
      const y = lerp(1.45, 1.0, i / 4), x = s * 0.075 * bw * (y > 1.2 ? 1 : 0.92);
      seam.push([x, y, z(x, y) + 0.001]);
    }
    K.addW(sweep(seam, 0.003, 4), shade(L, 0.62), tw, { surf: 'leather' });
    // shoulder straps
    const sx = s * 0.105 * bw;
    const strap: V3[] = [[sx, 1.37, torsoZ(R, sx, 1.37, false, 0.016)], [sx, 1.455, torsoZ(R, sx, 1.455, false, 0.02) * 0.8], [sx, 1.49, 0], [sx, 1.455, torsoZ(R, sx, 1.455, true, 0.02) * 0.8], [sx, 1.37, torsoZ(R, sx, 1.37, true, 0.016)]];
    K.addW(sweep(strap, 0.013, 4, { flat: [1, 0.35] }), shade(L, 0.78), rigid(B.chest), { surf: 'leather' });
  }
  // baldric across the chest
  const bal: V3[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6, x = lerp(-0.11 * bw, 0.15 * bw, t), y = lerp(1.47, 1.04, t);
    bal.push([x, y, torsoZ(R, x, y, true, 0.024)]);
  }
  K.addW(sweep(bal, 0.017, 4, { flat: [0.3, 1] }), shade(o.belt, 1.1), tw, { surf: 'leather' });
  const mid = bal[3];
  K.addW(new THREE.BoxGeometry(0.03, 0.032, 0.008), GOLD, rigid(B.chest), { mat: matMetal, surf: 'metal', p: [mid[0], mid[1], mid[2] + 0.006], r: [0, 0, 0.9] });
  // leather flaps over the skirt
  for (const [a0, w] of [[0, 0.42], [Math.PI, 0.42], [Math.PI / 2, 0.32], [-Math.PI / 2, 0.32]] as [number, number][]) {
    const g = grid(4, 3, false, (u, v, out) => {
      const a = a0 + (u - 0.5) * 2 * w;
      const y = lerp(0.99, 0.75, v);
      const r = ringAt(R, 0.99);
      const k = 1 + 0.26 * v;
      const s = Math.sin(a), c = Math.cos(a);
      out.set((r.rx + 0.02) * k * spow(s, 0.9), y - (v > 0.99 ? 0.012 * Math.abs(Math.sin(u * Math.PI * 2)) : 0), ((c >= 0 ? r.zf : r.zb) + 0.02) * k * spow(c, 0.9));
    });
    K.addW(g, shade(L, 0.92), skirtW(B, 1.0, 0.7), { surf: 'leather', mat: matCloth, paint: (p, _n2, c) => c.multiplyScalar(lerp(1, 0.8, smoothstep(0.95, 0.75, p.y))) });
  }
}

function ringAtOff(R: Ring[], y: number, off: number): Ring {
  const r = ringAt(R, y);
  return { y, rx: r.rx + off, zf: r.zf + off, zb: r.zb + off, e: 0.85 };
}

function buildCuirass(K: Kit, R: Ring[]): void {
  const { B, o } = K;
  const M: AO = { mat: matMetal, surf: 'metal' };
  const tw = torsoW(B);
  // breastplate with a centre ridge
  const ys = [1.12, 1.19, 1.27, 1.35, 1.42, 1.47, 1.5];
  const rings = ys.map((y) => {
    const r = ringAt(R, y);
    const top = y > 1.46 ? 0.6 : 1;
    return { y, rx: r.rx + 0.024 * top, zf: r.zf + 0.03 * top, zb: r.zb + 0.02 * top, e: 0.85 };
  });
  K.addW(loft(rings, 16, { fn: (p, a) => { const c = Math.cos(a); if (c > 0) p.z += 0.012 * Math.pow(c, 6) * smoothstep(1.5, 1.3, p.y); } }), METAL, rigid(B.chest), {
    ...M, paint: (p, n, c) => c.multiplyScalar(0.92 + 0.16 * Math.max(0, n.y) + 0.06 * Math.max(0, n.z)),
  });
  K.addW(hoop(14, 3, 0.008, (u, out) => { torsoPt(R, 1.12, u * TAU, 0.026, out); }), shade(METAL, 0.85), rigid(B.chest), M);
  // fauld lames
  const lames: [number, number, THREE.Bone][] = [[1.115, 1.06, B.spine], [1.07, 1.01, B.hips], [1.02, 0.965, B.hips]];
  lames.forEach(([y0, y1, bone], i) => {
    const r0 = ringAtOff(R, y0, 0.03 + i * 0.006), r1 = ringAtOff(R, y1, 0.036 + i * 0.008);
    const rm = ringAtOff(R, y1 - 0.004, 0.042 + i * 0.008);
    K.addW(loft([{ ...rm, y: y1 - 0.004 }, { ...r1, y: y1 + 0.006 }, { ...r0, y: y0 }], 14), shade(METAL, 0.94 - i * 0.04), rigid(bone), { ...M, paint: (p, _n2, c) => c.multiplyScalar(p.y < y1 + 0.004 ? 0.82 : 1) });
  });
  // gorget
  K.add(B.chest, lathe([[0.13 * K.bw, 0.2], [0.11, 0.25], [0.085, 0.31], [0.088, 0.325]], 16), shade(METAL, 0.92), { ...M, s: [1, 1, 0.95] });
  K.add(B.chest, hoop(12, 3, 0.006, (u, out) => { const a = u * TAU; out.set(Math.sin(a) * 0.09, 0.322, Math.cos(a) * 0.085); }), shade(METAL, 0.8), M);
  // tabard panels over the mail skirt
  const tab = o.tunic;
  for (const s of [1, -1]) {
    const g = grid(4, 5, false, (u, v, out) => {
      const x = (u - 0.5) * 0.25 * K.bw * (1 + 0.15 * v);
      const y = lerp(0.98, 0.56, v);
      const zz = lerp(ringAt(R, 1.0).zf + 0.04, 0.17, v);
      out.set(x, y, s * (zz + (s < 0 ? 0.01 : 0)) * (1 - 0.25 * (2 * u - 1) ** 2));
    });
    K.addW(g, tab, skirtW(B, 1.0, 0.7), { surf: 'cloth', mat: matCloth, paint: (p, _n2, c) => { const edge = Math.abs(p.x) > 0.105 * K.bw || p.y < 0.6; if (edge) c.lerp(new THREE.Color(GOLD), 0.5); } });
  }
  // emblem on the front panel
  K.addW(new THREE.OctahedronGeometry(0.035, 0), mix(GOLD, 0xffffff, 0.2), skirtW(B, 1.0, 0.7), { surf: 'cloth', s: [0.75, 1.15, 0.12], p: [0, 0.8, 0.165] });
}

// ---------------------------------------------------------------- cape

function buildCape(K: Kit): void {
  const { B, o } = K;
  if (o.cape == null) return;
  const c = o.cape;
  const bw = K.bw;
  const plate = o.armor === 'plate';
  const wTop = (plate ? 0.25 : 0.2) * bw, wBot = (plate ? 0.33 : 0.29) * bw;
  const capePt = (u: number, v: number, out: THREE.Vector3) => {
    const a = (u - 0.5) * 2 * lerp(1.38, 1.05, v);
    const W = lerp(wTop, wBot, Math.pow(v, 0.8));
    const D = lerp(0.15, 0.065, Math.pow(v, 0.6)) + (plate ? 0.02 : 0);
    const zc = lerp(-0.02, -0.085, v) - (plate ? 0.035 : 0);
    const fold = (0.004 + 0.024 * v) * Math.sin(a * 5.5 + 0.7);
    out.set(Math.sin(a) * W, 1.51 - v * 1.1 + (v > 0.99 ? 0.018 * Math.sin(u * 17) : 0), zc - Math.cos(a) * (D + fold));
  };
  K.addW(grid(12, 9, false, capePt), c, capeW(B), {
    surf: 'cloth', mat: matCloth,
    paint: (p, _n2, cc) => cc.multiplyScalar((0.86 + 0.14 * Math.sin((p.x / (0.25 * bw)) * 5.2 + 0.7) * smoothstep(1.4, 0.9, p.y)) * lerp(0.82, 1, smoothstep(1.51, 1.38, p.y))),
  });
  const collar: V3[] = [];
  for (let i = 0; i <= 8; i++) {
    capePt(0.04 + (0.92 * i) / 8, 0.01, _p);
    collar.push([_p.x, _p.y + 0.008, _p.z]);
  }
  K.addW(sweep(collar, 0.014, 5), shade(c, 0.82), rigid(B.chest), { surf: 'cloth' });
  const M: AO = { mat: matMetal, surf: 'metal' };
  const cx = wTop * 0.85;
  for (const s of [-1, 1]) {
    K.addW(new THREE.CylinderGeometry(0.022, 0.022, 0.01, 8), GOLD, rigid(B.chest), { ...M, p: [s * cx, 1.49, -0.03], r: [0.4, 0, s * 0.9] });
  }
  // chain across the chest
  const ch: V3[] = [[-cx, 1.49, -0.02], [-cx * 0.7, 1.465, 0.06], [0, 1.42, 0.13 + (plate ? 0.02 : 0)], [cx * 0.7, 1.465, 0.06], [cx, 1.49, -0.02]];
  K.addW(sweep(ch, 0.0045, 4), shade(GOLD, 0.9), rigid(B.chest), M);
}

// ---------------------------------------------------------------- arms & hands

const ARM: [number, number][] = [[1.51, 0.046], [1.46, 0.056], [1.37, 0.054], [1.27, 0.047], [1.18, 0.042], [1.1, 0.044], [1.0, 0.04], [0.905, 0.031]];
const LEG: [number, number][] = [[0.99, 0.088], [0.88, 0.087], [0.74, 0.076], [0.6, 0.063], [0.5, 0.055], [0.43, 0.057], [0.33, 0.058], [0.24, 0.05], [0.15, 0.043], [0.09, 0.04]];

function profRings(tab: [number, number][], x: number, yTop: number, yBot: number, off: number, k: number, calf = false): Ring[] {
  const ys = [yTop, ...tab.map((t) => t[0]).filter((y) => y < yTop - 0.02 && y > yBot + 0.02), yBot];
  return ys.map((y) => {
    const r = interp(tab, y) * k + off;
    const cz = calf && y < 0.44 && y > 0.18 ? 1.12 : 1;
    return { y, x, rx: r * 0.94, zf: r * 1.02, zb: r * cz };
  });
}

function buildHand(K: Kit, hd: THREE.Bone, side: number, col: number, mat: THREE.Material, surf: SurfaceKind): void {
  const ix = -side; // towards the body centre
  const o: AO = { surf, mat };
  const k = 1.06;
  K.add(hd, ell(0.021 * k, 0.04 * k, 0.041 * k, 6, 4), col, { ...o, p: [-ix * 0.011, -0.034, 0.008] });
  // fingers curled around the grip axis (0, -0.06, z)
  const gy = -0.062;
  const mitt = mat === matMetal;
  const fz = mitt ? [0.03, -0.008] : [0.04, 0.02, 0.0, -0.018];
  const fr = mitt ? [0.0125, 0.0115] : [0.0095, 0.0098, 0.0093, 0.0082];
  for (let f = 0; f < fz.length; f++) {
    const R = 0.027;
    const path: V3[] = [];
    for (const th of [-0.35, 0.75, 1.95]) path.push([-ix * Math.cos(th) * R, gy - Math.sin(th) * R, fz[f]]);
    K.add(hd, sweep(path, (t) => fr[f] * k * (1 - 0.2 * t), 4, mitt ? { flat: [1, 1.5] } : {}), col, o);
  }
  K.add(hd, sweep([[-ix * 0.004, -0.02, 0.04], [ix * 0.014, -0.036, 0.05], [ix * 0.025, -0.06, 0.034]], (t) => 0.0115 * k - 0.003 * t, 5), col, o);
}

function buildArms(K: Kit): void {
  const { B, o } = K;
  const bw = K.bw;
  const lk = 0.86 + 0.14 * bw;
  const plate = o.armor === 'plate', leather = o.armor === 'leather', robe = o.robe;
  const trim = mix(shade(o.tunic, 0.7), 0xc8a868, 0.35);
  const sleeveCol = plate ? shade(o.tunic, 0.6) : o.tunic;
  const M: AO = { mat: matMetal, surf: 'metal' };
  for (const side of [1, -1]) {
    const ua = side > 0 ? B.uaL : B.uaR;
    const fa = side > 0 ? B.faL : B.faR;
    const hd = side > 0 ? B.hdL : B.hdR;
    const x = K.wpos(ua).x;
    const elbowW = yBlend(ua, fa, 1.19, 1.13);
    const r = (y: number) => interp(ARM, y) * lk;
    // deltoid and elbow volumes keep the silhouette when the joints bend
    if (!plate) K.add(ua, ell(0.062 * lk, 0.066 * lk, 0.06 * lk, 7, 5), sleeveCol, { surf: 'cloth', p: [side * 0.006, -0.018, 0] });
    const sleeveEnd = robe || leather ? 1.12 : 0.93;
    K.addW(loft(profRings(ARM, x, 1.51, sleeveEnd, 0.006, lk), 8), sleeveCol, elbowW, { surf: 'cloth' });
    if (!plate) K.add(fa, ell(0.044 * lk, 0.046 * lk, 0.044 * lk, 6, 4), sleeveCol, { surf: 'cloth', p: [0, 0, -0.003] });
    if (sleeveEnd < 1 && plate) {
      // sleeve ends under the gauntlet cuff
    } else if (sleeveEnd < 1) {
      // full sleeve with a cuff
      K.addW(band(x, 0, 0.91, 0.95, r(0.93) * 0.94 + 0.01, r(0.93) + 0.011, r(0.93) + 0.011, 10, 0.004), plate ? shade(o.tunic, 0.45) : trim, rigid(fa), { surf: 'cloth' });
    } else if (robe) {
      K.addW(band(x, 0, 1.1, 1.14, r(1.12) * 0.94 + 0.012, r(1.12) + 0.012, r(1.12) + 0.012, 10), o.tunic, rigid(ua), { surf: 'cloth' });
      // bell sleeve
      const bell: Ring[] = [];
      for (let i = 0; i <= 4; i++) {
        const t = i / 4, y = lerp(1.17, 0.89, t);
        const rr = r(y) + 0.012 + 0.05 * Math.pow(t, 1.5);
        bell.push({ y, x: x + side * 0.006 * t, z: 0.012 * t, rx: rr * 0.94, zf: rr, zb: rr * 1.08 });
      }
      K.addW(loft(bell, 12, { fn: (p, a, i) => { if (i === 4) p.y += 0.012 * Math.sin(a * 2) - 0.015 * Math.max(0, -Math.cos(a)); } }), o.tunic, rigid(fa), { surf: 'cloth', mat: matCloth, paint: (p, _n2, c) => c.multiplyScalar(lerp(1, 0.86, smoothstep(1.1, 0.9, p.y))) });
      const br = r(0.89) + 0.062;
      K.addW(hoop(14, 4, 0.009, (u, out) => { const a = u * TAU; out.set(x + side * 0.006 + Math.sin(a) * br * 0.94, 0.89 + 0.012 * Math.sin(2 * a) - 0.015 * Math.max(0, -Math.cos(a)), 0.012 + Math.cos(a) * br * (Math.cos(a) < 0 ? 1.08 : 1)); }), trim, rigid(fa), { surf: 'cloth' });
    } else {
      // leather: rolled sleeve, bare forearm, bracer
      K.addW(band(x, 0, 1.105, 1.135, r(1.12) * 0.94 + 0.012, r(1.12) + 0.013, r(1.12) + 0.013, 10, 0.006), shade(o.tunic, 0.85), rigid(fa), { surf: 'cloth' });
      K.addW(loft(profRings(ARM, x, 1.16, 0.9, 0, lk), 8), o.skin, rigid(fa), { surf: 'skin' });
      K.addW(loft(profRings(ARM, x, 1.085, 0.925, 0.009, lk), 8), shade(LEATHER, 0.85), rigid(fa), { surf: 'leather' });
      for (const y of [1.06, 0.955]) K.addW(band(x, 0, y - 0.007, y + 0.007, r(y) * 0.94 + 0.012, r(y) + 0.013, r(y) + 0.013, 6, 0.002), shade(LEATHER, 0.55), rigid(fa), { surf: 'leather' });
    }
    if (plate) {
      K.addW(loft(profRings(ARM, x, 1.36, 1.21, 0.014, lk), 8), METAL, rigid(ua), M);
      K.addW(loft(profRings(ARM, x, 1.115, 0.93, 0.013, lk), 8), METAL, rigid(fa), M);
      K.add(fa, ell(0.05, 0.05, 0.05, 7, 5), shade(METAL, 1.05), { ...M, p: [0, 0.002, -0.014] });
      K.add(fa, ell(0.012, 0.042, 0.036, 6, 4), shade(METAL, 0.95), { ...M, p: [side * 0.046, 0, -0.006], r: [0, 0, side * 0.2] });
      // pauldron: dome + lames + rim
      const pr: V3 = [0, 0, side * -0.28];
      K.add(ua, ell(0.105 * lk, 0.078, 0.1 * lk, 8, 5), METAL, { ...M, p: [side * 0.016, 0.022, 0], r: pr });
      for (let i = 0; i < 1; i++) {
        const yy = -0.05 - i * 0.04;
        const rr = (0.095 - i * 0.008) * lk;
        K.add(ua, hoop(10, 3, 0.017, (u, out) => { const a = u * TAU; out.set(Math.sin(a) * rr, yy - 0.012 * side * Math.sin(a), Math.cos(a) * rr * 0.95); }, [0.35, 1]), shade(METAL, 0.92 - i * 0.05), { ...M, p: [side * 0.022, 0, 0] });
      }
      K.add(ua, sweep([[side * 0.0, 0.1, -0.06], [side * 0.03, 0.105, 0], [side * 0.0, 0.1, 0.06]], 0.007, 5), shade(METAL, 0.85), { ...M, r: pr });
      buildHand(K, hd, side, shade(METAL, 0.9), matMetal, 'metal');
      K.add(hd, lathe([[0.036, -0.02], [0.043, 0.01], [0.054, 0.04]], 8), METAL, { ...M, p: [0, 0, 0.004] });
    } else {
      if (leather && o.helmet !== 'hood') {
        // layered shoulder guard
        K.add(ua, ell(0.075 * lk, 0.05, 0.072 * lk, 7, 4), shade(LEATHER, 1.08), { surf: 'leather', p: [side * 0.012, 0.018, 0], r: [0, 0, side * -0.3] });
        K.add(ua, ell(0.07 * lk, 0.04, 0.068 * lk, 7, 4), shade(LEATHER, 0.92), { surf: 'leather', p: [side * 0.02, -0.025, 0], r: [0, 0, side * -0.25] });
      }
      buildHand(K, hd, side, o.skin, matStandard, 'skin');
    }
  }
}

// ---------------------------------------------------------------- legs & feet

function footRings(off: number): RingZ[] {
  return [
    { z: -0.06, y: -0.045, rx: 0.034 + off, yt: 0.026 + off, yb: 0.03 },
    { z: -0.035, y: -0.035, rx: 0.042 + off, yt: 0.045 + off, yb: 0.045 },
    { z: 0.02, y: -0.035, rx: 0.045 + off, yt: 0.045 + off, yb: 0.045 },
    { z: 0.075, y: -0.051, rx: 0.047 + off, yt: 0.029 + off, yb: 0.029 },
    { z: 0.125, y: -0.058, rx: 0.045 + off, yt: 0.022 + off, yb: 0.022 },
    { z: 0.165, y: -0.062, rx: 0.036 + off, yt: 0.017 + off, yb: 0.018 },
  ];
}

function buildLegs(K: Kit): void {
  const { B, o } = K;
  const bw = K.bw;
  const lk = 0.88 + 0.12 * bw;
  const plate = o.armor === 'plate', leather = o.armor === 'leather';
  const M: AO = { mat: matMetal, surf: 'metal' };
  for (const side of [1, -1]) {
    const th = side > 0 ? B.thL : B.thR;
    const sn = side > 0 ? B.snL : B.snR;
    const ft = side > 0 ? B.ftL : B.ftR;
    const x = K.wpos(th).x;
    const r = (y: number) => interp(LEG, y) * lk;
    // pants with folds at the knee and above the boots
    K.addW(loft(profRings(LEG, x, 0.99, plate ? 0.4 : 0.27, 0, lk, true), 8, {
      fn: (p, a) => {
        const k = Math.exp(-(((p.y - 0.47) / 0.05) ** 2)) + 0.8 * Math.exp(-(((p.y - 0.37) / 0.04) ** 2));
        const dx = p.x - x;
        const f = 1 + 0.06 * k * Math.sin(a * 3 + p.y * 60);
        p.x = x + dx * f;
        p.z *= f;
      },
    }), o.pants, yBlend(th, sn, 0.53, 0.44), { surf: 'cloth', paint: (p, _n2, c) => c.multiplyScalar(0.9 + 0.1 * Math.sin(p.y * 70 + Math.atan2(p.x - x, p.z) * 3)) });
    K.add(sn, ell(0.058 * lk, 0.062, 0.06 * lk, 6, 4), o.pants, { surf: 'cloth', p: [0, 0.002, 0.004] });
    if (plate) {
      K.addW(loft(profRings(LEG, x, 0.86, 0.57, 0.013, lk), 8), METAL, rigid(th), M);
      K.add(sn, ell(0.058, 0.06, 0.042, 7, 5), shade(METAL, 1.06), { ...M, p: [0, 0.004, 0.036] });
      K.add(sn, ell(0.012, 0.042, 0.038, 6, 4), shade(METAL, 0.95), { ...M, p: [side * 0.05, 0.004, 0.022] });
      K.addW(loft(profRings(LEG, x, 0.44, 0.1, 0.012, lk, true), 8), METAL, rigid(sn), M);
      K.addW(hoop(10, 3, 0.006, (u, out) => { const a = u * TAU, rr = r(0.44) + 0.014; out.set(x + Math.sin(a) * rr * 0.94, 0.44, Math.cos(a) * rr); }), shade(METAL, 0.8), rigid(sn), M);
      // tassets over the thighs
      for (let i = 0; i < 2; i++) {
        K.add(th, ell(0.07 * lk, 0.05, 0.02, 6, 3), shade(METAL, 0.96 - i * 0.05), { ...M, p: [side * 0.02, 0.0 - i * 0.07, 0.085 * lk - i * 0.004], r: [0.15, side * 0.35, 0] });
      }
      // sabaton
      K.add(ft, loftZ(footRings(0.005), 8, { capBot: true, capTop: true }), shade(METAL, 0.92), { ...M, paint: (p, _n2, c) => c.multiplyScalar(Math.sin(p.z * 120) > 0.6 ? 0.8 : 1) });
    } else {
      // boot: shaft, folded cuff, foot, sole
      const bc = o.boots;
      K.addW(loft(profRings(LEG, x, 0.33, 0.06, 0.007, lk, true), 8), bc, rigid(sn), { surf: 'leather', paint: (p, _n2, c) => c.multiplyScalar(0.85 + 0.15 * smoothstep(0.06, 0.25, p.y)) });
      const cr = r(0.34);
      K.addW(band(x, 0.002, 0.305, 0.365, cr * 0.94 + 0.016, cr * 1.02 + 0.016, cr * 1.12 + 0.016, 10, 0.006), shade(bc, 1.2), rigid(sn), { surf: 'leather' });
      K.add(ft, loftZ(footRings(0), 8, { capBot: true, capTop: true }), bc, { surf: 'leather', paint: (p, n, c) => c.multiplyScalar(0.9 + 0.18 * Math.max(0, n.y)) });
      K.add(ft, loftZ([
        { z: -0.066, y: -0.072, rx: 0.036, yt: 0.009, e: 0.6 },
        { z: 0.02, y: -0.074, rx: 0.048, yt: 0.008, e: 0.6 },
        { z: 0.13, y: -0.073, rx: 0.05, yt: 0.008, e: 0.6 },
        { z: 0.178, y: -0.071, rx: 0.036, yt: 0.008, e: 0.6 },
      ], 6, { capBot: true, capTop: true }), shade(bc, 0.55), { surf: 'leather' });
      if (leather) {
        K.add(sn, ell(0.052, 0.058, 0.03, 6, 4), shade(LEATHER, 1.05), { surf: 'leather', p: [0, 0.0, 0.05] });
        K.addW(band(x, 0, 0.215, 0.23, r(0.22) * 0.94 + 0.012, r(0.22) * 1.02 + 0.012, r(0.22) * 1.12 + 0.012, 8, 0.002), shade(bc, 0.6), rigid(sn), { surf: 'leather' });
      }
    }
  }
}

// ---------------------------------------------------------------- skeleton

function buildSkeleton(K: Kit): void {
  const { B, o } = K;
  const bw = K.bw;
  const C = BONE_COL;
  const bn: AO = { surf: 'bone' };
  const dark = 0x15110d;
  const h = B.head;
  // skull
  const sk = welded(new THREE.SphereGeometry(1, 14, 11));
  const sp = sk.attributes.position as THREE.BufferAttribute;
  const d = new THREE.Vector3();
  for (let i = 0; i < sp.count; i++) {
    d.fromBufferAttribute(sp, i).normalize();
    const low = smoothstep(0.0, -0.9, d.y);
    const front = Math.max(0, d.z);
    const x = d.x * 0.082 * (1 - 0.28 * low * front);
    const y = d.y * 0.092;
    const z = d.z * 0.1 * (d.z < 0 ? 1 - 0.3 * low : 1) - 0.012 * low * (1 - front);
    sp.setXYZ(i, x, 0.14 + y, -0.008 + z);
  }
  sk.computeVertexNormals();
  K.add(h, sk, C, { ...bn, paint: (p, _n2, c) => c.multiplyScalar(0.85 + 0.2 * smoothstep(0.08, 0.22, p.y)) });
  for (const s of [-1, 1]) {
    K.add(h, ell(0.024, 0.022, 0.014, 8, 5), dark, { p: [s * 0.033, 0.128, 0.078] });
    K.add(h, sweep([[s * 0.012, 0.147, 0.085], [s * 0.034, 0.152, 0.083], [s * 0.056, 0.14, 0.066]], 0.0075, 5), C, bn);
    K.add(h, ell(0.02, 0.012, 0.028, 6, 4), shade(C, 0.95), { ...bn, p: [s * 0.058, 0.098, 0.045], r: [0, s * 0.4, 0] });
    if (o.glowEyes != null) K.add(h, ell(0.0085, 0.0085, 0.005, 6, 4), 0xffffff, { p: [s * 0.033, 0.126, 0.086], mat: matEmissive(o.glowEyes, 2.6) });
  }
  K.add(h, ell(0.009, 0.014, 0.006, 5, 4), dark, { p: [0, 0.092, 0.092] });
  K.add(h, ell(0.044, 0.026, 0.038, 8, 5), shade(C, 0.96), { ...bn, p: [0, 0.068, 0.058] });
  for (let i = 0; i < 8; i++) {
    const a = -0.85 + (1.7 * i) / 7;
    K.add(h, new THREE.BoxGeometry(0.009, 0.014, 0.006), 0xece4cc, { p: [Math.sin(a) * 0.04, 0.046, 0.05 + Math.cos(a) * 0.04], r: [0, a, 0] });
    K.add(h, new THREE.BoxGeometry(0.009, 0.012, 0.006), 0xe2d9bf, { p: [Math.sin(a) * 0.038, 0.024, 0.046 + Math.cos(a) * 0.038], r: [0.15, a, 0] });
  }
  K.add(h, sweep([[-0.062, 0.1, -0.005], [-0.058, 0.035, 0.012], [-0.034, 0.012, 0.058], [0, 0.006, 0.08], [0.034, 0.012, 0.058], [0.058, 0.035, 0.012], [0.062, 0.1, -0.005]], 0.011, 6, { flat: [1, 1.5] }), shade(C, 0.94), bn);

  // spine
  for (let i = 0; i < 12; i++) {
    const t = i / 11;
    const y = lerp(0.96, 1.62, t);
    const z = -0.045 - 0.018 * Math.sin(t * Math.PI * 1.4);
    const bone = y < 1.06 ? B.hips : y < 1.25 ? B.spine : y < 1.5 ? B.chest : B.neck;
    const k = 1 - 0.35 * t;
    K.addW(ell(0.022 * k, 0.014, 0.019 * k, 6, 4), C, rigid(bone), { ...bn, p: [0, y, z] });
    K.addW(ell(0.007, 0.011, 0.015, 4, 3), shade(C, 0.92), rigid(bone), { ...bn, p: [0, y - 0.004, z - 0.022 * k], r: [0.4, 0, 0] });
  }
  // ribcage, sternum, clavicles, shoulder blades
  for (let k = 0; k < 5; k++) {
    const y = 0.195 - k * 0.042;
    const w = (0.1 + 0.035 * Math.sin((Math.PI * (k + 1.5)) / 6.5)) * bw;
    for (const s of [-1, 1]) {
      const pts: V3[] = [[s * 0.018, y, -0.07], [s * w * 0.7, y - 0.004, -0.07], [s * w, y - 0.025, 0.0], [s * w * 0.72, y - 0.055, 0.07], [s * 0.026, y - 0.07 + k * 0.006, 0.09]];
      K.add(B.chest, sweep(pts, 0.0078, 4, { flat: [1, 0.55] }), shade(C, 1 - k * 0.02), bn);
    }
  }
  K.add(B.chest, sweep([[0, 0.205, 0.094], [0, 0.11, 0.098], [0, 0.03, 0.09]], (t) => 0.013 - 0.004 * t, 5, { flat: [1, 0.4] }), C, bn);
  for (const s of [-1, 1]) {
    K.add(B.chest, sweep([[s * 0.02, 0.215, 0.088], [s * 0.1, 0.228, 0.07], [s * 0.19 * bw, 0.215, 0.0]], 0.0085, 5), C, bn);
    K.add(B.chest, ell(0.052, 0.064, 0.011, 7, 5), shade(C, 0.94), { ...bn, p: [s * 0.095, 0.15, -0.086], r: [0.1, s * -0.3, s * 0.2] });
  }
  // pelvis
  for (const s of [-1, 1]) {
    K.add(B.hips, ell(0.072, 0.058, 0.026, 8, 5), C, { ...bn, p: [s * 0.08, 0.025, -0.01], r: [0.2, s * 0.55, s * -0.25] });
    K.add(B.hips, sweep([[s * 0.095, -0.03, 0.0], [s * 0.065, -0.075, 0.04], [s * 0.004, -0.078, 0.062]], 0.012, 5), shade(C, 0.96), bn);
  }
  K.add(B.hips, ell(0.04, 0.062, 0.024, 7, 5), shade(C, 0.95), { ...bn, p: [0, -0.005, -0.058], r: [0.3, 0, 0] });

  // limbs
  const knob = (bone: THREE.Bone, p: V3, r: V3) => K.add(bone, ell(r[0], r[1], r[2], 7, 5), C, { ...bn, p });
  for (const side of [1, -1]) {
    const ua = side > 0 ? B.uaL : B.uaR;
    const fa = side > 0 ? B.faL : B.faR;
    const hd = side > 0 ? B.hdL : B.hdR;
    const th = side > 0 ? B.thL : B.thR;
    const sn = side > 0 ? B.snL : B.snR;
    const ft = side > 0 ? B.ftL : B.ftR;
    const ix = -side;
    knob(ua, [0, 0.002, 0], [0.028, 0.028, 0.028]);
    K.add(ua, sweep([[0, -0.01, 0], [0, -0.14, 0.004], [0, -0.265, 0]], (t) => 0.013 + 0.008 * Math.abs(2 * t - 1) ** 3, 6), C, bn);
    knob(ua, [0, -0.272, 0], [0.026, 0.017, 0.02]);
    knob(fa, [0, 0.008, -0.014], [0.014, 0.018, 0.014]);
    for (const dx of [-0.011, 0.011]) K.add(fa, sweep([[dx, -0.01, 0], [dx * 0.8, -0.12, 0.003], [-dx * 0.3, -0.235, 0]], (t) => 0.008 + 0.004 * Math.abs(2 * t - 1) ** 3, 5), C, bn);
    K.add(hd, ell(0.022, 0.017, 0.02, 6, 4), C, { ...bn, p: [0, -0.02, 0.004] });
    const fz = [0.032, 0.014, -0.004, -0.02];
    for (let f = 0; f < 4; f++) {
      const path: V3[] = [[-ix * 0.004, -0.028, fz[f] * 0.6]];
      for (const t of [-0.35, 0.45, 1.3, 2.0]) path.push([-ix * Math.cos(t) * 0.026, -0.062 - Math.sin(t) * 0.026, fz[f]]);
      K.add(hd, sweep(path, 0.005, 4), C, bn);
    }
    K.add(hd, sweep([[0, -0.02, 0.025], [ix * 0.014, -0.036, 0.042], [ix * 0.024, -0.056, 0.032]], 0.006, 4), C, bn);
    // legs
    knob(th, [ix * 0.022, 0.012, 0], [0.026, 0.026, 0.026]);
    K.add(th, sweep([[ix * 0.02, 0.008, 0], [0, -0.04, 0.004], [0, -0.2, 0.012], [0, -0.395, 0]], (t) => 0.016 + 0.008 * Math.abs(2 * t - 1) ** 4, 6), C, bn);
    knob(th, [0, -0.405, 0], [0.032, 0.02, 0.026]);
    knob(sn, [0, 0.01, 0.032], [0.016, 0.02, 0.01]);
    K.add(sn, sweep([[0, -0.012, 0.004], [0, -0.2, 0.006], [0, -0.38, 0]], (t) => 0.014 + 0.01 * Math.max(0, 1 - t * 4) + 0.004 * Math.max(0, t * 4 - 3), 6), C, bn);
    K.add(sn, sweep([[side * 0.022, -0.03, -0.008], [side * 0.02, -0.36, -0.004]], 0.006, 4), shade(C, 0.95), bn);
    knob(ft, [0, -0.04, -0.01], [0.026, 0.024, 0.036]);
    knob(ft, [0, -0.06, -0.045], [0.018, 0.018, 0.02]);
    for (let f = 0; f < 4; f++) {
      const xx = (f - 1.5) * 0.014;
      K.add(ft, sweep([[xx * 0.6, -0.05, 0.02], [xx, -0.066, 0.09], [xx * 1.1, -0.074, 0.14]], 0.006 - f * 0.0006, 4), C, bn);
    }
  }
  // rusty pauldron and a tattered loincloth
  K.add(B.uaL, ell(0.078, 0.05, 0.075, 9, 6), 0x6a5444, { mat: matMetal, surf: 'metal', p: [0.014, 0.02, 0], r: [0, 0, -0.32] });
  K.add(B.chest, sweep([[0.21 * bw, 0.2, 0.05], [0.0, 0.08, 0.1], [-0.12, -0.04, 0.1]], 0.008, 4, { flat: [1, 0.35] }), 0x3a2a1e, { surf: 'leather' });
  K.addW(hoop(16, 4, 0.01, (u, out) => { const a = u * TAU; out.set(Math.sin(a) * 0.1 * bw, 0.985 - 0.012 * Math.cos(a), Math.cos(a) * 0.07); }), o.belt, rigid(B.hips), { surf: 'leather' });
  for (const s of [1, -1]) {
    const g = grid(4, 4, false, (u, v, out) => {
      const x = (u - 0.5) * 0.17 * (1 - 0.15 * v) * bw;
      const rag = v > 0.99 ? 0.05 * Math.abs(Math.sin(u * 9.3 + s)) : 0;
      out.set(x, lerp(0.99, 0.66, v) + rag, s * (0.074 + 0.03 * v) * (1 - 0.3 * (2 * u - 1) ** 2));
    });
    K.addW(g, s > 0 ? o.pants : shade(o.pants, 0.85), skirtW(B, 1.0, 0.7), { surf: 'cloth', mat: matCloth, paint: (p, _n2, c) => c.multiplyScalar(lerp(1, 0.7, smoothstep(0.85, 0.66, p.y))) });
  }
}

// ---------------------------------------------------------------- weapons

interface WeaponModel {
  group: THREE.Group;
  tip: THREE.Vector3;
  string?: { a: THREE.Mesh; b: THREE.Mesh; top: THREE.Vector3; bottom: THREE.Vector3; rest: THREE.Vector3 };
}

function mb(b: ModelBuilder, geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, o: AO = {}): void {
  const g = colored(geo, color, 0, 1, o.surf ?? 'plain');
  xform(g, o);
  if (o.paint) paint(g, o.paint);
  b.addColored(g, o.mat ?? matStandard);
}

/** Beveled blade along +z with a fuller and an ogive point. Hard edges at the bevels. */
function bladeGeo(len: number, hw0: number, hw1: number, ht: number, tipLen: number, fullerEnd: number): THREE.BufferGeometry {
  const P: [number, number][] = [[1, 0], [0.45, 1], [0.22, 1], [0.1, 0.5], [-0.1, 0.5], [-0.22, 1], [-0.45, 1], [-1, 0], [-0.45, -1], [-0.22, -1], [-0.1, -0.5], [0.1, -0.5], [0.22, -1], [0.45, -1]];
  const n = P.length;
  const zs = [0, 0.2, 0.4, 0.55, 0.7];
  const tz = 1 - tipLen / len;
  for (let i = 0; i <= 4; i++) zs.push(lerp(tz, 1, i / 4));
  const pos: number[] = [], idx: number[] = [];
  for (const zz of zs) {
    const s = zz > tz ? (zz - tz) / (1 - tz) : 0;
    const hw = lerp(hw0, hw1, zz) * Math.pow(Math.max(0, 1 - s * s), 0.55);
    const th = ht * Math.pow(1 - s, 0.6);
    const ff = smoothstep(fullerEnd - 0.08, fullerEnd, zz);
    for (const [px, py] of P) {
      const yy = Math.abs(py) === 0.5 ? Math.sign(py) * lerp(0.5, 1, ff) : py;
      pos.push(px * hw, yy * th, zz * len);
    }
  }
  for (let i = 0; i < zs.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * n + j, b = i * n + ((j + 1) % n), c = a + n, d = b + n;
      idx.push(a, b, c, b, d, c);
    }
  }
  const ci = pos.length / 3;
  pos.push(0, 0, 0);
  for (let j = 0; j < n; j++) idx.push(ci, (j + 1) % n, j);
  const g = orient(indexed(pos, idx));
  return g.toNonIndexed();
}

function gripGeo(z0: number, z1: number, r: number, step = 0.013): THREE.BufferGeometry {
  const prof: [number, number][] = [];
  const n = Math.max(2, Math.round((z1 - z0) / step));
  for (let i = 0; i <= n; i++) prof.push([r + (i % 2 ? 0.0018 : 0) - (i === 0 || i === n ? 0.001 : 0), lerp(z0, z1, i / n)]);
  return lathe(prof, 8).rotateX(Math.PI / 2);
}

function guardGeo(w: number, curl: number, r: number): THREE.BufferGeometry {
  const pts: V3[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6, x = (t - 0.5) * w;
    pts.push([x, 0, curl * (2 * t - 1) ** 2]);
  }
  return sweep(pts, (t) => r * (0.8 + 0.45 * Math.abs(2 * t - 1) ** 3), 6, { flat: [0.7, 1] });
}

function buildWeapon(kind: WeaponKind, tint?: number): WeaponModel | null {
  if (kind === 'none') return null;
  const b = new ModelBuilder();
  b.aoHeight = 0;
  const wood = 0x5a3e28;
  const leather = 0x3b2618;
  const M: AO = { mat: matMetal, surf: 'metal' };
  let tip = new THREE.Vector3(0, 0, 1);
  let string: WeaponModel['string'];
  const steel = tint ?? 0xc3c7cb;
  const bladePaint = (hw: number): Paint => (p, _n2, c) => {
    const ax = Math.abs(p.x) / hw;
    c.multiplyScalar(ax > 0.62 ? 1.22 : ax < 0.16 ? 0.78 : 1);
  };
  switch (kind) {
    case 'sword': {
      mb(b, gripGeo(-0.085, 0.095, 0.0155), leather, { surf: 'leather' });
      mb(b, lathe([[0.001, -0.142], [0.018, -0.136], [0.026, -0.12], [0.024, -0.104], [0.013, -0.092], [0.011, -0.084]], 10).rotateX(Math.PI / 2), shade(GOLD, 0.85), M);
      mb(b, guardGeo(0.22, 0.022, 0.009), shade(GOLD, 0.8), { ...M, p: [0, 0, 0.102] });
      mb(b, new THREE.BoxGeometry(0.042, 0.03, 0.034), shade(GOLD, 0.75), { ...M, p: [0, 0, 0.104] });
      for (const s of [-1, 1]) mb(b, ell(0.012, 0.012, 0.012, 6, 4), shade(GOLD, 0.9), { ...M, p: [s * 0.112, 0, 0.126] });
      mb(b, bladeGeo(0.905, 0.026, 0.019, 0.0055, 0.15, 0.62), steel, { ...M, p: [0, 0, 0.118], paint: bladePaint(0.026) });
      tip = new THREE.Vector3(0, 0, 1.02);
      break;
    }
    case 'dagger': {
      mb(b, gripGeo(-0.05, 0.062, 0.0135, 0.012), leather, { surf: 'leather' });
      mb(b, lathe([[0.001, -0.08], [0.014, -0.074], [0.017, -0.062], [0.01, -0.052]], 8).rotateX(Math.PI / 2), shade(GOLD, 0.8), M);
      mb(b, guardGeo(0.11, 0.012, 0.0075), shade(GOLD, 0.8), { ...M, p: [0, 0, 0.068] });
      mb(b, bladeGeo(0.325, 0.019, 0.012, 0.0048, 0.09, 0.5), steel, { ...M, p: [0, 0, 0.075], paint: bladePaint(0.019) });
      tip = new THREE.Vector3(0, 0, 0.4);
      break;
    }
    case 'greatsword': {
      mb(b, gripGeo(-0.22, 0.12, 0.017), leather, { surf: 'leather' });
      mb(b, lathe([[0.001, -0.275], [0.024, -0.266], [0.034, -0.245], [0.03, -0.228], [0.016, -0.218]], 10).rotateX(Math.PI / 2), shade(METAL, 0.7), M);
      mb(b, guardGeo(0.42, -0.04, 0.012), shade(METAL, 0.65), { ...M, p: [0, 0, 0.13] });
      mb(b, new THREE.BoxGeometry(0.06, 0.04, 0.045), shade(METAL, 0.6), { ...M, p: [0, 0, 0.13] });
      for (const s of [-1, 1]) mb(b, new THREE.ConeGeometry(0.014, 0.04, 4), shade(steel, 0.8), { ...M, p: [s * 0.045, 0, 0.27], r: [0, 0, s * Math.PI / 2], s: [1, 1, 0.4] });
      mb(b, bladeGeo(1.33, 0.04, 0.03, 0.0085, 0.2, 0.65), steel, { ...M, p: [0, 0, 0.15], paint: bladePaint(0.04) });
      tip = new THREE.Vector3(0, 0, 1.48);
      break;
    }
    case 'axe': {
      mb(b, sweep([[0, 0, -0.17], [0, 0.006, 0.1], [0, 0.012, 0.4], [0, 0.006, 0.68]], (t) => 0.021 + 0.004 * t, 7), wood, { surf: 'wood' });
      mb(b, gripGeo(-0.15, 0.02, 0.025, 0.012), leather, { surf: 'leather' });
      mb(b, gripGeo(0.46, 0.52, 0.025, 0.012), leather, { surf: 'leather' });
      // bearded head: a lens-shaped loft outwards (−y) from the eye to the edge
      const rings: Ring[] = [];
      for (let i = 0; i <= 6; i++) {
        const u = i / 6;
        const z0 = 0.548 - 0.13 * Math.pow(u, 1.7), z1 = 0.62 + 0.075 * Math.pow(u, 1.9);
        rings.push({ y: -0.02 - u * 0.17, rx: lerp(0.016, 0.0018, Math.pow(u, 0.8)), zf: (z1 - z0) / 2, z: (z0 + z1) / 2, e: 0.7 });
      }
      const head = loft(rings, 12, { fn: (p, _a, i) => { if (i >= 5) { const t = (p.z - 0.565) / 0.16; p.y -= 0.02 * (1 - t * t) * (i === 6 ? 1 : 0.6); } } });
      mb(b, head, steel, { ...M, paint: (p, _n2, c) => c.multiplyScalar(p.y < -0.16 ? 1.25 : 0.92) });
      mb(b, lathe([[0.03, 0.53], [0.032, 0.56], [0.032, 0.62], [0.03, 0.64]], 10).rotateX(Math.PI / 2), shade(METAL, 0.62), { ...M, p: [0, 0.006, 0] });
      mb(b, new THREE.BoxGeometry(0.03, 0.04, 0.05), shade(METAL, 0.62), { ...M, p: [0, 0.045, 0.585] });
      tip = new THREE.Vector3(0, -0.2, 0.585);
      break;
    }
    case 'staff': {
      const pts: V3[] = [];
      for (let k = 0; k <= 7; k++) {
        const z = lerp(-0.75, 0.98, k / 7);
        pts.push([0.009 * Math.sin(k * 1.7), 0.008 * Math.cos(k * 2.3), z]);
      }
      mb(b, sweep(pts, (t) => 0.022 + 0.006 * t + 0.003 * Math.sin(t * 23), 7), wood, { surf: 'wood' });
      mb(b, gripGeo(-0.06, 0.13, 0.031, 0.014), leather, { surf: 'leather' });
      mb(b, lathe([[0.031, 0.93], [0.035, 0.95], [0.035, 0.975], [0.03, 0.99]], 10).rotateX(Math.PI / 2), shade(METAL, 0.7), M);
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * TAU;
        const c = Math.cos(a), s = Math.sin(a);
        const c2 = Math.cos(a + 0.6), s2 = Math.sin(a + 0.6);
        mb(b, sweep([[c * 0.02, s * 0.02, 0.97], [c * 0.055, s * 0.055, 1.06], [c2 * 0.05, s2 * 0.05, 1.14], [c2 * 0.016, s2 * 0.016, 1.2]], (t) => 0.012 - 0.008 * t, 5), shade(wood, 0.85), { surf: 'wood' });
      }
      mb(b, new THREE.OctahedronGeometry(0.045, 0), 0xffffff, { p: [0, 0, 1.1], s: [0.85, 0.85, 1.55], mat: matEmissive(tint ?? 0x8f7bff, 2.2) });
      tip = new THREE.Vector3(0, 0, 1.12);
      break;
    }
    case 'torch': {
      mb(b, sweep([[0, 0, -0.12], [0, 0.004, 0.2], [0, 0, 0.47]], (t) => 0.019 + 0.008 * t, 7), wood, { surf: 'wood' });
      const prof: [number, number][] = [];
      for (let i = 0; i <= 8; i++) {
        const t = i / 8;
        prof.push([0.028 + 0.016 * Math.sin(Math.PI * Math.min(1, t * 1.1)) + (i % 2 ? 0.003 : 0), lerp(0.44, 0.585, t)]);
      }
      mb(b, lathe(prof, 9).rotateX(Math.PI / 2), 0x2a1f18, { surf: 'cloth' });
      for (const z of [0.43, 0.47]) mb(b, lathe([[0.032, z - 0.006], [0.034, z], [0.032, z + 0.006]], 9).rotateX(Math.PI / 2), 0x4a4440, M);
      mb(b, ell(0.042, 0.042, 0.034, 7, 5), 0xffffff, { p: [0, 0, 0.585], mat: matEmissive(tint ?? 0xff8a2a, 2.5) });
      tip = new THREE.Vector3(0, 0, 0.62);
      break;
    }
    case 'bow': {
      const wood2 = tint ?? 0x6b4a2c;
      const L = 0.72;
      const pts: V3[] = [];
      for (let i = 0; i <= 12; i++) {
        const u = -1 + (2 * i) / 12;
        const au = Math.abs(u);
        pts.push([0, 0.16 * u * u - 0.07 * smoothstep(0.78, 1, au) * (au - 0.78) * 4, u * L]);
      }
      mb(b, sweep(pts, (t) => 0.0175 - 0.0095 * Math.abs(2 * t - 1) ** 0.9, 6, { flat: [1, 0.62] }), wood2, { surf: 'wood' });
      mb(b, gripGeo(-0.08, 0.08, 0.021, 0.012), leather, { surf: 'leather', s: [1, 1.15, 1] });
      for (const s of [-1, 1]) mb(b, ell(0.009, 0.009, 0.022, 5, 4), 0xe0d6bc, { surf: 'bone', p: [0, pts[s > 0 ? 12 : 0][1], s * (L - 0.01)] });
      const top = new THREE.Vector3(...pts[12]).add(new THREE.Vector3(0, 0.003, -0.015));
      const bottom = new THREE.Vector3(...pts[0]).add(new THREE.Vector3(0, 0.003, 0.015));
      const rest = new THREE.Vector3(0, top.y, 0);
      const sg = new THREE.BoxGeometry(0.005, 0.005, 1);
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
  const R = 0.33;
  const M: AO = { mat: matMetal, surf: 'metal' };
  const dome = (y: number, z: number) => 0.035 * (1 - (y * y + z * z) / (R * R));
  // planks: strips aligned with the board seams so each board gets a crisp tone
  const planks = 6;
  const pos: number[] = [];
  const tones = [0x6a4a30, 0x5d3f28, 0x704e33, 0x62452c, 0x6c4b2f, 0x5a3d27];
  const rows = 8;
  for (let p = 0; p < planks; p++) {
    const z0 = -R + (2 * R * p) / planks, z1 = -R + (2 * R * (p + 1)) / planks;
    const h0 = Math.sqrt(Math.max(0, R * R - z0 * z0)), h1 = Math.sqrt(Math.max(0, R * R - z1 * z1));
    for (let i = 0; i < rows; i++) {
      const v0 = -1 + (2 * i) / rows, v1 = -1 + (2 * (i + 1)) / rows;
      const q = [[z0, v0 * h0], [z1, v0 * h1], [z1, v1 * h1], [z0, v1 * h0]];
      for (const k of [0, 1, 2, 0, 2, 3]) {
        const [z, y] = q[k];
        pos.push(0.018 + dome(y, z), y, z);
      }
    }
  }
  const face = new THREE.BufferGeometry();
  face.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  const fg = welded(face);
  orient(fg, new THREE.Vector3(-1, 0, 0));
  const fc = colored(fg, 0xffffff, 0, 1, 'wood');
  // plank tones per triangle (by centroid) so the board seams stay crisp
  {
    const fp = fc.attributes.position, fcol = fc.attributes.color as THREE.BufferAttribute;
    const tc = new THREE.Color();
    for (let i = 0; i < fp.count; i += 3) {
      const z = (fp.getZ(i) + fp.getZ(i + 1) + fp.getZ(i + 2)) / 3;
      const k = Math.min(planks - 1, Math.max(0, Math.floor(((z + R) / (2 * R)) * planks)));
      tc.set(tones[k]);
      for (let v = 0; v < 3; v++) fcol.setXYZ(i + v, tc.r, tc.g, tc.b);
    }
  }
  b.addColored(fc, matStandard);
  mb(b, new THREE.CircleGeometry(R, 20).rotateY(-Math.PI / 2), 0x4a3420, { surf: 'wood', p: [-0.004, 0, 0] });
  mb(b, new THREE.CylinderGeometry(R, R, 0.024, 20, 1, true).rotateZ(Math.PI / 2), 0x4e3824, { surf: 'wood', p: [0.006, 0, 0] });
  mb(b, new THREE.TorusGeometry(R, 0.018, 5, 28).rotateY(Math.PI / 2), 0x5a5550, { ...M, s: [1.4, 1, 1], p: [0.012, 0, 0] });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * TAU;
    mb(b, ell(0.008, 0.008, 0.008, 5, 3), 0x8a8780, { ...M, p: [0.024 + dome(Math.cos(a) * 0.29, Math.sin(a) * 0.29), Math.cos(a) * 0.29, Math.sin(a) * 0.29] });
  }
  // painted emblem: a sun-wheel ring with rays
  const ex = (y: number, z: number) => 0.0195 + dome(y, z);
  const back = new THREE.Vector3(-1, 0, 0);
  mb(b, orient(grid(32, 1, true, (u, v, out) => { const a = u * TAU, rr = lerp(0.2, 0.245, v); out.set(ex(Math.cos(a) * rr, Math.sin(a) * rr), Math.cos(a) * rr, Math.sin(a) * rr); }), back), tint, { surf: 'plain' });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + Math.PI / 8;
    const ca = Math.cos(a), sa = Math.sin(a);
    mb(b, orient(grid(1, 3, false, (u, v, out) => {
      const rr = lerp(0.07, 0.2, v), hw = lerp(0.026, 0.006, v) * (u * 2 - 1);
      const y = ca * rr - sa * hw, z = sa * rr + ca * hw;
      out.set(ex(y, z), y, z);
    }), back), tint, { surf: 'plain' });
  }
  // boss
  mb(b, lathe([[0.085, 0], [0.08, 0.008], [0.062, 0.03], [0.035, 0.05], [0.0, 0.056]], 14).rotateZ(-Math.PI / 2), 0x8a8780, { ...M, p: [0.05, 0, 0] });
  mb(b, new THREE.BoxGeometry(0.03, 0.2, 0.05), 0x3b2618, { surf: 'leather', p: [-0.03, 0, 0] });
  const g = b.build('shield');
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
    const sf = softness(o);
    B = makeBones(rb, o.bulk, sf);
    const K = new Kit(rb, B, o);
    if (o.skeleton) {
      buildSkeleton(K);
    } else {
      const R = torsoRings(o.bulk, sf);
      const H = new Head(0.097 - 0.004 * sf, 0.13 - 0.003 * sf, 0.112 - 0.003 * sf, sf);
      buildTorso(K, R);
      buildHead(K, H);
      buildHeadwear(K, H);
      buildArms(K);
      buildLegs(K);
    }
    buildCape(K);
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
    // skirt panels: the front follows the forward thigh, the back the trailing one
    const kS = o.robe ? 0.6 : 0.9;
    B.skirtF.rotation.set(Math.min(0, c.lLx, c.lRx) * kS, 0, 0);
    B.skirtB.rotation.set(Math.max(0, c.lLx, c.lRx) * kS * 0.8, 0, 0);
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
