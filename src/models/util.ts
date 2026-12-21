// Geometry helpers shared by the procedural model modules.
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { colored, matStandard, mergeColored, type SurfaceKind } from './materials';

export type V3 = [number, number, number];

/** mulberry32 seeded RNG. */
export function rng(seed: number): () => number {
  let a = (seed * 2654435761) >>> 0 || 1;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function range(r: () => number, a: number, b: number): number {
  return a + (b - a) * r();
}

export function pick<T>(r: () => number, arr: readonly T[]): T {
  return arr[Math.floor(r() * arr.length) % arr.length];
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();

export interface XForm {
  p?: V3;
  r?: V3;
  s?: V3 | number;
  order?: THREE.EulerOrder;
}

export function xformMatrix(t: XForm, out = new THREE.Matrix4()): THREE.Matrix4 {
  const p = t.p ?? [0, 0, 0];
  const r = t.r ?? [0, 0, 0];
  const s = t.s ?? 1;
  _p.set(p[0], p[1], p[2]);
  _e.set(r[0], r[1], r[2], t.order ?? 'XYZ');
  _q.setFromEuler(_e);
  if (typeof s === 'number') _s.set(s, s, s);
  else _s.set(s[0], s[1], s[2]);
  return out.compose(_p, _q, _s);
}

/** Applies scale → rotation → translation to a geometry (in place) and returns it. */
export function xform<T extends THREE.BufferGeometry>(g: T, t: XForm): T {
  g.applyMatrix4(xformMatrix(t, _m));
  return g;
}

function hash(x: number, y: number, z: number, seed: number): number {
  let h = Math.imul(x | 0, 73856093) ^ Math.imul(y | 0, 19349663) ^ Math.imul(z | 0, 83492791) ^ Math.imul(seed | 0, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/**
 * Displaces vertices by a hash of their position, so coincident vertices move together
 * (no cracks, even on non-indexed geometry). amp may be per axis.
 */
export function jitterVerts<T extends THREE.BufferGeometry>(g: T, amp: number | V3, seed = 1): T {
  const a: V3 = typeof amp === 'number' ? [amp, amp, amp] : amp;
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const qx = Math.round(x * 1000), qy = Math.round(y * 1000), qz = Math.round(z * 1000);
    pos.setXYZ(
      i,
      x + (hash(qx, qy, qz, seed) * 2 - 1) * a[0],
      y + (hash(qx, qy, qz, seed + 17) * 2 - 1) * a[1],
      z + (hash(qx, qy, qz, seed + 31) * 2 - 1) * a[2],
    );
  }
  pos.needsUpdate = true;
  g.deleteAttribute('normal');
  g.computeVertexNormals();
  return g;
}

/** Box spanning y 0..h, bottom w×d, top wt×dt, top center shifted by (ox, oz). 12 tris. */
export function taperBox(w: number, d: number, wt: number, dt: number, h: number, ox = 0, oz = 0): THREE.BufferGeometry {
  const b = [
    [-w / 2, 0, -d / 2], [w / 2, 0, -d / 2], [w / 2, 0, d / 2], [-w / 2, 0, d / 2],
  ];
  const t = [
    [-wt / 2 + ox, h, -dt / 2 + oz], [wt / 2 + ox, h, -dt / 2 + oz], [wt / 2 + ox, h, dt / 2 + oz], [-wt / 2 + ox, h, dt / 2 + oz],
  ];
  const quads = [
    [b[3], b[2], t[2], t[3]], // front +z
    [b[1], b[0], t[0], t[1]], // back
    [b[2], b[1], t[1], t[2]], // right +x
    [b[0], b[3], t[3], t[0]], // left
    [t[3], t[2], t[1], t[0]], // top
    [b[0], b[1], b[2], b[3]], // bottom
  ];
  return quadsToGeometry(quads);
}

export function quadsToGeometry(quads: number[][][]): THREE.BufferGeometry {
  const arr: number[] = [];
  for (const q of quads) {
    arr.push(...q[0], ...q[1], ...q[2], ...q[0], ...q[2], ...q[3]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  g.computeVertexNormals();
  return g;
}

/** Triangular prism: triangle (base w at y=0, apex at y=h, apex x offset ax) extruded along z by depth (centered). */
export function prism(w: number, h: number, depth: number, ax = 0): THREE.BufferGeometry {
  const z0 = -depth / 2, z1 = depth / 2;
  const A = [-w / 2, 0], B = [w / 2, 0], C = [ax, h];
  const arr: number[] = [
    // front
    A[0], A[1], z1, B[0], B[1], z1, C[0], C[1], z1,
    // back
    B[0], B[1], z0, A[0], A[1], z0, C[0], C[1], z0,
  ];
  const quad = (p: number[], q: number[]) => {
    arr.push(p[0], p[1], z1, p[0], p[1], z0, q[0], q[1], z0);
    arr.push(p[0], p[1], z1, q[0], q[1], z0, q[0], q[1], z1);
  };
  quad(B, A); // bottom
  quad(C, B);
  quad(A, C);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  // fix winding of quads (computed below by ensuring normals point outward)
  fixWinding(g, new THREE.Vector3(ax / 3, h / 3, 0));
  g.computeVertexNormals();
  return g;
}

/** Flips triangles whose normal points toward `center` (for convex shapes). */
export function fixWinding(g: THREE.BufferGeometry, center: THREE.Vector3): void {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const n = new THREE.Vector3(), m = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.subVectors(c, b).cross(m.subVectors(a, b));
    m.copy(a).add(b).add(c).multiplyScalar(1 / 3).sub(center);
    if (n.dot(m) < 0) {
      pos.setXYZ(i + 1, c.x, c.y, c.z);
      pos.setXYZ(i + 2, b.x, b.y, b.z);
    }
  }
  pos.needsUpdate = true;
}

export type FaceFn = (centroid: THREE.Vector3, normal: THREE.Vector3, faceIndex: number) => number;
export type FaceColorFn = (centroid: THREE.Vector3, normal: THREE.Vector3, faceIndex: number, out: THREE.Color) => void;

/** Multiplies each face's vertex colors by fn(centroid, normal). Geometry must be non-indexed with color. */
export function shadeFaces<T extends THREE.BufferGeometry>(g: T, fn: FaceFn): T {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const col = g.attributes.color as THREE.BufferAttribute;
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const n = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.subVectors(c, b).cross(t.subVectors(a, b)).normalize();
    t.copy(a).add(b).add(c).multiplyScalar(1 / 3);
    const f = fn(t, n, i / 3);
    for (let k = 0; k < 3; k++) {
      col.setXYZ(i + k, col.getX(i + k) * f, col.getY(i + k) * f, col.getZ(i + k) * f);
    }
  }
  col.needsUpdate = true;
  return g;
}

/** Overwrites face colors via fn (keeps existing jitter ratio relative to `base`). */
export function recolorFaces<T extends THREE.BufferGeometry>(g: T, base: THREE.ColorRepresentation, fn: FaceColorFn): T {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const col = g.attributes.color as THREE.BufferAttribute;
  const baseC = new THREE.Color(base);
  const lum0 = Math.max(1e-4, baseC.r + baseC.g + baseC.b);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const n = new THREE.Vector3(), t = new THREE.Vector3();
  const out = new THREE.Color();
  for (let i = 0; i < pos.count; i += 3) {
    a.fromBufferAttribute(pos, i);
    b.fromBufferAttribute(pos, i + 1);
    c.fromBufferAttribute(pos, i + 2);
    n.subVectors(c, b).cross(t.subVectors(a, b)).normalize();
    t.copy(a).add(b).add(c).multiplyScalar(1 / 3);
    const j = (col.getX(i) + col.getY(i) + col.getZ(i)) / lum0;
    out.copy(baseC);
    fn(t, n, i / 3, out);
    for (let k = 0; k < 3; k++) col.setXYZ(i + k, out.r * j, out.g * j, out.b * j);
  }
  col.needsUpdate = true;
  return g;
}

export function smoothstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export interface PartOpts extends XForm {
  jitter?: number;
  /** triangles per jitter group (2 = per quad) */
  group?: number;
  mat?: THREE.Material;
  /** extra vertex displacement before coloring */
  bumpy?: number | V3;
  seed?: number;
  /** per-face color override applied after transform */
  faceColor?: FaceColorFn;
  /** procedural surface detail drawn by the shared shader (default 'plain') */
  surf?: SurfaceKind;
}

/** Collects colored parts and merges them into one mesh per material. */
export class ModelBuilder {
  private byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
  /** Ground-contact darkening: faces below this height get slightly darker. 0 disables. */
  aoHeight = 0.6;
  aoStrength = 0.2;

  /** Optional parent transform applied after each part's own transform. */
  frame: THREE.Matrix4 | null = null;

  /** Runs fn with `m` (composed with the current frame) as the parent transform. */
  within(m: THREE.Matrix4, fn: () => void): this {
    const prev = this.frame;
    this.frame = prev ? prev.clone().multiply(m) : m.clone();
    fn();
    this.frame = prev;
    return this;
  }

  add(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, o: PartOpts = {}): this {
    if (o.bumpy) jitterVerts(geo, o.bumpy, o.seed ?? 1);
    const g = colored(geo, color, o.jitter ?? 0.06, o.group ?? 1, o.surf ?? 'plain');
    xform(g, o);
    if (this.frame) g.applyMatrix4(this.frame);
    if (o.faceColor) recolorFaces(g, color, o.faceColor);
    return this.addColored(g, o.mat ?? matStandard);
  }

  addColored(g: THREE.BufferGeometry, mat: THREE.Material): this {
    let list = this.byMat.get(mat);
    if (!list) {
      list = [];
      this.byMat.set(mat, list);
    }
    list.push(g);
    return this;
  }

  box(w: number, h: number, d: number, color: THREE.ColorRepresentation, o: PartOpts = {}): this {
    return this.add(new THREE.BoxGeometry(w, h, d), color, o);
  }

  isEmpty(): boolean {
    return this.byMat.size === 0;
  }

  /** Merges into a Group (one Mesh per material). */
  build(name = 'model'): THREE.Group {
    const group = new THREE.Group();
    group.name = name;
    for (const [mat, geos] of this.byMat) {
      const g = mergeColored(geos);
      if (this.aoHeight > 0 && (mat as THREE.MeshStandardMaterial).vertexColors) {
        const h = this.aoHeight, s = this.aoStrength;
        shadeFaces(g, (c) => 1 - s * (1 - smoothstep(0, h, c.y)));
      }
      g.computeBoundingSphere();
      g.computeBoundingBox();
      const mesh = new THREE.Mesh(g, mat);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.name = name + ':' + (mat.name || 'mat');
      group.add(mesh);
    }
    this.byMat.clear();
    return group;
  }

  /** Merges all standard-material parts into a single geometry (for instancing). */
  buildGeometry(): THREE.BufferGeometry {
    const all: THREE.BufferGeometry[] = [];
    for (const geos of this.byMat.values()) all.push(...geos);
    const g = mergeColored(all);
    if (this.aoHeight > 0) {
      const h = this.aoHeight, s = this.aoStrength;
      shadeFaces(g, (c) => 1 - s * (1 - smoothstep(0, h, c.y)));
    }
    g.computeBoundingSphere();
    g.computeBoundingBox();
    this.byMat.clear();
    return g;
  }
}

/** Disposes geometries of all meshes under obj (materials are shared and kept). */
export function disposeObject(obj: THREE.Object3D): void {
  obj.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) m.geometry.dispose();
  });
}

