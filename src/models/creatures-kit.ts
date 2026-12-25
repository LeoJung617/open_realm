// Shared toolkit of the creature models (wolves, deer, boar, troll, spider, bat, lurker, hound, crow).
// Soft-skinned rig builder (vertices blend between bones at joints, per-vertex colour patterns),
// lofted bodies, sculpted fur tufts / crystal shards / bone shafts, a two-bone leg IK that keeps
// feet planted, and the quadruped skeleton with its gait + action animator.
// Everything is tuned for the 360-line pixel-art picture: bold masses, few large clumps, big motion.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SURF, matStandard, type SurfaceKind } from './materials';
import { damp, sampleKeys, type Pose } from './rig';
import { fbm3, smoothstep, sweep, xform, type V3, type XForm } from './util';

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

export type ActKeys = Partial<Record<BeastAction, [number, Pose][]>>;

// ------------------------------------------------------------------ small helpers

export const C = (hex: number): THREE.Color => new THREE.Color(hex);
export const V = (x: number, y: number, z: number): THREE.Vector3 => new THREE.Vector3(x, y, z);
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const clamp = (x: number, a: number, b: number): number => (x < a ? a : x > b ? b : x);
/** 0..1 bump centred on c with half-width w (smooth). */
export const bump = (x: number, c: number, w: number): number => Math.exp(-((x - c) * (x - c)) / (w * w));
export function noise01(p: THREE.Vector3, f: number, seed: number): number {
  return fbm3(p.x * f, p.y * f, p.z * f, seed, 2);
}
/** Wraps an angle to (-π, π]. */
export const wrapPi = (a: number): number => (a > Math.PI ? a - 2 * Math.PI : a);

// ------------------------------------------------------------------ soft-skinned rig builder

export type BoneW = [THREE.Bone, number][];
/** Skin weights for a vertex at bind-pose position p (s = loft station parameter, if any). */
export type WFn = (p: THREE.Vector3, s: number) => BoneW;
/** Vertex colour from position, normal and loft parameter. */
export type ColFn = (p: THREE.Vector3, n: THREE.Vector3, s: number, out: THREE.Color) => void;

export interface SoftOpts extends XForm {
  color: THREE.ColorRepresentation | ColFn;
  surf?: SurfaceKind;
  mat?: THREE.Material;
  /** skin weights (default: rigid to the part's bone) */
  w?: WFn;
  /** evaluate `color` in the part's own space (before p/r/s and the bone transform) */
  localColor?: boolean;
}

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Color();

/**
 * Builds one SkinnedMesh per material from parts that may blend between several bones (smooth
 * joints) and carry per-vertex colour functions. Parts keep their index: smooth parts share
 * vertices, flat-shaded parts (crystals) bring their own split vertices.
 */
export class SoftRig {
  readonly bones: THREE.Bone[] = [];
  root: THREE.Bone | null = null;
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private dirty = true;

  bone(name: string, parent: THREE.Bone | null, pos: V3): THREE.Bone {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(pos[0], pos[1], pos[2]);
    if (parent) parent.add(b);
    else this.root = b;
    this.bones.push(b);
    this.dirty = true;
    return b;
  }

