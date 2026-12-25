// Trees, undergrowth and rocks for instancing. Every geometry is one indexed BufferGeometry with
// its origin at the base centre and these attributes: position, normal, color, surf (surface kind
// of the shared shader) and veg = (sway weight, outline weight, glow).
//
// Look: dark pixel-3D. The picture is 360 lines tall with one-pixel outlines, so shapes are built
// for their cut-out first: crowns are a few bold leaf masses with ragged leaf spikes and sky gaps
// between them, spruces are whorls of drooping boughs with saw-tooth fingers, dead and blighted
// trees are bare forks. Colour is painted in three flat steps (deep shadow inside and below, a
// middle tone, a lighter rim on top); normals follow the whole crown, so real light shades a crown
// as one volume and the steps stay readable. Nothing is thinner than about 3 cm.
//
// Three levels of detail share one skeleton per seed (same silhouette, fewer triangles):
// near (full), mid (no fingers, fewer leaf spikes), far (a few jagged blobs or star cones).
import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { SURF } from './materials';
import { fbm3, noise3, rng, range, smoothstep, type V3 } from './util';

export interface NatureGeometries {
  pine: THREE.BufferGeometry[];
  oak: THREE.BufferGeometry[];
  birch: THREE.BufferGeometry[];
  deadTree: THREE.BufferGeometry[];
  snowPine: THREE.BufferGeometry[];
  bush: THREE.BufferGeometry[];
  rock: THREE.BufferGeometry[];
  reed: THREE.BufferGeometry[];
  mushroom: THREE.BufferGeometry[];
  flower: THREE.BufferGeometry[];
  // added for the dark pixel-3D turn
  gnarledOak: THREE.BufferGeometry[];
  blightTree: THREE.BufferGeometry[];
  bogTree: THREE.BufferGeometry[];
  stump: THREE.BufferGeometry[];
  log: THREE.BufferGeometry[];
  fern: THREE.BufferGeometry[];
  thorn: THREE.BufferGeometry[];
}
export type NatureKind = keyof NatureGeometries;

/**
 * All levels of detail. `mid[kind][i]` is the cheaper twin of `near[kind][i]` (kinds without a
 * twin are small plants that are simply not drawn far away). `far[kind]` holds a few very cheap
 * shapes; `farOf[kind][i]` says which of them stands in for variant i and `farScale[kind][i]`
 * how much to scale it so the heights match.
 */
export interface NatureSet {
  near: NatureGeometries;
  mid: Partial<NatureGeometries>;
  far: Partial<NatureGeometries>;
  farOf: Partial<Record<NatureKind, number[]>>;
  farScale: Partial<Record<NatureKind, number[]>>;
}

type Lod = 0 | 1 | 2;

// ------------------------------------------------------------------ palette
// sRGB as seen in full light. Muted, dark, a little sick: olive and moss greens, dry ochre, ash
// brown, grey bark. Each ramp is the three flat steps of one material.
interface Ramp { deep: THREE.Color; mid: THREE.Color; light: THREE.Color }
const hex = (h: number) => new THREE.Color(h);
const ramp = (d: number, m: number, l: number): Ramp => ({ deep: hex(d), mid: hex(m), light: hex(l) });

const PAL = {
  spruce: ramp(0x0f1a15, 0x26392a, 0x47583a),
  spruceSnow: ramp(0x0e1a19, 0x223631, 0x3d5248),
  snow: ramp(0x6f8296, 0x9fb0bf, 0xdde5ea),
  oak: ramp(0x151e12, 0x354426, 0x5f6b35),
  oakOld: ramp(0x1b1d11, 0x424525, 0x736d38),
  birch: ramp(0x2b2912, 0x625b26, 0x93853a),
  bush: ramp(0x121a10, 0x2e3b20, 0x52602e),
  bushDry: ramp(0x241c12, 0x4a3b24, 0x6e5a36),
  bogLeaf: ramp(0x14190d, 0x3a4223, 0x6a7034),
  moss: ramp(0x2b3122, 0x4d553a, 0x7b8152),
  fern: ramp(0x15210f, 0x314a24, 0x587032),
  fernDry: ramp(0x2a1e12, 0x5a4126, 0x80613a),
  barkSpruce: ramp(0x1c1612, 0x3b2e25, 0x57463a),
  barkOak: ramp(0x1e1914, 0x40352a, 0x5f4f3f),
  barkBirch: ramp(0x1b1917, 0x8d897c, 0xcdc8b8),
  barkBog: ramp(0x17150f, 0x35302a, 0x504a3c),
  dead: ramp(0x2a2622, 0x4f4941, 0x777066),
  blight: ramp(0x060508, 0x15111a, 0x2a2233),
  rock: ramp(0x2b2a28, 0x55534e, 0x7d7a72),
  rockCold: ramp(0x272a2e, 0x4c5158, 0x767c84),
  cane: ramp(0x1c1314, 0x38262a, 0x543a3a),
  thornLeaf: ramp(0x1a1c10, 0x34361c, 0x5a4a26),
  reed: ramp(0x1c2410, 0x47552a, 0x7a7c3f),
  reedDry: ramp(0x3a3018, 0x6e5e34, 0x9a8950),
};
const C = {
  mossGreen: hex(0x3f4d24),
  mossLight: hex(0x5d6a30),
  cutWood: hex(0x8a7350),
  cutWoodDark: hex(0x5c4a34),
  heartRot: hex(0x120e0b),
  cattail: hex(0x2c1d14),
  berry: hex(0x7a1f1f),
  capRed: hex(0x6e241c), capRedTop: hex(0x93402c), capSpot: hex(0xcfc5ae),
  capBrown: hex(0x4f3c29), capBrownTop: hex(0x735a3c),
  stem: hex(0xb8ae98), stemShade: hex(0x7d7566),
  thistleStem: hex(0x38452a), thistleLeaf: hex(0x4b5a36), thistleHead: hex(0x5d4470), thistleTuft: hex(0x8a66a0),
  umbelStem: hex(0x5a5030), umbel: hex(0x8a7c50), umbelTop: hex(0xb3a472),
  heatherBody: hex(0x33293a), heather: hex(0x664768), heatherTop: hex(0x8c6284),
  paleFlower: hex(0xbdb9a8), paleFlowerShade: hex(0x86836f),
  // glow colours are multiplied by the material's glow strength (HDR, they bloom)
  glowViolet: hex(0x9a4dff),
  glowVioletCore: hex(0xd2a8ff),
  glowSick: hex(0xa8f060),
  glowSickCore: hex(0xe0ffb0),
};

// ------------------------------------------------------------------ builder
const _c = new THREE.Color();
const _c2 = new THREE.Color();

/** Collects indexed triangles with per-vertex colour, surface kind and veg data. */
class G {
  p: number[] = []; n: number[] = []; c: number[] = []; s: number[] = []; v: number[] = []; i: number[] = [];
  /** state for the vertices added next */
  surf = 0; rim = 1; glow = 0; sway = 0;
  /** sway weight of the tip of the next spikes (null = same as the base) */
  swayTip: number | null = null;

  get count(): number { return this.p.length / 3; }
  get tris(): number { return this.i.length / 3; }

  vert(x: number, y: number, z: number, nx: number, ny: number, nz: number, col: THREE.Color): number {
    const k = this.p.length / 3;
    this.p.push(x, y, z);
    this.n.push(nx, ny, nz);
    this.c.push(col.r, col.g, col.b);
    this.s.push(this.surf);
    this.v.push(this.sway, this.rim, this.glow);
    return k;
  }
  vv(p: V3, n: V3, col: THREE.Color): number { return this.vert(p[0], p[1], p[2], n[0], n[1], n[2], col); }
  tri(a: number, b: number, c: number): void { this.i.push(a, b, c); }
  /** Triangle wound so that it faces the direction (fx, fy, fz). */
  triF(a: number, b: number, c: number, fx: number, fy: number, fz: number): void {
    const p = this.p;
    const ax = p[a * 3], ay = p[a * 3 + 1], az = p[a * 3 + 2];
    const ux = p[b * 3] - ax, uy = p[b * 3 + 1] - ay, uz = p[b * 3 + 2] - az;
    const vx = p[c * 3] - ax, vy = p[c * 3 + 1] - ay, vz = p[c * 3 + 2] - az;
    const d = (uy * vz - uz * vy) * fx + (uz * vx - ux * vz) * fy + (ux * vy - uy * vx) * fz;
    if (d >= 0) this.i.push(a, b, c); else this.i.push(a, c, b);
  }
  /** Triangle wound so that it faces away from the point (ix, iy, iz). */
  triA(a: number, b: number, c: number, ix: number, iy: number, iz: number): void {
    const p = this.p;
    const mx = (p[a * 3] + p[b * 3] + p[c * 3]) / 3 - ix, my = (p[a * 3 + 1] + p[b * 3 + 1] + p[c * 3 + 1]) / 3 - iy, mz = (p[a * 3 + 2] + p[b * 3 + 2] + p[c * 3 + 2]) / 3 - iz;
    this.triF(a, b, c, mx, my, mz);
  }
  quadF(a: number, b: number, c: number, d: number, fx: number, fy: number, fz: number): void {
    this.triF(a, b, c, fx, fy, fz); this.triF(a, c, d, fx, fy, fz);
  }
  /** Both faces of a flat triangle (thin leaves seen from either side). */
  tri2(a: number, b: number, c: number): void { this.i.push(a, b, c, a, c, b); }

  /** Sets the sway weight of the vertices from index `from` on: fn(x, y, z) → 0..1. */
  swayBy(fn: (x: number, y: number, z: number) => number, from = 0): void {
    for (let k = from; k < this.count; k++) this.v[k * 3] = fn(this.p[k * 3], this.p[k * 3 + 1], this.p[k * 3 + 2]);
  }
  /** Multiplies the colours of the vertices from index `from` on by fn(x, y, z). */
  shade(fn: (x: number, y: number, z: number) => number, from = 0): void {
    for (let k = from; k < this.count; k++) {
      const f = fn(this.p[k * 3], this.p[k * 3 + 1], this.p[k * 3 + 2]);
      this.c[k * 3] *= f; this.c[k * 3 + 1] *= f; this.c[k * 3 + 2] *= f;
    }
  }
  /** Rigid transform of the vertices from index `from` on (rotation about Y, then translation). */
  place(from: number, rotY: number, tx: number, ty: number, tz: number): void {
    const cs = Math.cos(rotY), sn = Math.sin(rotY);
    for (let k = from; k < this.count; k++) {
      const x = this.p[k * 3], z = this.p[k * 3 + 2];
      this.p[k * 3] = x * cs + z * sn + tx; this.p[k * 3 + 1] += ty; this.p[k * 3 + 2] = -x * sn + z * cs + tz;
      const nx = this.n[k * 3], nz = this.n[k * 3 + 2];
      this.n[k * 3] = nx * cs + nz * sn; this.n[k * 3 + 2] = -nx * sn + nz * cs;
    }
  }

  build(meta: { h?: number; r?: number } = {}): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.n, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
    g.setAttribute('surf', new THREE.Float32BufferAttribute(this.s, 1));
    g.setAttribute('veg', new THREE.Float32BufferAttribute(this.v, 3));
    g.setIndex(this.count > 65535 ? new THREE.Uint32BufferAttribute(this.i, 1) : new THREE.Uint16BufferAttribute(this.i, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    const bb = g.boundingBox!;
    g.userData.h = meta.h ?? bb.max.y;
    g.userData.r = meta.r ?? Math.max(bb.max.x, -bb.min.x, bb.max.z, -bb.min.z);
    return g;
  }
}

// ------------------------------------------------------------------ small maths
function norm(v: V3): V3 {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
}
function lerp3(a: V3, b: V3, t: number): V3 { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]; }
function add3(a: V3, b: V3, k = 1): V3 { return [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]; }
function cross3(a: V3, b: V3): V3 { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function clamp01(x: number): number { return x < 0 ? 0 : x > 1 ? 1 : x; }
/** Quadratic bezier sampled into n+1 points. */
function bez(a: V3, b: V3, c: V3, n: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1], u * u * a[2] + 2 * u * t * b[2] + t * t * c[2]]);
  }
  return out;
}
/** One of the three flat steps for a light value (about -1 dark .. 1 lit). */
function stepCol(r: Ramp, lv: number): THREE.Color { return lv > 0.34 ? r.light : lv < -0.2 ? r.deep : r.mid; }

const icoCache = new Map<number, { pos: Float32Array; idx: number[] }>();
/** Unit icosphere (welded): detail 0 = 20 triangles, 1 = 80, 2 = 320. */
function ico(detail: number): { pos: Float32Array; idx: number[] } {
  let t = icoCache.get(detail);
  if (!t) {
    let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(1, detail);
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    g = mergeVertices(g, 1e-5);
    t = { pos: g.attributes.position.array as Float32Array, idx: Array.from(g.index!.array) };
    icoCache.set(detail, t);
  }
  return t;
}

// ------------------------------------------------------------------ primitives
type Paint = (out: THREE.Color, x: number, y: number, z: number, t: number, ang: number) => void;

/**
 * Tube along a polyline (parallel-transport frames, radial normals). `radius(t)` with t = arc
 * fraction. cap: 'point' closes the far end in a tip, 'flat' with a disc, 'none' leaves it open.
 */