/** Counts triangles under an object (for budgets). */
export function countTris(obj: THREE.Object3D | THREE.BufferGeometry): number {
  if ((obj as THREE.BufferGeometry).isBufferGeometry) {
    const g = obj as THREE.BufferGeometry;
    return (g.index ? g.index.count : g.attributes.position.count) / 3;
  }
  let n = 0;
  (obj as THREE.Object3D).traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh) n += countTris(m.geometry);
  });
  return n;
}

/** Reverses triangle winding (so faces show from the other side, e.g. a well's inner wall). */
export function flipWinding<T extends THREE.BufferGeometry>(g: T): T {
  const src = g.index ? g.toNonIndexed() : g;
  const pos = src.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i += 3) {
    const x = pos.getX(i + 1), y = pos.getY(i + 1), z = pos.getZ(i + 1);
    pos.setXYZ(i + 1, pos.getX(i + 2), pos.getY(i + 2), pos.getZ(i + 2));
    pos.setXYZ(i + 2, x, y, z);
  }
  src.deleteAttribute('normal');
  src.computeVertexNormals();
  return src as T;
}

/** Matrix from position + Y rotation (handy for ModelBuilder.within). */
export function placeY(x: number, y: number, z: number, rotY = 0): THREE.Matrix4 {
  return new THREE.Matrix4().makeRotationY(rotY).setPosition(x, y, z);
}

