// Vegetation and rock geometries for instancing. Each geometry is a single merged
// vertex-colored BufferGeometry (with `surf` kinds) with its origin at the base center.
//
// Look: stylized hi-fi. Canopies are clusters of noise-displaced blobs with per-vertex
// colour (dark, cool interior → warm, sun-kissed outer tops) and normals bent outward from the
// canopy centre, so a whole crown shades like one soft painterly volume. Trunks are swept tubes
// with root flare and branches that reach into the foliage.
import * as THREE from 'three';
import { setColorSeed, setSurface, mergeColored, type SurfaceKind } from './materials';
import { blob, creased, fbm3, lathe, noise3, rng, range, smoothstep, sweep, type V3 } from './util';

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
}

const C = {
  bark: 0x5a4434,
  barkDark: 0x2e231b,
  pineBark: 0x5b3f2e,
  pineDeep: 0x14281f,
  pine: 0x23412d,
  pineTip: 0x5b8a40,
  oakDeep: 0x16301a,
  oak: 0x355d22,
  oakSun: 0x86a83a,
  birchBark: 0xe4e0d4,
  birchMark: 0x26231f,
  birchDeep: 0x24401a,
  birchLeaf: 0x4f7426,
  birchSun: 0x9aae40,
  dead: 0x6a5d50,
  deadDark: 0x3a322b,
  snow: 0xeef4f8,
  snowShade: 0xb9cad8,
  rock: 0x86837a,
  rockWarm: 0x8f8574,
  rockDark: 0x4e4d49,
  bushDeep: 0x16301a,
  bush: 0x335e22,
  bushSun: 0x7da03a,
  berry: 0xb3242c,
  reed: 0x6f8a3c,
  reedTan: 0xb3a26a,
  cattail: 0x5a3820,
  stem: 0x4f7a32,
};

// ------------------------------------------------------------------ small helpers

const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _c = new THREE.Color();
const _ca = new THREE.Color();
const _cb = new THREE.Color();

function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

/** Adds a uniform `color` attribute (keeps the geometry indexed so normals stay smooth). */
function tint(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const n = g.attributes.position.count;
  const arr = new Float32Array(n * 3);
  _c.set(hex);
  for (let i = 0; i < n; i++) { arr[i * 3] = _c.r; arr[i * 3 + 1] = _c.g; arr[i * 3 + 2] = _c.b; }
  g.setAttribute('color', new THREE.BufferAttribute(arr, 3));
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

/** Rewrites each vertex colour: fn(position, normal, colour-in-out). */
function paint(g: THREE.BufferGeometry, fn: (p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color) => void): THREE.BufferGeometry {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const col = g.attributes.color as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    _p.fromBufferAttribute(pos, i);
    _n.fromBufferAttribute(nor, i);
    _c.fromBufferAttribute(col, i);
    fn(_p, _n, _c);
    col.setXYZ(i, _c.r, _c.g, _c.b);
  }
  col.needsUpdate = true;
  return g;
}

/** Blends normals toward the direction from an ellipsoid centre: soft, volumetric crowns. */
function bendNormals(g: THREE.BufferGeometry, center: THREE.Vector3, radii: V3, amount: number): void {
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const d = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    _p.fromBufferAttribute(pos, i);
    _n.fromBufferAttribute(nor, i);
    d.set((_p.x - center.x) / radii[0], (_p.y - center.y) / radii[1], (_p.z - center.z) / radii[2]).normalize();
    _n.lerp(d, amount).normalize();
    nor.setXYZ(i, _n.x, _n.y, _n.z);
  }
  nor.needsUpdate = true;
}

/** Small per-vertex radial jitter (welded, so no cracks): leafy, crinkled silhouettes. */
function crinkle(g: THREE.BufferGeometry, amp: number, seed: number): void {
  const pos = g.attributes.position as THREE.BufferAttribute;
  g.computeBoundingSphere();
  const c = g.boundingSphere!.center;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const k = (noise3(v.x * 9.1, v.y * 9.1, v.z * 9.1, seed) - 0.5) * 2 * amp;
    const d = v.clone().sub(c).normalize();
    pos.setXYZ(i, v.x + d.x * k, v.y + d.y * k, v.z + d.z * k);
  }
  g.computeVertexNormals();
}

/** Finalizes one coloured piece: non-indexed, only position/normal/color, plus `surf`. */
function piece(g: THREE.BufferGeometry, surf: SurfaceKind): THREE.BufferGeometry {
  const h = g.index ? g.toNonIndexed() : g;
  for (const n of Object.keys(h.attributes)) if (n !== 'position' && n !== 'normal' && n !== 'color') h.deleteAttribute(n);
  setSurface(h, surf);
  return h;
}

function mix3(c: THREE.Color, a: number, b: number, t: number): THREE.Color {
  return c.copy(_ca.set(a)).lerp(_cb.set(b), clamp01(t));
}

function merge(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const g = mergeColored(parts);
  g.computeBoundingSphere();
  g.computeBoundingBox();
  return g;
}

/** Quadratic bezier sampled into n+1 points. */
function bez(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, n: number): V3[] {
  const out: V3[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    out.push([u * u * a.x + 2 * u * t * b.x + t * t * c.x, u * u * a.y + 2 * u * t * b.y + t * t * c.y, u * u * a.z + 2 * u * t * b.z + t * t * c.z]);
  }
  return out;
}