  /** Adds a part authored in `bone` local space (null = rig/bind space; then `w` is required). */
  add(bone: THREE.Bone | null, geo: THREE.BufferGeometry, o: SoftOpts): this {
    if (this.dirty && this.root) {
      this.root.updateMatrixWorld(true);
      this.dirty = false;
    }
    if (!geo.index) {
      const idx: number[] = [];
      for (let i = 0; i < geo.attributes.position.count; i++) idx.push(i);
      geo.setIndex(idx);
    }
    if (!geo.attributes.normal) geo.computeVertexNormals();
    for (const name of Object.keys(geo.attributes)) if (name !== 'position' && name !== 'normal' && name !== 'aS') geo.deleteAttribute(name);
    const n = geo.attributes.position.count;
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const nor = geo.attributes.normal as THREE.BufferAttribute;
    const sAttr = geo.getAttribute('aS') as THREE.BufferAttribute | undefined;
    const col = new Float32Array(n * 3);
    const paint = () => {
      const fn = typeof o.color === 'function' ? o.color : null;
      if (!fn) _c.set(o.color as THREE.ColorRepresentation);
      for (let i = 0; i < n; i++) {
        if (fn) {
          _v.fromBufferAttribute(pos, i);
          _n.fromBufferAttribute(nor, i);
          fn(_v, _n, sAttr ? sAttr.getX(i) : 0, _c);
        }
        col[i * 3] = _c.r; col[i * 3 + 1] = _c.g; col[i * 3 + 2] = _c.b;
      }
    };
    if (o.localColor) paint();
    if (o.p || o.r || o.s) xform(geo, o);
    if (bone) geo.applyMatrix4(bone.matrixWorld);
    if (!o.localColor) paint();
    const si = new Uint16Array(n * 4);
    const sw = new Float32Array(n * 4);
    const bi = new Map<THREE.Bone, number>();
    const idx = (b: THREE.Bone) => {
      let k = bi.get(b);
      if (k === undefined) bi.set(b, (k = this.bones.indexOf(b)));
      return k;
    };
    if (!o.w) {
      if (!bone) throw new Error('SoftRig.add: a part in rig space needs weights');
      const k = idx(bone);
      for (let i = 0; i < n; i++) { si[i * 4] = k; sw[i * 4] = 1; }
    } else {
      for (let i = 0; i < n; i++) {
        _v.fromBufferAttribute(pos, i);
        const ws = o.w(_v, sAttr ? sAttr.getX(i) : 0);
        const cnt = Math.min(4, ws.length);
        let tot = 0;
        for (let k = 0; k < cnt; k++) tot += ws[k][1];
        for (let k = 0; k < cnt; k++) {
          si[i * 4 + k] = idx(ws[k][0]);
          sw[i * 4 + k] = ws[k][1] / (tot || 1);
        }
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('surf', new THREE.BufferAttribute(new Float32Array(n).fill(SURF[o.surf ?? 'plain']), 1));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    geo.deleteAttribute('aS');
    geo.clearGroups();
    const mat = o.mat ?? matStandard;
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(geo);
    return this;
  }

  build(boundsCenter: V3, boundsRadius: number): { meshes: THREE.SkinnedMesh[]; skeleton: THREE.Skeleton; root: THREE.Bone } {
    if (!this.root) throw new Error('rig has no bones');
    this.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(this.bones);
    const meshes: THREE.SkinnedMesh[] = [];
    const sphere = new THREE.Sphere(new THREE.Vector3(...boundsCenter), boundsRadius);
    for (const [mat, geos] of this.parts) {
      const g = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      if (!g) throw new Error('SoftRig: incompatible attributes');
      if (geos.length > 1) for (const x of geos) x.dispose();
      const m = new THREE.SkinnedMesh(g, mat);
      m.name = mat.name || 'part';
      m.bind(skeleton, new THREE.Matrix4());
      m.castShadow = true;
      m.receiveShadow = true;
      m.boundingSphere = sphere.clone();
      meshes.push(m);
    }
    this.parts.clear();
    return { meshes, skeleton, root: this.root };
  }
}

/** Wraps a built rig into the public BeastRig (root → scaler → bones + meshes). */
export function finishRig(rb: SoftRig, scale: number, height: number, length: number, animate: (dt: number, a: BeastAnim) => void, name: string, bounds?: { center: V3; radius: number }): BeastRig {
  const root = new THREE.Group();
  root.name = name;
  const scaler = new THREE.Group();
  scaler.scale.setScalar(scale);
  root.add(scaler);
  const res = rb.build(bounds?.center ?? [0, height * 0.5, 0], bounds?.radius ?? Math.max(height, length) * 0.95);
  scaler.add(res.root);
  for (const m of res.meshes) scaler.add(m);
  // the game gives speeds in world metres a second; the gait runs in the model's own units
  const local: BeastAnim = { speed: 0, action: 'idle', actionT: 0 };
  const update = (dt: number, a: BeastAnim): void => {
    local.speed = a.speed / scale; local.action = a.action; local.actionT = a.actionT;
    animate(dt, local);
  };
  (update as unknown as { setPhase?: unknown }).setPhase = (animate as unknown as { setPhase?: unknown }).setPhase;
  const rig: BeastRig = {
    root,
    height: height * scale,
    length: length * scale,
    update,
    dispose() {
      for (const m of res.meshes) m.geometry.dispose();
      res.skeleton.dispose();
      root.removeFromParent();
    },
  };
  rig.update(0.016, { speed: 0, action: 'idle', actionT: 0 });
  return rig;
}

/** Bind-space position of a bone (bones are at rest while building). */
export function bpos(b: THREE.Bone): THREE.Vector3 {
  b.updateWorldMatrix(true, false);
  return new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);
}

/** Piecewise skin weights along a scalar coordinate: knots [bone, coord] sorted ascending. */
export function chain(coord: (p: THREE.Vector3, s: number) => number, knots: [THREE.Bone, number][]): WFn {
  return (p, s) => {
    const c = coord(p, s);
    if (c <= knots[0][1]) return [[knots[0][0], 1]];
    for (let i = 0; i < knots.length - 1; i++) {
      const [ba, ca] = knots[i], [bb, cb] = knots[i + 1];
      if (c <= cb) {
        if (ba === bb) return [[ba, 1]];
        const t = smoothstep(ca, cb, c);
        return [[ba, 1 - t], [bb, t]];
      }
    }
    return [[knots[knots.length - 1][0], 1]];
  };
}
export const fixedW = (w: BoneW): WFn => () => w;
export const rigid = (b: THREE.Bone): WFn => fixedW([[b, 1]]);

// ------------------------------------------------------------------ lofted shapes

/** Cross-section station: center, half width (top / bottom half), height above / below center. */
export interface St {
  c: V3;
  w: number;
  up: number;
  dn: number;
  wb?: number;
  /** superellipse exponent (2 = ellipse, higher = boxier) */
  n?: number;
}

function cr(a: number, b: number, c: number, d: number, t: number): number {
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
}
function spow(v: number, e: number): number {
  return Math.sign(v) * Math.pow(Math.abs(v), e);
}

export type ShapeFn = (s: number, th: number) => number;

/**
 * Smooth tube through cross-section stations (Catmull-Rom between them). Section frame: S = the
 * `side` reference made perpendicular to the path, U = T × S ("up" of the section). Angle th:
 * 0 = +U, π/2 = +S, π = −U. Station parameter s runs 0..stations-1.
 */
export class Loft {
  constructor(readonly st: St[], readonly side: V3 = [1, 0, 0]) {}

  private val(s: number, f: (x: St) => number): number {
    const st = this.st, L = st.length;
    const i = Math.max(0, Math.min(L - 2, Math.floor(s)));
    const t = Math.min(1, Math.max(0, s - i));
    return cr(f(st[Math.max(0, i - 1)]), f(st[i]), f(st[i + 1]), f(st[Math.min(L - 1, i + 2)]), t);
  }

  center(s: number, out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(this.val(s, (x) => x.c[0]), this.val(s, (x) => x.c[1]), this.val(s, (x) => x.c[2]));
  }