function tube(g: G, pts: V3[], radius: (t: number) => number, radial: number, paint: Paint, cap: 'point' | 'flat' | 'none' = 'point', flat: [number, number] = [1, 1]): void {
  const n = pts.length;
  const len: number[] = [0];
  for (let i = 1; i < n; i++) len.push(len[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1], pts[i][2] - pts[i - 1][2]));
  const total = len[n - 1] || 1;
  let N: V3 = [1, 0, 0];
  let Tp: V3 = [0, 1, 0];
  const base = g.count;
  for (let i = 0; i < n; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(n - 1, i + 1)];
    const T = norm([b[0] - a[0], b[1] - a[1], b[2] - a[2]]);
    if (i === 0) {
      const up: V3 = Math.abs(T[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
      N = norm(cross3(T, up));
    } else {
      // carry the previous normal over and make it perpendicular to the new tangent
      const d = N[0] * T[0] + N[1] * T[1] + N[2] * T[2];
      N = norm([N[0] - T[0] * d, N[1] - T[1] * d, N[2] - T[2] * d]);
    }
    Tp = T;
    const B = cross3(T, N);
    const t = len[i] / total;
    const r = radius(t);
    for (let j = 0; j < radial; j++) {
      const ang = (j / radial) * Math.PI * 2;
      const cs = Math.cos(ang) * flat[0], sn = Math.sin(ang) * flat[1];
      const dx = N[0] * cs + B[0] * sn, dy = N[1] * cs + B[1] * sn, dz = N[2] * cs + B[2] * sn;
      const x = pts[i][0] + dx * r, y = pts[i][1] + dy * r, z = pts[i][2] + dz * r;
      paint(_c, x, y, z, t, ang);
      const l = Math.hypot(dx, dy, dz) || 1;
      g.vert(x, y, z, dx / l, dy / l, dz / l, _c);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    const cx = (pts[i][0] + pts[i + 1][0]) / 2, cy = (pts[i][1] + pts[i + 1][1]) / 2, cz = (pts[i][2] + pts[i + 1][2]) / 2;
    for (let j = 0; j < radial; j++) {
      const a = base + i * radial + j, b = base + i * radial + ((j + 1) % radial), c = a + radial, d = b + radial;
      g.triA(a, b, c, cx, cy, cz); g.triA(b, d, c, cx, cy, cz);
    }
  }
  if (cap !== 'none') {
    const e = pts[n - 1];
    const ring = base + (n - 1) * radial;
    const inside = pts[n - 2];
    if (cap === 'point') {
      const r = radius(1);
      paint(_c, e[0], e[1], e[2], 1, 0);
      const apex = g.vert(e[0] + Tp[0] * r * 1.2, e[1] + Tp[1] * r * 1.2, e[2] + Tp[2] * r * 1.2, Tp[0], Tp[1], Tp[2], _c);
      for (let j = 0; j < radial; j++) g.triA(ring + j, ring + ((j + 1) % radial), apex, inside[0], inside[1], inside[2]);
    } else {
      paint(_c, e[0], e[1], e[2], 1, 0);
      const ctr = g.vert(e[0], e[1], e[2], Tp[0], Tp[1], Tp[2], _c);
      const first = g.count;
      for (let j = 0; j < radial; j++) {
        const k = ring + j;
        _c.setRGB(g.c[k * 3], g.c[k * 3 + 1], g.c[k * 3 + 2]);
        g.vert(g.p[k * 3], g.p[k * 3 + 1], g.p[k * 3 + 2], Tp[0], Tp[1], Tp[2], _c);
      }
      for (let j = 0; j < radial; j++) g.triF(ctr, first + j, first + ((j + 1) % radial), Tp[0], Tp[1], Tp[2]);
    }
  }
}

/** Three-sided spike (leaf tuft, thorn, splinter, hanging strand): one flat colour, one normal. */
function spike(g: G, a: V3, dir: V3, len: number, w: number, col: THREE.Color, nrm: V3, spin = 0, tipCol?: THREE.Color): void {
  const up: V3 = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const t1 = norm(cross3(dir, up)), t2 = cross3(dir, t1);
  const b0 = g.count;
  for (let k = 0; k < 3; k++) {
    const an = spin + (k / 3) * Math.PI * 2;
    const cs = Math.cos(an) * w, sn = Math.sin(an) * w;
    g.vert(a[0] + t1[0] * cs + t2[0] * sn, a[1] + t1[1] * cs + t2[1] * sn, a[2] + t1[2] * cs + t2[2] * sn, nrm[0], nrm[1], nrm[2], col);
  }
  const sw = g.sway;
  if (g.swayTip !== null) g.sway = g.swayTip;
  const apex = g.vert(a[0] + dir[0] * len, a[1] + dir[1] * len, a[2] + dir[2] * len, nrm[0], nrm[1], nrm[2], tipCol ?? col);
  g.sway = sw;
  const ix = a[0] + dir[0] * len * 0.25, iy = a[1] + dir[1] * len * 0.25, iz = a[2] + dir[2] * len * 0.25;
  for (let k = 0; k < 3; k++) g.triA(b0 + k, b0 + ((k + 1) % 3), apex, ix, iy, iz);
}

/** Crown the leaf masses belong to: normals lean away from its centre, steps follow its height. */
interface CrownRef { c: V3; R: V3 }

interface MassOpts {
  detail: number;
  /** lumpiness of the body */
  amp: number;
  spikes: number;
  /** spike length and half-width as fractions of the mass radius */
  len: [number, number];
  wid: [number, number];
  /** 0 = spikes stand out, 1 = spikes hang down along the surface */
  droop: number;
  /** how much the normals follow the whole crown instead of the single mass */
  bend: number;
  /** shifts the colour steps (positive = lighter) */
  bias: number;
  /** flatter underside (1 = round) */
  under?: number;
  /** how much darker the body is than the leaves over it (in step units, negative = darker) */
  body?: number;
}

/**
 * One leaf mass: a lumpy body in the darker steps with leaf spikes over it. The spikes carry the
 * flat colour steps and make the ragged edge; the body shows between them as shadow.
 */
function leafMass(g: G, r: () => number, seed: number, c: V3, R: V3, crown: CrownRef, pal: Ramp, o: MassOpts): void {
  const T = ico(o.detail);
  const nv = T.pos.length / 3;
  const base = g.count;
  const under = o.under ?? 0.7;
  const Rm = (R[0] + R[2]) * 0.5;
  const surfK = (dx: number, dy: number, dz: number) => 1 + (fbm3(dx * 1.7 + seed * 0.37, dy * 1.7, dz * 1.7, seed, 2) * 2 - 1) * o.amp;
  const crownN = (x: number, y: number, z: number, dx: number, dy: number, dz: number): V3 => {
    const ox = (x - crown.c[0]) / crown.R[0], oy = (y - crown.c[1]) / crown.R[1], oz = (z - crown.c[2]) / crown.R[2];
    const ol = Math.hypot(ox, oy, oz) || 1;
    return norm([dx * (1 - o.bend) + (ox / ol) * o.bend, dy * (1 - o.bend) + (oy / ol) * o.bend + 0.3, dz * (1 - o.bend) + (oz / ol) * o.bend]);
  };
  const crownH = (y: number) => Math.max(-1, Math.min(1, (y - crown.c[1]) / crown.R[1]));
  // body: every face one flat step (painted facets), normals smooth over the whole crown
  const bp = new Float32Array(nv * 3), bn = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) {
    const dx = T.pos[i * 3], dy = T.pos[i * 3 + 1], dz = T.pos[i * 3 + 2];
    const k = surfK(dx, dy, dz);
    const x = c[0] + dx * k * R[0], y = c[1] + dy * k * R[1] * (dy < 0 ? under : 1), z = c[2] + dz * k * R[2];
    const nn = crownN(x, y, z, dx, dy, dz);
    bp[i * 3] = x; bp[i * 3 + 1] = y; bp[i * 3 + 2] = z;
    bn[i * 3] = nn[0]; bn[i * 3 + 1] = nn[1]; bn[i * 3 + 2] = nn[2];
  }
  for (let i = 0; i < T.idx.length; i += 3) {
    const a = T.idx[i] * 3, b = T.idx[i + 1] * 3, cc = T.idx[i + 2] * 3;
    const my = (bp[a + 1] + bp[b + 1] + bp[cc + 1]) / 3;
    const dyc = (T.pos[a + 1] + T.pos[b + 1] + T.pos[cc + 1]) / 3;
    const mx = (bp[a] + bp[b] + bp[cc]) / 3, mz = (bp[a + 2] + bp[b + 2] + bp[cc + 2]) / 3;
    // the body sits a little darker than the leaves over it
    const lv = dyc * 0.75 + crownH(my) * 0.4 + (noise3(mx * 0.9, my * 0.9, mz * 0.9, seed) - 0.5) * 0.45 + o.bias + (o.body ?? -0.12);
    const col = stepCol(pal, lv);
    const i0 = g.vert(bp[a], bp[a + 1], bp[a + 2], bn[a], bn[a + 1], bn[a + 2], col);
    const i1 = g.vert(bp[b], bp[b + 1], bp[b + 2], bn[b], bn[b + 1], bn[b + 2], col);
    const i2 = g.vert(bp[cc], bp[cc + 1], bp[cc + 2], bn[cc], bn[cc + 1], bn[cc + 2], col);
    g.tri(i0, i1, i2);
  }
  // leaf spikes on a spiral, jittered
  const ga = Math.PI * (3 - Math.sqrt(5));
  const ph = r() * 6.283;
  for (let i = 0; i < o.spikes; i++) {
    const dy0 = 1 - ((i + 0.5) / o.spikes) * 1.86; // skip the very bottom
    const rad = Math.sqrt(Math.max(0, 1 - dy0 * dy0));
    const an = ph + i * ga + range(r, -0.3, 0.3);
    const d = norm([Math.cos(an) * rad + range(r, -0.12, 0.12), dy0 + range(r, -0.1, 0.1), Math.sin(an) * rad + range(r, -0.12, 0.12)]);
    const k = surfK(d[0], d[1], d[2]) * 0.9;
    const a: V3 = [c[0] + d[0] * k * R[0], c[1] + d[1] * k * R[1] * (d[1] < 0 ? under : 1), c[2] + d[2] * k * R[2]];
    // leaf tufts lie along the surface like shingles: downward on the sides, any way round on top
    const dr = o.droop * (d[1] > 0.6 ? 0.8 : 1);
    let td = norm([d[0] * d[1], d[1] * d[1] - 1, d[2] * d[1]]);
    if (d[1] > 0.6) { const sa = r() * 6.283; td = norm(cross3(d, [Math.cos(sa), 0.01, Math.sin(sa)])); }
    const dir = norm([d[0] * (1 - dr) + td[0] * dr + range(r, -0.22, 0.22), d[1] * (1 - dr) + td[1] * dr + range(r, -0.22, 0.22), d[2] * (1 - dr) + td[2] * dr + range(r, -0.22, 0.22)]);
    const len = Rm * range(r, o.len[0], o.len[1]) * (d[1] < -0.2 ? 1.2 : 1);
    const w = Rm * range(r, o.wid[0], o.wid[1]);
    const lv = d[1] * 0.55 + crownH(a[1]) * 0.45 + range(r, -0.2, 0.2) + o.bias;
    spike(g, a, dir, len, w, stepCol(pal, lv), crownN(a[0], a[1], a[2], d[0], d[1], d[2]), r() * 6.283);
  }
}

/** Bark painter: vertical streaks in the three steps, darker foot, optional moss on the foot. */
function barkPaint(pal: Ramp, seed: number, footH = 1.2, moss = 0.5, mossCol: THREE.Color = C.mossGreen): Paint {
  return (out, x, y, z, _t, ang) => {
    const n = noise3(Math.cos(ang) * 1.9 + seed, y * 0.42, Math.sin(ang) * 1.9, seed);
    out.copy(n > 0.62 ? pal.light : n < 0.36 ? pal.deep : pal.mid);
    const foot = 1 - smoothstep(0, footH, y);
    out.lerp(pal.deep, foot * 0.6);
    if (moss > 0 && noise3(x * 1.6, y * 1.1, z * 1.6, seed + 9) + foot * 0.45 > 1.12 - moss * 0.3) out.copy(mossCol);
  };
}
function flatPaint(col: THREE.Color): Paint { return (out) => { out.copy(col); }; }

/** Root flare: short tapered roots running from the trunk into the ground. */
function rootFlare(g: G, r: () => number, r0: number, count: number, paint: Paint, reach = 2.3, radial = 4, cx = 0, cz = 0): void {
  const a0 = r() * 6.283;
  for (let i = 0; i < count; i++) {
    const a = a0 + (i / count) * 6.283 + range(r, -0.35, 0.35);
    const ca = Math.cos(a), sa = Math.sin(a);
    const L = r0 * range(r, reach * 0.75, reach * 1.15);
    const pts: V3[] = [[cx + ca * r0 * 0.3, r0 * 2.3, cz + sa * r0 * 0.3], [cx + ca * r0 * 1.05, r0 * 0.75, cz + sa * r0 * 1.05], [cx + ca * L, -0.08, cz + sa * L]];
    tube(g, pts, (t) => r0 * (0.72 - 0.5 * t), radial, paint, 'point');
  }
}