/** Trunk/branch bark colouring: darker toward the ground, a little moss on the base. */
function barkPaint(g: THREE.BufferGeometry, base: number, dark: number, seed: number): void {
  tint(g, base);
  paint(g, (p, n, c) => {
    const lo = 1 - smoothstep(0, 1.4, p.y);
    c.lerp(_ca.set(dark), lo * 0.55);
    const moss = lo * smoothstep(0.35, 0.75, noise3(p.x * 2, p.y * 2, p.z * 2, seed)) * (0.5 + 0.5 * Math.max(0, n.x));
    c.lerp(_ca.set(0x4f6a2a), moss * 0.6);
    c.multiplyScalar(0.92 + 0.16 * noise3(p.x * 3, p.y * 0.7, p.z * 3, seed + 3));
  });
}

/** Root flare: short tapered roots running out from the trunk into the ground. */
function roots(parts: THREE.BufferGeometry[], r: () => number, tr: number, n: number, base: number, dark: number, seed: number): void {
  const a0 = r() * Math.PI * 2;
  for (let i = 0; i < n; i++) {
    const a = a0 + (i / n) * Math.PI * 2 + range(r, -0.3, 0.3);
    const ca = Math.cos(a), sa = Math.sin(a);
    const L = tr * range(r, 2.2, 3.0);
    const path: V3[] = [[ca * tr * 0.3, tr * 1.9, sa * tr * 0.3], [ca * tr * 0.95, tr * 0.55, sa * tr * 0.95], [ca * L, -0.06, sa * L]];
    const g = sweep(path, [tr * 0.55, tr * 0.38, tr * 0.1], 5, { caps: false });
    barkPaint(g, base, dark, seed + i);
    parts.push(piece(g, 'bark'));
  }
}

interface CanopyOpts {
  deep: number;
  mid: number;
  sun: number;
  clumps: number;
  clumpR: [number, number];
  /** icosphere detail of the clumps (1 = 80 tris, 2 = 180 tris) */
  detail?: number;
  /** leafy silhouette jitter as a fraction of the clump radius */
  crinkle?: number;
  /** big central blob (detail 2) radius as a fraction of radii.x; 0 = none */
  core: number;
  amp: number;
  /** vertical bias of clump directions: lowest dir.y */
  lowY: number;
  spread: number;
  bend: number;
  squash: number;
}

/**
 * A crown of overlapping noise blobs sharing one ellipsoid: colour by depth (dark inside) and
 * height/facing (sun-kissed tops), normals bent outward. Returns the clump centres.
 */