// ------------------------------------------------------------------ smooth-shape helpers
// Shared by every model module: smooth organic shapes with hard edges only where intended.

/** Smooth value noise in [0,1] (deterministic, seedable). */
export function noise3(x: number, y: number, z: number, seed = 0): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf), w = zf * zf * (3 - 2 * zf);
  const h = (a: number, b: number, c: number) => hash(xi + a, yi + b, zi + c, seed);
  const l = (a: number, b: number, t: number) => a + (b - a) * t;
  return l(
    l(l(h(0, 0, 0), h(1, 0, 0), u), l(h(0, 1, 0), h(1, 1, 0), u), v),
    l(l(h(0, 0, 1), h(1, 0, 1), u), l(h(0, 1, 1), h(1, 1, 1), u), v),
    w,
  );
}

/** Fractal noise in [0,1]. */
export function fbm3(x: number, y: number, z: number, seed = 0, octaves = 3): number {
  let a = 0.5, s = 0, n = 0;
  for (let i = 0; i < octaves; i++) {
    s += a * noise3(x, y, z, seed + i * 101);
    n += a;
    x = x * 2.03 + 17.1; y = y * 2.03 + 5.3; z = z * 2.03 + 9.7;
    a *= 0.5;
  }
  return s / n;
}

/**
 * Normals smoothed across edges whose faces differ by less than `angle` (radians), hard
 * edges elsewhere (area-weighted, 0.1 mm weld tolerance). Returns a non-indexed geometry.
 */