  frame(s: number): { c: THREE.Vector3; T: THREE.Vector3; U: THREE.Vector3; S: THREE.Vector3 } {
    const max = this.st.length - 1;
    const c = this.center(s);
    const a = this.center(Math.max(0, s - 0.02)), b = this.center(Math.min(max, s + 0.02));
    const T = b.sub(a).normalize();
    const S0 = new THREE.Vector3(...this.side);
    const U = new THREE.Vector3().crossVectors(T, S0).normalize();
    const S = new THREE.Vector3().crossVectors(U, T).normalize();
    return { c, T, U, S };
  }

  /** Section offset (in S/U units) at angle th, before the shape multiplier. */
  private section(s: number, th: number): [number, number] {
    const w = this.val(s, (x) => x.w), wb = this.val(s, (x) => x.wb ?? x.w);
    const up = this.val(s, (x) => x.up), dn = this.val(s, (x) => x.dn);
    const e = 2 / this.val(s, (x) => x.n ?? 2);
    const sx = Math.sin(th), cy = Math.cos(th);
    const hw = wb + (w - wb) * (cy + 1) * 0.5;
    return [spow(sx, e) * hw, spow(cy, e) * (cy >= 0 ? up : dn)];
  }

  /** Surface point at (s, th), optionally pushed out along the section's radial direction. */
  point(s: number, th: number, push = 0, shape?: ShapeFn): { p: THREE.Vector3; n: THREE.Vector3 } {
    const f = this.frame(s);
    const [x, y] = this.section(s, th);
    const k = shape ? shape(s, th) : 1;
    const n = new THREE.Vector3().addScaledVector(f.S, x).addScaledVector(f.U, y);
    const len = n.length() || 1;
    n.divideScalar(len);
    const p = f.c.clone().addScaledVector(n, len * k + push);
    return { p, n };
  }