function canopy(parts: THREE.BufferGeometry[], r: () => number, seed: number, center: THREE.Vector3, R: V3, o: CanopyOpts): THREE.Vector3[] {
  const geos: THREE.BufferGeometry[] = [];
  const centres: THREE.Vector3[] = [];
  if (o.core > 0) {
    const g = blob(R[0] * o.core, { detail: 1, amp: o.amp, freq: 1.5, seed: seed * 3 + 1, scale: [1, (R[1] / R[0]) * 0.95, R[2] / R[0]] });
    g.translate(center.x, center.y, center.z);
    geos.push(g);
  }
  const golden = Math.PI * (3 - Math.sqrt(5));
  const phi0 = r() * Math.PI * 2;
  for (let i = 0; i < o.clumps; i++) {
    const t = (i + 0.5) / o.clumps;
    const y = 1 - t * (1 - o.lowY);
    const rad = Math.sqrt(Math.max(0, 1 - y * y));
    const phi = phi0 + i * golden + range(r, -0.3, 0.3);
    const k = o.spread * range(r, 0.88, 1.08);
    const c = new THREE.Vector3(center.x + Math.cos(phi) * rad * R[0] * k, center.y + y * R[1] * k, center.z + Math.sin(phi) * rad * R[2] * k);
    const lower = smoothstep(0.4, -0.4, y);
    const cr = R[0] * range(r, o.clumpR[0], o.clumpR[1]) * (1 - 0.25 * lower);
    const g = blob(cr, { detail: o.detail ?? 2, amp: o.amp, freq: 1.9, seed: seed * 17 + i * 5, scale: [1, o.squash, 1] });
    crinkle(g, cr * (o.crinkle ?? 0.07), seed * 31 + i);
    g.rotateY(r() * 6.28);
    g.translate(c.x, c.y, c.z);
    geos.push(g);
    centres.push(c);
  }
  const bottom = center.y - R[1] * 1.1, top = center.y + R[1] * 1.15;
  for (const g of geos) {
    tint(g, o.mid);
    paint(g, (p, n, c) => {
      const dx = (p.x - center.x) / R[0], dy = (p.y - center.y) / R[1], dz = (p.z - center.z) / R[2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const h = clamp01((p.y - bottom) / (top - bottom));
      const inv = 1 / (d || 1);
      const ny = n.y * 0.35 + dy * inv * 0.65; // facing of the whole crown, not of one clump
      const occl = smoothstep(0.42, 1.05, d) * (0.6 + 0.4 * smoothstep(-0.7, 0.4, ny));
      mix3(c, o.deep, o.mid, occl * 1.12);
      const sun = smoothstep(0.3, 1.0, h) * smoothstep(0.0, 0.9, ny) * smoothstep(0.75, 1.05, d);
      c.lerp(_ca.set(o.sun), sun * 0.5);
      // hue drift between clumps
      const hv = noise3(p.x * 0.6, p.y * 0.6, p.z * 0.6, seed + 7);
      c.multiply(_ca.setRGB(1 + (hv - 0.5) * 0.16, 1, 1 - (hv - 0.5) * 0.22));
    });
    bendNormals(g, center, R, o.bend);
    parts.push(piece(g, 'foliage'));
  }
  return centres;
}

// ------------------------------------------------------------------ trees

function makeOak(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const parts: THREE.BufferGeometry[] = [];
  const H = range(r, 6.5, 9);
  const tr = H * 0.045;
  const trunkH = H * range(r, 0.36, 0.42);
  const lx = range(r, -0.35, 0.35), lz = range(r, -0.35, 0.35);
  const path: V3[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    path.push([lx * t * t + Math.sin(t * 3.1 + seed) * 0.07, t * trunkH, lz * t * t + Math.cos(t * 2.7 + seed) * 0.07]);
  }
  const trunk = sweep(path, (t) => tr * (1 + 0.55 * Math.exp(-t * 10)) * (1 - 0.25 * t), 9, { caps: false });
  barkPaint(trunk, C.bark, C.barkDark, seed);
  parts.push(piece(trunk, 'bark'));
  roots(parts, r, tr, 4, C.bark, C.barkDark, seed);

  const top = new THREE.Vector3(...path[path.length - 1]);
  const R: V3 = [H * range(r, 0.34, 0.39), H * range(r, 0.25, 0.28), H * range(r, 0.34, 0.39)];
  const center = new THREE.Vector3(top.x * 0.6, trunkH + R[1] * 0.8, top.z * 0.6);
  // branches into the crown (visible through gaps)
  const nb = 4;
  const a0 = r() * Math.PI * 2;
  for (let i = 0; i < nb; i++) {
    const a = a0 + (i / nb) * Math.PI * 2 + range(r, -0.4, 0.4);
    const start = new THREE.Vector3(...path[i === 0 ? 4 : 6]);
    const end = new THREE.Vector3(center.x + Math.cos(a) * R[0] * 0.62, center.y + range(r, -0.15, 0.35) * R[1], center.z + Math.sin(a) * R[2] * 0.62);
    const mid = start.clone().lerp(end, 0.45);
    mid.y += 0.15 * H * 0.1;
    mid.x -= Math.cos(a) * 0.2; mid.z -= Math.sin(a) * 0.2;
    const g = sweep(bez(start, mid, end, 4), (t) => tr * (0.62 - 0.45 * t), 6, { caps: false });
    barkPaint(g, C.bark, C.barkDark, seed + 20 + i);
    parts.push(piece(g, 'bark'));
  }
  canopy(parts, r, seed, center, R, {
    deep: C.oakDeep, mid: C.oak, sun: C.oakSun, clumps: 7, clumpR: [0.46, 0.56], core: 0.62, detail: 2,
    amp: 0.32, lowY: -0.4, spread: 0.68, bend: 0.75, squash: 0.85,
  });
  return merge(parts);
}

function makeBirch(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const parts: THREE.BufferGeometry[] = [];
  const H = range(r, 7.5, 10);
  const tH = H * 0.86;
  const tr = 0.14;
  const lean = range(r, -0.35, 0.35), leanZ = range(r, -0.2, 0.2);
  const at = (t: number): V3 => [lean * t * t + Math.sin(t * 5 + seed) * 0.05, t * tH, leanZ * t * t];
  const path: V3[] = [];
  for (let i = 0; i <= 13; i++) path.push(at(i / 13));
  const trunk = sweep(path, (t) => tr * (1 + 0.45 * Math.exp(-t * 14)) * (1 - 0.65 * t), 7, { caps: false });
  tint(trunk, C.birchBark);
  paint(trunk, (p, _n, c) => {
    const ang = Math.atan2(p.z, p.x);
    // horizontal dark lenticel dashes + black, fissured base
    const dash = noise3(Math.cos(ang) * 1.6, p.y * 3.2, Math.sin(ang) * 1.6, seed);
    if (dash > 0.6) c.lerp(_ca.set(C.birchMark), smoothstep(0.6, 0.72, dash));
    const base = 1 - smoothstep(0.15, 0.9 + 0.3 * noise3(ang, 0, 0, seed + 1), p.y);
    c.lerp(_ca.set(0x3a352e), base * 0.9);
    c.multiplyScalar(0.94 + 0.1 * noise3(p.x * 4, p.y * 2, p.z * 4, seed + 2));
  });
  parts.push(piece(trunk, 'plain'));
  // thin branches drooping out to airy leaf clumps
  const tips: THREE.Vector3[] = [];
  const nb = 5;
  const a0 = r() * 6.28;
  for (let i = 0; i < nb; i++) {
    const t0 = 0.5 + (i / nb) * 0.38;
    const a = a0 + i * 2.4;
    const s = new THREE.Vector3(...at(t0));
    const L = H * range(r, 0.2, 0.28) * (1.1 - (i / nb) * 0.4);
    const e = s.clone().add(new THREE.Vector3(Math.cos(a) * L, L * range(r, 0.25, 0.5), Math.sin(a) * L));
    const m = s.clone().lerp(e, 0.5);
    m.y += L * 0.25;
    const g = sweep(bez(s, m, e, 3), (t) => 0.045 * (1 - 0.7 * t), 4, { caps: false });
    tint(g, 0x4a443c);
    parts.push(piece(g, 'bark'));
    tips.push(e);
  }
  const top = new THREE.Vector3(...at(1));
  tips.push(top);
  // airy canopy: elongated clumps at branch tips + a few along the leader
  const R: V3 = [H * 0.22, H * 0.3, H * 0.22];
  const center = new THREE.Vector3(top.x * 0.8, H * 0.7, top.z * 0.8);
  const geos: THREE.BufferGeometry[] = [];
  const spots = [...tips];
  spots.forEach((sp, i) => {
    const cr = H * range(r, 0.1, 0.13) * (i === nb ? 1.2 : 1);
    const g = blob(cr, { detail: 2, amp: 0.34, freq: 2.1, seed: seed * 13 + i, scale: [1, range(r, 1.2, 1.45), 1] });
    crinkle(g, cr * 0.09, seed * 7 + i);
    g.rotateY(r() * 6.28);
    g.translate(sp.x, sp.y - cr * 0.2, sp.z);
    geos.push(g);
  });
  const bottom = center.y - R[1], topY = center.y + R[1] * 1.1;
  for (const g of geos) {
    tint(g, C.birchLeaf);
    paint(g, (p, n, c) => {
      const dx = (p.x - center.x) / R[0], dy = (p.y - center.y) / R[1], dz = (p.z - center.z) / R[2];
      const d = Math.sqrt(dx * dx + dy * dy + dz * dz);
      const ny = n.y * 0.5 + (dy / (d || 1)) * 0.5;
      mix3(c, C.birchDeep, C.birchLeaf, smoothstep(0.25, 1.0, d) * (0.6 + 0.4 * smoothstep(-0.6, 0.5, ny)) * 1.15);
      const h = clamp01((p.y - bottom) / (topY - bottom));
      c.lerp(_ca.set(C.birchSun), smoothstep(0.3, 1, h) * smoothstep(0, 0.9, ny) * 0.5);
    });
    bendNormals(g, center, R, 0.55);
    parts.push(piece(g, 'foliage'));
  }
  return merge(parts);
}

/**
 * Pine tier: a drooping, lobed skirt (branch tips hang lower and reach further), with an
 * underside folding back to the trunk. Indexed grid → smooth normals. `cap` builds only the
 * upper part with a ragged edge (snow lying on the tier).
 */
function pineTier(R: number, h: number, seg: number, lobes: number, droop: number, seed: number, cap = false): { g: THREE.BufferGeometry; tip: Float32Array } {
  const top = cap ? [0, 0.24, 0.46, 0.68] : [0, 0.26, 0.52, 0.78, 1];
  const under = cap ? [] : [0.55, 0.06];
  const rings = top.length + under.length;
  const pos: number[] = [];
  const tip: number[] = [];
  const ph = seed * 1.7;
  const rf: number[] = [], lb: number[] = [];
  for (let j = 0; j < seg; j++) {
    const a = (j / seg) * Math.PI * 2;
    let lobe = 0.5 + 0.5 * Math.cos(lobes * a + ph + Math.sin(a * 2 + seed) * 0.5);
    lobe = Math.pow(lobe, 1.4);
    const nz = noise3(Math.cos(a) * 1.6 + seed, Math.sin(a) * 1.6, 0.5, seed);
    lb.push(lobe);
    rf.push(0.6 + 0.52 * lobe + 0.26 * (nz - 0.5));
  }
  const yAt = (t: number, j: number) => h * (1 - t) - droop * t * t * (0.45 + 0.75 * lb[j]);
  for (const t0 of top) {
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      let t = t0;
      if (cap && t0 === top[top.length - 1]) t = t0 * (0.86 + 0.28 * noise3(Math.cos(a) * 2.3, Math.sin(a) * 2.3, 3.3, seed + 9));
      const rr = R * t * (1 + (rf[j] - 1) * smoothstep(0.15, 1, t)) * (cap ? 1.03 : 1);
      pos.push(Math.cos(a) * rr, yAt(t, j) + (cap ? 0.07 + 0.04 * (1 - t) : 0), Math.sin(a) * rr);
      tip.push(t * (0.4 + 0.6 * lb[j]));
    }
  }
  for (const u of under) {
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * Math.PI * 2;
      const rr = R * u * rf[j];
      pos.push(Math.cos(a) * rr, yAt(1, j) + (1 - u) * h * 0.24 + 0.05, Math.sin(a) * rr);
      tip.push(-1);
    }
  }
  const idx: number[] = [];
  for (let k = 0; k < rings - 1; k++) {
    for (let j = 0; j < seg; j++) {
      const a = k * seg + j, b = k * seg + ((j + 1) % seg), c = a + seg, d = b + seg;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  // ensure outward winding (a band-1 triangle must face up)
  const p0 = new THREE.Vector3(), p1 = new THREE.Vector3(), p2 = new THREE.Vector3();
  const o = seg * 6 + 3;
  p0.fromArray(pos, idx[o] * 3); p1.fromArray(pos, idx[o + 1] * 3); p2.fromArray(pos, idx[o + 2] * 3);
  const fnrm = new THREE.Vector3().subVectors(p1, p0).cross(new THREE.Vector3().subVectors(p2, p0));
  if (fnrm.y < 0) {
    for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
    g.setIndex(idx);
  }
  g.computeVertexNormals();
  return { g, tip: new Float32Array(tip) };
}

function makePine(seed: number, snowy: boolean): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const parts: THREE.BufferGeometry[] = [];
  const H = range(r, 8.5, 12);
  const tr = H * 0.022;
  const trunkTop = H * 0.9;
  const lean = range(r, -0.12, 0.12);
  const path: V3[] = [];
  for (let i = 0; i <= 4; i++) { const t = i / 4; path.push([lean * t * t, t * trunkTop, 0]); }
  const trunk = sweep(path, (t) => tr * (1 + 0.5 * Math.exp(-t * 12)) * (1 - 0.8 * t), 7, { caps: false });
  barkPaint(trunk, C.pineBark, C.barkDark, seed);
  parts.push(piece(trunk, 'bark'));
  roots(parts, r, tr, 3, C.pineBark, C.barkDark, seed);

  const tiers = snowy ? 5 : 7;
  const seg = 12;
  let y = H * 0.17;
  for (let i = 0; i < tiers; i++) {
    const t = i / (tiers - 1);
    const R = H * (0.25 - 0.19 * t) * range(r, 0.92, 1.08);
    const h = H * (snowy ? 0.24 - 0.04 * t : 0.21 - 0.04 * t) * (i === tiers - 1 ? 1.15 : 1);
    const droop = h * range(r, 0.34, 0.48);
    const lobes = 6 + Math.floor(r() * 3) - (i === tiers - 1 ? 2 : 0);
    const tseed = seed * 7 + i;
    const rot = r() * 6.28;
    const ox = lean * (y / trunkTop) ** 2 + range(r, -0.06, 0.06), oz = range(r, -0.06, 0.06);
    const { g, tip } = pineTier(R, h, seg, lobes, droop, tseed);
    tint(g, C.pine);
    const col = g.attributes.color as THREE.BufferAttribute;
    const nor = g.attributes.normal as THREE.BufferAttribute;
    const lift = 0.75 + 0.35 * t; // upper tiers catch more light
    for (let v = 0; v < col.count; v++) {
      const tp = tip[v];
      if (tp < 0) mix3(_c, C.pineDeep, C.pine, 0.25);
      else {
        mix3(_c, C.pineDeep, C.pine, smoothstep(0.05, 0.55, tp) * 1.1);
        _c.lerp(_ca.set(snowy ? 0x3f6a48 : C.pineTip), smoothstep(0.6, 1.0, tp) * (0.45 + 0.4 * Math.max(0, nor.getY(v))));
      }
      _c.multiplyScalar(lift * (0.9 + 0.2 * noise3(v * 0.37, i, 0, tseed)));
      col.setXYZ(v, _c.r, _c.g, _c.b);
    }
    // soften: normals lean outward-up from the tier axis
    bendNormals(g, new THREE.Vector3(0, -h * 0.4, 0), [R, h * 1.6, R], 0.42);
    g.rotateY(rot);
    g.translate(ox, y, oz);
    parts.push(piece(g, 'foliage'));
    if (snowy) {
      const { g: sg } = pineTier(R, h, seg, lobes, droop, tseed, true);
      tint(sg, C.snow);
      paint(sg, (p, n, c) => {
        c.lerp(_ca.set(C.snowShade), (1 - smoothstep(0.2, 0.9, n.y)) * 0.8);
        c.multiplyScalar(0.92 + 0.1 * noise3(p.x * 3, p.y * 3, p.z * 3, tseed));
      });
      sg.rotateY(rot);
      sg.translate(ox, y, oz);
      parts.push(piece(sg, 'plain'));
    }
    y += h * (snowy ? 0.62 - 0.06 * t : 0.6 - 0.08 * t);
  }
  return merge(parts);
}