export function creased(geo: THREE.BufferGeometry, angle = Math.PI / 4): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  const pos = g.attributes.position as THREE.BufferAttribute;
  const faces = pos.count / 3;
  const fn = new Float32Array(faces * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3();
  const e1 = new THREE.Vector3(), e2 = new THREE.Vector3();
  const map = new Map<string, number[]>();
  const key = (i: number) => `${Math.round(pos.getX(i) * 1e4)},${Math.round(pos.getY(i) * 1e4)},${Math.round(pos.getZ(i) * 1e4)}`;
  const keys: string[] = new Array(pos.count);
  for (let f = 0; f < faces; f++) {
    a.fromBufferAttribute(pos, f * 3);
    b.fromBufferAttribute(pos, f * 3 + 1);
    c.fromBufferAttribute(pos, f * 3 + 2);
    e1.subVectors(c, b).cross(e2.subVectors(a, b)); // area-weighted
    fn[f * 3] = e1.x; fn[f * 3 + 1] = e1.y; fn[f * 3 + 2] = e1.z;
    for (let k = 0; k < 3; k++) {
      const kk = key(f * 3 + k);
      keys[f * 3 + k] = kk;
      let list = map.get(kk);
      if (!list) map.set(kk, (list = []));
      list.push(f);
    }
  }
  const cosA = Math.cos(angle);
  const out = new Float32Array(pos.count * 3);
  const nf = new THREE.Vector3(), no = new THREE.Vector3(), acc = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const f = Math.floor(i / 3);
    nf.set(fn[f * 3], fn[f * 3 + 1], fn[f * 3 + 2]);
    const lf = nf.length() || 1;
    acc.set(0, 0, 0);
    for (const o of map.get(keys[i])!) {
      no.set(fn[o * 3], fn[o * 3 + 1], fn[o * 3 + 2]);
      const lo = no.length() || 1;
      if (nf.dot(no) / (lf * lo) >= cosA) acc.add(no);
    }
    if (acc.lengthSq() < 1e-20) acc.copy(nf);
    acc.normalize();
    out[i * 3] = acc.x; out[i * 3 + 1] = acc.y; out[i * 3 + 2] = acc.z;
  }
  g.setAttribute('normal', new THREE.BufferAttribute(out, 3));
  return g;
}