  geometry(radial: number, sub: number, opts: { shape?: ShapeFn; caps?: [number, number] } = {}): THREE.BufferGeometry {
    const max = this.st.length - 1;
    const rings = max * sub + 1;
    const verts: number[] = [];
    const ss: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i < rings; i++) {
      const s = i / sub;
      const f = this.frame(s);
      for (let j = 0; j < radial; j++) {
        const th = (j / radial) * Math.PI * 2;
        const [x, y] = this.section(s, th);
        const k = opts.shape ? opts.shape(s, th) : 1;
        verts.push(f.c.x + (f.S.x * x + f.U.x * y) * k, f.c.y + (f.S.y * x + f.U.y * y) * k, f.c.z + (f.S.z * x + f.U.z * y) * k);
        ss.push(s);
      }
    }
    for (let i = 0; i < rings - 1; i++) {
      for (let j = 0; j < radial; j++) {
        const a = i * radial + j, c = i * radial + ((j + 1) % radial);
        const b = a + radial, d = c + radial;
        idx.push(a, b, c, c, b, d);
      }
    }
    const [b0, b1] = opts.caps ?? [0.6, 0.6];
    for (const end of [0, 1]) {
      const s = end ? max : 0;
      const f = this.frame(s);
      const st = this.st[end ? max : 0];
      const r = (Math.min(st.w, st.up, st.dn) + Math.max(st.w, st.up, st.dn)) * 0.5;
      const pole = f.c.clone().addScaledVector(f.T, (end ? 1 : -1) * r * (end ? b1 : b0));
      const pi = verts.length / 3;
      verts.push(pole.x, pole.y, pole.z);
      ss.push(s);
      const ring = end ? (rings - 1) * radial : 0;
      for (let j = 0; j < radial; j++) {
        const a = ring + j, c = ring + ((j + 1) % radial);
        if (end) idx.push(pi, c, a);
        else idx.push(pi, a, c);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
    g.setAttribute('aS', new THREE.Float32BufferAttribute(ss, 1));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }
}

/** Limb station: [distance below the joint, z offset, half width, front depth, back depth, superellipse n?]. */
export type LimbSt = [number, number, number, number, number, number?];

/** Smooth limb hanging straight down (−y) from `joint` in the bind pose. */
export function limbGeo(joint: V3, st: LimbSt[], radial: number, sub: number, caps: [number, number] = [0.4, 0.3]): THREE.BufferGeometry {
  return new Loft(st.map(([d, dz, w, f, b, n]) => ({ c: [joint[0], joint[1] - d, joint[2] + dz] as V3, w, up: f, dn: b, n })), [1, 0, 0]).geometry(radial, sub, { caps });
}

// ------------------------------------------------------------------ sculpted details

/**
 * Bold fur lock: a flattened, pointed clump that leaves the surface at `base`, runs along `dir`
 * and curls toward `curlTo` (default: droops). `nrm` is the surface normal: the lock is thin
 * along it and `width` wide across. Large on purpose: it has to break the outline at 50 pixels.
 */
export function tuft(
  base: THREE.Vector3, nrm: THREE.Vector3, dir: THREE.Vector3, len: number, width: number, thick: number,
  o: { curl?: number; curlTo?: THREE.Vector3; radial?: number; rings?: number; sharp?: number } = {},
): THREE.BufferGeometry {
  const d = dir.clone().normalize();
  const n = nrm.clone().addScaledVector(d, -nrm.dot(d));
  if (n.lengthSq() < 1e-6) {
    if (Math.abs(d.y) < 0.9) n.set(0, 1, 0).addScaledVector(d, -d.y);
    else n.set(1, 0, 0).addScaledVector(d, -d.x);
  }
  n.normalize();
  const a = new THREE.Vector3().crossVectors(d, n).normalize();
  const radial = o.radial ?? 6, rings = o.rings ?? 4;
  const curl = o.curl ?? 0.2, sharp = o.sharp ?? 0.8;
  const cv = o.curlTo ?? new THREE.Vector3(0, -1, 0);
  const verts: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Vector3();
  for (let i = 0; i < rings; i++) {
    const u = i / rings;
    c.copy(base).addScaledVector(d, len * u).addScaledVector(cv, len * curl * u * u).addScaledVector(n, thick * 0.5 * Math.sin(Math.PI * u));
    const w = width * Math.pow(Math.sin(Math.PI * (0.2 + 0.8 * u)), sharp);
    const h = thick * (1 - 0.72 * u);
    for (let j = 0; j < radial; j++) {
      const ang = (j / radial) * Math.PI * 2;
      verts.push(c.x + a.x * Math.cos(ang) * w + n.x * Math.sin(ang) * h, c.y + a.y * Math.cos(ang) * w + n.y * Math.sin(ang) * h, c.z + a.z * Math.cos(ang) * w + n.z * Math.sin(ang) * h);
    }
  }
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const p = i * radial + j, q = i * radial + ((j + 1) % radial);
      idx.push(p, p + radial, q, q, p + radial, q + radial);
    }
  }
  const tip = verts.length / 3;
  c.copy(base).addScaledVector(d, len).addScaledVector(cv, len * curl);
  verts.push(c.x, c.y, c.z);
  const pole = tip + 1;
  c.copy(base).addScaledVector(d, -width * 0.3);
  verts.push(c.x, c.y, c.z);
  const last = (rings - 1) * radial;
  for (let j = 0; j < radial; j++) {
    const j1 = (j + 1) % radial;
    idx.push(tip, last + j1, last + j);
    idx.push(pole, j, j1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Colour ramp along a tuft/spike: `root` at the base → `tip` at the end (u = distance along dir / len). */
export function ramp(base: THREE.Vector3, dir: THREE.Vector3, len: number, root: THREE.Color, tip: THREE.Color, a = 0.15, b = 0.95): ColFn {
  const d = dir.clone().normalize();
  const b0 = base.clone();
  const r0 = root.clone(), t0 = tip.clone();
  const tmp = new THREE.Vector3();
  return (p, _nn, _s, out) => {
    const u = tmp.copy(p).sub(b0).dot(d) / len;
    out.copy(r0).lerp(t0, smoothstep(a, b, u));
  };
}

/** Faceted crystal / splinter (flat-shaded): a `sides`-gon that swells, then tapers to a point. */
export function shard(base: THREE.Vector3, dir: THREE.Vector3, len: number, r: number, sides = 5, seed = 1): THREE.BufferGeometry {
  const d = dir.clone().normalize();
  const ref = Math.abs(d.y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const a = new THREE.Vector3().crossVectors(d, ref).normalize();
  const b = new THREE.Vector3().crossVectors(d, a).normalize();
  const ring = (u: number, rr: number, rot: number): THREE.Vector3[] => {
    const out: THREE.Vector3[] = [];
    for (let j = 0; j < sides; j++) {
      const ang = (j / sides) * Math.PI * 2 + rot;
      const k = rr * (0.8 + 0.4 * fbm3(j * 1.7 + seed, u * 3, seed * 0.37, seed, 1));
      out.push(base.clone().addScaledVector(d, len * u).addScaledVector(a, Math.cos(ang) * k).addScaledVector(b, Math.sin(ang) * k));
    }
    return out;
  };
  const r0 = ring(-0.08, r * 0.7, seed), r1 = ring(0.28, r, seed + 0.3);
  const tip = base.clone().addScaledVector(d, len).addScaledVector(a, r * 0.25 * Math.sin(seed * 3.1));
  const tris: number[] = [];
  const tri = (p: THREE.Vector3, q: THREE.Vector3, s: THREE.Vector3) => tris.push(p.x, p.y, p.z, q.x, q.y, q.z, s.x, s.y, s.z);
  for (let j = 0; j < sides; j++) {
    const k = (j + 1) % sides;
    tri(r0[j], r0[k], r1[j]); tri(r0[k], r1[k], r1[j]);
    tri(r1[j], r1[k], tip);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tris, 3));
  // make sure faces point outward (the axis lies inside)
  const pos = g.attributes.position as THREE.BufferAttribute;
  const A = new THREE.Vector3(), B = new THREE.Vector3(), Cc = new THREE.Vector3(), nn = new THREE.Vector3(), m = new THREE.Vector3();
  const mid = base.clone().addScaledVector(d, len * 0.3);
  for (let i = 0; i < pos.count; i += 3) {
    A.fromBufferAttribute(pos, i); B.fromBufferAttribute(pos, i + 1); Cc.fromBufferAttribute(pos, i + 2);
    nn.subVectors(B, A).cross(m.subVectors(Cc, A));
    m.copy(A).add(B).add(Cc).multiplyScalar(1 / 3).sub(mid);
    if (nn.dot(m) < 0) { pos.setXYZ(i + 1, Cc.x, Cc.y, Cc.z); pos.setXYZ(i + 2, B.x, B.y, B.z); }
  }
  g.computeVertexNormals();
  return g;
}

/** Tapered horn / tusk / claw / tine along a curved path (radius r0 → r1). */
export function horn(pts: V3[], r0: number, r1: number, radial = 6): THREE.BufferGeometry {
  return sweep(pts, (t) => r0 + (r1 - r0) * t, radial);
}

/** Quadratic arc of n+1 points from a via control b to c. */
export function arc(a: V3, b: V3, c: V3, n = 4): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1], u * u * a[2] + 2 * u * t * b[2] + t * t * c[2]]);
  }
  return out;
}

