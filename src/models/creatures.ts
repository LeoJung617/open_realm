// Procedural animals and monsters: wolves (incl. corrupted "hollow" wolves), deer, boar, troll.
// Smooth, soft-skinned meshes (vertices blend between bones at joints) over bone hierarchies
// with code-driven gait and action poses. Bodies are lofted from cross-section stations, then
// dressed with fur clumps, horn/bone/antler sweeps and painted with per-vertex color patterns
// (countershading, masks, markings). Wolves also get an optional layer of fur shells.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SURF, matEmissive, matMetal, matStandard, type SurfaceKind } from './materials';
import { damp, sampleKeys, type Pose } from './rig';
import { blob, fbm3, lathe, rng, range, smoothstep, sweep, xform, type V3, type XForm } from './util';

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

// ------------------------------------------------------------------ soft-skinned rig builder

type BoneW = [THREE.Bone, number][];
/** Skin weights for a vertex at bind-pose position p (s = loft station parameter, if any). */
type WFn = (p: THREE.Vector3, s: number) => BoneW;
/** Vertex color from position, normal and loft parameter. */
type ColFn = (p: THREE.Vector3, n: THREE.Vector3, s: number, out: THREE.Color) => void;

interface SoftOpts extends XForm {
  color: THREE.ColorRepresentation | ColFn;
  surf?: SurfaceKind;
  mat?: THREE.Material;
  /** skin weights (default: rigid to the part's bone) */
  w?: WFn;
  /** evaluate `color` in the part's own space (before p/r/s and the bone transform) */
  localColor?: boolean;
  /** fur length (m) for the shell layers; 0/undefined = no shells over this part */
  fur?: number | ((p: THREE.Vector3, n: THREE.Vector3, s: number) => number);
}

interface BoneMaker {
  bone(name: string, parent: THREE.Bone | null, pos: V3): THREE.Bone;
}

const _v = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Color();

/**
 * Like RigBuilder, but parts may blend between several bones (smooth joints) and carry smooth
 * per-vertex color functions. Parts with `fur` also feed an optional shell-fur mesh.
 */
class SoftRig implements BoneMaker {
  readonly bones: THREE.Bone[] = [];
  root: THREE.Bone | null = null;
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private shellParts: THREE.BufferGeometry[] = [];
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
    // per-vertex work happens on the (usually indexed, shared-vertex) geometry, then expands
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
    const fur = new Float32Array(n);
    let anyFur = false;
    const bi = new Map<THREE.Bone, number>();
    const idx = (b: THREE.Bone) => {
      let k = bi.get(b);
      if (k === undefined) bi.set(b, (k = this.bones.indexOf(b)));
      return k;
    };
    if (!o.w) {
      const k = idx(bone!);
      for (let i = 0; i < n; i++) { si[i * 4] = k; sw[i * 4] = 1; }
    } else {
      for (let i = 0; i < n; i++) {
        _v.fromBufferAttribute(pos, i);
        const ws = o.w(_v, sAttr ? sAttr.getX(i) : 0);
        let tot = 0;
        for (const x of ws) tot += x[1];
        for (let k = 0; k < Math.min(4, ws.length); k++) {
          si[i * 4 + k] = idx(ws[k][0]);
          sw[i * 4 + k] = ws[k][1] / (tot || 1);
        }
      }
    }
    if (o.fur) {
      for (let i = 0; i < n; i++) {
        _v.fromBufferAttribute(pos, i);
        _n.fromBufferAttribute(nor, i);
        const f = typeof o.fur === 'number' ? o.fur : o.fur(_v, _n, sAttr ? sAttr.getX(i) : 0);
        fur[i] = f;
        if (f > 0) anyFur = true;
      }
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('surf', new THREE.BufferAttribute(new Float32Array(n).fill(SURF[o.surf ?? 'plain']), 1));
    geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    if (anyFur) geo.setAttribute('furLen', new THREE.BufferAttribute(fur, 1));
    geo.deleteAttribute('aS');
    const g = geo.index ? geo.toNonIndexed() : geo;
    if (g !== geo) geo.dispose();
    g.clearGroups();
    if (anyFur) {
      // keep only triangles that actually carry fur
      const fl = g.attributes.furLen as THREE.BufferAttribute;
      const cnt = fl.count;
      const keep: number[] = [];
      for (let t = 0; t < cnt; t += 3) if (fl.getX(t) > 0 || fl.getX(t + 1) > 0 || fl.getX(t + 2) > 0) keep.push(t);
      const sg = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'color', 'skinIndex', 'skinWeight', 'furLen']) {
        const src = g.getAttribute(name) as THREE.BufferAttribute;
        const k = src.itemSize;
        const arr = new (src.array.constructor as Float32ArrayConstructor)(keep.length * 3 * k);
        keep.forEach((t, j) => arr.set((src.array as Float32Array).subarray(t * k, (t + 3) * k), j * 3 * k));
        sg.setAttribute(name, name === 'skinIndex' ? new THREE.Uint16BufferAttribute(arr, k) : new THREE.BufferAttribute(arr, k));
      }
      this.shellParts.push(sg);
      g.deleteAttribute('furLen');
    }
    const mat = o.mat ?? matCreature();
    let list = this.parts.get(mat);
    if (!list) this.parts.set(mat, (list = []));
    list.push(g);
    return this;
  }

  build(boundsCenter: V3, boundsRadius: number, shellLayers = 0): { meshes: THREE.SkinnedMesh[]; skeleton: THREE.Skeleton; root: THREE.Bone } {
    if (!this.root) throw new Error('rig has no bones');
    this.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(this.bones);
    const meshes: THREE.SkinnedMesh[] = [];
    const sphere = new THREE.Sphere(new THREE.Vector3(...boundsCenter), boundsRadius);
    const make = (g: THREE.BufferGeometry, mat: THREE.Material, name: string) => {
      const m = new THREE.SkinnedMesh(g, mat);
      m.name = name;
      m.bind(skeleton, new THREE.Matrix4());
      m.castShadow = true;
      m.receiveShadow = true;
      m.boundingSphere = sphere.clone();
      meshes.push(m);
      return m;
    };
    for (const [mat, geos] of this.parts) {
      const g = geos.length === 1 ? geos[0] : mergeGeometries(geos, false);
      if (!g) throw new Error('SoftRig: incompatible attributes');
      if (geos.length > 1) for (const x of geos) x.dispose();
      make(g, mat, mat.name || 'part');
    }
    if (shellLayers > 0 && this.shellParts.length) {
      const base = this.shellParts.length === 1 ? this.shellParts[0] : mergeGeometries(this.shellParts, false)!;
      const layers: THREE.BufferGeometry[] = [];
      for (let i = 0; i < shellLayers; i++) {
        const l = base.clone();
        l.setAttribute('shell', new THREE.BufferAttribute(new Float32Array(base.attributes.position.count).fill((i + 1) / shellLayers), 1));
        layers.push(l);
      }
      const g = mergeGeometries(layers, false)!;
      for (const l of layers) l.dispose();
      base.dispose();
      const m = make(g, shellMaterial(), 'fur-shells');
      m.castShadow = false; // callers must leave it off (see Game.spawnEnemy); the body casts the shadow
    }
    this.parts.clear();
    this.shellParts = [];
    return { meshes, skeleton, root: this.root };
  }
}

// ------------------------------------------------------------------ fur shells

let shellMat: THREE.MeshStandardMaterial | null = null;
/**
 * Shell fur: each layer is the base surface pushed out along its normal (combed back and down
 * as it rises). Strands are cut out per fragment from the rest-pose position: alpha test with
 * alpha-to-coverage (soft edges under MSAA), no transparency sorting.
 */
function shellMaterial(): THREE.MeshStandardMaterial {
  if (shellMat) return shellMat;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0, alphaTest: 0.5 });
  m.alphaToCoverage = true;
  m.name = 'or-fur-shells';
  m.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float shell;\nattribute float furLen;\nvarying float vShell;\nvarying vec3 vFurP;\nvarying float vFurL;')
      .replace('#include <begin_vertex>', /* glsl */ `
        float fh = furLen * shell;
        vec3 transformed = position + normal * fh + vec3(0.0, -0.5, -0.75) * (fh * shell * 0.9);
        vShell = shell; vFurP = position; vFurL = furLen;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', /* glsl */ `#include <common>
        varying float vShell;
        varying vec3 vFurP;
        varying float vFurL;
        float fs_hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
        float fs_noise(vec3 x) {
          vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(mix(fs_hash(i), fs_hash(i + vec3(1,0,0)), f.x), mix(fs_hash(i + vec3(0,1,0)), fs_hash(i + vec3(1,1,0)), f.x), f.y),
                     mix(mix(fs_hash(i + vec3(0,0,1)), fs_hash(i + vec3(1,0,1)), f.x), mix(fs_hash(i + vec3(0,1,1)), fs_hash(i + vec3(1,1,1)), f.x), f.y), f.z);
        }`)
      .replace('#include <alphatest_fragment>', /* glsl */ `
        {
          // strands: fine noise inside coarse clumps; longer fur = coarser clumps
          float clump = fs_noise(vFurP * (55.0 - vFurL * 500.0));
          float strand = fs_noise(vFurP * 150.0 + clump * 3.0);
          float v = strand * 0.62 + clump * 0.38;
          // thinner where the surface faces the viewer: fuzz gathers on the silhouette
          float facing = abs(dot(normalize(vNormal), normalize(vViewPosition)));
          float thr = mix(0.2, 0.78, vShell) + pow(facing, 1.5) * 0.6 + (fs_noise(vFurP * 37.0) - 0.5) * 0.16;
          diffuseColor.a = vFurL < 0.002 ? 0.0 : clamp(0.5 + (v - thr) * 7.0, 0.0, 1.0);
          diffuseColor.rgb *= mix(0.72, 1.08, vShell) * (0.94 + 0.12 * clump);
        }
        #include <alphatest_fragment>`);
  };
  m.customProgramCacheKey = () => 'or-fur-shells-v1';
  shellMat = m;
  return m;
}


// ------------------------------------------------------------------ lofted shapes

/** Cross-section station: center, half width (top / bottom half), height above / below center. */
interface St {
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

/**
 * Smooth tube through cross-section stations (Catmull-Rom between them). Section frame: S = the
 * `side` reference made perpendicular to the path, U = T × S ("up" of the section). Angle th:
 * 0 = +U, π/2 = +S, π = −U. Station parameter s runs 0..stations-1.
 */
class Loft {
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
  point(s: number, th: number, push = 0, shape?: (s: number, th: number) => number): { p: THREE.Vector3; n: THREE.Vector3 } {
    const f = this.frame(s);
    const [x, y] = this.section(s, th);
    const k = shape ? shape(s, th) : 1;
    const n = new THREE.Vector3().addScaledVector(f.S, x).addScaledVector(f.U, y);
    const len = n.length() || 1;
    n.divideScalar(len);
    const p = f.c.clone().addScaledVector(n, len * k + push);
    return { p, n };
  }