/** Box with rounded edges (smooth normals). */
export function roundedBox(w: number, h: number, d: number, radius = 0.05, segments = 2): THREE.BufferGeometry {
  const r = Math.min(radius, w / 2 - 1e-4, h / 2 - 1e-4, d / 2 - 1e-4);
  return new RoundedBoxGeometry(w, h, d, segments, Math.max(1e-4, r));
}

/** Surface of revolution around +y from [radius, y] pairs (smooth normals). */
export function lathe(profile: [number, number][], segments = 16, phiStart = 0, phiLength = Math.PI * 2): THREE.BufferGeometry {
  const pts = profile.map(([r, y]) => new THREE.Vector2(Math.max(0, r), y));
  return new THREE.LatheGeometry(pts, segments, phiStart, phiLength);
}

/**
 * Tube swept along a polyline with per-point radius (smooth normals, parallel-transport frames).
 * radius: one number, one per point, or a function of t in [0,1]. `flat` squashes the cross
 * section ([sx, sy] in the frame) for blades, ears, tails or planks. Ends are capped.
 */
export function sweep(
  path: V3[],
  radius: number | number[] | ((t: number) => number),
  radial = 8,
  opts: { flat?: [number, number]; caps?: boolean; twist?: number } = {},
): THREE.BufferGeometry {
  const n = path.length;
  if (n < 2) throw new Error('sweep: need 2+ points');
  const P = path.map((p) => new THREE.Vector3(p[0], p[1], p[2]));
  const len: number[] = [0];
  for (let i = 1; i < n; i++) len.push(len[i - 1] + P[i].distanceTo(P[i - 1]));
  const total = len[n - 1] || 1;
  const rad = (i: number) => typeof radius === 'number' ? radius : Array.isArray(radius) ? radius[Math.min(i, radius.length - 1)] : radius(len[i] / total);
  const T: THREE.Vector3[] = P.map((_, i) => {
    const a = P[Math.max(0, i - 1)], b = P[Math.min(n - 1, i + 1)];
    return new THREE.Vector3().subVectors(b, a).normalize();
  });
  // initial normal: any vector not parallel to T0
  const up = Math.abs(T[0].y) < 0.9 ? new THREE.Vector3(0, 1, 0) : new THREE.Vector3(1, 0, 0);
  const N: THREE.Vector3[] = [new THREE.Vector3().crossVectors(T[0], up).normalize()];
  for (let i = 1; i < n; i++) {
    const axis = new THREE.Vector3().crossVectors(T[i - 1], T[i]);
    const nn = N[i - 1].clone();
    const s = axis.length();
    if (s > 1e-6) nn.applyAxisAngle(axis.normalize(), Math.asin(Math.min(1, s)) * (T[i - 1].dot(T[i]) < 0 ? -1 : 1));
    N.push(nn.sub(T[i].clone().multiplyScalar(nn.dot(T[i]))).normalize());
  }
  const [fx, fy] = opts.flat ?? [1, 1];
  const twist = opts.twist ?? 0;
  const verts: number[] = [];
  const idx: number[] = [];
  const B = new THREE.Vector3(), v = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    B.crossVectors(T[i], N[i]);
    const r = rad(i);
    const tw = twist * (len[i] / total);
    for (let j = 0; j < radial; j++) {
      const ang = (j / radial) * Math.PI * 2 + tw;
      v.copy(P[i]).addScaledVector(N[i], Math.cos(ang) * r * fx).addScaledVector(B, Math.sin(ang) * r * fy);
      verts.push(v.x, v.y, v.z);
    }
  }
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * radial + j, b = i * radial + ((j + 1) % radial);
      const c = a + radial, d = b + radial;
      idx.push(a, c, b, b, c, d);
    }
  }
  if (opts.caps ?? true) {
    const c0 = verts.length / 3;
    verts.push(P[0].x, P[0].y, P[0].z);
    const c1 = c0 + 1;
    verts.push(P[n - 1].x, P[n - 1].y, P[n - 1].z);
    for (let j = 0; j < radial; j++) {
      const j1 = (j + 1) % radial;
      idx.push(c0, j1, j);
      idx.push(c1, (n - 1) * radial + j, (n - 1) * radial + j1);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Organic blob: subdivided icosphere displaced by smooth noise, scaled per axis, smooth
 * normals. Good for rocks, canopies, muscles, boulders, hair masses.
 */
export function blob(
  radius: number,
  opts: { detail?: number; amp?: number; freq?: number; seed?: number; scale?: V3; flatBottom?: number } = {},
): THREE.BufferGeometry {
  const detail = opts.detail ?? 2;
  let g: THREE.BufferGeometry = new THREE.IcosahedronGeometry(radius, detail);
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g, 1e-5);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const amp = opts.amp ?? 0.15, freq = opts.freq ?? 1.6, seed = opts.seed ?? 1;
  const [sx, sy, sz] = opts.scale ?? [1, 1, 1];
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const d = v.clone().normalize();
    const nse = fbm3(d.x * freq + seed, d.y * freq, d.z * freq, seed) * 2 - 1;
    v.multiplyScalar(1 + nse * amp);
    v.set(v.x * sx, v.y * sy, v.z * sz);
    if (opts.flatBottom !== undefined && v.y < opts.flatBottom) v.y = opts.flatBottom + (v.y - opts.flatBottom) * 0.15;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  g.computeVertexNormals();
  return g;
}

/** Displaces an (indexed, for smooth results) geometry along its normals by smooth noise. */
export function noiseDisplace<T extends THREE.BufferGeometry>(g: T, amp: number, freq: number, seed = 1): T {
  if (!g.attributes.normal) g.computeVertexNormals();
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const d = (fbm3(x * freq, y * freq, z * freq, seed) * 2 - 1) * amp;
    pos.setXYZ(i, x + nor.getX(i) * d, y + nor.getY(i) * d, z + nor.getZ(i) * d);
  }
  pos.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

/** Welds coincident vertices (positions only) so computeVertexNormals gives smooth normals. */
export function welded(geo: THREE.BufferGeometry, tolerance = 1e-4): THREE.BufferGeometry {
  const g = geo.clone();
  for (const n of Object.keys(g.attributes)) if (n !== 'position') g.deleteAttribute(n);
  const m = mergeVertices(g, tolerance);
  m.computeVertexNormals();
  geo.dispose();
  return m;
}
