// Geometry helpers shared by the procedural model modules.
import * as THREE from 'three';
import { colored, matStandard, mergeColored } from './materials';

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
    const g = colored(geo, color, o.jitter ?? 0.06, o.group ?? 1);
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