/** Gnarled branch: a crooked tapering sweep that forks. */
function gnarl(parts: THREE.BufferGeometry[], r: () => number, base: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, depth: number, seed: number): void {
  const pts: V3[] = [[base.x, base.y, base.z]];
  const p = base.clone();
  const d = dir.clone().normalize();
  const steps = 3;
  for (let i = 0; i < steps; i++) {
    d.add(new THREE.Vector3(range(r, -0.45, 0.45), range(r, -0.2, 0.25) - (depth === 0 ? 0.15 : 0), range(r, -0.45, 0.45))).normalize();
    p.addScaledVector(d, len / steps);
    pts.push([p.x, p.y, p.z]);
  }
  const g = sweep(pts, (t) => rad * (1 - 0.6 * t), depth >= 2 ? 6 : depth === 1 ? 5 : 4, { caps: depth === 0 });
  barkPaint(g, C.dead, C.deadDark, seed);
  parts.push(piece(g, 'bark'));
  if (depth <= 0) return;
  const kids = depth >= 2 ? 3 : 2;
  for (let k = 0; k < kids; k++) {
    const nd = d.clone().add(new THREE.Vector3(range(r, -1, 1), range(r, 0, 0.6), range(r, -1, 1))).normalize();
    const from = k === 0 ? p.clone() : new THREE.Vector3(...pts[2]);
    gnarl(parts, r, from, nd, len * range(r, 0.5, 0.7), rad * 0.58, depth - 1, seed + k * 13 + depth);
  }
}