/** Bare bone: a shaft from a to b that swells into knobs at both ends (optionally bowed). */
export function boneShaft(a: V3, b: V3, r: number, knob = 0.7, radial = 6, bow: V3 = [0, 0, 0]): THREE.BufferGeometry {
  const n = 6;
  const pts: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, k = Math.sin(Math.PI * t);
    pts.push([a[0] + (b[0] - a[0]) * t + bow[0] * k, a[1] + (b[1] - a[1]) * t + bow[1] * k, a[2] + (b[2] - a[2]) * t + bow[2] * k]);
  }
  return sweep(pts, (t) => r * (1 + knob * (bump(t, 0.06, 0.13) + bump(t, 0.94, 0.13))) * (t < 0.02 || t > 0.98 ? 0.75 : 1), radial);
}

// ------------------------------------------------------------------ leg IK

export interface IKLeg {
  up: THREE.Bone;
  lo: THREE.Bone;
  /** last bone of the limb (paw / foot / tarsus): kept pointing along `endDir`; null = none */
  end: THREE.Bone | null;
  /** lengths: up→lo, lo→end, end→ground contact */
  a: number;
  b: number;
  c: number;
  /** where the middle joint bends toward, in the space of the limb's parent bone */
  pole: THREE.Vector3;
}

const _inv = new THREE.Matrix4();
const _t = new THREE.Vector3(), _e = new THREE.Vector3(), _h = new THREE.Vector3(), _pl = new THREE.Vector3(), _m = new THREE.Vector3();
const _X = new THREE.Vector3(), _Y = new THREE.Vector3(), _Z = new THREE.Vector3(), _s2 = new THREE.Vector3(), _y2 = new THREE.Vector3(), _z2 = new THREE.Vector3();
const _basis = new THREE.Matrix4();
const _q = new THREE.Quaternion();

/** Matrix from a bone's local space to rig space (the space of the root bone's parent). */
export function rigMatrix(b: THREE.Object3D, out: THREE.Matrix4): THREE.Matrix4 {
  b.updateMatrix();
  out.copy(b.matrix);
  let p = b.parent;
  while (p && (p as THREE.Bone).isBone) {
    p.updateMatrix();
    out.premultiply(p.matrix);
    p = p.parent;
  }
  return out;
}

/**
 * Two-bone IK with a trailing end segment. `pm` = rig-space matrix of the limb's parent bone,
 * `target` = where the contact point should be (rig space), `endDir` = direction of the last
 * segment from its joint to the contact point (rig space, unit). `w` blends from the given FK
 * pose (0) to the solved pose (1). Bones are assumed to hang along −y in the bind pose and to
 * hinge about their local x axis.
 */