  geometry(radial: number, sub: number, opts: { shape?: (s: number, th: number) => number; caps?: [number, number] } = {}): THREE.BufferGeometry {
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

/** Piecewise skin weights along a scalar coordinate: knots [bone, coord] sorted ascending. */
function chain(coord: (p: THREE.Vector3, s: number) => number, knots: [THREE.Bone, number][]): WFn {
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
const fixedW = (w: BoneW): WFn => () => w;

/**
 * Fur clump: a leaf-shaped bundle lying along the surface — wide across, thin along the surface
 * normal n, running in `dir`, drooping under gravity, pointed tip.
 */
function clump(base: THREE.Vector3, n: THREE.Vector3, dir: THREE.Vector3, len: number, width: number, thick: number, droop = 0.3, radial = 5, rings = 3): THREE.BufferGeometry {
  const d = dir.clone().normalize();
  const nn = n.clone().addScaledVector(d, -n.dot(d)).normalize();
  const a = new THREE.Vector3().crossVectors(d, nn).normalize();
  const verts: number[] = [];
  const idx: number[] = [];
  const c = new THREE.Vector3();
  for (let i = 0; i < rings; i++) {
    const t = i / rings;
    c.copy(base).addScaledVector(d, len * t).addScaledVector(nn, thick * 0.6 * Math.sin(Math.PI * t)).y -= droop * len * t * t;
    const w = width * Math.pow(Math.sin(Math.PI * (0.14 + 0.86 * t)), 0.75);
    const h = thick * (1 - 0.7 * t);
    for (let j = 0; j < radial; j++) {
      const ang = (j / radial) * Math.PI * 2;
      verts.push(c.x + a.x * Math.cos(ang) * w + nn.x * Math.sin(ang) * h, c.y + a.y * Math.cos(ang) * w + nn.y * Math.sin(ang) * h, c.z + a.z * Math.cos(ang) * w + nn.z * Math.sin(ang) * h);
    }
  }
  for (let i = 0; i < rings - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const p = i * radial + j, q = i * radial + ((j + 1) % radial);
      idx.push(p, p + radial, q, q, p + radial, q + radial);
    }
  }
  const tip = verts.length / 3;
  c.copy(base).addScaledVector(d, len).y -= droop * len;
  verts.push(c.x, c.y, c.z);
  const pole = tip + 1;
  c.copy(base).addScaledVector(d, -width * 0.25);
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

/** Tapered horn / tusk / claw / tine along a curved path (radius r0 → r1). */
function horn(pts: V3[], r0: number, r1: number, radial = 6): THREE.BufferGeometry {
  return sweep(pts, (t) => r0 + (r1 - r0) * t, radial);
}

/** Quadratic arc of n+1 points from a via control b to c. */
function arc(a: V3, b: V3, c: V3, n = 4): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1], u * u * a[2] + 2 * u * t * b[2] + t * t * c[2]]);
  }
  return out;
}

/** Eyeball with iris and pupil (looks down +z in its own space). */
function eyeGeo(r: number, iris: THREE.Color, pupil = 0.45): { geo: THREE.BufferGeometry; color: ColFn } {
  const geo = new THREE.SphereGeometry(r, 8, 6);
  geo.rotateX(Math.PI / 2);
  const dark = new THREE.Color(0x0a0807);
  const color: ColFn = (p, _n, _s, out) => {
    const f = p.z / r;
    if (f > 1 - pupil * 0.5) out.copy(dark);
    else if (f > 0.25) out.copy(iris).multiplyScalar(0.7 + 0.5 * (f - 0.25));
    else out.copy(dark);
  };
  return { geo, color };
}

let eyeMat: THREE.MeshStandardMaterial | null = null;
/** Glossy wet material for eyes and noses. */
function matEye(): THREE.MeshStandardMaterial {
  if (!eyeMat) {
    eyeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.16, metalness: 0 });
    eyeMat.name = 'or-eye';
  }
  return eyeMat;
}

/** Creatures share the main surface material (its 'fur' kind carries the soft, wavy strands). */
function matCreature(): THREE.MeshStandardMaterial {
  return matStandard;
}