function makeDeadTree(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const parts: THREE.BufferGeometry[] = [];
  const H = range(r, 5, 7.5);
  const tH = H * 0.55;
  const tr = 0.26;
  const bend = range(r, -0.6, 0.6), bend2 = range(r, -0.4, 0.4);
  const path: V3[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    path.push([bend2 * Math.sin(t * 2.2) + Math.sin(t * 9 + seed) * 0.06, t * tH, bend * Math.sin(t * 2.4) + Math.cos(t * 8 + seed) * 0.06]);
  }
  const trunk = sweep(path, (t) => tr * (1 + 0.6 * Math.exp(-t * 9)) * (1 - 0.5 * t) * (1 + 0.12 * Math.sin(t * 17 + seed)), 8, { caps: false });
  barkPaint(trunk, C.dead, C.deadDark, seed);
  parts.push(piece(trunk, 'bark'));
  roots(parts, r, tr, 5, C.dead, C.deadDark, seed);
  const top = new THREE.Vector3(...path[6]);
  const prev = new THREE.Vector3(...path[5]);
  gnarl(parts, r, top, top.clone().sub(prev).normalize().add(new THREE.Vector3(range(r, -0.3, 0.3), 0.6, range(r, -0.3, 0.3))), H * 0.26, tr * 0.5, 2, seed + 1);
  for (let i = 0; i < 2; i++) {
    const pi = 3 + i;
    const a = r() * 6.28;
    gnarl(parts, r, new THREE.Vector3(...path[pi]), new THREE.Vector3(Math.cos(a), range(r, 0.3, 0.8), Math.sin(a)), H * range(r, 0.24, 0.3), tr * 0.36, 1, seed + 40 + i);
  }
  return merge(parts);
}