/** Jagged crown of splinters around a snapped trunk or limb end. */
function splinters(g: G, r: () => number, at: V3, dir: V3, radius: number, count: number, pal: Ramp, heart = true): void {
  const up: V3 = Math.abs(dir[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const t1 = norm(cross3(dir, up)), t2 = cross3(dir, t1);
  for (let i = 0; i < count; i++) {
    const an = (i / count) * 6.283 + range(r, -0.3, 0.3);
    const cs = Math.cos(an), sn = Math.sin(an);
    const o: V3 = [at[0] + (t1[0] * cs + t2[0] * sn) * radius * 0.55, at[1] + (t1[1] * cs + t2[1] * sn) * radius * 0.55, at[2] + (t1[2] * cs + t2[2] * sn) * radius * 0.55];
    const a = add3(o, dir, -radius * 0.5);
    const d = norm([dir[0] + (t1[0] * cs + t2[0] * sn) * 0.18, dir[1] + (t1[1] * cs + t2[1] * sn) * 0.18, dir[2] + (t1[2] * cs + t2[2] * sn) * 0.18]);
    const nrm = norm([t1[0] * cs + t2[0] * sn + dir[0] * 0.4, t1[1] * cs + t2[1] * sn + dir[1] * 0.4, t1[2] * cs + t2[2] * sn + dir[2] * 0.4]);
    spike(g, a, d, radius * range(r, 1.4, 3.6), radius * 0.62, i % 2 ? pal.mid : pal.light, nrm, an);
  }
  if (heart) {
    // dark rotten heart so the break does not look like a clean cut
    spike(g, add3(at, dir, -radius * 0.6), dir, radius * 1.1, radius * 0.7, C.heartRot, dir, 0.5);
  }
}

/** Thin leaf strip seen from both sides: points along the centre line, half-widths, a colour per span. */
function blade(g: G, pts: V3[], half: number[], side: V3, cols: THREE.Color[], nrm: V3): void {
  for (let i = 0; i < pts.length - 1; i++) {
    const col = cols[Math.min(i, cols.length - 1)];
    const a = pts[i], b = pts[i + 1], wa = half[i], wb = half[i + 1];
    const a0 = g.vert(a[0] - side[0] * wa, a[1] - side[1] * wa, a[2] - side[2] * wa, nrm[0], nrm[1], nrm[2], col);
    const a1 = g.vert(a[0] + side[0] * wa, a[1] + side[1] * wa, a[2] + side[2] * wa, nrm[0], nrm[1], nrm[2], col);
    if (wb <= 1e-4) {
      const tip = g.vert(b[0], b[1], b[2], nrm[0], nrm[1], nrm[2], col);
      g.tri2(a0, a1, tip);
    } else {
      const b0 = g.vert(b[0] - side[0] * wb, b[1] - side[1] * wb, b[2] - side[2] * wb, nrm[0], nrm[1], nrm[2], col);
      const b1 = g.vert(b[0] + side[0] * wb, b[1] + side[1] * wb, b[2] + side[2] * wb, nrm[0], nrm[1], nrm[2], col);
      g.tri2(a0, a1, b1); g.tri2(a0, b1, b0);
    }
  }
}

/** Lumpy low-poly blob with flat or stepped colours (mushroom caps, buds, far crowns, heads). */
function lump(g: G, c: V3, R: V3, detail: number, seed: number, amp: number, colour: (out: THREE.Color, dx: number, dy: number, dz: number, x: number, y: number, z: number) => void, nrmUp = 0, under = 1): void {
  const T = ico(detail);
  const base = g.count;
  for (let i = 0; i < T.pos.length / 3; i++) {
    const dx = T.pos[i * 3], dy = T.pos[i * 3 + 1], dz = T.pos[i * 3 + 2];
    const k = 1 + (fbm3(dx * 1.6 + seed * 0.61, dy * 1.6, dz * 1.6, seed, 2) * 2 - 1) * amp;
    const x = c[0] + dx * k * R[0], y = c[1] + dy * k * R[1] * (dy < 0 ? under : 1), z = c[2] + dz * k * R[2];
    colour(_c, dx, dy, dz, x, y, z);
    const nn = norm([dx, dy + nrmUp, dz]);
    g.vert(x, y, z, nn[0], nn[1], nn[2], _c);
  }
  for (let i = 0; i < T.idx.length; i += 3) g.tri(base + T.idx[i], base + T.idx[i + 1], base + T.idx[i + 2]);
}

// ------------------------------------------------------------------ finishing helpers
function swayW(x: number, y: number, z: number, h: number, reach: number): number {
  const t = clamp01(y / h);
  return 0.55 * Math.pow(t, 1.6) + 0.45 * Math.min(1, Math.hypot(x, z) / reach) * smoothstep(0.08, 0.35, t);
}
/** Sway weights for a tree: the top moves most, limb ends a little extra. */
function swayTree(g: G, h: number, reach: number, from = 0): void {
  g.swayBy((x, y, z) => swayW(x, y, z, h, reach), from);
}
function bezAt(a: V3, b: V3, c: V3, t: number): V3 {
  const u = 1 - t;
  return [u * u * a[0] + 2 * u * t * b[0] + t * t * c[0], u * u * a[1] + 2 * u * t * b[1] + t * t * c[1], u * u * a[2] + 2 * u * t * b[2] + t * t * c[2]];
}

const MASS_NEAR: MassOpts = { detail: 1, amp: 0.3, spikes: 30, len: [0.3, 0.48], wid: [0.16, 0.24], droop: 0.7, bend: 0.55, bias: 0 };
const MASS_MID: MassOpts = { detail: 0, amp: 0.2, spikes: 11, len: [0.42, 0.62], wid: [0.24, 0.32], droop: 0.7, bend: 0.55, bias: 0 };

// ------------------------------------------------------------------ spruce
interface SpruceOpts {
  h: number; r0: number;
  /** height where the green boughs start (bare trunk below) */
  skirt: number;
  /** length of the longest bough */
  reach: number;
  whorls: number;
  lean?: number;
  pal?: Ramp;
  /** 0..1 share of the top faces under snow */
  snow?: number;
  /** 0..1 wind flagging: boughs on the -x side are short or gone */
  flag?: number;
  /** chance that a bough is missing */
  ragged?: number;
  /** dead stubs on the bare trunk */
  stubs?: number;
}
interface BoughDef { y: number; az: number; L: number; el: number; sag: number; wf: number; lv: number; seed: number }

/** One drooping bough: a tent of flat-coloured spans (dark inside, light tip) with hanging fingers. */
function bough(g: G, P0: V3, b: BoughDef, lod: Lod, pal: Ramp, snow: number): void {
  const rb = rng(b.seed);
  const j = [range(rb, -0.12, 0.12), range(rb, -0.12, 0.12), range(rb, -0.12, 0.12)];
  const sn = [rb(), rb(), rb()];
  const u: V3 = [Math.cos(b.az), 0, Math.sin(b.az)], s: V3 = [-u[2], 0, u[0]];
  const te = Math.tan(b.el), L = b.L;
  const F = lod === 0 ? [0, 0.4, 0.76, 1] : [0, 0.52, 1];
  const W = lod === 0 ? [0.07, 0.27, 0.2, 0] : [0.07, 0.27, 0];
  const n = F.length;
  const ridge: V3[] = [], eL: V3[] = [], eR: V3[] = [];
  for (let i = 0; i < n; i++) {
    const f = F[i], d = f * L;
    const y = P0[1] + d * te - b.sag * Math.pow(f, 2.2);
    const w = W[i] * L * b.wf;
    const c: V3 = [P0[0] + u[0] * d, y, P0[2] + u[2] * d];
    ridge.push(c);
    const hang = w * 0.8;
    eL.push([c[0] - s[0] * w, y - hang, c[2] - s[2] * w]);
    eR.push([c[0] + s[0] * w, y - hang, c[2] + s[2] * w]);
  }
  const nUnder = norm([u[0] * 0.45, -0.75, u[2] * 0.45]);
  for (let i = 0; i < n - 1; i++) {
    const last = i === n - 2;
    let l: number;
    let colT: THREE.Color;
    if (lod === 0) {
      l = b.lv + [-0.6, 0, 0.5][i] + j[i];
      colT = stepCol(pal, l);
      if (snow > 0) {
        if (i === 0) { if (sn[0] < snow * 0.4) colT = PAL.snow.deep; }
        else if (sn[i] < snow) colT = last || sn[i] < snow * 0.55 ? PAL.snow.light : PAL.snow.mid;
      }
    } else {
      l = b.lv + (i === 0 ? -0.3 + (j[0] + j[1]) * 0.5 : 0.45 + j[2]);
      colT = stepCol(pal, l);
      if (snow > 0) {
        if (i === 0) { if (sn[1] < snow) colT = PAL.snow.mid; }
        else if (sn[2] < snow) colT = PAL.snow.light;
      }
    }
    for (const sg of [-1, 1]) {
      const e = sg < 0 ? eL : eR;
      const nT = norm([u[0] * 0.5 + s[0] * sg * 0.22, 0.9, u[2] * 0.5 + s[2] * sg * 0.22]);
      // the two slopes of the ridge take different steps, so a bough reads as a volume
      const cS = sg > 0 || colT === PAL.snow.light || colT === PAL.snow.mid || colT === PAL.snow.deep ? (sg > 0 ? colT : colT === PAL.snow.light ? PAL.snow.mid : colT) : stepCol(pal, l - 0.38);
      const a = g.vv(ridge[i], nT, cS), bb = g.vv(e[i], nT, cS), c = g.vv(ridge[i + 1], nT, cS);
      if (last) g.triF(a, c, bb, nT[0], nT[1], nT[2]);
      else { const d = g.vv(e[i + 1], nT, cS); g.quadF(a, c, d, bb, nT[0], nT[1], nT[2]); }
      if (lod === 0 && i > 0) {
        // fingers: twigs hanging off the edge make the saw-tooth outline
        const cnt = last ? 1 : 2;
        for (let q = 0; q < cnt; q++) {
          const ff = (q + 0.5 + range(rb, -0.22, 0.22)) / cnt;
          const onEdge = lerp3(e[i], last ? ridge[i + 1] : e[i + 1], last ? ff * 0.6 : ff);
          const at = lerp3(onEdge, lerp3(ridge[i], ridge[i + 1], ff), 0.3);
          const dir = norm([s[0] * sg * 0.7 + u[0] * 0.6, -0.55 - range(rb, 0, 0.3), s[2] * sg * 0.7 + u[2] * 0.6]);
          const nS = norm([u[0] * 0.5 + s[0] * sg * 0.5, 0.6, u[2] * 0.5 + s[2] * sg * 0.5]);
          spike(g, at, dir, L * range(rb, 0.16, 0.27), Math.max(0.05, L * 0.05), stepCol(pal, l - 0.2 + range(rb, -0.15, 0.25)), nS, rb() * 6.283);
        }
      }
    }
    const a = g.vv(eL[i], nUnder, pal.deep), bb = g.vv(eR[i], nUnder, pal.deep);
    if (last) { const c = g.vv(ridge[i + 1], nUnder, pal.deep); g.triF(a, bb, c, 0, -1, 0); }
    else { const c = g.vv(eR[i + 1], nUnder, pal.deep), d = g.vv(eL[i + 1], nUnder, pal.deep); g.quadF(a, bb, c, d, 0, -1, 0); }
  }
}

function spruce(seed: number, lod: Lod, o: SpruceOpts): THREE.BufferGeometry {
  const r = rng(seed), rd = rng(seed * 7 + 3);
  const g = new G();
  const pal = o.pal ?? PAL.spruce, bark = PAL.barkSpruce;
  const h = o.h, snow = o.snow ?? 0, flag = o.flag ?? 0;
  const lean = (o.lean ?? 0) * h;
  const bx = range(r, -0.035, 0.035) * h, bz = range(r, -0.035, 0.035) * h;
  const axis = (y: number): V3 => { const t = y / h, sw = Math.sin(t * Math.PI); return [lean * t * t + bx * sw, y, bz * sw]; };
  const rad = (y: number) => o.r0 * Math.pow(Math.max(0, 1 - y / h), 0.85) + 0.025;
  const top = h * 0.9;
  const whorlY = (t: number) => o.skirt + (top - o.skirt) * Math.pow(t, 0.92);
  const whorlR = (t: number) => o.reach * (Math.pow(1 - t, 0.8) * 0.9 + 0.1);
  const boughs: BoughDef[] = [];
  for (let k = 0; k < o.whorls; k++) {
    const t = o.whorls > 1 ? k / (o.whorls - 1) : 0;
    const cnt = Math.round(6.0 - 2.4 * t);
    const a0 = r() * 6.283;
    const lvW = (t - 0.5) * 0.4 + range(r, -0.08, 0.08);
    for (let q = 0; q < cnt; q++) {
      const az = a0 + (q / cnt) * 6.283 + range(r, -0.28, 0.28);
      let L = whorlR(t) * range(r, 0.76, 1.16);
      const skip = r() < (o.ragged ?? 0.1);
      const el = 0.45 * t * t - 0.08 * (1 - t) + range(r, -0.1, 0.1);
      const sag = L * (0.42 - 0.25 * t) * range(r, 0.8, 1.2);
      const wf = range(r, 0.85, 1.15);
      const y = whorlY(t) + range(r, -0.15, 0.15);
      const lv = lvW + range(r, -0.1, 0.1);
      const bs = Math.floor(r() * 1e6);
      if (flag) L *= 1 - flag * 0.8 * Math.max(0, -Math.cos(az));
      if (skip || L < 0.4) continue;
      boughs.push({ y, az, L, el, sag, wf, lv, seed: bs });
    }
  }

  if (lod === 2) {
    // far: stacked star cones
    g.surf = SURF.plain;
    tube(g, [axis(-0.2), axis(Math.max(1.5, o.skirt + 0.6))], () => o.r0 * 1.5, 3, flatPaint(bark.mid), 'none');
    g.surf = SURF.foliage;
    const tiers = Math.min(5, Math.max(3, Math.round(o.whorls / 2)));
    for (let i = 0; i < tiers; i++) {
      const t0 = i / tiers, t1 = Math.min(1, (i + 1.7) / tiers);
      const yb = whorlY(t0), ya = i === tiers - 1 ? h : whorlY(t1) + 0.3;
      const R = whorlR(t0) * 0.94, sagY = R * (0.42 - 0.25 * t0);
      const ctr = axis(yb), ap = axis(ya);
      const lit = snow > 0.3 ? PAL.snow.light : stepCol(pal, (t0 - 0.5) * 0.4 + 0.5);
      const apexC = snow > 0.3 ? PAL.snow.mid : stepCol(pal, (t0 - 0.5) * 0.4);
      const base = g.count;
      g.vert(ap[0], ap[1], ap[2], 0, 1, 0, apexC);
      const a0 = rd() * 6.283, N = 8;
      for (let q = 0; q < N; q++) {
        const a = a0 + (q / N) * 6.283, outer = q % 2 === 0;
        let rr = R * (outer ? range(rd, 0.85, 1.12) : 0.5);
        if (flag) rr *= 1 - flag * 0.8 * Math.max(0, -Math.cos(a));
        g.vert(ctr[0] + Math.cos(a) * rr, yb - (outer ? sagY * 0.85 : 0), ctr[2] + Math.sin(a) * rr, Math.cos(a) * 0.7, 0.7, Math.sin(a) * 0.7, outer ? lit : pal.deep);
      }
      for (let q = 0; q < N; q++) g.triA(base, base + 1 + q, base + 1 + ((q + 1) % N), ctr[0], yb - sagY, ctr[2]);
    }
    swayTree(g, h, o.reach);
    return g.build({ h, r: o.reach });
  }

  // trunk
  g.surf = SURF.bark;
  const segs = lod === 0 ? 7 : 3;
  const tp: V3[] = [];
  for (let i = 0; i <= segs; i++) tp.push(axis(-0.25 + (h * 0.95 + 0.25) * (i / segs)));
  const paint = barkPaint(bark, seed, 1.3, lod === 0 ? 0.45 : 0);
  tube(g, tp, (t) => rad(t * h * 0.95), lod === 0 ? 6 : 4, paint, 'point');
  if (lod === 0) {
    rootFlare(g, rd, o.r0 * 1.05, 4 + Math.floor(rd() * 2), paint, 2.0);
    // dead stubs on the bare trunk
    const ns = o.stubs ?? 0;
    for (let i = 0; i < ns; i++) {
      const y = range(rd, 1.1, Math.max(1.4, o.skirt - 0.2)), a = rd() * 6.283;
      const c = axis(y), rr = rad(y) * 0.5;
      const dir = norm([Math.cos(a), range(rd, -0.15, 0.25), Math.sin(a)]);
      spike(g, [c[0] + dir[0] * rr, y, c[2] + dir[2] * rr], dir, range(rd, 0.35, 1.0), range(rd, 0.045, 0.065), rd() < 0.5 ? PAL.dead.mid : bark.mid, norm([dir[0], 0.4, dir[2]]), rd() * 6.283);
    }
  }
  // boughs
  g.surf = SURF.foliage;
  for (const b of boughs) bough(g, axis(b.y), b, lod, pal, snow);
  // leader
  const lp = axis(h * 0.84);
  spike(g, lp, [0, 1, 0], h * 0.16 + 0.1, Math.max(0.1, o.reach * 0.06), snow > 0.5 ? PAL.snow.light : pal.mid, [0, 1, 0], 0.3, snow > 0.5 ? PAL.snow.light : pal.light);
  swayTree(g, h, o.reach);
  return g.build({ h, r: o.reach });
}

// ------------------------------------------------------------------ broadleaf (oak, gnarled oak, bog tree)
interface BroadOpts {
  h: number; r0: number;
  /** height of the fork */
  fork: number;
  /** crown radius */
  spread: number;
  limbs: number;
  pal: Ramp; bark: Ramp;
  /** 0..1 how crooked the bole and limbs are */
  gnarl?: number;
  lean?: number;
  /** radius range of the leaf masses */
  mass: [number, number];
  /** height of a leaf mass relative to its width */
  flat?: number;
  /** share of leaf masses that are missing (thin, half-dead crowns) */
  thin?: number;
  /** one limb is dead and snapped */
  deadLimb?: boolean;
  /** bare twigs standing out of the crown */
  bareTwigs?: number;
  /** hanging moss strands */
  strands?: number;
  buttress?: boolean;
  moss?: number;
  roots?: number;
  burls?: number;
}

function broadleaf(seed: number, lod: Lod, o: BroadOpts): THREE.BufferGeometry {
  const r = rng(seed), rd = rng(seed * 13 + 5);
  const g = new G();
  const gn = o.gnarl ?? 0.3, flat = o.flat ?? 0.7, thin = o.thin ?? 0;
  const crownH = o.h - o.fork;
  const F: V3 = [(o.lean ?? 0) * o.fork + range(r, -0.4, 0.4) * gn, o.fork, range(r, -0.4, 0.4) * gn];
  const boleC: V3 = [F[0] * 0.5 + range(r, -0.7, 0.7) * gn, o.fork * 0.5, F[2] * 0.5 + range(r, -0.7, 0.7) * gn];
  const B0: V3 = [0, -0.25, 0];
  interface Mass { c: V3; R: V3; seed: number; bias: number }
  interface Limb { a: V3; b: V3; c: V3; r0: number; dead: boolean; twigs: { p: V3; m: V3; e: V3 }[] }
  const limbs: Limb[] = [];
  const masses: Mass[] = [], massesMid: Mass[] = [];
  const mkR = (rm: number): V3 => [rm * range(r, 0.95, 1.25), rm * flat * range(r, 0.85, 1.15), rm * range(r, 0.95, 1.25)];
  const a0 = r() * 6.283;
  const deadIdx = o.deadLimb ? Math.floor(r() * o.limbs) : -1;
  for (let i = 0; i < o.limbs; i++) {
    const a = a0 + (i / o.limbs) * 6.283 + range(r, -0.4, 0.4);
    const out = o.spread * range(r, 0.55, 0.9), up = crownH * range(r, 0.3, 0.72);
    const E: V3 = [F[0] + Math.cos(a) * out, o.fork + up, F[2] + Math.sin(a) * out];
    const ca = a + range(r, -0.9, 0.9) * (0.35 + gn);
    const Cc: V3 = [F[0] + Math.cos(ca) * out * 0.4, o.fork + up * range(r, 0.55, 1.0), F[2] + Math.sin(ca) * out * 0.4];
    const dead = i === deadIdx;
    const R = mkR(range(r, o.mass[0], o.mass[1]));
    const gone = r() < thin;
    const ms = Math.floor(r() * 1e6);
    const limb: Limb = { a: F, b: Cc, c: E, r0: o.r0 * range(r, 0.42, 0.56), dead, twigs: [] };
    const group: Mass[] = [];
    if (!dead && !gone) group.push({ c: [E[0], E[1] + R[1] * 0.3, E[2]], R, seed: ms, bias: 0 });
    const nt = 1 + (r() < 0.65 ? 1 : 0);
    for (let k = 0; k < nt; k++) {
      const ta = a + (k === 0 ? 1 : -1) * range(r, 0.7, 1.35);
      const at = range(r, 0.42, 0.7);
      const tl = o.spread * range(r, 0.28, 0.48);
      const tu = range(r, 0.15, 0.9);
      const tR = mkR(range(r, o.mass[0], o.mass[1]) * 0.8);
      const tGone = r() < thin * 1.3;
      const tms = Math.floor(r() * 1e6);
      const jx = range(r, -0.2, 0.2), jz = range(r, -0.2, 0.2);
      if (dead) continue;
      const P = bezAt(F, Cc, E, at);
      const Te: V3 = [P[0] + Math.cos(ta) * tl, P[1] + tl * tu * 0.7, P[2] + Math.sin(ta) * tl];
      const Tm: V3 = [(P[0] + Te[0]) / 2 + jx, (P[1] + Te[1]) / 2 + tl * 0.15, (P[2] + Te[2]) / 2 + jz];
      limb.twigs.push({ p: P, m: Tm, e: Te });
      if (!tGone) group.push({ c: [Te[0], Te[1] + tR[1] * 0.25, Te[2]], R: tR, seed: tms, bias: 0 });
    }
    limbs.push(limb);
    for (const m of group) masses.push(m);
    if (group.length) {
      let cx = 0, cy = 0, cz = 0;
      for (const m of group) { cx += m.c[0]; cy += m.c[1]; cz += m.c[2]; }
      cx /= group.length; cy /= group.length; cz /= group.length;
      let rx = 0, ry = 0;
      for (const m of group) { rx = Math.max(rx, Math.hypot(m.c[0] - cx, m.c[2] - cz) + (m.R[0] + m.R[2]) / 2); ry = Math.max(ry, Math.abs(m.c[1] - cy) + m.R[1]); }
      massesMid.push({ c: [cx, cy, cz], R: [rx * 0.9, ry * 0.94, rx * 0.9], seed: ms, bias: 0 });
    }
  }
  // the top of the crown
  const topR = mkR(range(r, o.mass[0], o.mass[1]));
  const top: V3 = [F[0] + range(r, -0.6, 0.6), o.h - topR[1] * 0.9, F[2] + range(r, -0.6, 0.6)];
  const topGone = r() < thin * 0.6;
  const topSeed = Math.floor(r() * 1e6);
  if (!topGone) {
    masses.push({ c: top, R: topR, seed: topSeed, bias: 0.1 });
    massesMid.push({ c: top, R: [topR[0] * 1.15, topR[1] * 1.1, topR[2] * 1.15], seed: topSeed, bias: 0.1 });
  }
  const crown: CrownRef = { c: [F[0], o.fork + crownH * 0.5, F[2]], R: [o.spread * 1.15, crownH * 0.7, o.spread * 1.15] };
  const reach = o.spread * 1.25;

  if (lod === 2) {
    g.surf = SURF.plain;
    tube(g, [B0, boleC, [F[0], o.fork + crownH * 0.3, F[2]]], (t) => o.r0 * (1.4 - 0.5 * t), 3, flatPaint(o.bark.mid), 'none');
    g.surf = SURF.foliage;
    const half = Math.ceil(massesMid.length / 2);
    for (let q = 0; q < 2; q++) {
      const grp = q === 0 ? massesMid.slice(0, half) : massesMid.slice(half);
      if (!grp.length) continue;
      let cx = 0, cy = 0, cz = 0;
      for (const m of grp) { cx += m.c[0]; cy += m.c[1]; cz += m.c[2]; }
      cx /= grp.length; cy /= grp.length; cz /= grp.length;
      let rx = 0, ry = 0;
      for (const m of grp) { rx = Math.max(rx, Math.hypot(m.c[0] - cx, m.c[2] - cz) + (m.R[0] + m.R[2]) / 2); ry = Math.max(ry, Math.abs(m.c[1] - cy) + m.R[1]); }
      lump(g, [cx, cy, cz], [rx * 0.86, ry * 0.9, rx * 0.86], 0, seed + q * 7, 0.3, (out, _dx, dy, _dz, _x, y) => {
        out.copy(stepCol(o.pal, dy * 0.75 + clamp01((y - crown.c[1]) / crown.R[1]) * 0.4));
      }, 0.3, 0.75);
    }
    swayTree(g, o.h, reach);
    return g.build({ h: o.h, r: reach });
  }

  // bole and limbs
  g.surf = SURF.bark;
  const paint = barkPaint(o.bark, seed, 1.4, lod === 0 ? (o.moss ?? 0.4) : 0);
  tube(g, bez(B0, boleC, F, lod === 0 ? 5 : 2), (t) => o.r0 * (1 - 0.38 * t) * (1 + 0.3 * Math.pow(1 - t, 4)), lod === 0 ? 7 : 5, paint, 'point');
  for (const l of limbs) {
    const pts = bez(l.a, l.b, l.c, lod === 0 ? 4 : 2);
    if (l.dead) {
      // snapped: only the first part is left, grey, splintered
      const cut = pts.slice(0, lod === 0 ? 4 : 2);
      const dp = barkPaint(PAL.dead, seed + 3, 0, 0);
      tube(g, cut, (t) => l.r0 * (1 - 0.45 * t), lod === 0 ? 5 : 4, dp, 'flat');
      if (lod === 0) {
        const e = cut[cut.length - 1], p = cut[cut.length - 2];
        splinters(g, rd, e, norm([e[0] - p[0], e[1] - p[1], e[2] - p[2]]), l.r0 * 0.55, 5, PAL.dead);
      }
      continue;
    }
    tube(g, pts, (t) => l.r0 * (1 - 0.8 * t) + 0.045, lod === 0 ? 5 : 4, paint, 'point');
    if (lod === 0) for (const t of l.twigs) tube(g, [t.p, t.m, t.e], (q) => 0.08 - 0.04 * q, 4, paint, 'point');
  }
  if (lod === 0) {
    rootFlare(g, rd, o.r0 * 1.08, o.roots ?? 5, paint, o.buttress ? 3.6 : 2.4, o.buttress ? 5 : 4);
    for (let i = 0; i < (o.burls ?? 0); i++) {
      const P = bezAt(B0, boleC, F, range(rd, 0.25, 0.8)), a = rd() * 6.283;
      lump(g, [P[0] + Math.cos(a) * o.r0 * 0.7, P[1], P[2] + Math.sin(a) * o.r0 * 0.7], [o.r0 * 0.55, o.r0 * 0.5, o.r0 * 0.55], 0, seed + i, 0.3, (out, _dx, dy) => { out.copy(dy > 0.2 ? o.bark.light : dy < -0.3 ? o.bark.deep : o.bark.mid); });
    }
  }
  // bare twigs standing out of the crown
  for (let i = 0; i < (o.bareTwigs ?? 0); i++) {
    const a = rd() * 6.283, out = range(rd, 0.3, 0.8) * o.spread;
    const P: V3 = [F[0] + Math.cos(a) * out, o.fork + crownH * range(rd, 0.55, 0.85), F[2] + Math.sin(a) * out];
    const dir = norm([Math.cos(a) * 0.6, 1, Math.sin(a) * 0.6]);
    spike(g, P, dir, range(rd, 1.3, 2.3), 0.07, PAL.dead.mid, norm([dir[0], 0.3, dir[2]]), rd() * 6.283, PAL.dead.light);
  }
  // leaves
  g.surf = SURF.foliage;
  const list = lod === 0 ? masses : massesMid;
  for (const m of list) leafMass(g, rng(m.seed + lod), m.seed, m.c, m.R, crown, o.pal, { ...(lod === 0 ? MASS_NEAR : MASS_MID), bias: m.bias });
  if (lod === 0 && masses.length > 3) {
    // dark core so the crown has depth and the fork is not seen through
    leafMass(g, rng(seed + 77), seed + 77, [F[0], o.fork + crownH * 0.34, F[2]], [o.spread * 0.42, crownH * 0.26, o.spread * 0.42], crown, o.pal, { ...MASS_NEAR, spikes: 10, bias: -0.55 });
  }
  swayTree(g, o.h, reach);
  // hanging moss
  const ns = lod === 0 ? (o.strands ?? 0) : Math.ceil((o.strands ?? 0) * 0.5);
  if (ns > 0 && limbs.length) {
    const rs = rng(seed * 3 + 11);
    for (let i = 0; i < ns; i++) {
      const l = limbs[Math.floor(rs() * limbs.length)];
      const t = range(rs, 0.3, 1);
      const P = bezAt(l.a, l.b, l.c, t);
      const a = rs() * 6.283;
      const len = range(rs, 0.7, 1.9) * (lod === 0 ? 1 : 1.1), w = range(rs, 0.07, 0.11) * (lod === 0 ? 1 : 1.6);
      const lv = range(rs, -0.6, 0.7);
      const off = range(rs, 0, 0.5);
      const at: V3 = [P[0] + Math.cos(a) * off, P[1] - 0.05, P[2] + Math.sin(a) * off];
      g.sway = swayW(at[0], at[1], at[2], o.h, reach);
      g.swayTip = g.sway + 0.55;
      spike(g, at, norm([range(rs, -0.08, 0.08), -1, range(rs, -0.08, 0.08)]), len, w, stepCol(PAL.moss, lv), norm([Math.cos(a) * 0.6, 0.6, Math.sin(a) * 0.6]), rs() * 6.283);
    }
    g.swayTip = null;
  }
  return g.build({ h: o.h, r: reach });
}

// ------------------------------------------------------------------ birch
interface BirchOpts { h: number; r0: number; lean: number; spread: number; tufts: number; pal?: Ramp }

function birch(seed: number, lod: Lod, o: BirchOpts): THREE.BufferGeometry {
  const r = rng(seed), rd = rng(seed * 5 + 9);
  const g = new G();
  const pal = o.pal ?? PAL.birch;
  const la = r() * 6.283;
  const lx = Math.cos(la) * o.lean * o.h, lz = Math.sin(la) * o.lean * o.h;
  const w1 = range(r, -0.45, 0.45), w2 = range(r, -0.45, 0.45);
  const axis = (t: number): V3 => [lx * t * t + Math.sin(t * 3.1) * w1 * 0.5, t * o.h, lz * t * t + Math.sin(t * 2.4 + 1) * w2 * 0.5];
  const rad = (t: number) => o.r0 * (1 - 0.82 * t) + 0.025;
  const forkT = range(r, 0.5, 0.62);
  const nl = 2 + (r() < 0.6 ? 1 : 0);
  const a0 = r() * 6.283;
  const limbs: [V3, V3, V3][] = [];
  for (let i = 0; i < nl; i++) {
    const t0 = forkT + i * range(r, 0.06, 0.11);
    const a = a0 + i * 2.2 + range(r, -0.4, 0.4);
    const P = axis(t0);
    const len = o.h * range(r, 0.22, 0.34), out = o.spread * range(r, 0.6, 1.0);
    limbs.push([P, [P[0] + Math.cos(a) * out * 0.75, P[1] + len * 0.35, P[2] + Math.sin(a) * out * 0.75], [P[0] + Math.cos(a) * out, P[1] + len, P[2] + Math.sin(a) * out]]);
  }
  interface Tuft { c: V3; R: V3; seed: number }
  const tufts: Tuft[] = [];
  for (let i = 0; i < o.tufts; i++) {
    const li = i % (nl + 1);
    const t = range(r, 0.4, 1.0);
    const P = li === nl ? axis(forkT + (1 - forkT) * t) : bezAt(limbs[li][0], limbs[li][1], limbs[li][2], t);
    const rm = range(r, 0.5, 0.85);
    const off = range(r, 0.15, 0.65), oa = r() * 6.283;
    tufts.push({
      c: [P[0] + Math.cos(oa) * off, P[1] - rm * 0.2 - range(r, 0, 1.3), P[2] + Math.sin(oa) * off],
      R: [rm * range(r, 0.9, 1.2), rm * range(r, 0.8, 1.1), rm * range(r, 0.9, 1.2)], seed: Math.floor(r() * 1e6),
    });
  }
  const cc = axis(0.76);
  const crown: CrownRef = { c: cc, R: [o.spread * 1.3, o.h * 0.3, o.spread * 1.3] };
  const reach = o.spread * 1.4;
  const BB = PAL.barkBirch;
  const paint: Paint = (out, x, y, z, _t, ang) => {
    const side = noise3(Math.cos(ang) * 0.9, y * 0.35, Math.sin(ang) * 0.9, seed + 4);
    out.copy(side > 0.5 ? BB.light : BB.mid);
    if (y < 0.8 && noise3(x * 3, y * 2, z * 3, seed) > 0.3 + y * 0.5) out.copy(BB.deep); // dark rough foot
  };

  if (lod === 2) {
    g.surf = SURF.plain;
    tube(g, [axis(-0.02), axis(0.45), axis(0.8)], (t) => o.r0 * (1.7 - 0.6 * t), 3, flatPaint(BB.light), 'none');
    g.surf = SURF.foliage;
    for (let q = 0; q < 2; q++) {
      const c = axis(q === 0 ? 0.68 : 0.88);
      const wr = o.spread * (q === 0 ? 1.05 : 0.75);
      lump(g, c, [wr, o.h * (q === 0 ? 0.17 : 0.13), wr], 0, seed + q * 5, 0.35, (out, _dx, dy) => { out.copy(stepCol(pal, dy * 0.8 + 0.1 + q * 0.2)); }, 0.3);
    }
    swayTree(g, o.h, reach);
    return g.build({ h: o.h, r: reach });
  }

  g.surf = SURF.plain;
  const n = lod === 0 ? 8 : 4;
  const tp: V3[] = [];
  for (let i = 0; i <= n; i++) tp.push(axis(-0.02 + 0.99 * (i / n)));
  tube(g, tp, rad, lod === 0 ? 6 : 4, paint, 'point');
  // black marks: short dark collars pushed out of one side of the trunk
  const marks = lod === 0 ? 9 : 4;
  for (let i = 0; i < marks; i++) {
    const t = range(rd, 0.06, forkT + 0.1), a = rd() * 6.283;
    const P = axis(t), rr = rad(t), hgt = range(rd, 0.08, 0.2);
    const ox = Math.cos(a) * rr * 0.42, oz = Math.sin(a) * rr * 0.42;
    tube(g, [[P[0] + ox, P[1], P[2] + oz], [P[0] + ox, P[1] + hgt, P[2] + oz]], () => rr * 0.74, 5, flatPaint(BB.deep), 'none');
  }
  const limbPaint = flatPaint(hex(0x2e2823));
  for (const l of limbs) tube(g, bez(l[0], l[1], l[2], lod === 0 ? 4 : 2), (t) => Math.max(0.035, 0.075 - 0.04 * t), lod === 0 ? 4 : 3, limbPaint, 'point');
  if (lod === 0) rootFlare(g, rd, o.r0 * 1.1, 4, flatPaint(BB.deep), 1.9, 3);
  g.surf = SURF.foliage;
  if (lod === 0) {
    for (const t of tufts) leafMass(g, rng(t.seed), t.seed, t.c, t.R, crown, pal, { detail: 0, amp: 0.25, spikes: 10, len: [0.45, 0.8], wid: [0.18, 0.26], droop: 0.9, bend: 0.5, bias: 0.12, body: -0.1 });
  } else {
    for (let i = 0; i < tufts.length; i += 2) {
      const t = tufts[i];
      leafMass(g, rng(t.seed + 1), t.seed, t.c, [t.R[0] * 1.3, t.R[1] * 1.3, t.R[2] * 1.3], crown, pal, { detail: 0, amp: 0.25, spikes: 6, len: [0.5, 0.85], wid: [0.24, 0.32], droop: 0.9, bend: 0.5, bias: 0.12, body: -0.1 });
    }
  }
  swayTree(g, o.h, reach);
  return g.build({ h: o.h, r: reach });
}

// ------------------------------------------------------------------ bare trees (dead, blighted)
interface SnagOpts {
  h: number; r0: number; pal: Ramp;
  /** fork levels above the trunk */
  depth: number;
  lean?: number;
  /** limbs where the trunk ends */
  crownLimbs?: number;
  /** how wide the forks open */
  open?: number;
  /** claws: limb ends curl upward */
  curl?: number;
  /** chance that a limb is snapped */
  broken?: number;
  /** the trunk itself is snapped at height h (no crown above it) */
  snapped?: boolean;
  /** limbs growing out of the side of the trunk */
  sideLimbs?: number;
  twin?: boolean;
  /** violet veins and buds (the Hollow) */
  glow?: boolean;
  /** hanging shreds of bark and dead moss */
  shreds?: number;
}

function snag(seed: number, lod: Lod, o: SnagOpts): THREE.BufferGeometry {
  const r = rng(seed), rd = rng(seed * 17 + 1);
  const g = new G();
  interface Seg { pts: V3[]; r0: number; r1: number; level: number; broken: boolean; last: boolean }
  const segs: Seg[] = [];
  const open = o.open ?? 1, curl = o.curl ?? 0, pBroken = o.broken ?? 0.15;
  const grow = (start: V3, dir: V3, len: number, r0: number, level: number, snap: boolean): Seg => {
    const n = level === 0 ? 4 : 3;
    const pts: V3[] = [start];
    let d = dir, p = start;
    for (let i = 1; i <= n; i++) {
      d = norm([d[0] + range(r, -0.2, 0.2), d[1] + range(r, -0.12, 0.16) + curl * 0.22 * Math.min(level, 2), d[2] + range(r, -0.2, 0.2)]);
      p = add3(p, d, len / n);
      pts.push(p);
    }
    const last = level >= o.depth;
    const broken = snap || (level > 0 && !last && r() < pBroken);
    const r1 = last ? 0.03 : Math.max(0.035, r0 * (level === 0 ? 0.6 : 0.55));
    const seg: Seg = { pts, r0, r1: broken ? Math.max(r1, r0 * 0.72) : r1, level, broken, last };
    segs.push(seg);
    if (last || broken) return seg;
    const kids = level === 0 ? (o.crownLimbs ?? 3) : (r() < 0.7 ? 2 : 3);
    const a0 = r() * 6.283;
    for (let k = 0; k < kids; k++) {
      const a = a0 + (k / kids) * 6.283 + range(r, -0.45, 0.45);
      const sp = range(r, 0.5, 1.0) * open;
      const cd = norm([d[0] + Math.cos(a) * sp, d[1] + 0.1 * sp, d[2] + Math.sin(a) * sp]);
      grow(p, cd, len * range(r, 0.58, 0.8), r1 * range(r, 0.78, 0.95), level + 1, false);
    }
    return seg;
  };
  const la = r() * 6.283, lean = o.lean ?? 0;
  const trunk = grow([0, -0.2, 0], norm([Math.cos(la) * lean, 1, Math.sin(la) * lean]), o.snapped ? o.h : o.h * 0.46, o.r0, 0, !!o.snapped);
  for (let i = 0; i < (o.sideLimbs ?? 0); i++) {
    const k = 1 + Math.floor(r() * (trunk.pts.length - 1));
    const a = r() * 6.283;
    const f = k / (trunk.pts.length - 1);
    grow(trunk.pts[k], norm([Math.cos(a), range(r, 0.25, 0.8), Math.sin(a)]), o.h * range(r, 0.3, 0.5), (trunk.r0 + (trunk.r1 - trunk.r0) * f) * 0.55, 1, false);
  }
  if (o.twin) grow([Math.cos(la + 2.6) * o.r0 * 0.8, -0.2, Math.sin(la + 2.6) * o.r0 * 0.8], norm([Math.cos(la + 2.6) * 0.42, 1, Math.sin(la + 2.6) * 0.42]), o.h * 0.38, o.r0 * 0.78, 0, false);
  // bring the whole thing to the wanted height
  let maxY = 0.001, reach = 0.5;
  for (const s of segs) for (const p of s.pts) maxY = Math.max(maxY, p[1]);
  const k = o.snapped ? 1 : o.h / maxY;
  for (const s of segs) for (const p of s.pts) { p[0] *= k; if (p[1] > 0) p[1] *= k; p[2] *= k; reach = Math.max(reach, Math.hypot(p[0], p[2])); }
  const hh = o.snapped ? maxY : o.h;

  const paint = barkPaint(o.pal, seed, 1.0, 0);
  const radial = lod === 0 ? [7, 5, 4, 3, 3] : lod === 1 ? [5, 4, 3, 0, 0] : [3, 3, 0, -1, -1];
  g.surf = SURF.bark;
  segs.forEach((s, si) => {
    const rn = radial[Math.min(s.level, 4)];
    if (rn < 0) return;
    const a = s.pts[0], e = s.pts[s.pts.length - 1];
    if (rn === 0) {
      const d: V3 = [e[0] - a[0], e[1] - a[1], e[2] - a[2]];
      const len = Math.hypot(d[0], d[1], d[2]);
      spike(g, a, norm(d), len, Math.max(0.05, s.r0 * (lod === 2 ? 1.8 : 1.25)), o.pal.mid, norm([d[0], 0.5, d[2]]), si);
      return;
    }
    const pts = lod === 0 ? s.pts : lod === 1 ? (s.level === 0 ? s.pts : [a, s.pts[Math.floor(s.pts.length / 2)], e]) : [a, e];
    const fat = lod === 2 ? 1.5 : 1;
    tube(g, pts, (t) => (s.r0 + (s.r1 - s.r0) * t) * fat * (s.level === 0 ? 1 + 0.3 * Math.pow(1 - t, 4) : 1), rn, paint, s.broken ? 'flat' : 'point');
    if (s.broken && lod === 0) {
      const p = s.pts[s.pts.length - 2];
      splinters(g, rd, e, norm([e[0] - p[0], e[1] - p[1], e[2] - p[2]]), s.r1, s.level === 0 ? 7 : 5, o.pal);
    }
  });
  if (lod === 0) {
    rootFlare(g, rd, o.r0 * 1.05, 5, paint, 2.4);
    for (let i = 0; i < (o.shreds ?? 0); i++) {
      const s = segs[Math.floor(rd() * segs.length)];
      const P = s.pts[1 + Math.floor(rd() * (s.pts.length - 1))];
      const len = range(rd, 0.4, 1.1), w = range(rd, 0.05, 0.08), spin = rd() * 6.283;
      const dx = range(rd, -0.1, 0.1), dz = range(rd, -0.1, 0.1);
      if (P[1] < 1.6) continue;
      spike(g, [P[0], P[1] - 0.03, P[2]], norm([dx, -1, dz]), len, w, o.pal.deep, [0, 0.4, 0.9], spin);
    }
  }
  swayTree(g, hh, reach * 1.1);
  if (o.glow) {
    // the Hollow: violet veins up the trunk and main limbs, glowing buds at the ends
    g.surf = SURF.plain;
    segs.forEach((s, si) => {
      const rs = rng(seed * 31 + si);
      const budRoll = rs(), br = range(rs, 0.09, 0.15);
      const veins = s.level === 0 ? 2 : s.level === 1 && rs() < 0.7 ? 1 : 0;
      if (lod === 0 || (lod === 1 && s.level === 0)) {
        for (let v = 0; v < veins; v++) {
          const ph = rs() * 6.283, tw = range(rs, 0.5, 1.1) * (rs() < 0.5 ? -1 : 1);
          const t0 = s.level === 0 ? range(rs, 0.05, 0.3) : 0, t1 = range(rs, 0.7, 1);
          const vp: V3[] = [];
          const m = s.pts.length - 1;
          for (let i = 0; i <= m; i++) {
            const t = t0 + (t1 - t0) * (i / m);
            const f = t * m, i0 = Math.min(m - 1, Math.floor(f));
            const P = lerp3(s.pts[i0], s.pts[i0 + 1], f - i0);
            const rr = (s.r0 + (s.r1 - s.r0) * t) * (s.level === 0 ? 1 + 0.3 * Math.pow(1 - t, 4) : 1);
            const a = ph + tw * i;
            vp.push([P[0] + Math.cos(a) * rr * 0.96, P[1], P[2] + Math.sin(a) * rr * 0.96]);
          }
          g.glow = 1; g.rim = 0;
          const from = g.count;
          tube(g, vp, () => (lod === 0 ? 0.035 : 0.055), 3, flatPaint(C.glowViolet), 'point');
          swayTree(g, hh, reach * 1.1, from);
        }
      }
      const bud = s.level >= 2 && budRoll < (s.last ? 0.4 : 0.6);
      if (bud && (lod < 2 || si % 3 === 0)) {
        const e = s.pts[s.pts.length - (s.last ? 2 : 1)];
        g.glow = 1.5; g.rim = 1;
        g.sway = swayW(e[0], e[1], e[2], hh, reach * 1.1);
        if (lod === 0) lump(g, e, [br, br * 1.25, br], 0, si, 0.25, (out, _dx, dy) => { out.copy(dy > 0 ? C.glowVioletCore : C.glowViolet); });
        else { const q = br * (lod === 1 ? 1.5 : 2.6); spike(g, [e[0], e[1] - q * 0.6, e[2]], [0, 1, 0], q * 1.8, q, C.glowVioletCore, [0, 1, 0], si); }
      }
    });
    g.glow = 0; g.rim = 1; g.sway = 0;
  }
  return g.build({ h: hh, r: reach });
}

// ------------------------------------------------------------------ small helpers for undergrowth
/** Flat disc facing along `axis` (cut faces of stumps and logs). */
function disc(g: G, c: V3, axis: V3, radius: number, n: number, colC: THREE.Color, colR: THREE.Color): void {
  const up: V3 = Math.abs(axis[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
  const t1 = norm(cross3(axis, up)), t2 = cross3(axis, t1);
  const base = g.count;
  g.vert(c[0], c[1], c[2], axis[0], axis[1], axis[2], colC);
  for (let j = 0; j < n; j++) {
    const a = (j / n) * 6.283, cs = Math.cos(a) * radius, sn = Math.sin(a) * radius;
    g.vert(c[0] + t1[0] * cs + t2[0] * sn, c[1] + t1[1] * cs + t2[1] * sn, c[2] + t1[2] * cs + t2[2] * sn, axis[0], axis[1], axis[2], colR);
  }
  for (let j = 0; j < n; j++) g.triF(base, base + 1 + j, base + 1 + ((j + 1) % n), axis[0], axis[1], axis[2]);
}
/** A direction at right angles to t (random around it). */
function perp(t: V3, r: () => number): V3 {
  for (let k = 0; k < 4; k++) {
    const c = cross3(t, [range(r, -1, 1), range(r, -1, 1), range(r, -1, 1)]);
    if (Math.hypot(c[0], c[1], c[2]) > 0.05) return norm(c);
  }
  return norm(cross3(t, Math.abs(t[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0]));
}

// ------------------------------------------------------------------ bush, bramble
interface BushOpts { r: number; h: number; masses: number; pal: Ramp; berries?: number; twigs?: number }

function bush(seed: number, o: BushOpts): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new G();
  const crown: CrownRef = { c: [0, o.h * 0.45, 0], R: [o.r * 1.1, o.h * 0.7, o.r * 1.1] };
  const a0 = r() * 6.283;
  const cs: { c: V3; R: V3 }[] = [];
  for (let i = 0; i < o.masses; i++) {
    const a = a0 + (i / o.masses) * 6.283 + range(r, -0.5, 0.5);
    const d = i === 0 ? 0 : o.r * range(r, 0.35, 0.62);
    const rm = o.r * range(r, 0.45, 0.62) * (i === 0 ? 1.15 : 1);
    cs.push({ c: [Math.cos(a) * d, o.h * (i === 0 ? 0.62 : range(r, 0.32, 0.52)), Math.sin(a) * d], R: [rm * range(r, 0.95, 1.2), rm * range(r, 0.7, 0.9), rm * range(r, 0.95, 1.2)] });
  }
  g.surf = SURF.bark;
  const sp = flatPaint(PAL.barkOak.deep);
  for (const m of cs) {
    tube(g, [[range(r, -0.1, 0.1), -0.05, range(r, -0.1, 0.1)], [m.c[0] * 0.5, m.c[1] * 0.55, m.c[2] * 0.5], [m.c[0], m.c[1], m.c[2]]], (t) => 0.055 - 0.02 * t, 3, sp, 'none');
  }
  const tw = flatPaint(o.pal === PAL.bushDry ? PAL.dead.mid : PAL.barkOak.mid);
  for (let i = 0; i < (o.twigs ?? 0); i++) {
    const a = r() * 6.283, d = o.r * range(r, 0.5, 1.0), top = o.h * range(r, 0.7, 1.25);
    const mid: V3 = [Math.cos(a) * d * 0.45 + range(r, -0.1, 0.1), top * 0.6, Math.sin(a) * d * 0.45 + range(r, -0.1, 0.1)];
    tube(g, [[range(r, -0.12, 0.12), -0.05, range(r, -0.12, 0.12)], mid, [Math.cos(a) * d, top, Math.sin(a) * d]], (t) => 0.045 - 0.015 * t, 3, tw, 'point');
  }
  g.surf = SURF.foliage;
  cs.forEach((m, i) => leafMass(g, rng(seed * 3 + i), seed + i, m.c, m.R, crown, o.pal, { detail: 0, amp: 0.28, spikes: 15, len: [0.45, 0.8], wid: [0.2, 0.3], droop: 0.6, bend: 0.5, bias: 0, body: -0.15 }));
  if (o.berries) {
    g.surf = SURF.plain;
    for (let i = 0; i < o.berries; i++) {
      const m = cs[Math.floor(r() * cs.length)];
      const d = norm([range(r, -1, 1), range(r, -0.2, 1), range(r, -1, 1)]);
      spike(g, [m.c[0] + d[0] * m.R[0] * 1.02, m.c[1] + d[1] * m.R[1] * 1.02, m.c[2] + d[2] * m.R[2] * 1.02], d, 0.11, 0.06, C.berry, d, r() * 6.283);
    }
  }
  g.swayBy((_x, y) => clamp01(y / o.h) * 0.35);
  return g.build();
}

interface ThornOpts { r: number; h: number; canes: number; leaf?: number }

function thorn(seed: number, o: ThornOpts): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new G();
  const canePaint: Paint = (out, _x, _y, _z, t) => { out.copy(t > 0.75 ? PAL.cane.light : t < 0.3 ? PAL.cane.deep : PAL.cane.mid); };
  for (let i = 0; i < o.canes; i++) {
    const a = r() * 6.283;
    const s0: V3 = [range(r, -0.3, 0.3) * o.r, -0.05, range(r, -0.3, 0.3) * o.r];
    const d = o.r * range(r, 0.6, 1.1), top = o.h * range(r, 0.6, 1.1);
    const e: V3 = [s0[0] + Math.cos(a) * d, r() < 0.6 ? -0.03 : top * range(r, 0.2, 0.5), s0[2] + Math.sin(a) * d];
    const c: V3 = [s0[0] + Math.cos(a) * d * 0.45 + range(r, -0.2, 0.2), 2 * top - (s0[1] + e[1]) * 0.5, s0[2] + Math.sin(a) * d * 0.45 + range(r, -0.2, 0.2)];
    const pts = bez(s0, c, e, 5);
    g.surf = SURF.bark;
    tube(g, pts, (t) => 0.05 - 0.015 * t, 3, canePaint, 'point');
    for (let k = 1; k < pts.length; k++) {
      const P = pts[k], Q = pts[k - 1];
      const T = norm([P[0] - Q[0], P[1] - Q[1], P[2] - Q[2]]);
      for (let q = 0; q < 2; q++) {
        const at = lerp3(Q, P, r());
        const side = perp(T, r);
        spike(g, at, norm([side[0] + T[0] * 0.3, side[1] + T[1] * 0.3 + 0.2, side[2] + T[2] * 0.3]), range(r, 0.1, 0.16), 0.035, PAL.cane.light, side, r() * 6.283);
      }
      if (r() < (o.leaf ?? 0.6)) {
        g.surf = SURF.foliage;
        const side = norm([range(r, -1, 1), range(r, 0.1, 0.9), range(r, -1, 1)]);
        spike(g, P, side, range(r, 0.22, 0.36), range(r, 0.08, 0.11), stepCol(PAL.thornLeaf, range(r, -0.6, 0.7)), norm([side[0], 0.8, side[2]]), r() * 6.283);
        g.surf = SURF.bark;
      }
    }
  }
  g.swayBy((_x, y) => clamp01(y / o.h) * 0.25);
  return g.build();
}

// ------------------------------------------------------------------ stump, fallen log
interface StumpOpts { r: number; h: number; top: 'cut' | 'broken' | 'mossy'; bark?: Ramp }

function stump(seed: number, o: StumpOpts): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new G();
  const bark = o.bark ?? PAL.barkOak;
  const paint = barkPaint(bark, seed, o.h * 1.2, o.top === 'mossy' ? 1.3 : 0.5);
  g.surf = SURF.bark;
  const lx = range(r, -0.06, 0.06), lz = range(r, -0.06, 0.06);
  const rt = o.r * 0.95;
  tube(g, [[0, -0.15, 0], [lx * 0.5, o.h * 0.5, lz * 0.5], [lx, o.h, lz]], (t) => o.r * (1.25 - 0.3 * t), 7, paint, 'flat');
  rootFlare(g, r, o.r * 1.1, 5, paint, 2.2);
  if (o.top === 'broken') {
    splinters(g, r, [lx, o.h - 0.05, lz], [0, 1, 0], rt * 0.95, 8, bark);
  } else if (o.top === 'cut') {
    g.surf = SURF.wood;
    disc(g, [lx, o.h + 0.012, lz], [0, 1, 0], rt * 0.86, 7, C.cutWoodDark, C.cutWood);
  } else {
    g.surf = SURF.plain;
    disc(g, [lx, o.h + 0.012, lz], [0, 1, 0], rt * 0.9, 7, C.heartRot, C.mossGreen);
    for (let i = 0; i < 3; i++) {
      const a = r() * 6.283, d = rt * range(r, 0.3, 0.8), q = range(r, 0.14, 0.24);
      lump(g, [lx + Math.cos(a) * d, o.h + q * 0.2, lz + Math.sin(a) * d], [q, q * 0.55, q], 0, seed + i, 0.2, (out, _dx, dy) => { out.copy(dy > 0.2 ? C.mossLight : C.mossGreen); }, 0.5);
    }
    // bracket fungus on the side
    for (let i = 0; i < 2; i++) {
      const a = r() * 6.283, y = o.h * range(r, 0.35, 0.8), rr = o.r * (1.25 - 0.3 * (y / o.h));
      lump(g, [Math.cos(a) * rr, y, Math.sin(a) * rr], [0.16, 0.05, 0.16], 0, seed + 9 + i, 0.1, (out, _dx, dy) => { out.copy(dy > 0 ? C.capBrownTop : C.capBrown); });
    }
  }
  return g.build();
}

interface LogOpts { len: number; r: number; bark: Ramp; moss: number; rootPlate?: boolean; stubs?: number; sink?: number }

/** Fallen trunk lying along the x axis, thick end at -x. */
function fallenLog(seed: number, o: LogOpts): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new G();
  const y0 = o.r * (1 - (o.sink ?? 0.15));
  const half = o.len / 2;
  const bend = range(r, -0.25, 0.25);
  const n = 5;
  const pts: V3[] = [];
  for (let i = 0; i <= n; i++) { const t = i / n; pts.push([-half + o.len * t, y0 + Math.sin(t * 3.14) * 0.05, Math.sin(t * 3.14) * bend]); }
  const rad = (t: number) => o.r * (1.12 - 0.3 * t);
  const paint: Paint = (out, x, y, z, _t, ang) => {
    const nn = noise3(x * 0.9 + seed, Math.cos(ang) * 1.6, Math.sin(ang) * 1.6, seed);
    out.copy(nn > 0.62 ? o.bark.light : nn < 0.36 ? o.bark.deep : o.bark.mid);
    // moss grows on the upper side
    if (y > y0 + o.r * 0.2 && noise3(x * 1.3, y * 2, z * 1.3, seed + 5) > 0.74 - o.moss * 0.4) out.copy(y > y0 + o.r * 0.6 ? C.mossLight : C.mossGreen);
  };
  g.surf = SURF.bark;
  tube(g, pts, rad, 7, paint, 'flat');
  // thin end: snapped
  const e = pts[n];
  splinters(g, r, e, [1, 0, 0], rad(1) * 0.9, 6, o.bark);
  // thick end: cut face with a rotten heart, or the root plate of an uprooted tree
  const s = pts[0];
  if (o.rootPlate) {
    g.surf = SURF.dirt;
    const earth = ramp(0x15110d, 0x2a221a, 0x40352a);
    const R = o.r * 3.1;
    lump(g, [s[0] - 0.12, R * 0.62, s[2]], [0.3, R, R], 1, seed + 2, 0.3, (out, _dx, dy, dz) => { out.copy(stepCol(earth, dy * 0.6 + (noise3(dz * 3, dy * 3, seed, seed) - 0.5) * 0.9)); }, 0, 1);
    g.surf = SURF.bark;
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * 6.283 + range(r, -0.3, 0.3);
      const dy = Math.sin(a), dz = Math.cos(a);
      if (dy < -0.5) continue;
      const from: V3 = [s[0] - 0.15, R * 0.62 + dy * R * 0.55, s[2] + dz * R * 0.55];
      spike(g, from, norm([range(r, -0.5, 0.1), dy, dz]), R * range(r, 0.6, 1.0), range(r, 0.06, 0.1), r() < 0.5 ? o.bark.mid : o.bark.deep, norm([-0.6, dy * 0.6, dz * 0.6]), r() * 6.283);
    }
  } else {
    g.surf = SURF.wood;
    disc(g, [s[0] - 0.005, s[1], s[2]], [-1, 0, 0], rad(0) * 0.97, 7, C.heartRot, C.cutWoodDark);
  }
  // branch stubs
  g.surf = SURF.bark;
  for (let i = 0; i < (o.stubs ?? 0); i++) {
    const t = range(r, 0.15, 0.9), ph = range(r, -1.3, 1.3);
    const f = t * n, i0 = Math.min(n - 1, Math.floor(f));
    const P = lerp3(pts[i0], pts[i0 + 1], f - i0);
    const dir = norm([range(r, -0.3, 0.5), Math.cos(ph), Math.sin(ph)]);
    spike(g, [P[0], P[1] + dir[1] * rad(t) * 0.6, P[2] + dir[2] * rad(t) * 0.6], dir, range(r, 0.3, 0.95), range(r, 0.06, 0.09), r() < 0.5 ? PAL.dead.mid : o.bark.mid, norm([dir[0], dir[1] + 0.4, dir[2]]), r() * 6.283, PAL.dead.light);
  }
  // moss cushions
  g.surf = SURF.plain;
  const cushions = Math.round(o.moss * 4);
  for (let i = 0; i < cushions; i++) {
    const t = range(r, 0.1, 0.9);
    const f = t * n, i0 = Math.min(n - 1, Math.floor(f));
    const P = lerp3(pts[i0], pts[i0 + 1], f - i0);
    const q = range(r, 0.22, 0.4);
    lump(g, [P[0], P[1] + rad(t) * 0.82, P[2] + range(r, -0.1, 0.1)], [q * 1.4, q * 0.45, q], 0, seed + 20 + i, 0.25, (out, _dx, dy) => { out.copy(dy > 0.15 ? C.mossLight : C.mossGreen); }, 0.5);
  }
  return g.build({ h: o.r * 2, r: half });
}