function noise01(p: THREE.Vector3, f: number, seed: number): number {
  return fbm3(p.x * f, p.y * f, p.z * f, seed, 2);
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

function makeQuadBones(rb: BoneMaker, d: QuadDims): QuadBones {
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

/** Bind-space position of a bone (bones are at rest while building). */
function bpos(b: THREE.Bone): THREE.Vector3 {
  b.updateWorldMatrix(true, false);
  return new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);
}

/** Weights for the neck region: projection along the neck from its pivot (body → neck → head). */
function neckW(B: QuadBones, knots: [number, number, number, number]): WFn {
  const n0 = bpos(B.neck), h0 = bpos(B.head);
  const dir = h0.clone().sub(n0).normalize();
  const tmp = new THREE.Vector3();
  return chain((p) => tmp.copy(p).sub(n0).dot(dir), [[B.body, knots[0]], [B.neck, knots[1]], [B.neck, knots[2]], [B.head, knots[3]]]);
}

/** Leg station: [y, z offset, half width, front depth, back depth]. */
type LegSt = [number, number, number, number, number];

/** Smooth leg from the body down to the paw bone, blended across shoulder/hip, knee/elbow and wrist/hock. */
function legGeo(x: number, z: number, st: LegSt[], radial: number, sub: number): THREE.BufferGeometry {
  return new Loft(st.map(([y, dz, w, f, b]) => ({ c: [x, y, z + dz] as V3, w, up: f, dn: b })), [1, 0, 0]).geometry(radial, sub, { caps: [0.4, 0.3] });
}
function legW(B: QuadBones, L: QuadBones['legs'][number], blend: [number, number, number]): WFn {
  const top = bpos(L.up).y, knee = bpos(L.lo).y, ank = bpos(L.paw).y;
  const parent = L.front ? B.chest : B.hip;
  const [bt, bk, ba] = blend;
  return chain((p) => -p.y, [[parent, -top - bt], [L.up, -top + bt * 0.9], [L.up, -knee - bk], [L.lo, -knee + bk], [L.lo, -ank - ba], [L.paw, -ank + ba]]);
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

interface Buildable {
  build(boundsCenter: V3, boundsRadius: number, shellLayers?: number): { meshes: THREE.SkinnedMesh[]; skeleton: THREE.Skeleton; root: THREE.Bone };
}

function finishRig(rb: Buildable, scale: number, height: number, length: number, animate: (dt: number, a: BeastAnim) => void, name: string, shells = 0): BeastRig {
  const root = new THREE.Group();
  root.name = name;
  const scaler = new THREE.Group();
  scaler.scale.setScalar(scale);
  root.add(scaler);
  const res = rb.build([0, height * 0.5, 0], Math.max(height, length) * 0.9, shells);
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

// ------------------------------------------------------------------ wolf

const WOLF_SHELLS = 7;

export function createWolf(opts: { fur?: number; scale?: number; glowEyes?: number | null; hollow?: boolean } = {}): BeastRig {
  const hollow = !!opts.hollow;
  // the ash-furred pack mother: a hollow wolf with its own fur color (boss)
  const boss = hollow && opts.fur != null;
  const furHex = opts.fur ?? (hollow ? 0x2a2630 : 0x6b6259);
  const d: QuadDims = {
    H: 0.8, L: 0.3, legW: 0.11, ul: 0.27, ll: 0.27, paw: 0.07,
    neck: [0, 0.1, 0.15], neckPitch: -0.65, neckLen: 0.24, tailPitch: -0.75, stride: 1.25, halfWidth: 0.15,
  };
  const rb = new SoftRig();
  const B = makeQuadBones(rb, d);
  const r = rng(hollow ? (boss ? 913 : 412) : 77);
  const glowMat = hollow || opts.glowEyes != null ? matEmissive(opts.glowEyes ?? 0xa060ff, 2.2) : null;

  // palette: dark saddle, warm flanks, pale belly/throat/legs/cheeks
  const F = new THREE.Color(furHex);
  const back = F.clone().multiplyScalar(hollow ? 0.55 : 0.48).lerp(new THREE.Color(0x1c1816), 0.2);
  const side = F.clone();
  const warm = F.clone().lerp(new THREE.Color(hollow ? (boss ? 0x9a8a7a : 0x4a4250) : 0xa57a48), hollow ? 0.3 : 0.34);
  const pale = hollow
    ? F.clone().lerp(new THREE.Color(boss ? 0xd8d2c8 : 0x6a6478), boss ? 0.6 : 0.5)
    : F.clone().lerp(new THREE.Color(0xe0d4bc), 0.66);
  const black = new THREE.Color(0x141110);
  const bodyCol: ColFn = (p, n, _s, out) => {
    const dorsal = smoothstep(0.15, 0.9, n.y) * smoothstep(0.4, 0.62, p.y);
    const ventral = smoothstep(0.05, -0.65, n.y);
    const throat = smoothstep(0.36, 0.52, p.z) * smoothstep(0.3, -0.45, n.y - n.z * 0.5) * smoothstep(0.98, 0.8, p.y);
    const nz = noise01(p, 7, 5) - 0.5;
    out.copy(side).lerp(warm, smoothstep(0.3, 0.9, Math.abs(n.x)) * 0.55);
    out.lerp(back, Math.min(1, dorsal * (0.95 + nz)));
    out.lerp(pale, Math.min(1, ventral + throat));
    // pale lower legs, dark front stripe on the forelegs
    out.lerp(pale, smoothstep(0.36, 0.08, p.y) * (0.25 + 0.35 * smoothstep(0.2, -0.6, n.z)));
    if (p.z > 0.15 && p.y < 0.52 && Math.abs(p.x) > 0.05) out.lerp(back, smoothstep(0.45, 0.9, n.z) * smoothstep(0.1, 0.32, p.y) * 0.65);
    if (hollow) out.lerp(black, smoothstep(0.55, 0.72, noise01(p, 4.5, 21)) * 0.65);
    out.multiplyScalar(1 + nz * 0.24);
  };
  const furLen = (p: THREE.Vector3, n: THREE.Vector3): number => {
    const ruff = smoothstep(0.3, 0.46, p.z) * smoothstep(0.68, 0.56, p.z) * (boss ? 1.5 : 1);
    const fringe = smoothstep(-0.3, -0.85, n.y) * smoothstep(-0.3, 0.1, p.z);
    const leg = smoothstep(0.46, 0.3, p.y);
    return Math.max(0, (0.026 + ruff * 0.03 + fringe * 0.012) * (1 - leg * 0.8)) * (hollow ? 0.8 : 1);
  };

  // ---- torso + neck: one smooth loft from rump to the back of the skull
  const body = new Loft([
    { c: [0, 0.705, -0.575], w: 0.045, up: 0.04, dn: 0.05 },
    { c: [0, 0.7, -0.53], w: 0.1, up: 0.085, dn: 0.11 },
    { c: [0, 0.685, -0.42], w: 0.135, up: 0.105, dn: 0.16, wb: 0.14 },
    { c: [0, 0.675, -0.27], w: 0.12, up: 0.115, dn: 0.105, wb: 0.12 },
    { c: [0, 0.67, -0.1], w: 0.13, up: 0.13, dn: 0.15, wb: 0.11 },
    { c: [0, 0.66, 0.1], w: 0.155, up: 0.16, dn: 0.245, wb: 0.125 },
    { c: [0, 0.685, 0.28], w: 0.165, up: 0.165, dn: 0.265, wb: 0.14 },
    { c: [0, 0.73, 0.41], w: 0.14, up: 0.15, dn: 0.235, wb: 0.11 },
    { c: [0, 0.815, 0.5], w: 0.112, up: 0.115, dn: 0.15 },
    { c: [0, 0.888, 0.572], w: 0.092, up: 0.094, dn: 0.11 },
    { c: [0, 0.94, 0.625], w: 0.055, up: 0.055, dn: 0.055 },
  ]);
  const bodyShape = (s: number, th: number): number => {
    const a = th > Math.PI ? th - 2 * Math.PI : th;
    const blade = Math.exp(-((s - 6.0) ** 2) / 0.25) * Math.exp(-((Math.abs(a) - 0.55) ** 2) / 0.06);
    const haunch = Math.exp(-((s - 2.0) ** 2) / 0.5) * Math.abs(Math.sin(th)) * Math.max(0, Math.cos(th) + 0.3);
    const mane = Math.exp(-((s - 7.6) ** 2) / 0.8) * (0.6 + 0.4 * Math.cos(th)) * (boss ? 1.5 : 1);
    return 1 + blade * 0.07 + haunch * 0.06 + mane * 0.12;
  };
  const bw = neckW(B, [-0.03, 0.07, 0.16, 0.23]);
  rb.add(null, body.geometry(hollow ? 16 : 18, 2, { shape: bodyShape, caps: [0.7, 0.4] }), { color: bodyCol, surf: 'fur', w: bw, fur: furLen });

  // ---- legs: shoulder/thigh mass, slim forearm/shin, knobby wrist/hock, paw
  for (const L of B.legs) {
    const up = bpos(L.up);
    const st: LegSt[] = L.front
      ? [[0.74, 0.0, 0.028, 0.04, 0.045], [0.6, 0.0, 0.044, 0.064, 0.07], [0.45, -0.018, 0.043, 0.048, 0.064], [0.32, -0.012, 0.032, 0.033, 0.034], [0.13, -0.002, 0.025, 0.026, 0.024], [0.035, 0.012, 0.029, 0.035, 0.025]]
      : [[0.72, 0.0, 0.032, 0.05, 0.05], [0.6, 0.0, 0.05, 0.07, 0.085], [0.45, 0.0, 0.053, 0.06, 0.082], [0.29, 0.0, 0.034, 0.031, 0.058], [0.1, 0.0, 0.023, 0.022, 0.031], [0.01, 0.012, 0.027, 0.033, 0.025]];
    rb.add(null, legGeo(up.x - L.side * 0.012, up.z, st, 7, 2), { color: bodyCol, surf: 'fur', w: legW(B, L, [0.07, 0.035, 0.03]), fur: (p, n) => furLen(p, n) * smoothstep(0.44, 0.62, p.y) });
    // paw: rounded, toes hinted, dark pads underneath
    const pawLen = L.front ? 0.07 : 0.064;
    const paw = new Loft([
      { c: [0, 0.03, -0.028], w: 0.017, up: 0.016, dn: 0.016 },
      { c: [0, 0.03, -0.01], w: 0.026, up: 0.026, dn: 0.022 },
      { c: [0, 0.024, 0.017], w: 0.031, up: 0.021, dn: 0.018, n: 2.4 },
      { c: [0, 0.018, pawLen - 0.028], w: 0.028, up: 0.016, dn: 0.015, n: 2.4 },
      { c: [0, 0.014, pawLen - 0.012], w: 0.016, up: 0.01, dn: 0.011 },
    ]);
    const pawY = -d.paw;
    rb.add(L.paw, paw.geometry(7, 1, { caps: [0.5, 0.6] }), {
      p: [0, pawY, 0.008], s: 1.15, color: (p, n, _s, out) => { out.copy(pale).lerp(warm, 0.25).lerp(black, smoothstep(-0.3, -0.75, n.y) + smoothstep(0.035, 0.06, p.z) * 0.6); }, surf: 'fur', localColor: true,
    });
  }

  // ---- tail: bushy, carried low, dark tip
  const t0 = bpos(B.tail0);
  const tail = new Loft([
    { c: [0, t0.y + 0.005, t0.z + 0.06], w: 0.032, up: 0.03, dn: 0.03 },
    { c: [0, t0.y, t0.z - 0.01], w: 0.042, up: 0.044, dn: 0.04 },
    { c: [0, t0.y - 0.004, t0.z - 0.12], w: 0.058, up: 0.064, dn: 0.058 },
    { c: [0, t0.y - 0.01, t0.z - 0.26], w: 0.07, up: 0.077, dn: 0.072 },
    { c: [0, t0.y - 0.016, t0.z - 0.4], w: 0.064, up: 0.068, dn: 0.064 },
    { c: [0, t0.y - 0.02, t0.z - 0.505], w: 0.04, up: 0.042, dn: 0.04 },
    { c: [0, t0.y - 0.022, t0.z - 0.56], w: 0.01, up: 0.012, dn: 0.01 },
  ], [-1, 0, 0]);
  const tailCol: ColFn = (p, n, _s, out) => {
    const u = (t0.z - p.z) / 0.56;
    out.copy(side).lerp(back, smoothstep(0.0, 0.8, n.y) * 0.9).lerp(pale, smoothstep(0.1, -0.7, n.y) * 0.8);
    out.lerp(black, smoothstep(0.74, 0.92, u) * (hollow ? 0.7 : 1));
    out.multiplyScalar(0.92 + 0.16 * noise01(p, 9, 8));
  };
  const tz = t0.z;
  const tailW = chain((p) => -p.z, [[B.hip, -tz - 0.04], [B.tail0, -tz + 0.03], [B.tail0, -tz + 0.17], [B.tail1, -tz + 0.29]]);
  rb.add(null, tail.geometry(hollow ? 10 : 12, 2, { caps: [0.4, 0.8] }), { color: tailCol, surf: 'fur', w: tailW, fur: (p) => (0.05 - smoothstep(-0.95, -1.05, p.z) * 0.03) * (hollow ? 0.7 : 1) });

  // ---- head (authored at 1/K scale in head-local space)
  const K = 1.22;
  const hp = (x: number, y: number, z: number): V3 => [x * K, y * K, z * K];
  const head = new Loft([
    { c: [0, 0.035, -0.08], w: 0.03, up: 0.03, dn: 0.03 },
    { c: [0, 0.035, -0.058], w: 0.068, up: 0.068, dn: 0.062 },
    { c: [0, 0.03, -0.005], w: 0.088, up: 0.078, dn: 0.074, wb: 0.08 },
    { c: [0, 0.02, 0.05], w: 0.078, up: 0.066, dn: 0.07, wb: 0.064 },
    { c: [0, 0.002, 0.104], w: 0.048, up: 0.046, dn: 0.044 },
    { c: [0, -0.008, 0.17], w: 0.042, up: 0.041, dn: 0.034, n: 2.3 },
    { c: [0, -0.015, 0.24], w: 0.036, up: 0.036, dn: 0.03, n: 2.3 },
    { c: [0, -0.019, 0.276], w: 0.02, up: 0.024, dn: 0.019 },
  ]);
  const eyeP: V3 = [0.053, 0.047, 0.076];
  const headShape = (s: number, th: number): number => {
    const a = th > Math.PI ? th - 2 * Math.PI : th;
    const brow = Math.exp(-((s - 3.1) ** 2) / 0.12) * Math.exp(-((Math.abs(a) - 0.75) ** 2) / 0.05);
    const cheek = Math.exp(-((s - 2.4) ** 2) / 0.3) * Math.exp(-((Math.abs(a) - 1.9) ** 2) / 0.12);
    const stop = Math.exp(-((s - 3.7) ** 2) / 0.12) * Math.exp(-(a * a) / 0.15);
    return 1 + brow * 0.1 + cheek * 0.08 - stop * 0.05;
  };
  const lipC = new THREE.Color(0x1e1412);
  const headCol: ColFn = (p, n, s, out) => {
    const ex = Math.abs(p.x) - eyeP[0], ey = p.y - eyeP[1], ez = p.z - eyeP[2];
    const eyeD = Math.sqrt(ex * ex + ey * ey * 1.8 + ez * ez);
    const top = smoothstep(0.1, 0.8, n.y);
    out.copy(side).lerp(back, top * smoothstep(4.4, 2.0, s) * 0.85);
    out.lerp(warm, smoothstep(3.6, 4.6, s) * top * 0.7);
    const cheek = smoothstep(0.15, -0.5, n.y) + smoothstep(0.5, 0.9, Math.abs(n.x)) * smoothstep(3.3, 4.6, s) * smoothstep(0.012, -0.01, p.y);
    out.lerp(pale, Math.min(1, cheek));
    const brow = Math.exp(-((Math.abs(p.x) - 0.038) ** 2 + (p.y - 0.083) ** 2 * 2 + (p.z - 0.068) ** 2) / 0.00018);
    out.lerp(pale, brow * 0.85);
    out.lerp(black, smoothstep(0.03, 0.018, eyeD));
    out.lerp(lipC, smoothstep(-0.55, -0.8, n.y) * smoothstep(3.7, 4.5, s));
    out.multiplyScalar(0.94 + 0.12 * noise01(p, 25, 4));
  };
  rb.add(B.head, head.geometry(hollow ? 12 : 14, 2, { shape: headShape, caps: [0.5, 0.5] }), { s: K, color: headCol, localColor: true, surf: 'fur' });
  rb.add(B.head, blob(0.019, { detail: 1, amp: 0.04, seed: 3, scale: [1.2, 0.85, 1] }), { p: hp(0, -0.003, 0.274), s: K, color: 0x121010, surf: 'leather', mat: hollow ? matCreature() : matEye() });
  for (const sx of [-1, 1]) {
    const e = eyeGeo(0.019, new THREE.Color(0xd8a036), 0.5);
    rb.add(B.head, glowMat ? new THREE.SphereGeometry(0.019, 6, 4) : e.geo, { p: hp(sx * eyeP[0], eyeP[1], eyeP[2]), r: [0.15, sx * 0.62, sx * -0.28], s: [K, K * (glowMat ? 0.42 : 0.58), K * 0.9], color: glowMat ? 0xffffff : e.color, localColor: true, mat: glowMat ?? matEye() });
  }
  // ears: tall, cupped, pale inside, dark rims
  const ear = new Loft([
    { c: [0, 0, 0], w: 0.045, up: 0.026, dn: 0.024 },
    { c: [0, 0.045, -0.006], w: 0.034, up: 0.019, dn: 0.018 },
    { c: [0, 0.085, -0.012], w: 0.015, up: 0.01, dn: 0.01 },
    { c: [0, 0.108, -0.016], w: 0.003, up: 0.003, dn: 0.003 },
  ]);
  const cup = (_s: number, th: number) => (Math.cos(th) < 0 ? 1 - 1.65 * smoothstep(0.0, -0.4, Math.cos(th)) * (1 - Math.abs(Math.sin(th)) * 0.2) : 1);
  const earCol: ColFn = (p, n, _s, out) => {
    const inner = smoothstep(0.1, 0.6, n.z) * smoothstep(0.036, 0.018, Math.abs(p.x) + Math.max(0, p.y - 0.07) * 0.3);
    out.copy(back).lerp(side, 0.3).lerp(pale, inner * 0.9).lerp(black, smoothstep(0.075, 0.105, p.y) * 0.5);
  };
  for (const sx of [-1, 1]) {
    const eg = ear.geometry(10, 1, { shape: cup, caps: [0.3, 0.5] });
    // the mother's left ear is torn
    if (boss && sx > 0) eg.scale(1, 0.72, 1);
    rb.add(B.head, eg, { p: hp(sx * 0.05, 0.084, -0.012), r: [-0.2, sx * -0.35, sx * -0.28], s: K, color: earCol, localColor: true, surf: 'fur' });
  }
  // teeth
  for (const sx of [-1, 1]) {
    rb.add(B.head, horn([[sx * 0.021, -0.036, 0.236], [sx * 0.022, -0.045, 0.239], [sx * 0.023, -0.053, 0.237]], 0.005, 0.0008, hollow ? 3 : 4), { s: K, color: 0xece4d0, surf: 'bone' });
    rb.add(B.jaw, horn([[sx * 0.016, -0.004, 0.17], [sx * 0.017, 0.008, 0.172], [sx * 0.018, 0.019, 0.168]], 0.0045, 0.0007, hollow ? 3 : 4), { s: K, color: 0xece4d0, surf: 'bone' });
  }
  // lower jaw with tongue
  const jaw = new Loft([
    { c: [0, -0.02, -0.07], w: 0.04, up: 0.025, dn: 0.03 },
    { c: [0, -0.022, -0.01], w: 0.048, up: 0.02, dn: 0.032 },
    { c: [0, -0.02, 0.07], w: 0.036, up: 0.015, dn: 0.022 },
    { c: [0, -0.018, 0.15], w: 0.026, up: 0.012, dn: 0.016 },
    { c: [0, -0.017, 0.2], w: 0.012, up: 0.008, dn: 0.008 },
  ]);
  rb.add(B.jaw, jaw.geometry(10, 1, { caps: [0.5, 0.6] }), {
    s: K, color: (p, n, _s, out) => { out.copy(pale).lerp(lipC, smoothstep(0.3, 0.8, n.y) * smoothstep(0.0, 0.05, p.z)); }, localColor: true, surf: 'fur',
  });
  rb.add(B.jaw, blob(0.022, { detail: 0, amp: 0.0, scale: [0.85, 0.3, 2.6] }), { p: hp(0, -0.016, 0.09), s: K, color: 0x8a3a3a, surf: 'skin' });

  // ---- fur clumps: hackles over the neck and withers, side ruff framing the face, chest locks
  const mane = boss ? 1.35 : 1;
  const locks: [number, number, number, number][] = []; // [s, th, length, width]; th 0 = spine, π = throat
  const hackles = hollow ? (boss ? 4 : 3) : 5;
  for (let i = 0; i < hackles; i++) for (const sx of [-1, 1]) locks.push([6.5 + i * 0.5, sx * (0.22 + (i % 2) * 0.22), 0.12 * mane, 0.05 * mane]);
  for (const sx of [-1, 1]) locks.push([8.25, sx * 1.35, 0.12 * mane, 0.055 * mane], [8.0, sx * 1.95, 0.13 * mane, 0.055 * mane]);
  locks.push([7.0, Math.PI, 0.17 * mane, 0.045 * mane], [7.5, Math.PI - 0.5, 0.15 * mane, 0.042 * mane], [7.5, Math.PI + 0.5, 0.15 * mane, 0.042 * mane]);
  for (const [s0, th, len, wid] of locks) {
    const s = s0 + range(r, -0.1, 0.1);
    const { p, n } = body.point(s, th + range(r, -0.06, 0.06), -0.02, bodyShape);
    const bottom = Math.max(0, -n.y);
    const dir = n.clone().multiplyScalar(0.22).add(new THREE.Vector3(0, -0.2 - bottom * 0.9, -0.9 + bottom * 0.5));
    const l = len * range(r, 0.85, 1.15) * (hollow && !boss ? range(r, 0.6, 1.1) : 1);
    const g = clump(p, n, dir, l, wid * range(r, 0.85, 1.15), 0.017, 0.22, 6, 3);
    const c0 = new THREE.Color();
    bodyCol(p, n, s, c0);
    rb.add(null, g, { color: (q, _n, _s, out) => { out.copy(c0).multiplyScalar(0.82 + 0.3 * smoothstep(0, l, q.distanceTo(p))); }, surf: 'hair', w: fixedW(bw(p, s)) });
  }
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 2; i++) {
      const base = new THREE.Vector3(sx * 0.07, -0.01 - i * 0.03, 0.03 - i * 0.02).multiplyScalar(K);
      const g = clump(base, new THREE.Vector3(sx, -0.2, 0), new THREE.Vector3(sx * 0.35, -0.3 - i * 0.2, -0.85), (0.08 + i * 0.015) * K, 0.032 * K, 0.016, 0.2, 6, 3);
      rb.add(B.head, g, { color: (q, _n, _s, out) => { out.copy(pale).lerp(side, 0.3 + i * 0.15); out.multiplyScalar(0.85 + 0.3 * smoothstep(0, 0.08, q.distanceTo(base))); }, localColor: true, surf: 'hair' });
    }
  }

  // ---- corruption: jagged bone ridge down the spine, ribs through the fur, glowing cracks, scars
  if (hollow && glowMat) {
    const boneC = boss ? 0xcfc6b4 : 0xa69e92;
    const plates = 8;
    for (let i = 0; i < plates; i++) {
      const s = 1.3 + i * (7.0 / plates);
      const { p } = body.point(s, 0, -0.03, bodyShape);
      const h = (0.075 + 0.065 * Math.sin((i / (plates - 1)) * Math.PI)) * (boss ? 1.3 : 1) * range(r, 0.8, 1.15);
      const g = horn(arc([p.x, p.y, p.z], [p.x, p.y + h * 0.7, p.z - h * 0.1], [p.x, p.y + h, p.z - h * 0.8], 3), 0.026 * (boss ? 1.25 : 1), 0.002, 3);
      rb.add(null, g, { color: (q, _n, _s, out) => { out.set(boneC).multiplyScalar(0.7 + 0.45 * smoothstep(p.y, p.y + h, q.y)); }, surf: 'bone', w: fixedW(bw(p, s)) });
    }
    for (const sx of [-1, 1]) {
      for (let i = 0; i < (boss ? 2 : 3); i++) {
        const s = 4.8 + i * 0.45;
        const pts: V3[] = [];
        for (let k = 0; k <= 2; k++) {
          const q = body.point(s - k * 0.08, sx * (0.8 + k * 0.45), 0.004, bodyShape).p;
          pts.push([q.x, q.y, q.z]);
        }
        rb.add(null, sweep(pts, [0.009, 0.013, 0.006], 4), { color: boneC, surf: 'bone', w: fixedW([[B.body, 1]]) });
        if (i < 2) {
          const cpts: V3[] = [];
          for (let k = 0; k <= 2; k++) {
            const q = body.point(s + 0.22 - k * 0.08 + (k === 1 ? 0.05 : 0), sx * (0.85 + k * 0.42), 0.0015, bodyShape).p;
            cpts.push([q.x, q.y, q.z]);
          }
          rb.add(null, sweep(cpts, [0.003, 0.009, 0.003], 3), { color: 0xffffff, mat: glowMat, w: fixedW([[B.body, 1]]) });
        }
      }
    }
    const cracks: [number, number, number][] = [[6.3, 1.25, 1], [2.4, 1.05, 1], [8.3, 1.45, -1], [6.4, 1.3, -1], [2.1, 1.3, -1]];
    for (const [s0, th0, sx] of cracks) {
      const pts: V3[] = [];
      for (let k = 0; k <= 3; k++) {
        const q = body.point(s0 - k * 0.3, sx * (th0 + (k % 2 ? 0.16 : -0.1) + k * 0.08), 0.0015, bodyShape).p;
        pts.push([q.x, q.y, q.z]);
      }
      rb.add(null, sweep(pts, [0.002, 0.009, 0.007, 0.002], 3), { color: 0xffffff, mat: glowMat, w: bw });
    }
    if (boss) {
      // three claw scars across the left eye, ember-lit
      for (let i = 0; i < 3; i++) {
        const y0 = 0.1 - i * 0.02;
        rb.add(B.head, sweep([[0.05, y0, 0.035 + i * 0.012], [0.07, y0 - 0.035, 0.085 + i * 0.012], [0.058, y0 - 0.07, 0.13 + i * 0.012]], [0.0012, 0.0035, 0.0012], 3), { s: K, color: 0xffffff, mat: glowMat });
      }
      // bone spurs breaking out of the shoulders
      for (const sx of [-1, 1]) {
        const { p } = body.point(6.0, sx * 0.75, -0.03, bodyShape);
        rb.add(null, horn(arc([p.x, p.y, p.z], [p.x + sx * 0.05, p.y + 0.08, p.z - 0.02], [p.x + sx * 0.065, p.y + 0.14, p.z - 0.13], 3), 0.028, 0.002, 5), { color: boneC, surf: 'bone', w: fixedW([[B.body, 1]]) });
      }
    }
  }
  return finishRig(rb, opts.scale ?? 1, 1.05, 1.5, quadAnimator(B, d), hollow ? 'hollow-wolf' : 'wolf', WOLF_SHELLS);
}

/** Cloven hoof with a short pastern, in the paw bone's space (top at y=0, sole at y=-h). */
function hoofGeo(h: number, w: number, len: number): THREE.BufferGeometry {
  return new Loft([
    { c: [0, 0.01, 0], w: w * 0.62, up: w * 0.62, dn: w * 0.62 },
    { c: [0, -h * 0.45, 0.002], w: w * 0.72, up: w * 0.75, dn: w * 0.7 },
    { c: [0, -h * 0.62, 0.004], w: w * 0.92, up: len * 0.55, dn: w * 0.75, n: 2.3 },
    { c: [0, -h, 0.008], w: w * 1.05, up: len * 0.72, dn: w * 0.8, n: 2.6 },
  ], [1, 0, 0]).geometry(8, 1, { caps: [0.4, 0.05] });
}
const hoofCol = (h: number, hoof: THREE.Color, skin: THREE.Color): ColFn => (p, n, _s, out) => {
  out.copy(skin).lerp(hoof, smoothstep(-h * 0.42, -h * 0.55, p.y));
  // the split between the two toes
  if (p.y < -h * 0.5 && n.z > 0.6 && Math.abs(p.x) < 0.004) out.multiplyScalar(0.4);
};

// ------------------------------------------------------------------ deer

export function createDeer(opts: { scale?: number } = {}): BeastRig {
  const d: QuadDims = {
    H: 1.05, L: 0.33, legW: 0.1, ul: 0.4, ll: 0.42, paw: 0.08,
    neck: [0, 0.12, 0.16], neckPitch: -1.05, neckLen: 0.42, tailPitch: 0.3, stride: 1.6, halfWidth: 0.16,
  };
  const rb = new SoftRig();
  const B = makeQuadBones(rb, d);
  const coat = new THREE.Color(0x7e5c40);
  const back = new THREE.Color(0x4e3a2a);
  const cream = new THREE.Color(0xe6d8bc);
  const white = new THREE.Color(0xf2ece0);
  const legC = new THREE.Color(0x6e5440);
  const dark = new THREE.Color(0x17120f);
  const bodyCol: ColFn = (p, n, _s, out) => {
    const nz = noise01(p, 6, 11) - 0.5;
    out.copy(coat).lerp(back, smoothstep(0.3, 0.95, n.y) * smoothstep(0.85, 1.0, p.y) * (0.8 + nz));
    out.lerp(cream, smoothstep(-0.1, -0.7, n.y) * smoothstep(1.2, 1.0, p.y));
    // white rump patch and throat
    out.lerp(white, smoothstep(-0.42, -0.52, p.z) * smoothstep(-0.2, -0.6, n.z) * smoothstep(0.82, 0.9, p.y));
    out.lerp(white, smoothstep(0.5, 0.58, p.z) * smoothstep(1.15, 1.25, p.y) * smoothstep(1.45, 1.38, p.y) * smoothstep(0.2, 0.7, n.z - n.y * 0.3));
    out.lerp(legC, smoothstep(0.62, 0.4, p.y) * 0.85);
    if (n.x * Math.sign(p.x) < -0.4) out.lerp(cream, smoothstep(0.55, 0.3, p.y) * 0.4);
    out.multiplyScalar(1 + nz * 0.16);
  };

  const body = new Loft([
    { c: [0, 0.995, -0.565], w: 0.04, up: 0.035, dn: 0.04 },
    { c: [0, 0.99, -0.52], w: 0.1, up: 0.09, dn: 0.11 },
    { c: [0, 0.975, -0.4], w: 0.13, up: 0.115, dn: 0.15, wb: 0.12 },
    { c: [0, 0.965, -0.22], w: 0.125, up: 0.125, dn: 0.14, wb: 0.11 },
    { c: [0, 0.96, -0.02], w: 0.135, up: 0.135, dn: 0.17, wb: 0.12 },
    { c: [0, 0.965, 0.18], w: 0.14, up: 0.145, dn: 0.205, wb: 0.12 },
    { c: [0, 0.995, 0.34], w: 0.125, up: 0.145, dn: 0.2, wb: 0.1 },
    { c: [0, 1.07, 0.45], w: 0.09, up: 0.1, dn: 0.14 },
    { c: [0, 1.2, 0.525], w: 0.064, up: 0.07, dn: 0.088 },
    { c: [0, 1.33, 0.6], w: 0.055, up: 0.058, dn: 0.07 },
    { c: [0, 1.43, 0.665], w: 0.05, up: 0.052, dn: 0.056 },
    { c: [0, 1.47, 0.69], w: 0.03, up: 0.03, dn: 0.03 },
  ]);
  const bodyShape = (s: number, th: number): number => {
    const a = th > Math.PI ? th - 2 * Math.PI : th;
    const blade = Math.exp(-((s - 6.0) ** 2) / 0.25) * Math.exp(-((Math.abs(a) - 0.5) ** 2) / 0.06);
    const haunch = Math.exp(-((s - 2.1) ** 2) / 0.5) * Math.abs(Math.sin(th)) * Math.max(0, Math.cos(th) + 0.3);
    return 1 + blade * 0.06 + haunch * 0.07;
  };
  const bw = neckW(B, [-0.05, 0.08, 0.3, 0.4]);
  rb.add(null, body.geometry(18, 2, { shape: bodyShape, caps: [0.7, 0.4] }), { color: bodyCol, surf: 'fur', w: bw });

  for (const L of B.legs) {
    const up = bpos(L.up);
    const st: LegSt[] = L.front
      ? [[0.98, 0, 0.03, 0.045, 0.045], [0.84, 0, 0.045, 0.065, 0.065], [0.7, -0.015, 0.034, 0.04, 0.055], [0.55, -0.01, 0.024, 0.026, 0.027], [0.48, -0.004, 0.026, 0.028, 0.026], [0.3, 0, 0.016, 0.018, 0.017], [0.13, 0.002, 0.016, 0.019, 0.018], [0.07, 0.004, 0.014, 0.016, 0.015]]
      : [[0.95, 0, 0.035, 0.05, 0.05], [0.82, 0, 0.055, 0.075, 0.09], [0.66, 0, 0.045, 0.05, 0.07], [0.48, 0, 0.026, 0.026, 0.042], [0.36, 0, 0.022, 0.02, 0.04], [0.22, 0, 0.016, 0.017, 0.02], [0.08, 0.002, 0.016, 0.018, 0.018], [0.035, 0.004, 0.014, 0.016, 0.015]];
    rb.add(null, legGeo(up.x - L.side * 0.012, up.z, st, 7, 2), { color: bodyCol, surf: 'fur', w: legW(B, L, [0.08, 0.04, 0.03]) });
    rb.add(L.paw, hoofGeo(d.paw, 0.021, 0.05), { color: hoofCol(d.paw, dark, legC), localColor: true, surf: 'bone' });
  }

  // tail: short, flagging, white beneath
  const t0 = bpos(B.tail0);
  const tail = new Loft([
    { c: [0, t0.y, t0.z + 0.05], w: 0.025, up: 0.02, dn: 0.02 },
    { c: [0, t0.y, t0.z - 0.02], w: 0.04, up: 0.02, dn: 0.024 },
    { c: [0, t0.y - 0.01, t0.z - 0.1], w: 0.038, up: 0.018, dn: 0.022 },
    { c: [0, t0.y - 0.02, t0.z - 0.15], w: 0.012, up: 0.008, dn: 0.008 },
  ], [-1, 0, 0]);
  const tz = t0.z;
  rb.add(null, tail.geometry(8, 2, { caps: [0.4, 0.6] }), {
    color: (p, n, _s, out) => { out.copy(coat).lerp(back, smoothstep(0.2, 0.8, n.y)).lerp(white, smoothstep(0.1, -0.5, n.y)); }, surf: 'fur',
    w: chain((p) => -p.z, [[B.hip, -tz - 0.03], [B.tail0, -tz + 0.03], [B.tail0, -tz + 0.08], [B.tail1, -tz + 0.14]]),
  });

  // head
  const head = new Loft([
    { c: [0, 0.03, -0.075], w: 0.03, up: 0.03, dn: 0.03 },
    { c: [0, 0.035, -0.055], w: 0.058, up: 0.058, dn: 0.052 },
    { c: [0, 0.03, -0.005], w: 0.068, up: 0.062, dn: 0.062, wb: 0.058 },
    { c: [0, 0.016, 0.06], w: 0.056, up: 0.052, dn: 0.054, wb: 0.046 },
    { c: [0, -0.004, 0.12], w: 0.039, up: 0.04, dn: 0.042 },
    { c: [0, -0.02, 0.18], w: 0.031, up: 0.033, dn: 0.032 },
    { c: [0, -0.03, 0.225], w: 0.029, up: 0.029, dn: 0.028 },
    { c: [0, -0.033, 0.252], w: 0.017, up: 0.019, dn: 0.017 },
  ]);
  const headShape = (s: number, th: number): number => {
    const a = th > Math.PI ? th - 2 * Math.PI : th;
    const brow = Math.exp(-((s - 3.0) ** 2) / 0.12) * Math.exp(-((Math.abs(a) - 0.85) ** 2) / 0.06);
    const cheek = Math.exp(-((s - 3.3) ** 2) / 0.3) * Math.exp(-((Math.abs(a) - 2.0) ** 2) / 0.12);
    return 1 + brow * 0.08 + cheek * 0.06;
  };
  const eyeP: V3 = [0.05, 0.034, 0.058];
  const headCol: ColFn = (p, n, s, out) => {
    const ex = Math.abs(p.x) - eyeP[0], ey = p.y - eyeP[1], ez = p.z - eyeP[2];
    const eyeD = Math.sqrt(ex * ex + ey * ey + ez * ez);
    out.copy(coat).lerp(back, smoothstep(0.3, 0.9, n.y) * smoothstep(4.5, 2.5, s) * 0.7);
    out.lerp(cream, smoothstep(-0.2, -0.7, n.y));
    out.lerp(white, smoothstep(0.026, 0.02, eyeD) * 0.9); // eye ring
    out.lerp(dark, smoothstep(0.02, 0.016, eyeD));
    // pale band behind the dark nose, dark chin
    out.lerp(white, smoothstep(5.2, 5.6, s) * smoothstep(6.4, 6.0, s) * 0.85);
    out.lerp(dark, smoothstep(6.2, 6.6, s));
    out.multiplyScalar(0.95 + 0.1 * noise01(p, 25, 4));
  };
  rb.add(B.head, head.geometry(14, 2, { shape: headShape, caps: [0.5, 0.6] }), { color: headCol, localColor: true, surf: 'fur' });
  rb.add(B.head, blob(0.017, { detail: 1, amp: 0.03, seed: 3, scale: [1.25, 0.9, 0.9] }), { p: [0, -0.024, 0.252], color: 0x141010, surf: 'leather', mat: matEye() });
  for (const sx of [-1, 1]) {
    const e = eyeGeo(0.016, new THREE.Color(0x3a2418), 0.6);
    rb.add(B.head, e.geo, { p: [sx * eyeP[0], eyeP[1], eyeP[2]], r: [0.05, sx * 0.95, 0], s: [1, 0.8, 0.9], color: e.color, localColor: true, mat: matEye() });
  }
  // large cupped ears held out to the sides
  const ear = new Loft([
    { c: [0, 0, 0], w: 0.028, up: 0.018, dn: 0.016 },
    { c: [0, 0.05, -0.004], w: 0.05, up: 0.02, dn: 0.018 },
    { c: [0, 0.105, -0.01], w: 0.04, up: 0.014, dn: 0.012 },
    { c: [0, 0.145, -0.014], w: 0.006, up: 0.004, dn: 0.004 },
  ]);
  const cup = (_s: number, th: number) => (Math.cos(th) < 0 ? 1 - 1.7 * smoothstep(0.0, -0.4, Math.cos(th)) * (1 - Math.abs(Math.sin(th)) * 0.25) : 1);
  const earCol: ColFn = (p, n, _s, out) => {
    const inner = smoothstep(0.1, 0.6, n.z) * smoothstep(0.042, 0.022, Math.abs(p.x) + Math.max(0, p.y - 0.11) * 0.4);
    out.copy(coat).lerp(cream, inner * 0.85).lerp(dark, smoothstep(0.12, 0.145, p.y) * 0.7 + smoothstep(0.035, 0.05, Math.abs(p.x)) * 0.5);
  };
  for (const sx of [-1, 1]) {
    rb.add(B.head, ear.geometry(10, 1, { shape: cup, caps: [0.3, 0.5] }), { p: [sx * 0.05, 0.055, -0.045], r: [-0.1, sx * 0.35, sx * -0.95], order: 'ZYX', color: earCol, localColor: true, surf: 'fur' });
  }
  // antlers: burr, main beam sweeping up and back then forward, three tines
  const antC = new THREE.Color(0xdccca6), antBase = new THREE.Color(0x6a5440);
  for (const sx of [-1, 1]) {
    const X = (v: V3): V3 => [v[0] * sx, v[1], v[2]];
    const beam: V3[] = ([[0.03, 0.075, -0.01], [0.05, 0.13, -0.04], [0.085, 0.2, -0.05], [0.12, 0.26, -0.02], [0.135, 0.31, 0.03], [0.12, 0.345, 0.08]] as V3[]).map(X);
    const base = new THREE.Vector3(...beam[0]);
    const antCol: ColFn = (p, _n, _s, out) => { out.copy(antBase).lerp(antC, smoothstep(0.02, 0.2, p.distanceTo(base))); out.multiplyScalar(0.92 + 0.12 * noise01(p, 40, 9)); };
    rb.add(B.head, horn(beam, 0.014, 0.004, 6), { color: antCol, surf: 'bone' });
    rb.add(B.head, blob(0.022, { detail: 0, amp: 0.25, seed: 4 + sx, scale: [1, 0.5, 1] }), { p: X([0.033, 0.08, -0.012]), color: antBase, surf: 'bone' });
    const tines: [number, V3, V3][] = [[1, [0.06, 0.16, 0.03], [0.058, 0.2, 0.08]], [2, [0.08, 0.27, -0.03], [0.07, 0.33, -0.02]], [3, [0.15, 0.32, -0.05], [0.165, 0.37, -0.06]]];
    for (const [i, mid, tip] of tines) rb.add(B.head, horn([beam[i], X(mid), X(tip)], 0.008, 0.0015, 5), { color: antCol, surf: 'bone' });
  }
  // lower jaw
  const jaw = new Loft([
    { c: [0, -0.012, -0.05], w: 0.033, up: 0.02, dn: 0.024 },
    { c: [0, -0.01, 0.03], w: 0.028, up: 0.014, dn: 0.017 },
    { c: [0, -0.008, 0.12], w: 0.021, up: 0.01, dn: 0.012 },
    { c: [0, -0.007, 0.165], w: 0.01, up: 0.006, dn: 0.007 },
  ]);
  rb.add(B.jaw, jaw.geometry(10, 1, { caps: [0.5, 0.6] }), {
    color: (p, n, _s, out) => { out.copy(cream).lerp(dark, smoothstep(0.13, 0.17, p.z) * 0.8).lerp(new THREE.Color(0x2a1a16), smoothstep(0.4, 0.8, n.y)); }, localColor: true, surf: 'fur',
  });
  return finishRig(rb, opts.scale ?? 1, 1.75, 1.4, quadAnimator(B, d), 'deer');
}

// ------------------------------------------------------------------ boar

export function createBoar(opts: { scale?: number } = {}): BeastRig {
  const d: QuadDims = {
    H: 0.62, L: 0.3, legW: 0.12, ul: 0.19, ll: 0.2, paw: 0.06,
    neck: [0, 0.02, 0.2], neckPitch: 0.15, neckLen: 0.12, tailPitch: -0.3, stride: 0.95, halfWidth: 0.22,
  };
  const rb = new SoftRig();
  const B = makeQuadBones(rb, d);
  const r = rng(31);
  const coat = new THREE.Color(0x4f3d30);
  const back = new THREE.Color(0x2a2019);
  const belly = new THREE.Color(0x6a5644);
  const snoutC = new THREE.Color(0x8a6a5c);
  const dark = new THREE.Color(0x15100d);
  const bodyCol: ColFn = (p, n, _s, out) => {
    const nz = noise01(p, 5, 13) - 0.5;
    out.copy(coat).lerp(back, smoothstep(0.2, 0.9, n.y) * (0.85 + nz));
    out.lerp(belly, smoothstep(-0.2, -0.8, n.y) * 0.7);
    out.lerp(back, smoothstep(0.3, 0.12, p.y) * 0.5);
    out.multiplyScalar(1 + nz * 0.3);
  };

  // massive forequarters and shoulder hump tapering to a narrow rump
  const body = new Loft([
    { c: [0, 0.52, -0.52], w: 0.05, up: 0.05, dn: 0.05 },
    { c: [0, 0.52, -0.47], w: 0.13, up: 0.12, dn: 0.13 },
    { c: [0, 0.52, -0.34], w: 0.17, up: 0.15, dn: 0.19, wb: 0.16 },
    { c: [0, 0.53, -0.13], w: 0.19, up: 0.17, dn: 0.235, wb: 0.17 },
    { c: [0, 0.55, 0.08], w: 0.205, up: 0.2, dn: 0.26, wb: 0.17 },
    { c: [0, 0.57, 0.26], w: 0.205, up: 0.24, dn: 0.27, wb: 0.16 },
    { c: [0, 0.575, 0.41], w: 0.18, up: 0.2, dn: 0.24, wb: 0.15 },
    { c: [0, 0.585, 0.51], w: 0.14, up: 0.15, dn: 0.165 },
    { c: [0, 0.6, 0.57], w: 0.08, up: 0.08, dn: 0.08 },
  ]);
  const bw = neckW(B, [-0.06, 0.02, 0.06, 0.11]);
  rb.add(null, body.geometry(18, 2, { caps: [0.8, 0.4] }), { color: bodyCol, surf: 'fur', w: bw });

  for (const L of B.legs) {
    const up = bpos(L.up);
    const st: LegSt[] = L.front
      ? [[0.52, 0, 0.045, 0.06, 0.06], [0.42, 0, 0.058, 0.075, 0.075], [0.3, -0.01, 0.042, 0.046, 0.05], [0.2, -0.005, 0.026, 0.028, 0.027], [0.09, 0, 0.022, 0.024, 0.023], [0.055, 0.003, 0.02, 0.022, 0.021]]
      : [[0.5, 0, 0.05, 0.065, 0.075], [0.4, 0, 0.065, 0.08, 0.095], [0.28, 0, 0.045, 0.045, 0.065], [0.18, 0, 0.026, 0.025, 0.036], [0.07, 0, 0.021, 0.022, 0.024], [0.04, 0.003, 0.02, 0.022, 0.021]];
    rb.add(null, legGeo(up.x - L.side * 0.02, up.z, st, 7, 2), { color: bodyCol, surf: 'fur', w: legW(B, L, [0.05, 0.03, 0.025]) });
    rb.add(L.paw, hoofGeo(d.paw, 0.026, 0.05), { color: hoofCol(d.paw, dark, back), localColor: true, surf: 'bone' });
  }

  // bristly mane ridge from the crown down the spine, coarse beard on the cheeks
  const maneC = new THREE.Color(0x1e1712);
  const tipC = new THREE.Color(0x6a5644);
  for (let i = 0; i < 22; i++) {
    const s = 7.6 - i * 0.24;
    const th = (i % 2 ? 1 : -1) * range(r, 0.05, 0.22);
    const { p, n } = body.point(s, th, -0.012);
    const h = (0.07 + 0.05 * Math.sin(Math.min(1, i / 14) * Math.PI)) * range(r, 0.8, 1.2) * (i > 15 ? 0.65 : 1);
    const g = clump(p, n, new THREE.Vector3(th * 0.8, 0.8, -0.6), h, 0.03, 0.01, 0.04, 4, 2);
    rb.add(null, g, { color: (q, _n, _s, out) => { out.copy(maneC).lerp(tipC, smoothstep(0.3 * h, h, q.distanceTo(p)) * 0.7); }, surf: 'hair', w: fixedW(bw(p, s)) });
  }
  for (const sx of [-1, 1]) {
    for (let i = 0; i < 3; i++) {
      const base = new THREE.Vector3(sx * 0.11, -0.03 - i * 0.03, 0.0 - i * 0.03);
      rb.add(B.head, clump(base, new THREE.Vector3(sx, -0.3, 0), new THREE.Vector3(sx * 0.3, -0.5, -0.8), 0.08, 0.035, 0.01, 0.15, 4, 2), { color: (q, _n, _s, out) => { out.copy(back).lerp(tipC, smoothstep(0.0, 0.08, q.distanceTo(base)) * 0.6); }, localColor: true, surf: 'hair' });
    }
  }

  // tail with a tuft
  const t0 = bpos(B.tail0);
  const tz = t0.z;
  const tailW = chain((p) => -p.z, [[B.hip, -tz - 0.02], [B.tail0, -tz + 0.02], [B.tail0, -tz + 0.12], [B.tail1, -tz + 0.19]]);
  rb.add(null, horn([[0, t0.y, t0.z + 0.03], [0, t0.y - 0.01, t0.z - 0.08], [0, t0.y - 0.02, t0.z - 0.17]], 0.016, 0.008, 5), { color: coat, surf: 'fur', w: tailW });
  const tp = new THREE.Vector3(0, t0.y - 0.02, t0.z - 0.16);
  rb.add(null, clump(tp, new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, -0.2, -1), 0.08, 0.03, 0.015, 0.2, 5, 3), { color: maneC, surf: 'hair', w: tailW });

  // wedge head: deep cheeks, long snout ending in a disc
  const head = new Loft([
    { c: [0, 0.04, -0.15], w: 0.06, up: 0.06, dn: 0.06 },
    { c: [0, 0.035, -0.11], w: 0.125, up: 0.125, dn: 0.12 },
    { c: [0, 0.02, -0.01], w: 0.13, up: 0.11, dn: 0.13, wb: 0.12 },
    { c: [0, 0.0, 0.07], w: 0.1, up: 0.085, dn: 0.1, wb: 0.08 },
    { c: [0, -0.02, 0.15], w: 0.07, up: 0.06, dn: 0.07 },
    { c: [0, -0.035, 0.23], w: 0.055, up: 0.048, dn: 0.05 },
    { c: [0, -0.045, 0.28], w: 0.05, up: 0.045, dn: 0.046 },
    { c: [0, -0.05, 0.3], w: 0.045, up: 0.04, dn: 0.04 },
  ]);
  const eyeP: V3 = [0.078, 0.06, 0.07];
  const headCol: ColFn = (p, n, s, out) => {
    const ex = Math.abs(p.x) - eyeP[0], ey = p.y - eyeP[1], ez = p.z - eyeP[2];
    const eyeD = Math.sqrt(ex * ex + ey * ey + ez * ez);
    out.copy(coat).lerp(back, smoothstep(0.2, 0.9, n.y) * (0.85 - 0.5 * smoothstep(2, 5, s)));
    out.lerp(snoutC, smoothstep(4.5, 6.2, s) * 0.8);
    out.lerp(belly, smoothstep(-0.3, -0.8, n.y) * 0.5);
    out.lerp(dark, smoothstep(0.024, 0.014, eyeD));
    out.multiplyScalar(0.92 + 0.16 * noise01(p, 18, 5));
  };
  rb.add(B.head, head.geometry(14, 2, { caps: [0.5, 0.1] }), { color: headCol, localColor: true, surf: 'fur' });
  // snout disc with nostrils
  rb.add(B.head, lathe([[0, 0.018], [0.03, 0.016], [0.045, 0.008], [0.048, -0.01], [0.042, -0.02]], 12), {
    p: [0, -0.05, 0.305], r: [Math.PI / 2, 0, 0], s: [1, 1, 0.85],
    color: (p, _n, _s, out) => { out.copy(new THREE.Color(0x9a7468)); if (p.y > 0.012 && Math.abs(Math.abs(p.x) - 0.016) < 0.008 && Math.abs(p.z) < 0.012) out.set(0x1a0f0c); }, localColor: true, surf: 'skin',
  });
  for (const sx of [-1, 1]) {
    const e = eyeGeo(0.011, new THREE.Color(0x2a1a10), 0.6);
    rb.add(B.head, e.geo, { p: [sx * eyeP[0], eyeP[1], eyeP[2]], r: [0, sx * 0.9, 0], color: e.color, localColor: true, mat: matEye() });
    // small upright ears, hairy rims
    const ear = new Loft([
      { c: [0, 0, 0], w: 0.03, up: 0.016, dn: 0.014 },
      { c: [0, 0.045, 0.004], w: 0.024, up: 0.012, dn: 0.01 },
      { c: [0, 0.075, 0.01], w: 0.004, up: 0.003, dn: 0.003 },
    ]);
    const cup = (_s: number, th: number) => (Math.cos(th) < 0 ? 1 - 1.5 * smoothstep(0.0, -0.4, Math.cos(th)) : 1);
    rb.add(B.head, ear.geometry(8, 1, { shape: cup, caps: [0.3, 0.5] }), { p: [sx * 0.075, 0.12, -0.05], r: [0.35, sx * -0.4, sx * -0.45], color: (p, n, _s, out) => { out.copy(back).lerp(snoutC, smoothstep(0.2, 0.7, n.z) * smoothstep(0.03, 0.01, Math.abs(p.x)) * 0.6); }, localColor: true, surf: 'fur' });
    // tusks: lower curving up and out past the snout, short upper whetters
    const tuskC: ColFn = (p, _n, _s, out) => { out.set(0xefe6cc).lerp(new THREE.Color(0x8a7a5a), smoothstep(0.03, 0.0, p.y + 0.02) * 0.6); };
    rb.add(B.jaw, horn(arc([sx * 0.034, -0.012, 0.16], [sx * 0.08, -0.005, 0.25], [sx * 0.085, 0.09, 0.235], 5), 0.013, 0.002, 6), { color: tuskC, surf: 'bone' });
    rb.add(B.head, horn(arc([sx * 0.045, -0.06, 0.2], [sx * 0.065, -0.055, 0.22], [sx * 0.07, -0.03, 0.225], 2), 0.007, 0.002, 5), { color: 0xe6dcc0, surf: 'bone' });
  }
  const jaw = new Loft([
    { c: [0, -0.02, -0.06], w: 0.07, up: 0.03, dn: 0.04 },
    { c: [0, -0.02, 0.05], w: 0.06, up: 0.02, dn: 0.035 },
    { c: [0, -0.02, 0.17], w: 0.04, up: 0.014, dn: 0.022 },
    { c: [0, -0.02, 0.22], w: 0.012, up: 0.008, dn: 0.008 },
  ]);
  rb.add(B.jaw, jaw.geometry(10, 1, { caps: [0.5, 0.6] }), { color: (p, n, _s, out) => { out.copy(belly).lerp(new THREE.Color(0x2a1612), smoothstep(0.4, 0.8, n.y)); void p; }, localColor: true, surf: 'fur' });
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
  const skinHex = opts.skin ?? 0x6c7558;
  const rb = new SoftRig();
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
  const r = rng(77);

  // palette: mottled grey-green hide, darker back, sallow belly, moss on everything facing the sky
  const skin = new THREE.Color(skinHex);
  const back = skin.clone().multiplyScalar(0.62).lerp(new THREE.Color(0x2a2e26), 0.2);
  const belly = skin.clone().lerp(new THREE.Color(0xa8a070), 0.38);
  const moss = new THREE.Color(0x4a6428);
  const stone = new THREE.Color(0x7c7a6e);
  const nail = new THREE.Color(0x2a2620);
  const skinCol: ColFn = (p, n, _s, out) => {
    const nz = noise01(p, 3.5, 17) - 0.5;
    const blot = smoothstep(0.55, 0.75, noise01(p, 7, 23));
    out.copy(skin).lerp(back, smoothstep(0.1, 0.8, -n.z) * 0.7 + smoothstep(0.5, 0.95, n.y) * 0.3);
    out.lerp(belly, smoothstep(0.2, 0.85, n.z) * smoothstep(0.95, 1.25, p.y) * smoothstep(1.95, 1.6, p.y) * 0.85);
    const fine = noise01(p, 16, 29);
    out.multiplyScalar(1 - blot * 0.3);
    // greyish stony patches and pale lichen flecks break the uniform olive
    out.lerp(stone, smoothstep(0.58, 0.8, noise01(p, 2.2, 41)) * 0.35);
    out.lerp(belly, smoothstep(0.78, 0.9, fine) * 0.35);
    out.lerp(moss, smoothstep(0.62, 0.92, n.y + nz * 0.6) * 0.85);
    // painted creases: under the pecs and the navel (front of the torso)
    const front = smoothstep(0.2, 0.7, n.z);
    const pec = Math.exp(-((p.y - 1.93 + 0.12 * Math.abs(p.x)) ** 2) / 0.0012) * smoothstep(0.42, 0.1, Math.abs(p.x));
    const navel = Math.exp(-(p.x * p.x + (p.y - 1.34) ** 2) / 0.0009);
    out.multiplyScalar(1 - front * (pec * 0.4 + navel * 0.5));
    out.multiplyScalar(1 + nz * 0.32 + (fine - 0.5) * 0.12);
  };

  const tw = new THREE.Vector3();
  /** skin pattern for parts authored in a bone's space (bones are unrotated at bind) */
  const at = (b: THREE.Bone, fn: ColFn = skinCol): ColFn => { const o = bpos(b); return (p, n, s, out) => fn(tw.copy(p).add(o), n, s, out); };

  // ---- torso: broad shoulders, trapezius hump, pot belly, heavy hips
  const torso = new Loft([
    { c: [0, 0.86, 0.0], w: 0.18, up: 0.16, dn: 0.16 },
    { c: [0, 0.98, -0.01], w: 0.38, up: 0.3, dn: 0.26 },
    { c: [0, 1.16, 0.02], w: 0.42, up: 0.26, dn: 0.34 },
    { c: [0, 1.4, 0.06], w: 0.47, up: 0.28, dn: 0.44 },
    { c: [0, 1.64, 0.05], w: 0.52, up: 0.32, dn: 0.4 },
    { c: [0, 1.9, 0.02], w: 0.6, up: 0.38, dn: 0.36 },
    { c: [0, 2.12, 0.0], w: 0.64, up: 0.42, dn: 0.3 },
    { c: [0, 2.3, 0.06], w: 0.44, up: 0.36, dn: 0.2 },
    { c: [0, 2.42, 0.17], w: 0.22, up: 0.18, dn: 0.14 },
    { c: [0, 2.47, 0.22], w: 0.1, up: 0.08, dn: 0.07 },
  ]);
  const torsoShape = (s: number, th: number): number => {
    const front = Math.max(0, -Math.cos(th)), bk = Math.max(0, Math.cos(th));
    const pec = Math.exp(-((s - 5.0) ** 2) / 0.4) * Math.exp(-((Math.abs(Math.sin(th)) - 0.5) ** 2) / 0.07) * front;
    const gut = Math.exp(-((s - 3.0) ** 2) / 0.9) * front * front;
    const hump = Math.exp(-((s - 6.4) ** 2) / 0.6) * bk * bk;
    const lat = Math.exp(-((s - 4.6) ** 2) / 0.8) * Math.abs(Math.sin(th)) * bk;
    return 1 + pec * 0.1 + gut * 0.1 + hump * 0.14 + lat * 0.06;
  };
  const torsoW = chain((p) => p.y, [[hips, 1.08], [spine, 1.3], [spine, 1.52], [chest, 1.74], [chest, 2.3], [neck, 2.45]]);
  rb.add(null, torso.geometry(20, 2, { shape: torsoShape, caps: [0.5, 0.6] }), { color: skinCol, surf: 'skin', w: torsoW });

  // ---- arms: huge deltoids and forearms, long reach
  const armSt: LegSt[] = [[2.44, 0, 0.12, 0.12, 0.12], [2.26, 0, 0.21, 0.2, 0.2], [2.0, 0, 0.17, 0.17, 0.16], [1.75, 0.01, 0.16, 0.17, 0.14], [1.5, 0, 0.13, 0.13, 0.15], [1.3, 0.01, 0.165, 0.165, 0.15], [1.05, 0.01, 0.13, 0.12, 0.12], [0.86, 0.01, 0.1, 0.09, 0.09]];
  for (const [ua, fa, hd, sx] of [[uaL, faL, hdL, 1], [uaR, faR, hdR, -1]] as const) {
    rb.add(null, legGeo(sx * 0.6, 0.05, armSt, 12, 2), {
      color: skinCol, surf: 'skin',
      w: chain((p) => -p.y, [[chest, -2.38], [ua, -2.2], [ua, -1.56], [fa, -1.42], [fa, -0.92], [hd, -0.8]]),
    });
    // hand: broad palm (knuckles run along z), four thick fingers, thumb
    const palm = new Loft([
      { c: [0, 0.04, 0.0], w: 0.07, up: 0.08, dn: 0.07 },
      { c: [0, -0.06, 0.01], w: 0.085, up: 0.12, dn: 0.09 },
      { c: [0, -0.15, 0.02], w: 0.08, up: 0.12, dn: 0.09 },
      { c: [0, -0.2, 0.02], w: 0.06, up: 0.09, dn: 0.07 },
    ], [1, 0, 0]);
    const handSkin = at(hd);
    const handCol: ColFn = (p, n, s, out) => { handSkin(p, n, s, out); out.lerp(back, 0.25); };
    rb.add(hd, palm.geometry(10, 2, { caps: [0.3, 0.5] }), { color: handCol, localColor: true, surf: 'skin' });
    const grip = sx < 0;
    for (let i = 0; i < 4; i++) {
      const z = -0.07 + i * 0.065;
      const ln = i === 0 || i === 3 ? 0.85 : 1;
      const inward = -sx; // palm faces the body
      const pts: V3[] = grip
        ? [[inward * 0.02, -0.17, z], [inward * 0.08, -0.22 * ln, z + 0.01], [inward * 0.05, -0.3 * ln, z + 0.01], [inward * -0.03, -0.28 * ln, z]]
        : [[0, -0.17, z], [inward * 0.02, -0.26 * ln, z + 0.01], [inward * 0.05, -0.33 * ln, z + 0.01], [inward * 0.09, -0.35 * ln, z]];
      const tip = new THREE.Vector3(...pts[3]);
      rb.add(hd, sweep(pts, [0.036, 0.034, 0.029, 0.022], 6), { color: (p, n, s, out) => { handCol(p, n, s, out); out.lerp(nail, smoothstep(0.035, 0.012, p.distanceTo(tip))); }, localColor: true, surf: 'skin' });
    }
    const tpts: V3[] = grip ? [[-sx * 0.05, -0.06, -0.1], [-sx * 0.1, -0.14, -0.1], [-sx * 0.06, -0.22, -0.06]] : [[-sx * 0.05, -0.06, -0.1], [-sx * 0.09, -0.16, -0.12], [-sx * 0.1, -0.24, -0.08]];
    rb.add(hd, sweep(tpts, [0.04, 0.034, 0.024], 6), { color: handCol, localColor: true, surf: 'skin' });
  }

  // ---- legs: thick thighs, knobbly knees, big three-toed feet
  const legSt: LegSt[] = [[1.24, 0, 0.19, 0.2, 0.2], [1.04, 0, 0.25, 0.24, 0.27], [0.8, 0, 0.21, 0.2, 0.21], [0.6, 0.01, 0.17, 0.18, 0.16], [0.44, -0.01, 0.16, 0.15, 0.19], [0.22, 0, 0.13, 0.12, 0.13], [0.1, 0, 0.12, 0.12, 0.12]];
  for (const [th, sn, ft, sx] of [[thL, snL, ftL, 1], [thR, snR, ftR, -1]] as const) {
    rb.add(null, legGeo(sx * 0.3, 0, legSt, 12, 2), { color: skinCol, surf: 'skin', w: chain((p) => -p.y, [[hips, -1.2], [th, -1.0], [th, -0.62], [sn, -0.5], [sn, -0.16], [ft, -0.05]]) });
    const foot = new Loft([
      { c: [0, 0.04, -0.12], w: 0.09, up: 0.06, dn: 0.07 },
      { c: [0, 0.04, -0.03], w: 0.13, up: 0.09, dn: 0.07 },
      { c: [0, 0.02, 0.1], w: 0.15, up: 0.07, dn: 0.05, n: 2.4 },
      { c: [0, 0.0, 0.2], w: 0.13, up: 0.045, dn: 0.03, n: 2.4 },
      { c: [0, -0.005, 0.25], w: 0.07, up: 0.025, dn: 0.02 },
    ]);
    rb.add(ft, foot.geometry(12, 2, { caps: [0.5, 0.5] }), { color: (p, n, s, out) => { skinCol(p, n, s, out); out.lerp(back, smoothstep(0, -0.8, n.y) * 0.6); }, surf: 'skin' });
    for (let k = -1; k <= 1; k++) {
      const x = k * 0.075;
      rb.add(ft, horn(arc([x, 0.0, 0.21 - Math.abs(k) * 0.03], [x * 1.1, 0.0, 0.27 - Math.abs(k) * 0.03], [x * 1.15, -0.03, 0.3 - Math.abs(k) * 0.03], 2), 0.026, 0.005, 5), { color: nail, surf: 'bone' });
    }
  }

  // ---- head: small, sunk forward, heavy brow shelf, bulbous nose, underbite with tusks
  const headL = new Loft([
    { c: [0, 0.05, -0.17], w: 0.08, up: 0.07, dn: 0.08 },
    { c: [0, 0.05, -0.13], w: 0.16, up: 0.13, dn: 0.14 },
    { c: [0, 0.05, -0.03], w: 0.2, up: 0.14, dn: 0.16, wb: 0.19 },
    { c: [0, 0.04, 0.08], w: 0.19, up: 0.1, dn: 0.16, wb: 0.18 },
    { c: [0, 0.0, 0.17], w: 0.15, up: 0.07, dn: 0.14 },
    { c: [0, -0.04, 0.22], w: 0.1, up: 0.05, dn: 0.09 },
    { c: [0, -0.05, 0.24], w: 0.05, up: 0.03, dn: 0.05 },
  ]);
  const headShape = (s: number, th: number): number => {
    const a = th > Math.PI ? th - 2 * Math.PI : th;
    const brow = Math.exp(-((s - 3.4) ** 2) / 0.2) * Math.exp(-((Math.abs(a) - 0.55) ** 2) / 0.12);
    const cheek = Math.exp(-((s - 3.2) ** 2) / 0.4) * Math.exp(-((Math.abs(a) - 1.9) ** 2) / 0.15);
    return 1 + brow * 0.28 + cheek * 0.1;
  };
  const eyeY = 0.045, eyeZ = 0.2;
  const headSkin = at(head);
  const headCol: ColFn = (p, n, s, out) => {
    headSkin(p, n, s, out);
    const socket = Math.exp(-((Math.abs(p.x) - 0.075) ** 2 + (p.y - eyeY) ** 2 * 2 + (p.z - eyeZ) ** 2) / 0.0012);
    out.multiplyScalar(1 - socket * 0.55);
  };
  rb.add(head, headL.geometry(16, 2, { shape: headShape, caps: [0.5, 0.5] }), { color: headCol, localColor: true, surf: 'skin' });
  rb.add(head, blob(0.06, { detail: 1, amp: 0.12, seed: 9, scale: [1, 0.8, 1.05] }), { p: [0, -0.005, 0.25], color: (p, n, s, out) => { out.copy(skin).lerp(belly, 0.25).multiplyScalar(1.04); void p; void n; void s; }, surf: 'skin' });
  for (const sx of [-1, 1]) {
    rb.add(head, new THREE.SphereGeometry(0.028, 7, 5), { p: [sx * 0.078, eyeY, eyeZ - 0.005], s: [1, 0.7, 0.6], color: 0xffffff, mat: matEmissive(0xffb040, 1.8) });
    // long ears drooping out and back
    const ear = new Loft([
      { c: [0, 0, 0], w: 0.05, up: 0.025, dn: 0.022 },
      { c: [0, 0.08, -0.01], w: 0.045, up: 0.018, dn: 0.016 },
      { c: [0, 0.17, -0.03], w: 0.02, up: 0.01, dn: 0.01 },
      { c: [0, 0.22, -0.05], w: 0.003, up: 0.003, dn: 0.003 },
    ]);
    const cup = (_s: number, t: number) => (Math.cos(t) < 0 ? 1 - 1.4 * smoothstep(0.0, -0.4, Math.cos(t)) : 1);
    rb.add(head, ear.geometry(10, 1, { shape: cup, caps: [0.3, 0.5] }), { p: [sx * 0.18, 0.06, 0.0], r: [-0.5, sx * 0.3, sx * -1.25], order: 'ZYX', color: (p, n, _s, out) => { out.copy(skin).lerp(belly, smoothstep(0.2, 0.7, n.z) * 0.5).lerp(back, smoothstep(0.12, 0.22, p.y) * 0.5); }, localColor: true, surf: 'skin' });
    // tusks rising from the underbite
    rb.add(jaw, horn(arc([sx * 0.07, 0.0, 0.155], [sx * 0.08, 0.06, 0.165], [sx * 0.1, 0.11, 0.14], 4), 0.025, 0.004, 6), { color: (p, _n, _s, out) => { out.set(0xe8dcb8).lerp(new THREE.Color(0x8a7a52), smoothstep(0.05, 0.0, p.y) * 0.7); }, localColor: true, surf: 'bone' });
  }
  const jawL = new Loft([
    { c: [0, -0.03, -0.13], w: 0.13, up: 0.04, dn: 0.06 },
    { c: [0, -0.03, -0.02], w: 0.16, up: 0.045, dn: 0.08 },
    { c: [0, -0.03, 0.09], w: 0.145, up: 0.045, dn: 0.08 },
    { c: [0, -0.025, 0.17], w: 0.11, up: 0.04, dn: 0.065, n: 2.3 },
    { c: [0, -0.025, 0.205], w: 0.06, up: 0.028, dn: 0.04 },
  ]);
  const jawSkin = at(jaw);
  rb.add(jaw, jawL.geometry(14, 2, { caps: [0.4, 0.5] }), { color: (p, n, s, out) => { jawSkin(p, n, s, out); out.lerp(new THREE.Color(0x3a2420), smoothstep(0.5, 0.85, n.y) * smoothstep(-0.05, 0.05, p.z) * 0.8); }, localColor: true, surf: 'skin' });

  // ---- stony warts and moss-grown plates on shoulders, back, forearms and knees
  const plate = (bone: THREE.Bone, p: V3, rad: number, sc: V3, seed: number) => {
    rb.add(bone, blob(rad, { detail: 1, amp: 0.25, freq: 2.2, seed, scale: sc }), { p, color: (q, n, _s, out) => { out.copy(stone).multiplyScalar(0.85 + 0.3 * noise01(q, 9, seed)); void n; }, surf: 'rock', localColor: true });
  };
  const chestM = bpos(chest);
  for (const sx of [-1, 1]) {
    plate(chest, [sx * 0.5 - chestM.x, 2.33 - chestM.y, -0.12 - chestM.z], 0.16, [1.2, 0.55, 1], 3 + sx);
    plate(chest, [sx * 0.22 - chestM.x, 2.38 - chestM.y, -0.3 - chestM.z], 0.13, [1, 0.5, 1], 5 + sx);
    plate(sx > 0 ? faL : faR, [sx * 0.1, -0.35, -0.05], 0.1, [0.6, 1.2, 0.8], 7 + sx);
    plate(sx > 0 ? snL : snR, [sx * 0.02, -0.06, 0.13], 0.09, [1, 0.8, 0.6], 9 + sx);
  }
  plate(chest, [0 - chestM.x, 2.2 - chestM.y, -0.42 - chestM.z], 0.14, [1.4, 0.7, 0.6], 13);
  plate(spine, [0.18, 0.2, -0.3], 0.09, [1, 0.7, 0.6], 15);
  for (let i = 0; i < 6; i++) {
    const s = range(r, 3.5, 7.0), th = range(r, -1.6, 1.6);
    const { p } = torso.point(s, th, -0.01, torsoShape);
    rb.add(null, blob(range(r, 0.03, 0.05), { detail: 0, amp: 0.3, seed: 20 + i }), { p: [p.x, p.y, p.z], color: stone.clone().multiplyScalar(0.8), surf: 'rock', w: fixedW(torsoW(p, s)) });
  }

  // ---- belt, hide loincloth, bone trinkets
  const leather = new THREE.Color(0x4a3424);
  const beltPts: V3[] = [];
  for (let i = 0; i <= 18; i++) {
    const a = (i / 18) * Math.PI * 2;
    beltPts.push([Math.sin(a) * 0.43, 1.02 + Math.sin(a * 3) * 0.008, 0.01 + Math.cos(a) * 0.35]);
  }
  rb.add(null, sweep(beltPts, 0.035, 5, { caps: false }), { color: leather, surf: 'leather', w: fixedW([[hips, 1]]) });
  const flap = (z: number, wid: number, len: number, col: THREE.Color, out: number) => {
    const pts = new Loft([
      { c: [0, 1.04, z], w: wid, up: 0.02, dn: 0.02 },
      { c: [0, 0.8, z + out * 0.05], w: wid * 0.95, up: 0.018, dn: 0.018 },
      { c: [0, 0.6, z + out * 0.07], w: wid * 0.85, up: 0.015, dn: 0.015 },
      { c: [0, 1.04 - len, z + out * 0.08], w: wid * 0.7, up: 0.012, dn: 0.012 },
    ], [1, 0, 0]);
    rb.add(null, pts.geometry(8, 2, { shape: (s, t) => 1 + (s > 2.5 ? 0.12 * Math.sin(t * 5 + s) : 0) }), { color: (p, _n, _s, o) => { o.copy(col).multiplyScalar(0.8 + 0.3 * noise01(p, 8, 31)); }, surf: 'leather', w: fixedW([[hips, 1]]) });
  };
  flap(0.37, 0.2, 0.55, new THREE.Color(0x6a5034), 1);
  flap(-0.33, 0.24, 0.5, new THREE.Color(0x5a4430), -1);
  // skull charm on the belt and a few bones dangling from cords
  rb.add(hips, blob(0.07, { detail: 1, amp: 0.08, seed: 40, scale: [0.9, 1, 1.1] }), { p: [0.36, -0.14, 0.24], color: 0xd8ceb0, surf: 'bone' });
  for (const sx of [-1, 1]) rb.add(hips, new THREE.SphereGeometry(0.016, 5, 4), { p: [0.36 + sx * 0.025, -0.13, 0.3], color: 0x1a1612 });
  for (const [x, z, len] of [[-0.4, 0.12, 0.2], [-0.42, -0.05, 0.16], [0.42, -0.1, 0.18]] as const) {
    const sx = Math.sign(x);
    rb.add(hips, sweep([[x, -0.12, z], [x + sx * 0.02, -0.12 - len * 0.6, z], [x + sx * 0.03, -0.12 - len, z]], 0.008, 3, { caps: false }), { color: leather, surf: 'leather' });
    rb.add(hips, horn([[x + sx * 0.03, -0.12 - len, z], [x + sx * 0.035, -0.17 - len, z + 0.01], [x + sx * 0.03, -0.22 - len, z + 0.03]], 0.02, 0.004, 5), { color: 0xd8cca8, surf: 'bone' });
  }

  // ---- club: gnarled log, iron band and spikes (right hand)
  const wood = new THREE.Color(0x5a4030);
  rb.add(hdR, sweep([[0, -0.14, -0.28], [0, -0.14, 0.1], [0, -0.13, 0.45]], [0.055, 0.065, 0.08], 7), { color: 0x3e2a1c, surf: 'wood' });
  rb.add(hdR, blob(0.19, { detail: 2, amp: 0.18, freq: 2.0, seed: 61, scale: [1, 1, 2.6] }), { p: [0, -0.13, 0.86], color: (p, _n, _s, out) => { out.copy(wood).multiplyScalar(0.8 + 0.35 * noise01(p, 6, 61)); }, surf: 'bark', localColor: true });
  const band: V3[] = [];
  for (let i = 0; i <= 14; i++) { const a = (i / 14) * Math.PI * 2; band.push([Math.cos(a) * 0.15, -0.13 + Math.sin(a) * 0.15, 0.5]); }
  rb.add(hdR, sweep(band, 0.022, 4, { caps: false }), { color: 0x5a5a58, surf: 'metal', mat: matMetal });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + (i % 2) * 0.3;
    const z = 0.7 + (i % 3) * 0.2;
    const rr = 0.17 + (i % 3 === 1 ? 0.03 : 0);
    const bx = Math.cos(a) * rr, by = -0.13 + Math.sin(a) * rr;
    rb.add(hdR, horn([[bx * 0.9, by * 0.9 + (-0.13) * 0.1, z], [bx * 1.35, (by + 0.13) * 1.35 - 0.13, z + 0.01]], 0.024, 0.002, 5), { color: 0x6a6a64, surf: 'metal', mat: matMetal });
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