// ------------------------------------------------------------------ undergrowth & rocks

function makeBush(seed: number, berries: boolean): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const parts: THREE.BufferGeometry[] = [];
  const W = range(r, 0.62, 0.78);
  const center = new THREE.Vector3(0, W * 0.62, 0);
  const R: V3 = [W, W * 0.72, W];
  canopy(parts, r, seed, center, R, {
    deep: C.bushDeep, mid: C.bush, sun: C.bushSun, clumps: 5, clumpR: [0.5, 0.62], core: 0, detail: 1, crinkle: 0.14,
    amp: 0.3, lowY: -0.3, spread: 0.52, bend: 0.6, squash: 0.85,
  });
  // tuck: flatten anything below ground
  for (const g of parts) {
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) if (pos.getY(i) < -0.05) pos.setY(i, -0.05 + (pos.getY(i) + 0.05) * 0.2);
  }
  if (berries) {
    for (let i = 0; i < 9; i++) {
      const a = r() * 6.28;
      const y = range(r, 0.35, 0.9);
      const e = new THREE.Vector3(Math.cos(a), (y - center.y) / R[1], Math.sin(a));
      const s = Math.sqrt(Math.max(0.05, 1 - e.y * e.y)) * W * 1.08;
      const g = new THREE.OctahedronGeometry(0.05, 0);
      tint(g, C.berry);
      paint(g, (p, _n, c) => { if (p.y > 0.02) c.lerp(_ca.set(0xff8a80), 0.45); });
      g.translate(Math.cos(a) * s, y, Math.sin(a) * s);
      parts.push(piece(g, 'plain'));
    }
  }
  return merge(parts);
}

/** Natural boulder: noise blob with a few planar cuts (crisp facets), flattened base. */
function boulder(seed: number, s: V3, detail: number): THREE.BufferGeometry {
  const r = rng(seed);
  const g0 = blob(1, { detail: detail + 1, amp: 0.22, freq: 1.25, seed });
  const pos = g0.attributes.position as THREE.BufferAttribute;
  const planes: [THREE.Vector3, number][] = [];
  for (let k = 0; k < 7; k++) {
    const a = r() * 6.28;
    const ny = k === 0 ? range(r, 0.8, 1) : range(r, -0.2, 0.6);
    planes.push([new THREE.Vector3(Math.cos(a), ny, Math.sin(a)).normalize(), range(r, 0.6, 0.8)]);
  }
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    for (const [n, d] of planes) {
      const e = v.dot(n) - d;
      if (e > 0) v.addScaledVector(n, -e * 0.97);
    }
    v.set(v.x * s[0], v.y * s[1], v.z * s[2]);
    const fb = -0.45 * s[1];
    if (v.y < fb) v.y = fb + (v.y - fb) * 0.15;
    pos.setXYZ(i, v.x, v.y - fb - 0.08, v.z);
  }
  const g = creased(g0, 0.5);
  return g;
}

function rockPiece(parts: THREE.BufferGeometry[], seed: number, s: V3, detail: number, x: number, z: number, rotY: number): void {
  const g = boulder(seed, s, detail);
  g.rotateY(rotY);
  g.translate(x, 0, z);
  tint(g, C.rock);
  const top = s[1] * 1.0;
  paint(g, (p, n, c) => {
    const w = noise3(p.x * 0.7, p.y * 0.7, p.z * 0.7, seed);
    mix3(c, C.rock, C.rockWarm, w);
    c.lerp(_ca.set(C.rockDark), (1 - smoothstep(-0.05, top * 0.55, p.y)) * 0.55 + (1 - smoothstep(-0.6, 0.2, n.y)) * 0.25);
    c.multiplyScalar(0.92 + 0.14 * fbm3(p.x * 2.5, p.y * 2.5, p.z * 2.5, seed + 2, 2));
  });
  parts.push(piece(g, 'rock'));
}