// ------------------------------------------------------------------ fern, reed
interface FernOpts { fronds: number; len: number; h: number; pal: Ramp; leaflets: boolean }

function fern(seed: number, o: FernOpts): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new G();
  g.surf = SURF.foliage; g.rim = 0.3;
  const a0 = r() * 6.283;
  for (let i = 0; i < o.fronds; i++) {
    const a = a0 + (i / o.fronds) * 6.283 + range(r, -0.3, 0.3);
    const L = o.len * range(r, 0.75, 1.15), hf = o.h * range(r, 0.6, 1.1);
    const u: V3 = [Math.cos(a), 0, Math.sin(a)];
    const bank = range(r, 0.25, 0.6) * (r() < 0.5 ? -1 : 1);
    const s = norm([-u[2], bank, u[0]]);
    const P = (t: number): V3 => [u[0] * L * t, hf * Math.sin(t * 2.6) + 0.02, u[2] * L * t];
    const w = L * 0.14;
    const low = r() < 0.35;
    const cols = low ? [o.pal.deep, o.pal.deep, o.pal.mid] : [o.pal.deep, o.pal.mid, o.pal.light];
    const nrm = norm([u[0] * 0.4, 1, u[2] * 0.4]);
    blade(g, [P(0), P(0.3), P(0.65), P(1)], [0.035, w, w * 0.8, 0], s, cols, nrm);
    if (o.leaflets) {
      // side leaflets: the saw-tooth edge of a fern frond
      for (const t of [0.34, 0.58]) {
        for (const sg of [-1, 1]) {
          const A = P(t), B = P(t + 0.14), Tp = P(t + 0.12);
          const col = t > 0.5 ? cols[2] : cols[1];
          const ww = w * (t > 0.5 ? 0.8 : 1);
          const a1 = g.vert(A[0] + s[0] * sg * ww, A[1] + s[1] * sg * ww, A[2] + s[2] * sg * ww, nrm[0], nrm[1], nrm[2], col);
          const b1 = g.vert(B[0] + s[0] * sg * ww * 0.9, B[1] + s[1] * sg * ww * 0.9, B[2] + s[2] * sg * ww * 0.9, nrm[0], nrm[1], nrm[2], col);
          const q = ww + L * 0.12;
          const tp = g.vert(Tp[0] + s[0] * sg * q, Tp[1] + s[1] * sg * q - 0.03, Tp[2] + s[2] * sg * q, nrm[0], nrm[1], nrm[2], col);
          g.tri2(a1, b1, tp);
        }
      }
    }
  }
  g.swayBy((_x, y) => clamp01(y / o.h) * 0.3);
  return g.build();
}