export function solveLeg(L: IKLeg, pm: THREE.Matrix4, target: THREE.Vector3, endDir: THREE.Vector3, w: number, fkUp: THREE.Quaternion, fkLo: number, fkEnd: number): void {
  if (w <= 0.001) {
    L.up.quaternion.copy(fkUp);
    L.lo.rotation.set(fkLo, 0, 0);
    L.end?.rotation.set(fkEnd, 0, 0);
    return;
  }
  _inv.copy(pm).invert();
  _t.copy(target).applyMatrix4(_inv).sub(L.up.position);
  _e.copy(endDir).transformDirection(_inv);
  _h.copy(_t).addScaledVector(_e, -L.c);
  const dl = _h.length();
  const dc = clamp(dl, Math.abs(L.a - L.b) * 1.02 + 1e-3, (L.a + L.b) * 0.999);
  if (dl < 1e-5) _h.set(0, -1, 0);
  else _h.divideScalar(dl);
  const cosA = clamp((L.a * L.a + dc * dc - L.b * L.b) / (2 * L.a * dc), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  _pl.copy(L.pole).addScaledVector(_h, -L.pole.dot(_h));
  if (_pl.lengthSq() < 1e-8) _pl.set(1, 0, 0).addScaledVector(_h, -_h.x);
  _pl.normalize();
  _m.copy(_h).multiplyScalar(cosA).addScaledVector(_pl, sinA);
  _X.crossVectors(_pl, _h);
  _Y.copy(_m).negate();
  _Z.crossVectors(_X, _Y);
  _basis.makeBasis(_X, _Y, _Z);
  _q.setFromRotationMatrix(_basis);
  _s2.copy(_h).multiplyScalar(dc).addScaledVector(_m, -L.a).divideScalar(L.b);
  const th2 = Math.atan2(-_s2.dot(_Z), -_s2.dot(_Y));
  const c2 = Math.cos(th2), s2 = Math.sin(th2);
  _y2.copy(_Y).multiplyScalar(c2).addScaledVector(_Z, s2);
  _z2.copy(_Y).multiplyScalar(-s2).addScaledVector(_Z, c2);
  const th3 = Math.atan2(-_e.dot(_z2), -_e.dot(_y2));
  if (w >= 0.999) {
    L.up.quaternion.copy(_q);
    L.lo.rotation.set(th2, 0, 0);
    L.end?.rotation.set(th3, 0, 0);
  } else {
    L.up.quaternion.copy(fkUp).slerp(_q, w);
    L.lo.rotation.set(lerp(fkLo, th2, w), 0, 0);
    L.end?.rotation.set(lerp(fkEnd, th3, w), 0, 0);
  }
}

// ------------------------------------------------------------------ quadruped skeleton

export interface LegSpec {
  /** +x side joint (shoulder / hip) in rig space */
  joint: V3;
  /** upper, lower and end (wrist/hock → ground) lengths */
  a: number;
  b: number;
  c: number;
  /** where the +x paw stands at rest: [x, z] */
  foot: [number, number];
  /** where the middle joint of the +x leg bends toward, in the parent bone's space (default: elbows back, knees forward) */
  pole?: V3;
}
export interface QuadSpec {
  /** reference size (shoulder height): pose amplitudes are given in these units */
  H: number;
  body: V3;
  hip: V3;
  chest: V3;
  neck: V3;
  head: V3;
  jaw: V3;
  /** tail joints from the root backwards (2 or 3) */
  tail: V3[];
  /** +x ear pivot (optional) */
  ear?: V3;
  front: LegSpec;
  rear: LegSpec;
}
export interface QuadLeg extends IKLeg {
  paw: THREE.Bone;
  parent: THREE.Bone;
  front: boolean;
  side: number;
  joint: THREE.Vector3;
  rest: THREE.Vector3;
  fkQ: THREE.Quaternion;
  fkLo: number;
  fkEnd: number;
}
export interface QuadBones {
  body: THREE.Bone; hip: THREE.Bone; chest: THREE.Bone; neck: THREE.Bone; head: THREE.Bone; jaw: THREE.Bone;
  tail: THREE.Bone[];
  ears: THREE.Bone[];
  /** order: front +x, front −x, rear +x, rear −x */
  legs: QuadLeg[];
  spec: QuadSpec;
}

const sub3 = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const DOWN = new THREE.Vector3(0, -1, 0);

export function makeQuad(rb: SoftRig, spec: QuadSpec): QuadBones {
  const body = rb.bone('body', null, spec.body);
  const hip = rb.bone('hip', body, sub3(spec.hip, spec.body));
  const chest = rb.bone('chest', body, sub3(spec.chest, spec.body));
  const neck = rb.bone('neck', chest, sub3(spec.neck, spec.chest));
  const head = rb.bone('head', neck, sub3(spec.head, spec.neck));
  const jaw = rb.bone('jaw', head, sub3(spec.jaw, spec.head));
  const tail: THREE.Bone[] = [];
  spec.tail.forEach((p, i) => tail.push(rb.bone('tail' + i, i ? tail[i - 1] : hip, sub3(p, i ? spec.tail[i - 1] : spec.hip))));
  const ears: THREE.Bone[] = [];
  if (spec.ear) for (const sx of [1, -1]) ears.push(rb.bone('ear' + sx, head, sub3([spec.ear[0] * sx, spec.ear[1], spec.ear[2]], spec.head)));
  const legs: QuadLeg[] = [];
  for (const front of [true, false]) {
    const ls = front ? spec.front : spec.rear;
    const parent = front ? chest : hip;
    const pp = front ? spec.chest : spec.hip;
    for (const side of [1, -1]) {
      const tag = (front ? 'F' : 'R') + (side > 0 ? 'r' : 'l');
      const j: V3 = [ls.joint[0] * side, ls.joint[1], ls.joint[2]];
      const up = rb.bone('up' + tag, parent, sub3(j, pp));
      const lo = rb.bone('lo' + tag, up, [0, -ls.a, 0]);
      const paw = rb.bone('paw' + tag, lo, [0, -ls.b, 0]);
      legs.push({
        up, lo, end: paw, paw, parent, front, side, a: ls.a, b: ls.b, c: ls.c,
        pole: ls.pole ? new THREE.Vector3(ls.pole[0] * side, ls.pole[1], ls.pole[2]) : new THREE.Vector3(0, 0, front ? -1 : 1),
        joint: new THREE.Vector3(...j), rest: new THREE.Vector3(ls.foot[0] * side, 0, ls.foot[1]),
        fkQ: new THREE.Quaternion(), fkLo: 0, fkEnd: 0,
      });
    }
  }
  // the standing pose: solve every leg once at rest and remember it as the FK reference
  const pm = new THREE.Matrix4();
  for (const L of legs) {
    rigMatrix(L.parent, pm);
    solveLeg(L, pm, L.rest, DOWN, 1, L.fkQ, 0, 0);
    L.fkQ.copy(L.up.quaternion); L.fkLo = L.lo.rotation.x; L.fkEnd = L.paw.rotation.x;
    L.up.quaternion.identity(); L.lo.rotation.set(0, 0, 0); L.paw.rotation.set(0, 0, 0);
  }
  return { body, hip, chest, neck, head, jaw, tail, ears, legs, spec };
}

/** Skin weights down a straight (bind pose) leg: parent → upper → lower → paw, blended at the joints. */
export function legW(L: QuadLeg, blend: [number, number, number]): WFn {
  const top = L.joint.y, knee = top - L.a, ank = knee - L.b;
  const [bt, bk, ba] = blend;
  return chain((p) => -p.y, [[L.parent, -top - bt], [L.up, -top + bt * 0.9], [L.up, -knee - bk], [L.lo, -knee + bk], [L.lo, -ank - ba], [L.paw, -ank + ba]]);
}

// ------------------------------------------------------------------ quadruped animation

export const QUAD_KEYS = [
  'by', 'bz', 'bx', 'byaw', 'broll', 'hipx', 'hipyaw', 'chx', 'chyaw', 'nx', 'nyaw', 'hx', 'hyaw', 'hroll', 'jaw', 't0', 'tw', 'ear',
  'air', 'fu', 'fl', 'fp', 'ru', 'rl', 'rp', 'ffy', 'ffz', 'rfy', 'rfz', 'f1y', 'f1z', 'spread',
  // spare channels for creature-specific parts (driven through QuadStyle.extra)
  'x1', 'x2', 'x3',
] as const;

export interface QuadStyle {
  acts: ActKeys;
  /** fills the pose targets for the death (at = 0..1); at 0.15 the animal should lie prone (the game uses that as its sleep pose) */
  dead: (at: number, t: Pose, side: number) => void;
  /** speeds (m/s) between which the trot turns into a gallop */
  gallop: [number, number];
  /** cycle time (s) at a walk and at full gallop */
  walkT: number;
  runT: number;
  /** foot lift in the swing (m) at walk / gallop */
  lift: [number, number];
  /** vertical bob (H units) at trot / gallop */
  bob: [number, number];
  /** body pitch rocking and spine flex (rad) at a gallop */
  rock: number;
  flex: number;
  /** rest pitch of the tail root, and how much it lifts at speed */
  tail: number;
  tailRun: number;
  /** jaw opening (rad) at jaw = 1 */
  jawOpen: number;
  /** how far the head drops into the run (rad) */
  headRun: number;
  /** 0..1 random twitching (bone hound) */
  rattle?: number;
  /** idle head sweep amplitude */
  look?: number;
  /** constant offsets of the living pose (e.g. a head carried low, a jaw that hangs open) */
  rest?: Pose;
  /** how far the paw folds back while the leg swings forward (rad at a gallop; default 0.75) */
  fold?: number;
  /** called after the pose is applied: drives bones the quadruped does not know (cur = the smoothed channels) */
  extra?: (cur: Pose, time: number, a: BeastAnim, dt: number) => void;
}

const _pm = new THREE.Matrix4();
const _tgt = new THREE.Vector3();
const _end = new THREE.Vector3();
const _fk = new THREE.Quaternion();
const _qx = new THREE.Quaternion();
const XA = new THREE.Vector3(1, 0, 0);

export function quadAnimator(B: QuadBones, st: QuadStyle): (dt: number, a: BeastAnim) => void {
  const H = B.spec.H;
  const cur: Pose = {};
  for (const k of QUAD_KEYS) cur[k] = 0;
  let phase = Math.random();
  let time = Math.random() * 10;
  const fallSide = Math.random() < 0.5 ? -1 : 1;
  const body0 = B.body.position.clone();
  const TROT = [0, 0.5, 0.5, 0];
  const GAL = [0.52, 0.62, 0.0, 0.1];
  let last: BeastAction = 'idle';
  const t: Pose = {};
  const anim = (dt: number, a: BeastAnim): void => {
    dt = Math.min(dt, 0.1);
    time += dt;
    const s = Math.max(0, a.speed);
    const g = smoothstep(st.gallop[0], st.gallop[1], s);
    const on = Math.min(1, s / 0.5);
    const T = lerp(st.walkT, st.runT, smoothstep(1.2, st.gallop[1], s));
    phase = (phase + (dt / T) * on) % 1;
    const act = a.action;
    const at = clamp(a.actionT, 0, 1);
    for (const k of QUAD_KEYS) t[k] = 0;
    const keys = st.acts[act];
    if (keys) sampleKeys(keys, at, t);
    if (act === 'dead') st.dead(at, t, fallSide);
    // how much of the gait shows through the action
    const gaitW = act === 'idle' || act === 'hit' ? 1 : act === 'dead' || act === 'pounce' || act === 'howl' ? 0 : 0.35;
    const P = phase * Math.PI * 2;
    const k1 = on * gaitW;
    t.by += (-Math.cos(P * 2) * st.bob[0] * (1 - g) + Math.sin(P + 0.9) * st.bob[1] * g) * k1;
    t.broll += Math.sin(P) * 0.035 * (1 - g) * k1;
    t.byaw += Math.sin(P) * 0.04 * (1 - g) * k1;
    const rock = Math.sin(P + 2.4) * st.rock * g * k1;
    t.bx += rock;
    const flex = Math.sin(P + 0.2) * st.flex * g * k1;
    t.hipx += flex; t.chx -= flex * 0.7;
    t.nx += -rock * 0.8 + flex * 0.5 + (st.headRun * g + Math.sin(P * 2) * 0.05 * (1 - g)) * k1;
    t.hx += -st.headRun * 0.55 * g * k1;
    t.ear += g * k1;
    t.t0 += st.tailRun * Math.min(1, s / st.gallop[1]) * k1 + Math.sin(P + 1.2) * 0.12 * g * k1;
    // idle life: breathing, slow scanning, tail sway
    const idle = (1 - on) * (act === 'idle' ? 1 : 0);
    const look = st.look ?? 0.3;
    t.by += Math.sin(time * 1.7) * 0.006 * idle;
    t.nx += Math.sin(time * 0.43) * 0.07 * idle;
    t.nyaw += (Math.sin(time * 0.27) + Math.sin(time * 0.61 + 1.3) * 0.5) * look * 0.6 * idle;
    t.hyaw += Math.sin(time * 0.27 + 0.6) * look * 0.5 * idle;
    t.hx += Math.sin(time * 0.31 + 1) * 0.06 * idle;
    const alive = act === 'dead' ? 0 : 1;
    if (st.rest && alive) for (const k in st.rest) t[k] += st.rest[k];
    const wagF = 2.2 + s * 0.8, wagA = (0.16 + Math.min(0.2, s * 0.03)) * alive;
    t.tw += Math.sin(time * wagF) * wagA;
    if (st.rattle) {
      const j = st.rattle * alive;
      t.hroll += (Math.sin(time * 23) * Math.sin(time * 7.3) > 0.55 ? 0.2 : 0) * j;
      t.jaw += Math.max(0, Math.sin(time * 9.1) * Math.sin(time * 2.3)) * 0.35 * j;
      t.nyaw += Math.sin(time * 13.7) * 0.05 * j;
    }
    const rate = act === 'idle' ? 12 : act === 'dead' ? 13 : 24;
    // a new action snaps in a little faster so wind-ups are not eaten by the smoothing
    const kd = act !== last ? 1.5 : 1;
    last = act;
    for (const k of QUAD_KEYS) cur[k] = damp(cur[k], t[k], rate * kd, dt);

    B.body.position.set(body0.x, body0.y + cur.by * H, body0.z + cur.bz * H);
    B.body.rotation.set(cur.bx, cur.byaw, cur.broll, 'YXZ');
    B.hip.rotation.set(cur.hipx, cur.hipyaw, 0);
    B.chest.rotation.set(cur.chx, cur.chyaw, 0);
    B.neck.rotation.set(cur.nx, cur.nyaw, 0, 'YXZ');
    B.head.rotation.set(cur.hx, cur.hyaw, cur.hroll, 'YXZ');
    B.jaw.rotation.set(Math.max(0, cur.jaw) * st.jawOpen, 0, 0);
    for (let i = 0; i < B.tail.length; i++) {
      const lag = Math.sin(time * wagF - i * 0.9) * wagA;
      B.tail[i].rotation.set(i === 0 ? st.tail + cur.t0 : 0.12 + cur.t0 * 0.35, i === 0 ? cur.tw : lag * 1.3, 0);
    }
    for (let i = 0; i < B.ears.length; i++) {
      const sx = i === 0 ? 1 : -1;
      const flick = idle * (Math.sin(time * 0.9 + i * 2.1) > 0.96 ? 0.35 : 0);
      B.ears[i].rotation.set(-cur.ear * 0.75 - flick, 0, -sx * cur.ear * 0.25);
    }
    const ikW = 1 - clamp(cur.air, 0, 1);
    const duty = lerp(0.6, 0.4, g);
    const S = s * duty * T;
    const lift = lerp(st.lift[0], st.lift[1], g);
    const kg = on * (gaitW > 0 ? Math.max(gaitW, 0.6) : 0);
    for (let i = 0; i < 4; i++) {
      const L = B.legs[i];
      const off = lerp(TROT[i], GAL[i], g);
      const ph = (phase + off) % 1;
      let fz: number, fy: number, fold = 0;
      if (ph < duty) { fz = S * (0.5 - ph / duty); fy = 0; }
      else {
        const u = (ph - duty) / (1 - duty);
        fz = S * (-0.5 + u * u * (3 - 2 * u));
        fy = lift * Math.pow(Math.sin(Math.PI * u), 0.85);
        // the paw trails behind the wrist / hock while the leg comes forward
        fold = Math.sin(Math.PI * Math.pow(u, 0.8)) * (st.fold ?? 0.75) * lerp(0.45, 1, g) * kg * Math.min(1, s / 1.2);
      }
      _tgt.copy(L.rest);
      _tgt.z += fz * kg + (L.front ? cur.ffz : cur.rfz) * H + (i === 0 ? cur.f1z * H : 0);
      _tgt.y += fy * kg + (L.front ? cur.ffy : cur.rfy) * H + (i === 0 ? cur.f1y * H : 0);
      _tgt.x += L.side * cur.spread * H;
      // FK pose (airborne, dead): the standing pose plus keyed swings
      _fk.copy(L.fkQ);
      const du = L.front ? cur.fu : cur.ru;
      if (du !== 0) _fk.multiply(_qx.setFromAxisAngle(XA, du));
      rigMatrix(L.parent, _pm);
      if (fold > 0.01) {
        _end.set(0, -Math.cos(fold), -Math.sin(fold));
        // the folded paw keeps its wrist where the straight one would have it
        _tgt.y += L.c * (1 - Math.cos(fold)); _tgt.z -= L.c * Math.sin(fold);
      } else _end.copy(DOWN);
      solveLeg(L, _pm, _tgt, _end, ikW, _fk, L.fkLo + (L.front ? cur.fl : cur.rl), L.fkEnd + (L.front ? cur.fp : cur.rp));
    }
    st.extra?.(cur, time, a, dt);
  };
  (anim as unknown as { setPhase: (p: number) => void }).setPhase = (p: number) => { phase = ((p % 1) + 1) % 1; };
  return anim;
}

/**
 * The usual four-legged death: the legs give way (lying prone by 0.15 of the action, which the game
 * also uses as the sleeping pose), then the body rolls onto its side. `prone` / `flat` = how far the
 * body sinks (H units) lying on its chest / on its side.
 */
export function fallDeath(prone: number, flat: number): (at: number, t: Pose, side: number) => void {
  return (at, t, side) => {
    const k1 = smoothstep(0, 0.15, at), k2 = smoothstep(0.24, 0.78, at);
    const thud = Math.sin(Math.PI * smoothstep(0.12, 0.34, at)) * 0.035 + Math.sin(Math.PI * smoothstep(0.74, 0.95, at)) * 0.03;
    t.by += -prone * k1 * (1 - k2) - flat * k2 + thud;
    t.broll += side * 1.5 * k2;
    t.byaw += side * 0.2 * k2;
    t.ffz += 0.3 * k1; t.rfz += 0.26 * k1; t.spread += 0.03 * k1;
    t.nx += 0.3 * k1 - 0.1 * k2; t.hx += -0.25 * k1 + 0.35 * k2; t.nyaw += -side * 0.35 * k2;
    t.jaw += 0.4 * k2; t.t0 += 0.45 * k1 + 0.3 * k2; t.ear += k2;
    t.air += k2;
    t.fu += -0.45 * k2; t.fl += 0.35 * k2; t.ru += 0.25 * k2; t.rl += -0.25 * k2; t.rp += 0.3 * k2;
  };
}

/** Lets tools (the gallery) put a gait at a known point of its cycle. */
export function setGaitPhase(rig: BeastRig, p: number): void {
  (rig.update as unknown as { setPhase?: (p: number) => void }).setPhase?.(p);
}