function makeRock(seed: number, kind: number): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const parts: THREE.BufferGeometry[] = [];
  if (kind === 0) {
    rockPiece(parts, seed, [0.85, 0.62, 0.72], 2, 0, 0, r() * 6.28);
  } else if (kind === 1) {
    rockPiece(parts, seed, [1.6, 1.35, 1.3], 2, 0, 0, r() * 6.28);
    rockPiece(parts, seed + 1, [0.7, 0.55, 0.6], 0, 1.45, 0.65, r() * 6.28);
    rockPiece(parts, seed + 2, [0.42, 0.32, 0.45], 0, -1.05, 1.05, r() * 6.28);
  } else {
    rockPiece(parts, seed, [0.75, 0.26, 0.6], 2, 0, 0, r() * 6.28);
    rockPiece(parts, seed + 3, [0.34, 0.2, 0.3], 0, 0.62, -0.38, r() * 6.28);
  }
  return merge(parts);
}

function makeReed(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 10; i++) {
    const a = r() * 6.28;
    const d = range(r, 0, 0.25);
    const h = range(r, 0.9, 1.7);
    const lean = range(r, 0.08, 0.4) * h;
    const bx = Math.cos(a) * d, bz = Math.sin(a) * d;
    const path: V3[] = [[bx, -0.02, bz], [bx + Math.cos(a) * lean * 0.25, h * 0.55, bz + Math.sin(a) * lean * 0.25], [bx + Math.cos(a) * lean, h, bz + Math.sin(a) * lean]];
    const g = sweep(path, (t) => 0.024 * (1 - 0.92 * t), 3, { caps: false, flat: [1, 0.22], twist: range(r, -0.8, 0.8) });
    g.rotateY(0); // keep
    const tan = r() < 0.3;
    tint(g, tan ? C.reedTan : C.reed);
    paint(g, (p, _n, c) => {
      c.multiplyScalar(0.55 + 0.6 * smoothstep(0, h, p.y));
      if (!tan) c.lerp(_ca.set(C.reedTan), smoothstep(h * 0.7, h, p.y) * 0.5);
    });
    parts.push(piece(g, 'plain'));
  }
  for (let i = 0; i < 2; i++) {
    const a = r() * 6.28;
    const d = range(r, 0, 0.15);
    const h = range(r, 1.25, 1.6);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const stem = sweep([[x, -0.02, z], [x + 0.03, h, z]], 0.012, 3, { caps: false });
    tint(stem, C.reed);
    parts.push(piece(stem, 'plain'));
    const head = sweep([[x + 0.025, h - 0.3, z], [x + 0.028, h - 0.18, z], [x + 0.03, h - 0.06, z]], [0.03, 0.042, 0.03], 5, { caps: true });
    tint(head, C.cattail);
    parts.push(piece(head, 'fur'));
  }
  return merge(parts);
}

function makeMushroom(seed: number, kind: number): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const parts: THREE.BufferGeometry[] = [];
  const caps = [0xb3302a, 0x8a6440, 0x4fc2bb][kind];
  const capTop = [0xd8483a, 0xa98256, 0x8ae8e0][kind];
  const spots = [0xf2ead8, 0xd8c49c, 0xe0fbff][kind];
  const gill = [0xe8dcc4, 0xc9b48c, 0xb8f0ea][kind];
  const n = kind === 1 ? 3 : 2;
  for (let i = 0; i < n; i++) {
    const ang = r() * 6.28;
    const d = i === 0 ? 0 : range(r, 0.1, 0.17);
    const s = (i === 0 ? 1 : range(r, 0.5, 0.72)) * (kind === 2 ? 1.25 : 1) * (kind === 1 ? 0.85 : 1);
    const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    const sh = 0.17 * s, R = 0.095 * s * (kind === 1 ? 1.15 : 1);
    const tilt = i === 0 ? 0 : 0.22;
    const tx = Math.cos(ang) * tilt, tz = Math.sin(ang) * tilt;
    const stem = lathe([[0.028 * s, 0], [0.022 * s, sh * 0.6], [0.019 * s, sh]], 6);
    tint(stem, 0xe6dcc6);
    paint(stem, (p, _n, c) => c.multiplyScalar(0.75 + 0.3 * smoothstep(0, sh, p.y)));
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tz, 0, -tx)).setPosition(x, 0, z);
    stem.applyMatrix4(m);
    parts.push(piece(stem, 'plain'));
    const domed = kind === 1 ? 0.55 : 0.85;
    const cap = lathe([[0, R * domed * 1.05], [R * 0.6, R * domed * 0.92], [R, R * domed * 0.35], [R * 0.96, R * 0.05], [R * 0.25, R * 0.12]], 9);
    tint(cap, caps);
    paint(cap, (p, nn, c) => {
      if (nn.y < -0.2) c.set(gill);
      else c.lerp(_ca.set(capTop), smoothstep(0.2, 0.9, nn.y) * 0.6);
    });
    const cm = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(tz, 0, -tx)).setPosition(x + tx * sh, sh * 0.92, z + tz * sh);
    cap.applyMatrix4(cm);
    parts.push(piece(cap, 'plain'));
    if (kind !== 1) {
      const ns = i === 0 ? 5 : 3;
      for (let k = 0; k < ns; k++) {
        const a = (k / ns) * Math.PI * 2 + r();
        const rr = R * range(r, 0.35, 0.75);
        const yy = R * domed * (1.02 - 0.75 * (rr / R) ** 2);
        const sp = new THREE.OctahedronGeometry(R * range(r, 0.13, 0.2), 0);
        sp.scale(1, 0.3, 1);
        const nrm = new THREE.Vector3(Math.cos(a) * rr / R * 0.9, 1, Math.sin(a) * rr / R * 0.9).normalize();
        sp.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), nrm));
        sp.translate(Math.cos(a) * rr, yy, Math.sin(a) * rr);
        sp.applyMatrix4(cm);
        tint(sp, spots);
        parts.push(piece(sp, 'plain'));
      }
    }
  }
  return merge(parts);
}