interface ReedOpts { blades: number; h: [number, number]; pal: Ramp; cattails: number; spread: number; mound?: boolean; droop?: number; broken?: number }

function reed(seed: number, o: ReedOpts): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new G();
  g.rim = 0.3;
  if (o.mound) {
    g.surf = SURF.plain;
    lump(g, [0, 0.06, 0], [o.spread * 1.3, 0.2, o.spread * 1.3], 0, seed, 0.2, (out, _dx, dy) => { out.copy(dy > 0.2 ? o.pal.mid : o.pal.deep); }, 0.6);
  }
  g.surf = SURF.foliage;
  const droop = o.droop ?? 0.25;
  for (let i = 0; i < o.blades; i++) {
    const a = r() * 6.283, d = o.spread * Math.sqrt(r());
    const H = range(r, o.h[0], o.h[1]);
    const la = r() * 6.283, lean = range(r, 0.08, 0.3) + droop * range(r, 0.3, 1);
    const u: V3 = [Math.cos(la), 0, Math.sin(la)], s: V3 = [-u[2], 0, u[0]];
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const broken = r() < (o.broken ?? 0);
    const w = range(r, 0.04, 0.055);
    const P1: V3 = [x + u[0] * H * lean * 0.3, H * 0.55, z + u[2] * H * lean * 0.3];
    const P2: V3 = broken ? [x + u[0] * H * 0.5, H * 0.25, z + u[2] * H * 0.5] : [x + u[0] * H * lean, H * (1 - droop * 0.5 * lean), z + u[2] * H * lean];
    const lvj = r();
    const cols = lvj < 0.3 ? [o.pal.deep, o.pal.mid] : lvj < 0.8 ? [o.pal.deep, o.pal.light] : [o.pal.mid, o.pal.light];
    blade(g, [[x, -0.03, z], P1, P2], [w, w * 0.85, 0], s, cols, norm([u[0] * 0.3, 1, u[2] * 0.3]));
  }
  // cattails
  g.surf = SURF.plain;
  for (let i = 0; i < o.cattails; i++) {
    const a = r() * 6.283, d = o.spread * 0.7 * Math.sqrt(r());
    const x = Math.cos(a) * d, z = Math.sin(a) * d, H = o.h[1] * range(r, 0.85, 1.1);
    const lx = range(r, -0.12, 0.12), lz = range(r, -0.12, 0.12);
    tube(g, [[x, -0.03, z], [x + lx, H - 0.3, z + lz]], () => 0.022, 3, flatPaint(o.pal.mid), 'none');
    tube(g, [[x + lx, H - 0.32, z + lz], [x + lx * 1.05, H - 0.05, z + lz * 1.05]], () => 0.05, 4, flatPaint(C.cattail), 'point');
  }
  const top = o.h[1];
  g.swayBy((_x, y) => Math.pow(clamp01(y / top), 1.5) * 0.6);
  return g.build();
}