/** Flower head: a cupped star of petals (top + underside fans), centre coloured warm. */
function flowerHead(pr: number, petals: number, col: number, centre: number): THREE.BufferGeometry {
  const pos: number[] = [0, 0.012, 0];
  const n = petals * 2;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = i % 2 === 0 ? pr : pr * 0.38;
    pos.push(Math.cos(a) * rr, rr * 0.3, Math.sin(a) * rr);
  }
  const base = pos.length / 3;
  pos.push(0, -0.006, 0);
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const rr = (i % 2 === 0 ? pr : pr * 0.38) * 0.98;
    pos.push(Math.cos(a) * rr, rr * 0.3 - 0.006, Math.sin(a) * rr);
  }
  const idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const a = 1 + i, b = 1 + ((i + 1) % n);
    idx.push(0, b, a);
    idx.push(base, base + a, base + b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  tint(g, col);
  const colA = g.attributes.color as THREE.BufferAttribute;
  _c.set(centre);
  colA.setXYZ(0, _c.r, _c.g, _c.b);
  _c.set(0x3f6a2c);
  colA.setXYZ(base, _c.r, _c.g, _c.b);
  for (let i = 0; i < n; i++) {
    _c.set(col).multiplyScalar(0.55);
    colA.setXYZ(base + 1 + i, _c.r, _c.g, _c.b);
    if (i % 2 === 1) { _c.set(col).lerp(_ca.set(centre), 0.35); colA.setXYZ(1 + i, _c.r, _c.g, _c.b); }
  }
  return g;
}

function makeFlower(seed: number, palette: number[]): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const ang = r() * 6.28;
    const d = range(r, 0.02, 0.2);
    const h = range(r, 0.2, 0.4);
    const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    const lean = range(r, 0.02, 0.07);
    const top: V3 = [x + Math.cos(ang) * lean, h, z + Math.sin(ang) * lean];
    const stem = sweep([[x, -0.01, z], [x + Math.cos(ang) * lean * 0.3, h * 0.5, z + Math.sin(ang) * lean * 0.3], top], 0.007, 3, { caps: false });
    tint(stem, C.stem);
    parts.push(piece(stem, 'plain'));
    const head = flowerHead(range(r, 0.04, 0.055), 5, palette[i % palette.length], 0xf0c040);
    head.rotateY(r() * 6.28);
    head.rotateX(range(r, -0.3, 0.3));
    head.translate(top[0], top[1], top[2]);
    parts.push(piece(head, 'plain'));
  }
  for (let i = 0; i < 3; i++) {
    const a = r() * 6.28;
    const L = range(r, 0.12, 0.18);
    const leaf = sweep([[0, 0, 0], [Math.cos(a) * L * 0.5, 0.06, Math.sin(a) * L * 0.5], [Math.cos(a) * L, 0.02, Math.sin(a) * L]], [0.006, 0.02, 0.003], 3, { caps: false, flat: [1, 0.2] });
    tint(leaf, 0x46703a);
    parts.push(piece(leaf, 'plain'));
  }
  return merge(parts);
}

let cache: NatureGeometries | null = null;

/** Builds (once) and returns all vegetation/rock geometries, 2–3 variants each. */
export function createNatureGeometries(): NatureGeometries {
  if (cache) return cache;
  cache = {
    pine: [makePine(11, false), makePine(12, false), makePine(13, false)],
    oak: [makeOak(21), makeOak(22), makeOak(23)],
    birch: [makeBirch(31), makeBirch(32), makeBirch(33)],
    deadTree: [makeDeadTree(41), makeDeadTree(42)],
    snowPine: [makePine(51, true), makePine(52, true), makePine(53, true)],
    bush: [makeBush(61, false), makeBush(62, true), makeBush(63, false)],
    rock: [makeRock(71, 0), makeRock(72, 1), makeRock(73, 2)],
    reed: [makeReed(81), makeReed(82)],
    mushroom: [makeMushroom(91, 0), makeMushroom(92, 1), makeMushroom(93, 2)],
    flower: [makeFlower(101, [0xe3c04a, 0xf0ece0]), makeFlower(102, [0x7b6fd0, 0x9a8ae0]), makeFlower(103, [0xc2453b, 0xe0804a])],
  };
  return cache;
}