// ------------------------------------------------------------------ mushrooms, flowers
interface ShroomOpts { n: number; cap: [number, number]; stem: [number, number]; capCol: THREE.Color; capTop: THREE.Color; stemCol: THREE.Color; spread: number; glow?: number; spots?: boolean; flat?: number }

function mushrooms(seed: number, o: ShroomOpts): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new G();
  g.surf = SURF.plain; g.rim = 0.7;
  const glow = o.glow ?? 0;
  for (let i = 0; i < o.n; i++) {
    const a = r() * 6.283, d = i === 0 ? 0 : o.spread * range(r, 0.5, 1);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const cr = range(r, o.cap[0], o.cap[1]) * (i === 0 ? 1 : 0.8), sh = range(r, o.stem[0], o.stem[1]) * (i === 0 ? 1 : 0.75);
    const lx = range(r, -0.04, 0.04), lz = range(r, -0.04, 0.04);
    g.glow = glow * 0.3;
    tube(g, [[x, -0.03, z], [x + lx * 0.5, sh * 0.5, z + lz * 0.5], [x + lx, sh, z + lz]], (t) => Math.max(0.03, cr * (0.3 - 0.08 * t)), 4, (out, _x, y) => { out.copy(y > sh * 0.45 ? o.stemCol : C.stemShade); }, 'none');
    g.glow = glow;
    const fl = o.flat ?? 0.55;
    lump(g, [x + lx, sh + cr * fl * 0.3, z + lz], [cr, cr * fl, cr], 0, seed + i, 0.12, (out, _dx, dy) => { out.copy(dy > 0.3 ? o.capTop : dy < -0.3 ? C.stemShade : o.capCol); }, 0.3, 0.35);
    if (o.spots) {
      for (let k = 0; k < 3; k++) {
        const sa = r() * 6.283, sd = cr * range(r, 0.2, 0.55);
        spike(g, [x + lx + Math.cos(sa) * sd, sh + cr * fl * (1.22 - 0.5 * (sd / cr)), z + lz + Math.sin(sa) * sd], [0, 1, 0], 0.035, cr * 0.17, C.capSpot, [0, 1, 0], r() * 6.283);
      }
    }
  }
  g.glow = 0;
  return g.build();
}

function thistle(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new G();
  g.rim = 0; g.surf = SURF.plain;
  const n = 3;
  for (let i = 0; i < n; i++) {
    const a = r() * 6.283, d = i === 0 ? 0 : range(r, 0.15, 0.32);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const H = range(r, 0.7, 1.15) * (i === 0 ? 1 : 0.8);
    const lx = range(r, -0.12, 0.12), lz = range(r, -0.12, 0.12);
    const topP: V3 = [x + lx, H, z + lz];
    tube(g, [[x, -0.03, z], [x + lx * 0.4, H * 0.5, z + lz * 0.4], topP], () => 0.028, 3, flatPaint(C.thistleStem), 'none');
    // spiny leaves
    for (let k = 0; k < 4; k++) {
      const t = range(r, 0.12, 0.8), la = r() * 6.283;
      const P: V3 = [x + lx * 0.6 * t, H * t, z + lz * 0.6 * t];
      const dir = norm([Math.cos(la), range(r, 0.2, 0.7), Math.sin(la)]);
      spike(g, P, dir, range(r, 0.18, 0.3), 0.05, k % 2 ? C.thistleLeaf : C.thistleStem, norm([dir[0], 0.8, dir[2]]), r() * 6.283);
    }
    // head: bulb with a tuft
    spike(g, [topP[0], topP[1] - 0.04, topP[2]], [0, 1, 0], 0.16, 0.085, C.thistleHead, [0, 1, 0], r() * 6.283, C.thistleTuft);
    spike(g, [topP[0], topP[1] + 0.03, topP[2]], [0, -1, 0], 0.1, 0.085, C.thistleStem, [0, 0.3, 1], r() * 6.283);
    for (let k = 0; k < 3; k++) {
      const la = (k / 3) * 6.283 + r();
      spike(g, [topP[0], topP[1] + 0.06, topP[2]], norm([Math.cos(la) * 0.5, 1, Math.sin(la) * 0.5]), 0.13, 0.04, C.thistleTuft, [0, 1, 0], r() * 6.283);
    }
  }
  g.swayBy((_x, y) => clamp01(y / 1.1) * 0.4);
  return g.build();
}

function umbel(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new G();
  g.rim = 0; g.surf = SURF.plain;
  for (let i = 0; i < 2; i++) {
    const a = r() * 6.283, d = i === 0 ? 0 : range(r, 0.2, 0.35);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const H = range(r, 0.95, 1.45) * (i === 0 ? 1 : 0.75);
    const lx = range(r, -0.15, 0.15), lz = range(r, -0.15, 0.15);
    tube(g, [[x, -0.03, z], [x + lx * 0.4, H * 0.5, z + lz * 0.4], [x + lx, H, z + lz]], () => 0.027, 3, flatPaint(C.umbelStem), 'none');
    const heads = i === 0 ? 2 : 1;
    for (let hI = 0; hI < heads; hI++) {
      const ha = r() * 6.283, off = hI === 0 ? 0 : range(r, 0.16, 0.26);
      const hp: V3 = [x + lx + Math.cos(ha) * off, H - (hI === 0 ? 0 : range(r, 0.15, 0.3)), z + lz + Math.sin(ha) * off];
      if (hI > 0) spike(g, [x + lx * 0.8, hp[1] - 0.25, z + lz * 0.8], norm([hp[0] - x - lx * 0.8, 0.25, hp[2] - z - lz * 0.8]), Math.hypot(off, 0.25), 0.03, C.umbelStem, [0, 1, 0], 0);
      const rays = 6, R = hI === 0 ? range(r, 0.17, 0.24) : range(r, 0.11, 0.15);
      for (let k = 0; k < rays; k++) {
        const la = (k / rays) * 6.283 + r() * 0.4;
        spike(g, hp, norm([Math.cos(la), 0.45, Math.sin(la)]), R, 0.05, k % 2 ? C.umbel : C.umbelTop, [0, 1, 0], r() * 6.283);
      }
    }
  }
  g.swayBy((_x, y) => clamp01(y / 1.3) * 0.45);
  return g.build();
}

function heather(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new G();
  g.rim = 0.35; g.surf = SURF.plain;
  lump(g, [0, 0.08, 0], [0.42, 0.2, 0.36], 0, seed, 0.25, (out) => { out.copy(C.heatherBody); }, 0.5, 0.5);
  g.rim = 0;
  for (let i = 0; i < 14; i++) {
    const a = r() * 6.283, d = 0.36 * Math.sqrt(r());
    const dir = norm([Math.cos(a) * 0.35, 1, Math.sin(a) * 0.35]);
    spike(g, [Math.cos(a) * d, 0.1, Math.sin(a) * d], dir, range(r, 0.2, 0.34), range(r, 0.05, 0.07), r() < 0.5 ? C.heather : C.heatherTop, [0, 1, 0], r() * 6.283);
  }
  g.swayBy((_x, y) => clamp01(y / 0.4) * 0.2);
  return g.build();
}

function paleFlowers(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  const g = new G();
  g.rim = 0; g.surf = SURF.plain;
  for (let i = 0; i < 5; i++) {
    const a = r() * 6.283, d = 0.3 * Math.sqrt(r());
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const H = range(r, 0.25, 0.48);
    const la = r() * 6.283;
    const dir = norm([Math.cos(la) * 0.25, 1, Math.sin(la) * 0.25]);
    g.glow = 0;
    spike(g, [x, -0.02, z], dir, H, 0.03, C.thistleStem, [0, 1, 0], r() * 6.283);
    const tp: V3 = [x + dir[0] * H, dir[1] * H, z + dir[2] * H];
    g.glow = 0.18;
    spike(g, [tp[0], tp[1] + 0.02, tp[2]], norm([Math.cos(la) * 0.7, -0.6, Math.sin(la) * 0.7]), 0.12, 0.055, C.paleFlower, [0, 1, 0], r() * 6.283, C.paleFlowerShade);
  }
  g.glow = 0;
  g.swayBy((_x, y) => clamp01(y / 0.45) * 0.3);
  return g.build();
}

// ------------------------------------------------------------------ rocks
interface RockOpts { pal: Ramp; cuts: number; amp: number; moss?: number; snow?: number; tilt?: number }

/** One boulder: a lumpy ball with flat cuts, every face one flat colour (chiselled, not smooth). */
function boulder(g: G, seed: number, c: V3, R: V3, o: RockOpts): void {
  const r = rng(seed);
  const T = ico(1);
  const nv = T.pos.length / 3;
  const P = new Float32Array(nv * 3);
  for (let i = 0; i < nv; i++) {
    const dx = T.pos[i * 3], dy = T.pos[i * 3 + 1], dz = T.pos[i * 3 + 2];
    const k = 1 + (fbm3(dx * 1.3 + seed, dy * 1.3, dz * 1.3, seed, 2) * 2 - 1) * o.amp;
    P[i * 3] = dx * k; P[i * 3 + 1] = dy * k; P[i * 3 + 2] = dz * k;
  }
  for (let q = 0; q < o.cuts; q++) {
    const n = norm([range(r, -1, 1), range(r, -0.3, 1), range(r, -1, 1)]);
    const d = range(r, 0.5, 0.82);
    for (let i = 0; i < nv; i++) {
      const dot = P[i * 3] * n[0] + P[i * 3 + 1] * n[1] + P[i * 3 + 2] * n[2];
      if (dot > d) { const e = dot - d; P[i * 3] -= n[0] * e; P[i * 3 + 1] -= n[1] * e; P[i * 3 + 2] -= n[2] * e; }
    }
  }
  const ct = Math.cos(o.tilt ?? 0), st = Math.sin(o.tilt ?? 0);
  for (let i = 0; i < nv; i++) {
    const x = P[i * 3] * R[0], y = P[i * 3 + 1] * R[1], z = P[i * 3 + 2] * R[2];
    P[i * 3] = c[0] + x * ct - y * st; P[i * 3 + 1] = c[1] + x * st + y * ct; P[i * 3 + 2] = c[2] + z;
  }
  for (let f = 0; f < T.idx.length; f += 3) {
    const a = T.idx[f] * 3, b = T.idx[f + 1] * 3, cc = T.idx[f + 2] * 3;
    const n = norm(cross3([P[b] - P[a], P[b + 1] - P[a + 1], P[b + 2] - P[a + 2]], [P[cc] - P[a], P[cc + 1] - P[a + 1], P[cc + 2] - P[a + 2]]));
    const mx = (P[a] + P[b] + P[cc]) / 3, my = (P[a + 1] + P[b + 1] + P[cc + 1]) / 3, mz = (P[a + 2] + P[b + 2] + P[cc + 2]) / 3;
    const nz = noise3(mx * 0.9, my * 0.9, mz * 0.9, seed);
    let col = stepCol(o.pal, n[1] * 0.8 + (nz - 0.5) * 0.8 - 0.05);
    if (o.moss && n[1] > 0.4 && noise3(mx * 0.7, my, mz * 0.7, seed + 3) > 0.66 - o.moss * 0.4) col = n[1] > 0.8 ? C.mossLight : C.mossGreen;
    if (o.snow && n[1] > 0.25 && nz < 0.35 + o.snow * 0.6) col = n[1] > 0.6 ? PAL.snow.light : PAL.snow.mid;
    const i0 = g.vert(P[a], P[a + 1], P[a + 2], n[0], n[1], n[2], col);
    const i1 = g.vert(P[b], P[b + 1], P[b + 2], n[0], n[1], n[2], col);
    const i2 = g.vert(P[cc], P[cc + 1], P[cc + 2], n[0], n[1], n[2], col);
    g.tri(i0, i1, i2);
  }
}

function rock(seed: number, parts: { c: V3; R: V3; tilt?: number }[], o: RockOpts): THREE.BufferGeometry {
  const g = new G();
  g.surf = SURF.stone;
  parts.forEach((p, i) => boulder(g, seed + i * 11, p.c, p.R, { ...o, tilt: p.tilt ?? o.tilt }));
  return g.build();
}

// ------------------------------------------------------------------ the set
interface Variant {
  /** what kind of shape this is, for the placement rules (see NatureSet.tags) */
  tag: string;
  make: (lod: Lod) => THREE.BufferGeometry;
  /** trees: this variant also gives one of the far shapes of its kind */
  far?: boolean;
}

const OAK = { pal: PAL.oak, bark: PAL.barkOak };
const OLD = { pal: PAL.oakOld, bark: PAL.barkOak };
const BOG = { pal: PAL.bogLeaf, bark: PAL.barkBog };

/** Kinds with three levels of detail (near, mid, far). The others have one shape. */
export const TREE_KINDS: NatureKind[] = ['pine', 'snowPine', 'oak', 'gnarledOak', 'birch', 'deadTree', 'blightTree', 'bogTree'];

const DEFS: Record<NatureKind, Variant[]> = {
  pine: [
    { tag: 'interior', far: true, make: (l) => spruce(101, l, { h: 13.5, r0: 0.3, skirt: 5.0, reach: 3.0, whorls: 10, stubs: 7, ragged: 0.12 }) },
    { tag: 'interior', make: (l) => spruce(102, l, { h: 11.5, r0: 0.26, skirt: 4.2, reach: 2.7, whorls: 9, stubs: 6, lean: 0.03, ragged: 0.18 }) },
    { tag: 'edge', far: true, make: (l) => spruce(103, l, { h: 11, r0: 0.28, skirt: 1.3, reach: 3.3, whorls: 10, ragged: 0.08 }) },
    { tag: 'edge', make: (l) => spruce(104, l, { h: 8.5, r0: 0.22, skirt: 1.0, reach: 2.7, whorls: 9, ragged: 0.14, lean: -0.03 }) },
    { tag: 'young', make: (l) => spruce(105, l, { h: 4.8, r0: 0.13, skirt: 0.5, reach: 1.7, whorls: 7, ragged: 0.1 }) },
  ],
  snowPine: [
    { tag: 'tall', far: true, make: (l) => spruce(201, l, { h: 9.5, r0: 0.24, skirt: 1.6, reach: 2.4, whorls: 9, snow: 0.85, flag: 0.55, pal: PAL.spruceSnow, ragged: 0.2, lean: 0.05 }) },
    { tag: 'tall', make: (l) => spruce(202, l, { h: 7.5, r0: 0.2, skirt: 1.0, reach: 2.1, whorls: 8, snow: 0.9, flag: 0.7, pal: PAL.spruceSnow, ragged: 0.25, lean: 0.08 }) },
    { tag: 'stunted', make: (l) => spruce(203, l, { h: 4.6, r0: 0.17, skirt: 0.5, reach: 1.7, whorls: 6, snow: 0.8, flag: 0.85, pal: PAL.spruceSnow, ragged: 0.3, lean: 0.14 }) },
  ],
  oak: [
    { tag: 'full', far: true, make: (l) => broadleaf(301, l, { h: 10, r0: 0.42, fork: 3.0, spread: 4.4, limbs: 4, ...OAK, gnarl: 0.4, mass: [1.5, 2.0] }) },
    { tag: 'full', make: (l) => broadleaf(302, l, { h: 8.6, r0: 0.36, fork: 2.6, spread: 3.8, limbs: 3, ...OAK, gnarl: 0.5, mass: [1.4, 1.9], lean: 0.08 }) },
    { tag: 'full', make: (l) => broadleaf(303, l, { h: 11, r0: 0.46, fork: 3.4, spread: 4.8, limbs: 5, ...OAK, gnarl: 0.3, mass: [1.5, 2.1], thin: 0.15 }) },
  ],
  gnarledOak: [
    { tag: 'old', far: true, make: (l) => broadleaf(401, l, { h: 9, r0: 0.7, fork: 2.1, spread: 5.2, limbs: 4, ...OLD, gnarl: 1, mass: [1.4, 1.9], thin: 0.3, deadLimb: true, bareTwigs: 3, burls: 2, roots: 7, moss: 0.8 }) },
    { tag: 'old', make: (l) => broadleaf(402, l, { h: 8, r0: 0.62, fork: 1.8, spread: 4.6, limbs: 3, ...OLD, gnarl: 1, mass: [1.3, 1.8], thin: 0.4, deadLimb: true, bareTwigs: 4, burls: 3, roots: 6, moss: 0.8, lean: 0.12 }) },
  ],
  birch: [
    { tag: 'tall', far: true, make: (l) => birch(501, l, { h: 9.5, r0: 0.16, lean: 0.06, spread: 1.7, tufts: 14 }) },
    { tag: 'tall', make: (l) => birch(502, l, { h: 8, r0: 0.14, lean: 0.12, spread: 1.5, tufts: 12 }) },
    { tag: 'tall', make: (l) => birch(503, l, { h: 10.5, r0: 0.17, lean: 0.03, spread: 1.9, tufts: 16 }) },
  ],
  deadTree: [
    { tag: 'snag', far: true, make: (l) => snag(601, l, { h: 8.5, r0: 0.3, pal: PAL.dead, depth: 3, lean: 0.08, shreds: 4 }) },
    { tag: 'stub', far: true, make: (l) => snag(602, l, { h: 3.6, r0: 0.34, pal: PAL.dead, depth: 2, snapped: true, sideLimbs: 1, lean: 0.06 }) },
    { tag: 'claw', make: (l) => snag(603, l, { h: 7, r0: 0.26, pal: PAL.dead, depth: 3, lean: 0.3, curl: 0.6, open: 1.2, shreds: 3 }) },
    { tag: 'snag', make: (l) => snag(604, l, { h: 9.5, r0: 0.32, pal: PAL.dead, depth: 3, twin: true, broken: 0.3 }) },
  ],
  blightTree: [
    { tag: 'claw', far: true, make: (l) => snag(701, l, { h: 8, r0: 0.34, pal: PAL.blight, depth: 3, lean: 0.12, curl: 1, open: 1.15, glow: true, broken: 0.1 }) },
    { tag: 'claw', make: (l) => snag(702, l, { h: 6.5, r0: 0.28, pal: PAL.blight, depth: 3, lean: 0.25, curl: 0.8, open: 1.3, glow: true, twin: true }) },
    { tag: 'stub', far: true, make: (l) => snag(703, l, { h: 3.2, r0: 0.36, pal: PAL.blight, depth: 2, snapped: true, sideLimbs: 2, glow: true, curl: 1 }) },
  ],
  bogTree: [
    { tag: 'leafy', far: true, make: (l) => broadleaf(801, l, { h: 7.5, r0: 0.4, fork: 2.3, spread: 4.2, limbs: 3, ...BOG, gnarl: 0.9, lean: 0.2, mass: [1.2, 1.7], flat: 0.42, thin: 0.25, strands: 16, buttress: true, roots: 7, moss: 1 }) },
    { tag: 'leafy', make: (l) => broadleaf(802, l, { h: 6.5, r0: 0.36, fork: 2.0, spread: 3.8, limbs: 3, ...BOG, gnarl: 1, lean: -0.25, mass: [1.1, 1.6], flat: 0.42, thin: 0.45, strands: 20, buttress: true, roots: 6, moss: 1 }) },
    { tag: 'dying', far: true, make: (l) => broadleaf(803, l, { h: 6, r0: 0.34, fork: 2.2, spread: 3.6, limbs: 4, ...BOG, gnarl: 1, lean: 0.15, mass: [1.0, 1.4], flat: 0.42, thin: 0.85, strands: 22, deadLimb: true, bareTwigs: 3, buttress: true, roots: 6, moss: 1 }) },
  ],
  bush: [
    { tag: 'leafy', make: () => bush(901, { r: 1.0, h: 1.3, masses: 4, pal: PAL.bush }) },
    { tag: 'leafy', make: () => bush(902, { r: 0.75, h: 0.95, masses: 3, pal: PAL.bush }) },
    { tag: 'berry', make: () => bush(903, { r: 0.9, h: 1.15, masses: 3, pal: PAL.bush, berries: 12, twigs: 2 }) },
    { tag: 'dry', make: () => bush(904, { r: 0.85, h: 1.2, masses: 2, pal: PAL.bushDry, twigs: 6 }) },
  ],
  thorn: [
    { tag: 'small', make: () => thorn(1001, { r: 1.1, h: 0.9, canes: 5 }) },
    { tag: 'tangle', make: () => thorn(1002, { r: 1.7, h: 1.35, canes: 8 }) },
    { tag: 'dead', make: () => thorn(1003, { r: 1.4, h: 1.1, canes: 7, leaf: 0 }) },
  ],
  stump: [
    { tag: 'cut', make: () => stump(1101, { r: 0.4, h: 0.55, top: 'cut' }) },
    { tag: 'broken', make: () => stump(1102, { r: 0.36, h: 1.15, top: 'broken', bark: PAL.barkSpruce }) },
    { tag: 'mossy', make: () => stump(1103, { r: 0.46, h: 0.42, top: 'mossy' }) },
  ],
  log: [
    { tag: 'plain', make: () => fallenLog(1201, { len: 4.6, r: 0.3, bark: PAL.barkSpruce, moss: 0.25, stubs: 4 }) },
    { tag: 'mossy', make: () => fallenLog(1202, { len: 5.4, r: 0.36, bark: PAL.barkOak, moss: 1, stubs: 2, sink: 0.3 }) },
    { tag: 'root', make: () => fallenLog(1203, { len: 5.8, r: 0.34, bark: PAL.dead, moss: 0.4, stubs: 3, rootPlate: true }) },
  ],
  fern: [
    { tag: 'green', make: () => fern(1301, { fronds: 6, len: 0.85, h: 0.5, pal: PAL.fern, leaflets: true }) },
    { tag: 'green', make: () => fern(1302, { fronds: 5, len: 0.6, h: 0.36, pal: PAL.fern, leaflets: false }) },
    { tag: 'dry', make: () => fern(1303, { fronds: 5, len: 0.8, h: 0.42, pal: PAL.fernDry, leaflets: true }) },
  ],
  reed: [
    { tag: 'reed', make: () => reed(1401, { blades: 8, h: [1.2, 2.0], pal: PAL.reed, cattails: 3, spread: 0.3 }) },
    { tag: 'sedge', make: () => reed(1402, { blades: 12, h: [0.5, 0.85], pal: PAL.reed, cattails: 0, spread: 0.28, mound: true, droop: 1.1 }) },
    { tag: 'dry', make: () => reed(1403, { blades: 8, h: [1.0, 1.7], pal: PAL.reedDry, cattails: 1, spread: 0.3, broken: 0.35 }) },
  ],
  mushroom: [
    { tag: 'red', make: () => mushrooms(1501, { n: 3, cap: [0.13, 0.18], stem: [0.14, 0.22], capCol: C.capRed, capTop: C.capRedTop, stemCol: C.stem, spread: 0.3, spots: true }) },
    { tag: 'brown', make: () => mushrooms(1502, { n: 5, cap: [0.09, 0.14], stem: [0.08, 0.16], capCol: C.capBrown, capTop: C.capBrownTop, stemCol: C.stem, spread: 0.32, flat: 0.45 }) },
    { tag: 'bog', make: () => mushrooms(1503, { n: 4, cap: [0.12, 0.2], stem: [0.2, 0.42], capCol: C.glowSick, capTop: C.glowSickCore, stemCol: hex(0x8d9a78), spread: 0.34, glow: 1, flat: 0.7 }) },
    { tag: 'blight', make: () => mushrooms(1504, { n: 4, cap: [0.1, 0.17], stem: [0.12, 0.3], capCol: C.glowViolet, capTop: C.glowVioletCore, stemCol: hex(0x4a3d5c), spread: 0.3, glow: 1, flat: 0.8 }) },
  ],
  flower: [
    { tag: 'thistle', make: () => thistle(1601) },
    { tag: 'umbel', make: () => umbel(1602) },
    { tag: 'heather', make: () => heather(1603) },
    { tag: 'pale', make: () => paleFlowers(1604) },
  ],
  rock: [
    { tag: 'plain', make: () => rock(1701, [{ c: [0, 0.42, 0], R: [0.95, 0.75, 0.85] }], { pal: PAL.rock, cuts: 5, amp: 0.22, moss: 0.3 }) },
    { tag: 'plain', make: () => rock(1702, [{ c: [0, 0.2, 0], R: [1.4, 0.45, 1.0] }], { pal: PAL.rock, cuts: 4, amp: 0.2, moss: 0.2 }) },
    { tag: 'plain', make: () => rock(1703, [{ c: [0, 0.4, 0], R: [0.8, 0.7, 0.75] }, { c: [0.95, 0.2, 0.3], R: [0.5, 0.42, 0.5] }, { c: [-0.5, 0.12, 0.8], R: [0.36, 0.3, 0.4] }], { pal: PAL.rock, cuts: 5, amp: 0.22, moss: 0.3 }) },
    { tag: 'shard', make: () => rock(1704, [{ c: [0, 1.0, 0], R: [0.5, 1.5, 0.42], tilt: 0.2 }, { c: [0.55, 0.2, 0.2], R: [0.4, 0.35, 0.36] }], { pal: PAL.rock, cuts: 6, amp: 0.25 }) },
    { tag: 'mossy', make: () => rock(1705, [{ c: [0, 0.4, 0], R: [1.05, 0.7, 0.9] }, { c: [-0.85, 0.15, -0.4], R: [0.45, 0.34, 0.4] }], { pal: PAL.rock, cuts: 4, amp: 0.2, moss: 1 }) },
    { tag: 'snow', make: () => rock(1706, [{ c: [0, 0.42, 0], R: [1.0, 0.75, 0.9] }], { pal: PAL.rockCold, cuts: 5, amp: 0.22, snow: 0.8 }) },
    { tag: 'snow', make: () => rock(1707, [{ c: [0, 0.9, 0], R: [0.55, 1.35, 0.5], tilt: -0.15 }, { c: [0.7, 0.25, -0.2], R: [0.55, 0.42, 0.5] }], { pal: PAL.rockCold, cuts: 6, amp: 0.25, snow: 0.7 }) },
  ],
};

export interface NatureSetFull extends NatureSet {
  /** one word per variant for the placement rules, e.g. tags.pine = ['interior', 'interior', 'edge', 'edge', 'young'] */
  tags: Record<NatureKind, string[]>;
}

let cached: NatureSetFull | null = null;

/** Every kind at every level of detail. Built once, then shared. */
export function createNatureSet(): NatureSetFull {
  if (cached) return cached;
  const near = {} as NatureGeometries;
  const tags = {} as Record<NatureKind, string[]>;
  const mid: Partial<NatureGeometries> = {}, far: Partial<NatureGeometries> = {};
  const farOf: Partial<Record<NatureKind, number[]>> = {}, farScale: Partial<Record<NatureKind, number[]>> = {};
  for (const kind of Object.keys(DEFS) as NatureKind[]) {
    const vs = DEFS[kind];
    near[kind] = vs.map((v) => v.make(0));
    tags[kind] = vs.map((v) => v.tag);
    if (!TREE_KINDS.includes(kind)) continue;
    mid[kind] = vs.map((v) => v.make(1));
    const src: number[] = [];
    vs.forEach((v, i) => { if (v.far) src.push(i); });
    const fars = src.map((i) => vs[i].make(2));
    far[kind] = fars;
    const hOf = (gg: THREE.BufferGeometry) => gg.userData.h as number;
    farOf[kind] = vs.map((v, i) => {
      // same tag first, then the closest height
      let best = 0, bd = Infinity;
      src.forEach((s, k) => {
        const d = Math.abs(hOf(fars[k]) - hOf(near[kind][i])) + (vs[s].tag === v.tag ? 0 : 100) + (s === i ? -1 : 0);
        if (d < bd) { bd = d; best = k; }
      });
      return best;
    });
    farScale[kind] = vs.map((_v, i) => hOf(near[kind][i]) / hOf(fars[farOf[kind]![i]]));
  }
  cached = { near, mid, far, farOf, farScale, tags };
  return cached;
}

/** The near (full detail) shapes of every kind. */
export function createNatureGeometries(): NatureGeometries {
  return createNatureSet().near;
}
