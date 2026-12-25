// Wilderness props, things to find and the point-of-interest sets built from them.
//
// Look: dark pixel-art 3D. The scene is drawn 360 lines tall with one-pixel dark outlines, so
// every prop is built silhouette-first from chunky faceted forms (nothing thinner than ~3 cm),
// with baked value steps (lit tops, dark undersides, a few strongly darker or lighter blocks)
// because shallow detail gets no outline. Colour is worn and muted; the only saturated notes are
// the accents: ember orange, void violet, sickly green and ghost blue.
//
// Every builder returns `Prop` (= Built + circle colliders in the prop's local space). Models sit
// on y = 0, centred on the origin, facing +z, merged to one mesh per material.
import * as THREE from 'three';
import { colored, matCloth, matEmissive, matMetal, matStandard, mergeColored, setColorSeed, type SurfaceKind } from './materials';
import {
  ModelBuilder, blob, creased, fbm3, fixWinding, jitterVerts, lathe, noise3, pick, placeY, range, rng, smoothstep, sweep,
  taperBox, type PartOpts, type V3,
} from './util';
import type { Built } from './structures';

export interface Circle { x: number; z: number; r: number }
/** A prop: `Built` plus the solid parts as circles in its local space. */
export type Prop = Built & { colliders: Circle[] };

// ------------------------------------------------------------------ palette & materials

/** Worn, dirty, muted. Shared with the crypt kit. */
export const C = {
  ash: 0x6a6c6a, ashDark: 0x45474a, ashPale: 0x9a9a92, ashWarm: 0x766c5e, slate: 0x4a4f58, black: 0x0c0b0a,
  wood: 0x56483c, woodDark: 0x342b24, woodPale: 0x7e7264, tar: 0x2b2420, char: 0x1b1816, charAsh: 0x55504a,
  iron: 0x33312e, rust: 0x6b3a22, gold: 0xb48c36, brass: 0x8c6c30,
  bone: 0xd2c8ae, boneOld: 0xa69c82, wax: 0xdcd2b0,
  moss: 0x4c5a2e, mossDry: 0x6c6a3c, lichen: 0x8e8c74, grass: 0x4a5a30,
  earth: 0x3e3126, earthFresh: 0x513a28, earthPale: 0x6e5840, mud: 0x2e261e, soot: 0x221f1c,
  rag: 0x6c614e, ragPale: 0x8c8068, ragRed: 0x5e211e, ragBlue: 0x2c3646, rope: 0x8c7a58, thatch: 0x7a6a40, thatchDark: 0x4e4630,
  clay: 0x7c5038,
} as const;

/**
 * Glowing materials of the props (shared instances, one shader program). The game may animate
 * `emissiveIntensity` on them: every prop using that entry follows.
 */
export const propMaterials = {
  /** candle flames and lantern cores */
  flame: glowMat(0xffa040, 2.41, 0.6),
  /** dying embers */
  ember: glowMat(0xff5a1c, 1.31, 0.3),
  /** void runes carved in menhirs, pedestals and doorways */
  rune: glowMat(0x8a4cff, 1.36),
  /** lore stone runes: their own instance so the game can pulse lore stones on their own */
  lore: glowMat(0x9c68ff, 1.46),
  /** will-o'-wisp / bog light */
  wisp: glowMat(0x86ff58, 1.86, 0.3),
  /** ghost light, frost glow */
  ghost: glowMat(0x7cc4ff, 1.76, 0.3),
  /** pale daylight at the top of the stairs out of a dungeon */
  daylight: glowMat(0xc4d4f0, 1.16, 0.55),
};

/**
 * Glow material from the shared emissive cache (same shader program as every other emissive),
 * with a dark body colour so the glow keeps its hue in daylight instead of washing out to white.
 * The odd intensities keep these entries apart from other modules' cache keys.
 */
function glowMat(hex: number, intensity: number, body = 0.12): THREE.MeshStandardMaterial {
  const m = matEmissive(hex, intensity);
  m.color.setHex(hex).multiplyScalar(body);
  return m;
}

/** Brightness-scaled colour. */
export function tone(hex: number, f: number): number {
  return new THREE.Color(hex).multiplyScalar(f).getHex();
}
/** Mix of two colours. */
export function mixHex(a: number, b: number, t: number): number {
  return new THREE.Color(a).lerp(new THREE.Color(b), t).getHex();
}

// ------------------------------------------------------------------ geometry helpers

/** Chamfered box (44 tris) with crisp normals: every edge catches a highlight. */
export function cbox(w: number, h: number, d: number, c = 0.03): THREE.BufferGeometry {
  const hx = w / 2, hy = h / 2, hz = d / 2;
  const cc = Math.max(0.0015, Math.min(c, hx * 0.45, hy * 0.45, hz * 0.45));
  const V = (sx: number, sy: number, sz: number, ax: number): number[] =>
    ax === 0 ? [sx * hx, sy * (hy - cc), sz * (hz - cc)] : ax === 1 ? [sx * (hx - cc), sy * hy, sz * (hz - cc)] : [sx * (hx - cc), sy * (hy - cc), sz * hz];
  const arr: number[] = [];
  const quad = (a: number[], b: number[], c2: number[], d2: number[]) => arr.push(...a, ...b, ...c2, ...a, ...c2, ...d2);
  for (const s of [-1, 1]) {
    quad(V(s, -1, -1, 0), V(s, 1, -1, 0), V(s, 1, 1, 0), V(s, -1, 1, 0));
    quad(V(-1, s, -1, 1), V(1, s, -1, 1), V(1, s, 1, 1), V(-1, s, 1, 1));
    quad(V(-1, -1, s, 2), V(1, -1, s, 2), V(1, 1, s, 2), V(-1, 1, s, 2));
  }
  for (const a of [-1, 1]) for (const bb of [-1, 1]) {
    quad(V(a, bb, -1, 0), V(a, bb, 1, 0), V(a, bb, 1, 1), V(a, bb, -1, 1));
    quad(V(a, -1, bb, 0), V(a, 1, bb, 0), V(a, 1, bb, 2), V(a, -1, bb, 2));
    quad(V(-1, a, bb, 1), V(1, a, bb, 1), V(1, a, bb, 2), V(-1, a, bb, 2));
  }
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) for (const sz of [-1, 1]) arr.push(...V(sx, sy, sz, 0), ...V(sx, sy, sz, 1), ...V(sx, sy, sz, 2));
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  fixWinding(g, new THREE.Vector3());
  return creased(g, 0.5);
}

/** Plain 12-tri box (hidden or tiny parts only). */
export function box(w: number, h: number, d: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d);
}

/** Rough hewn block: chamfered box with its corners knocked about (flat facets). */
export function chunk(w: number, h: number, d: number, seed = 1, rough = 0.05): THREE.BufferGeometry {
  return jitterVerts(cbox(w, h, d, Math.min(w, h, d) * 0.16), rough, seed);
}

/** Bar along local Y with a chamfered section (8 sides): 16 tris, +12 with caps. */
export function bar(w: number, h: number, d: number, c = 0.022, caps = true): THREE.BufferGeometry {
  const hx = w / 2, hz = d / 2, hy = h / 2;
  const cc = Math.max(0.0015, Math.min(c, hx * 0.45, hz * 0.45));
  const ring = [[hx, hz - cc], [hx - cc, hz], [-hx + cc, hz], [-hx, hz - cc], [-hx, -hz + cc], [-hx + cc, -hz], [hx - cc, -hz], [hx, -hz + cc]];
  const arr: number[] = [];
  for (let i = 0; i < 8; i++) {
    const a = ring[i], b2 = ring[(i + 1) % 8];
    arr.push(a[0], -hy, a[1], b2[0], -hy, b2[1], b2[0], hy, b2[1], a[0], -hy, a[1], b2[0], hy, b2[1], a[0], hy, a[1]);
  }
  if (caps) for (const y of [-hy, hy]) for (let i = 1; i < 7; i++) arr.push(ring[0][0], y, ring[0][1], ring[i][0], y, ring[i][1], ring[i + 1][0], y, ring[i + 1][1]);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  fixWinding(g, new THREE.Vector3());
  return creased(g, 0.5);
}

/** Bar along local X (len), section h (y) x d (z). */
export function barX(len: number, h: number, d: number, c = 0.022, caps = true): THREE.BufferGeometry {
  return bar(h, len, d, c, caps).rotateZ(Math.PI / 2);
}
/** Bar along local Z (len), section w (x) x h (y). */
export function barZ(len: number, w: number, h: number, c = 0.022, caps = true): THREE.BufferGeometry {
  return bar(w, len, h, c, caps).rotateX(Math.PI / 2);
}

const _y = new THREE.Vector3(0, 1, 0);
/** Chamfered beam between two points (section w x d). */
export function beam(p0: V3, p1: V3, w: number, d: number, c = 0.02, caps = true): THREE.BufferGeometry {
  const a = new THREE.Vector3(...p0), e = new THREE.Vector3(...p1);
  const g = bar(w, a.distanceTo(e), d, c, caps);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_y, e.clone().sub(a).normalize()));
  g.translate((a.x + e.x) / 2, (a.y + e.y) / 2, (a.z + e.z) / 2);
  return g;
}

/** Round pole between two points (r0 at p0, r1 at p1). */
export function pole(p0: V3, p1: V3, r0: number, r1 = r0, seg = 6): THREE.BufferGeometry {
  const a = new THREE.Vector3(...p0), e = new THREE.Vector3(...p1);
  const g: THREE.BufferGeometry = new THREE.CylinderGeometry(r1, r0, a.distanceTo(e), seg, 1);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(_y, e.clone().sub(a).normalize()));
  g.translate((a.x + e.x) / 2, (a.y + e.y) / 2, (a.z + e.z) / 2);
  return g;
}

export interface Ring { y: number; rx: number; rz?: number; ox?: number; oz?: number; rot?: number }

/** Vertex rings of a faceted column (see ringGeo). `wob` knocks single vertices in and out. */
export function ringVerts(rings: Ring[], sides: number, wob = 0, seed = 1): THREE.Vector3[][] {
  const r = rng(seed * 31 + 11);
  return rings.map((g) => {
    const out: THREE.Vector3[] = [];
    for (let k = 0; k < sides; k++) {
      const a = (g.rot ?? 0) + (k / sides) * Math.PI * 2;
      const w = 1 + (r() * 2 - 1) * wob;
      out.push(new THREE.Vector3((g.ox ?? 0) + Math.cos(a) * g.rx * w, g.y, (g.oz ?? 0) + Math.sin(a) * (g.rz ?? g.rx) * w));
    }
    return out;
  });
}

/** Faceted skin over vertex rings (flat normals), optionally capped. The chunky base shape of stones, posts and stumps. */
export function ringGeo(V: THREE.Vector3[][], capTop = true, capBottom = false): THREE.BufferGeometry {
  const arr: number[] = [];
  const tri = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3) => arr.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
  const n = V[0].length;
  for (let i = 0; i < V.length - 1; i++) for (let k = 0; k < n; k++) {
    const k1 = (k + 1) % n;
    tri(V[i][k], V[i + 1][k], V[i][k1]);
    tri(V[i][k1], V[i + 1][k], V[i + 1][k1]);
  }
  const cap = (ring: THREE.Vector3[], up: boolean) => {
    const c = new THREE.Vector3();
    for (const p of ring) c.add(p);
    c.multiplyScalar(1 / n);
    for (let k = 0; k < n; k++) { const k1 = (k + 1) % n; if (up) tri(c, ring[k1], ring[k]); else tri(c, ring[k], ring[k1]); }
  };
  if (capTop) cap(V[V.length - 1], true);
  if (capBottom) cap(V[0], false);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  g.computeVertexNormals();
  return g;
}

/** Shorthand: faceted column from rings. */
export function column(rings: Ring[], sides: number, wob = 0, seed = 1, capTop = true): THREE.BufferGeometry {
  return ringGeo(ringVerts(rings, sides, wob, seed), capTop);
}

/** Boulder: noise blob with a few planar cuts for crisp facets. Radius ~1. */
export function rockGeo(seed: number, detail = 1): THREE.BufferGeometry {
  const r = rng(seed * 17 + 3);
  const g = blob(1, { detail, amp: 0.22, freq: 1.3, seed });
  const pos = g.attributes.position as THREE.BufferAttribute;
  const planes: [THREE.Vector3, number][] = [];
  for (let k = 0; k < 6; k++) {
    const a = r() * 6.28;
    planes.push([new THREE.Vector3(Math.cos(a), k === 0 ? 1 : range(r, -0.2, 0.6), Math.sin(a)).normalize(), range(r, 0.6, 0.82)]);
  }
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    for (const [n, d] of planes) { const e = v.dot(n) - d; if (e > 0) v.addScaledVector(n, -e * 0.95); }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  return creased(g, 0.45);
}

/** Low heap (earth, ash, rubble fill): polar grid with a cosine profile and lumps. Smooth normals. */
export function moundGeo(rx: number, rz: number, h: number, seed: number, seg = 12, rings = 4, lump = 0.25, flat = 0): THREE.BufferGeometry {
  const pos: number[] = [0, h * (1 + (noise3(seed * 1.3, 0.3, 0.7, seed) - 0.5) * lump), 0];
  const idx: number[] = [];
  for (let j = 1; j <= rings; j++) {
    const t = j / rings;
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const n = fbm3(Math.cos(a) * t * 2.2 + seed * 1.7, t * 1.3, Math.sin(a) * t * 2.2 + seed * 0.9, seed) - 0.5;
      const rr = t * (1 + n * lump * (j === rings ? 0.7 : 0.35));
      const tt = Math.max(0, (t - flat) / (1 - flat));
      const y = j === rings ? -0.04 : h * (0.5 + 0.5 * Math.cos(tt * Math.PI)) * (1 + n * lump * 1.6);
      pos.push(Math.cos(a) * rx * rr, y, Math.sin(a) * rz * rr);
    }
  }
  for (let i = 0; i < seg; i++) idx.push(0, 1 + ((i + 1) % seg), 1 + i);
  for (let j = 1; j < rings; j++) for (let i = 0; i < seg; i++) {
    const a = 1 + (j - 1) * seg + i, b2 = 1 + (j - 1) * seg + ((i + 1) % seg), c = a + seg, d = b2 + seg;
    idx.push(a, b2, c, b2, d, c);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/**
 * Hanging cloth in the xy plane (top edge at y = 0, hangs to y = -h, folds in z) with a ragged
 * lower edge and optional holes. For matCloth (double sided).
 */
export function tatter(w: number, h: number, seed: number, o: { nx?: number; ny?: number; fold?: number; torn?: number; holes?: number; taper?: number } = {}): THREE.BufferGeometry {
  const nx = o.nx ?? 6, ny = o.ny ?? 6;
  const r = rng(seed * 7 + 5);
  const cut: number[] = [];
  for (let i = 0; i <= nx; i++) cut.push(1 - r() * (o.torn ?? 0.35));
  const pos: number[] = [];
  for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
    const u = i / nx, v = j / ny;
    const ww = w * (1 - (o.taper ?? 0) * v);
    const x = (u - 0.5) * ww + Math.sin(v * 5 + seed) * 0.02 * v;
    const y = -h * v * cut[i];
    const z = Math.sin(u * Math.PI * 2.3 + seed + v * 1.7) * (o.fold ?? 0.06) * (0.25 + v);
    pos.push(x, y, z);
  }
  const idx: number[] = [];
  const holeP = o.holes ?? 0;
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    if (j > 0 && r() < holeP) continue;
    const a = j * (nx + 1) + i, c = a + nx + 1;
    idx.push(a, c, a + 1, a + 1, c, c + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ surface helpers

export interface ShadeOpts {
  /** brightness of faces looking up / down (baked top light) */
  top?: number; under?: number;
  /** chance of moss on a top face */
  moss?: number; mossCol?: number;
  /** darkening at the foot, and up to what height (m) */
  damp?: number; dampH?: number;
  /** patchy value steps: strength 0..1 and patch size (m) */
  patch?: number; patchSize?: number;
  /** soot from above this height */
  soot?: number;
  /** snow / rime on top faces */
  rime?: number;
  /** pale lichen blotches, 0..1 */
  lichen?: number;
  seed?: number;
}

/**
 * Pixel-art shading baked per face: lit tops, dark undersides, a damp foot, optional moss and
 * two-step light/dark patches. Works in model space (after the part's transform).
 */
export function shade(o: ShadeOpts = {}): NonNullable<PartOpts['faceColor']> {
  const r = rng((o.seed ?? 1) * 13 + 1);
  const moss = new THREE.Color(o.mossCol ?? C.moss), damp = new THREE.Color(0x262521), soot = new THREE.Color(C.soot), rime = new THREE.Color(0xc4d2da), lichen = new THREE.Color(C.lichen);
  const top = o.top ?? 1.16, under = o.under ?? 0.6, dh = o.dampH ?? 0.5, dk = o.damp ?? 0.4;
  const ps = 1 / (o.patchSize ?? 0.7), seed = o.seed ?? 1;
  return (c, n, _f, out) => {
    if (o.patch) {
      const v = noise3(c.x * ps + seed * 3.1, c.y * ps, c.z * ps + seed * 1.7, seed);
      out.multiplyScalar(v > 0.66 ? 1 + 0.3 * o.patch : v < 0.36 ? 1 - 0.3 * o.patch : 1);
    }
    if (o.lichen && noise3(c.x * 2.3 + seed, c.y * 2.3 + 7, c.z * 2.3, seed + 5) > 1 - 0.3 * o.lichen) out.lerp(lichen, 0.55);
    if (n.y > 0.5) {
      out.multiplyScalar(top);
      if (o.rime && r() < o.rime) out.lerp(rime, 0.75);
      else if (o.moss && r() < o.moss) out.lerp(moss, 0.55 + r() * 0.35);
    } else if (n.y < -0.4) out.multiplyScalar(under);
    if (dk > 0 && c.y < dh) out.lerp(damp, (1 - Math.max(0, c.y) / dh) * dk);
    if (o.soot !== undefined && c.y > o.soot) out.lerp(soot, Math.min(0.85, (c.y - o.soot) * 0.9 + 0.35));
  };
}

/** Stone part: faceted, mottled, baked top light. */
export function stone(b: ModelBuilder, geo: THREE.BufferGeometry, color: number, o: PartOpts = {}, sh: ShadeOpts = {}): void {
  b.add(geo, color, { jitter: 0.05, surf: 'stone', faceColor: shade(sh), ...o });
}
/** Weathered wood part. */
export function wood(b: ModelBuilder, geo: THREE.BufferGeometry, color: number, o: PartOpts = {}, sh: ShadeOpts | null = null): void {
  b.add(geo, color, { jitter: 0.06, surf: 'wood', faceColor: sh ? shade({ top: 1.2, under: 0.62, damp: 0.3, ...sh }) : shade({ top: 1.2, under: 0.62, damp: 0.3 }), ...o });
}
/** Dark iron part (shared metal material). */
export function iron(b: ModelBuilder, geo: THREE.BufferGeometry, o: PartOpts = {}, color: number = C.iron): void {
  b.add(geo, color, { jitter: 0.05, surf: 'metal', mat: matMetal, ...o });
}
/** Bone part. */
export function bonePart(b: ModelBuilder, geo: THREE.BufferGeometry, o: PartOpts = {}, color: number = C.bone): void {
  b.add(geo, color, { jitter: 0.03, surf: 'bone', faceColor: shade({ top: 1.08, under: 0.6, damp: 0.25, dampH: 0.12 }), ...o });
}

function done(b: ModelBuilder, name: string, w: number, d: number, colliders: Circle[] = []): Prop {
  return { object: b.build(name), footprint: { w, d }, colliders };
}

function anchorAt(parent: THREE.Object3D, name: string, x: number, y: number, z: number, rotY = 0): THREE.Object3D {
  const a = new THREE.Object3D();
  a.name = name;
  a.position.set(x, y, z);
  a.rotation.y = rotY;
  parent.add(a);
  return a;
}

/** Circles along a wall segment (for colliders). */
export function wallCircles(x0: number, z0: number, x1: number, z1: number, r = 0.5): Circle[] {
  const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / (r * 1.5)));
  const out: Circle[] = [];
  for (let i = 0; i <= n; i++) out.push({ x: x0 + ((x1 - x0) * i) / n, z: z0 + ((z1 - z0) * i) / n, r });
  return out;
}

// ------------------------------------------------------------------ small shared parts

/** Skull resting on y = 0 at the frame origin, looking +z. ~0.24 m. `cheap` for piles. */
export function addSkull(b: ModelBuilder, m: THREE.Matrix4, s = 1, cheap = false, color: number = C.bone): void {
  b.within(m, () => {
    bonePart(b, blob(0.115 * s, { detail: cheap ? 0 : 1, amp: 0.05, seed: 4, scale: [0.94, 0.92, 1.12] }), { p: [0, 0.135 * s, 0], jitter: 0 }, color);
    bonePart(b, cbox(0.13 * s, 0.085 * s, 0.1 * s, 0.02 * s), { p: [0, 0.05 * s, 0.07 * s], jitter: 0 }, tone(color, 0.86));
    for (const k of [-1, 1]) b.add(box(0.05 * s, 0.05 * s, 0.03 * s), C.black, { p: [k * 0.045 * s, 0.125 * s, 0.118 * s], jitter: 0 });
    b.add(box(0.026 * s, 0.04 * s, 0.03 * s), C.black, { p: [0, 0.07 * s, 0.112 * s], jitter: 0 });
    b.add(box(0.1 * s, 0.014 * s, 0.02 * s), tone(color, 0.35), { p: [0, 0.028 * s, 0.116 * s], jitter: 0 });
  });
}

/** Long bone lying along local x on y = 0. */
export function addBone(b: ModelBuilder, m: THREE.Matrix4, len = 0.45, thick = 1, color: number = C.bone): void {
  b.within(m, () => {
    bonePart(b, new THREE.CylinderGeometry(0.022 * thick, 0.026 * thick, len, 5, 1, true).rotateZ(Math.PI / 2), { p: [0, 0.04 * thick, 0], jitter: 0 }, color);
    for (const k of [-1, 1]) bonePart(b, new THREE.IcosahedronGeometry(0.046 * thick, 0), { p: [k * len / 2, 0.04 * thick, 0], s: [1, 0.8, 1.3], jitter: 0 }, color);
  });
}

/** Rib cage half-buried at the frame origin (ribs arch over local x). */
export function addRibs(b: ModelBuilder, m: THREE.Matrix4, n = 4, s = 1, color: number = C.boneOld): void {
  b.within(m, () => {
    for (let i = 0; i < n; i++) {
      const k = i - (n - 1) / 2;
      const rr = (0.2 - Math.abs(k) * 0.03) * s;
      // open arcs whose ends curl in; every third rib is snapped short
      const arc = i % 3 === 1 ? Math.PI * 0.7 : Math.PI * 1.16;
      const g = new THREE.TorusGeometry(rr, 0.027 * s, 4, 7, arc);
      if (i % 3 !== 1) g.rotateZ(-(arc - Math.PI) / 2);
      bonePart(b, g, { p: [0, 0.03 * s, k * 0.12 * s], r: [k * 0.14, 0, 0], jitter: 0 }, color);
    }
    for (let i = 0; i <= n; i++) bonePart(b, new THREE.IcosahedronGeometry(0.046 * s, 0), { p: [0, 0.225 * s, (i - n / 2) * 0.12 * s], s: [1, 0.8, 1.15], jitter: 0 }, tone(color, 0.9));
  });
}

/** Candle with a lit flame; returns nothing, the flame tip is at y + h + 0.06. */
export function addCandle(b: ModelBuilder, x: number, y: number, z: number, h: number, lit = true, rad = 0.04): void {
  b.add(new THREE.CylinderGeometry(rad * 0.9, rad, h, 6), C.wax, { p: [x, y + h / 2, z], jitter: 0.04, faceColor: (c, _n, _f, out) => { out.multiplyScalar(0.72 + 0.4 * smoothstep(y, y + h, c.y)); } });
  b.add(blob(rad * 1.7, { detail: 0, amp: 0.3, seed: Math.round(x * 91 + z * 57) + 3, flatBottom: 0 }), tone(C.wax, 0.8), { p: [x, y, z], s: [1, 0.35, 1], jitter: 0.03 });
  if (lit) b.add(new THREE.OctahedronGeometry(0.036, 0), 0xffffff, { p: [x, y + h + 0.055, z], s: [1, 1.9, 1], mat: propMaterials.flame, jitter: 0 });
  else b.add(box(0.014, 0.03, 0.014), C.black, { p: [x, y + h + 0.012, z], jitter: 0 });
}

/** Runic glyphs as stroke lists in a unit cell: [x0, y0, x1, y1] with x in -0.5..0.5, y in 0..1. */
const GLYPHS: number[][][] = [
  [[0, 0, 0, 1], [0, 1, 0.4, 0.72], [0, 0.56, 0.4, 0.28]],
  [[0, 0, 0, 1], [-0.36, 0.72, 0.36, 0.3]],
  [[-0.32, 1, 0, 0.52], [0.32, 1, 0, 0.52], [0, 0.52, 0, 0]],
  [[-0.32, 0, 0.32, 1], [-0.32, 1, 0.32, 0]],
  [[0, 0, 0, 1], [0, 1, 0.36, 0.74], [0.36, 0.74, 0, 0.5]],
  [[-0.3, 0.5, 0, 1], [0, 1, 0.3, 0.5], [0.3, 0.5, 0, 0], [0, 0, -0.3, 0.5]],
  [[0, 0, 0, 1], [-0.34, 0.62, 0, 1], [0.34, 0.62, 0, 1]],
  [[-0.3, 0, -0.3, 1], [0.3, 0, 0.3, 1], [-0.3, 0.74, 0.3, 0.28]],
  [[0, 0, 0, 1], [-0.34, 0.2, 0.34, 0.2], [-0.2, 0.84, 0.2, 0.84]],
];

/**
 * Carved glowing rune in the current frame: drawn in the local xy plane, standing on y = 0,
 * centred on x = 0, lifted `lift` out of the surface (+z). `size` = glyph height.
 */
export function addRune(b: ModelBuilder, glyph: number, size: number, mat: THREE.Material, stroke = 0.16, lift = 0.012, color = 0xffffff): void {
  const g = GLYPHS[((glyph % GLYPHS.length) + GLYPHS.length) % GLYPHS.length];
  const sw = Math.max(0.04, size * stroke);
  for (const [x0, y0, x1, y1] of g) {
    const dx = (x1 - x0) * size * 0.8, dy = (y1 - y0) * size;
    const L = Math.hypot(dx, dy) + sw * 0.5;
    b.add(box(sw, L, 0.03), color, { p: [((x0 + x1) / 2) * size * 0.8, ((y0 + y1) / 2) * size, lift], r: [0, 0, -Math.atan2(dx, dy)], mat, jitter: 0 });
  }
}

/** Frame (matrix) of a face of a ring column: origin at the face's lower middle, y up the face, z out. */
export function faceFrame(V: THREE.Vector3[][], ring: number, side: number, t = 0): THREE.Matrix4 {
  const n = V[0].length;
  const a = V[ring][side], c = V[ring][(side + 1) % n], d = V[ring + 1][side], e = V[ring + 1][(side + 1) % n];
  const lo = a.clone().add(c).multiplyScalar(0.5), hi = d.clone().add(e).multiplyScalar(0.5);
  const up = hi.clone().sub(lo).normalize();
  const right = a.clone().sub(c).normalize();
  const out = new THREE.Vector3().crossVectors(right, up).normalize();
  right.crossVectors(up, out).normalize();
  const o = lo.clone().lerp(hi, t);
  return new THREE.Matrix4().makeBasis(right, up, out).setPosition(o);
}

/** A few rough stones scattered on the ground inside a ring (r0..r1). */
export function addPebbles(b: ModelBuilder, n: number, r0: number, r1: number, seed: number, size: [number, number] = [0.1, 0.22], color: number = C.ash): void {
  const r = rng(seed * 19 + 2);
  for (let i = 0; i < n; i++) {
    const a = r() * Math.PI * 2, d = range(r, r0, r1), s = range(r, size[0], size[1]);
    stone(b, rockGeo(seed + i, 0), pick(r, [color, tone(color, 0.74), tone(color, 1.22)]), { p: [Math.cos(a) * d, s * 0.3, Math.sin(a) * d], s: [s * range(r, 0.9, 1.4), s * 0.7, s], r: [0, r() * 6, 0], jitter: 0.04 }, { moss: 0.3, damp: 0.3, dampH: 0.1, seed: seed + i });
  }
}

/** Dry grass tuft: a few stiff blades (thick enough to survive the pixel grid). */
export function addTuft(b: ModelBuilder, x: number, z: number, seed: number, h = 0.32, color: number = C.mossDry): void {
  const r = rng(seed * 23 + 9);
  for (let i = 0; i < 4; i++) {
    const a = r() * Math.PI * 2, lean = range(r, 0.12, 0.4), hh = h * range(r, 0.6, 1.1);
    b.add(new THREE.ConeGeometry(0.035, hh, 3), pick(r, [color, tone(color, 0.75), tone(color, 1.2)]), {
      p: [x + Math.cos(a) * 0.05, hh / 2 - 0.02, z + Math.sin(a) * 0.05], r: [Math.cos(a) * lean, r() * 3, -Math.sin(a) * lean], jitter: 0.05, surf: 'foliage',
    });
  }
}

/** Convex polygon in the zy plane ([z, y] pairs) extruded along x from x0 to x1, with end caps. */
export function prismX(poly: [number, number][], x0: number, x1: number): THREE.BufferGeometry {
  const arr: number[] = [];
  const n = poly.length;
  let cz = 0, cy = 0;
  for (const [z, y] of poly) { cz += z / n; cy += y / n; }
  for (let i = 0; i < n; i++) {
    const [z0, y0] = poly[i], [z1, y1] = poly[(i + 1) % n];
    arr.push(x0, y0, z0, x1, y0, z0, x1, y1, z1, x0, y0, z0, x1, y1, z1, x0, y1, z1);
    arr.push(x0, cy, cz, x0, y0, z0, x0, y1, z1);
    arr.push(x1, cy, cz, x1, y1, z1, x1, y0, z0);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  fixWinding(g, new THREE.Vector3((x0 + x1) / 2, cy, cz));
  g.computeVertexNormals();
  return g;
}

const WOODS = [C.wood, 0x4a3e34, C.woodPale, 0x62544a, 0x41372e];
const STONES = [C.ash, C.ashDark, C.ashPale, C.ashWarm, 0x5c5e5c];

/** Moss clump sitting on a ledge or at a foot. */
export function addMoss(b: ModelBuilder, x: number, y: number, z: number, s: number, seed: number, color: number = C.moss): void {
  b.add(blob(s, { detail: 0, amp: 0.3, seed, flatBottom: -s * 0.2 }), color, {
    p: [x, y, z], s: [1.25, 0.55, 1.05], r: [0, seed * 1.7, 0], surf: 'foliage', jitter: 0.1,
    faceColor: (_c, n, _f, out) => { out.multiplyScalar(n.y > 0.4 ? 1.3 : 0.72); },
  });
}

/** Dark zigzag crack painted on a ring column's face between two heights. */
function addCrack(b: ModelBuilder, V: THREE.Vector3[][], rings: Ring[], side: number, y0: number, y1: number, seed: number): void {
  const r = rng(seed * 3 + 1);
  const n = Math.max(2, Math.round((y1 - y0) / 0.3));
  let x = range(r, -0.08, 0.08);
  for (let i = 0; i < n; i++) {
    const nx = x + range(r, 0.06, 0.14) * (i % 2 ? -1 : 1);
    const seg = (y1 - y0) / n;
    b.within(frameAtHeight(V, rings, side, y0 + i * seg), () => {
      b.add(box(0.05, Math.hypot(seg, nx - x) + 0.03, 0.02), 0x161514, { p: [(x + nx) / 2, seg / 2, 0.006], r: [0, 0, -Math.atan2(nx - x, seg)], jitter: 0 });
    });
    x = nx;
  }
}

// ------------------------------------------------------------------ standing stones

function frameAtHeight(V: THREE.Vector3[][], rings: Ring[], side: number, y: number): THREE.Matrix4 {
  let i = 0;
  while (i < rings.length - 2 && rings[i + 1].y <= y) i++;
  return faceFrame(V, i, side, Math.min(1, Math.max(0, (y - rings[i].y) / (rings[i + 1].y - rings[i].y))));
}

/**
 * Menhir. Four silhouettes by seed (needle, broad slab, leaning tooth, hunched); every third seed
 * carries glowing void runes unless `runes` says otherwise.
 */
export function createMenhir(seed = 1, opts: { runes?: boolean; height?: number } = {}): Prop {
  setColorSeed(seed + 3100);
  const r = rng(seed * 13 + 7);
  const b = new ModelBuilder();
  b.aoHeight = 0.9; b.aoStrength = 0.3;
  const kind = ((seed % 4) + 4) % 4;
  const H = opts.height ?? [3.6, 2.8, 3.2, 2.2][kind] * range(r, 0.92, 1.12);
  const runes = opts.runes ?? seed % 3 === 0;
  const sides = 8, N = 8;
  const R0 = [0.54, 0.9, 0.64, 0.78][kind], thin = [0.78, 0.4, 0.6, 0.74][kind];
  const leanX = range(r, -0.06, 0.06) + (kind === 2 ? 0.2 : 0), leanZ = range(r, -0.05, 0.05) - (kind === 3 ? 0.1 : 0);
  const rot = Math.PI / 2 - Math.PI / sides; // face 0 looks +z
  const rings: Ring[] = [];
  for (let i = 0; i <= N; i++) {
    const t = i / N;
    const prof = kind === 0 ? 1 - 0.5 * t ** 1.5 : kind === 1 ? 1 - 0.22 * t ** 2.5 : kind === 2 ? 1 - 0.55 * t ** 1.3 : 1 - 0.3 * t ** 2;
    const bulge = 1 + 0.1 * Math.sin(t * Math.PI);
    rings.push({
      y: -0.2 + t * (H + 0.2), rx: R0 * prof * bulge * range(r, 0.9, 1.1), rz: R0 * thin * prof * bulge * range(r, 0.9, 1.1),
      ox: leanX * t * H + range(r, -0.04, 0.04), oz: leanZ * t * H, rot,
    });
  }
  const V = ringVerts(rings, sides, runes ? 0.03 : 0.06, seed);
  // knock off shoulders with planar cuts (kept off the rune face) and slant the top
  const cut = (n: THREE.Vector3, p: THREE.Vector3) => {
    const d = n.dot(p);
    for (const ring of V) for (const v of ring) { const e = n.dot(v) - d; if (e > 0) v.addScaledVector(n, -e); }
  };
  const axis = (y: number) => new THREE.Vector3(leanX * y, y, leanZ * y);
  const ta = r() * 6.28;
  cut(new THREE.Vector3(Math.cos(ta) * 0.6, 1, Math.sin(ta) * 0.6).normalize(), axis(H * range(r, 0.9, 0.97)));
  const nCuts = [3, 3, 2, 3][kind];
  for (let k = 0; k < nCuts; k++) {
    const a = runes ? Math.PI * range(r, 1.0, 2.0) : r() * Math.PI * 2;
    const hk = H * range(r, 0.4, 0.85);
    const rad = R0 * (1 - 0.35 * (hk / H));
    const n = new THREE.Vector3(Math.cos(a), range(r, 0.2, 0.75), Math.sin(a)).normalize();
    cut(n, axis(hk).add(new THREE.Vector3(Math.cos(a) * rad * range(r, 0.42, 0.72), 0, Math.sin(a) * rad * thin * range(r, 0.42, 0.72))));
  }
  const base = pick(r, [C.ashDark, 0x525456, 0x585a56, C.slate, 0x5e5a54]);
  stone(b, ringGeo(V, true), base, { jitter: 0.08 }, { patch: 1, patchSize: 0.55, lichen: 0.8, moss: 0.6, top: 1.32, damp: 0.6, dampH: H * 0.3, seed });
  // moss on the crown and at the foot, packing stones, dry grass
  const crown = axis(H * 0.93);
  addMoss(b, crown.x + range(r, -0.1, 0.1), crown.y - 0.05, crown.z, R0 * 0.36, seed + 1);
  for (let i = 0; i < 3; i++) { const a = r() * 6.28; addMoss(b, Math.cos(a) * R0 * 1.02, 0.04, Math.sin(a) * R0 * thin * 1.1, range(r, 0.16, 0.26), seed + 2 + i, i % 2 ? C.moss : C.mossDry); }
  addPebbles(b, 4, R0 * 1.0, R0 * 1.6, seed + 5, [0.14, 0.26], base);
  for (let i = 0; i < 3; i++) { const a = r() * 6.28; addTuft(b, Math.cos(a) * R0 * 1.4, Math.sin(a) * R0 * 1.4, seed + i); }
  if (runes) {
    const n = kind === 3 ? 2 : 3;
    const size = kind === 1 ? 0.52 : 0.42;
    for (let i = 0; i < n; i++) {
      b.within(frameAtHeight(V, rings, 0, H * (0.26 + (i * 0.5) / n)), () => addRune(b, seed * 3 + i * 5, size, propMaterials.rune, 0.15, 0.035));
    }
  } else addCrack(b, V, rings, 0, H * range(r, 0.2, 0.35), H * range(r, 0.6, 0.75), seed);
  return done(b, 'menhir', R0 * 2, R0 * 2 * thin + 0.3, [{ x: 0, z: 0, r: R0 * 0.8 }]);
}

/** Lore stone: a carved obelisk on a stepped base; `glow` holds every rune (one mesh) so the game can pulse it. */
export function createLoreStone(seed = 1): Prop & { glow: THREE.Mesh } {
  setColorSeed(seed + 3200);
  const r = rng(seed * 29 + 3);
  const b = new ModelBuilder();
  b.aoHeight = 0.5;
  stone(b, chunk(1.56, 0.32, 1.56, seed, 0.035), C.ashDark, { p: [0, 0.14, 0], r: [0, range(r, -0.12, 0.12), 0] }, { moss: 0.55, seed });
  stone(b, chunk(1.12, 0.3, 1.12, seed + 1, 0.03), C.ash, { p: [0, 0.44, 0], r: [0, range(r, -0.07, 0.07), 0] }, { moss: 0.3, seed: seed + 1, damp: 0 });
  const y0 = 0.58, H = 2.5, q = Math.SQRT2;
  const lean = range(r, -0.03, 0.03);
  const rings: Ring[] = [
    { y: y0, rx: 0.37 * q, rot: Math.PI / 4 },
    { y: y0 + 0.85, rx: 0.335 * q, ox: lean * 0.85, rot: Math.PI / 4 },
    { y: y0 + 1.7, rx: 0.295 * q, ox: lean * 1.7, rot: Math.PI / 4 },
    { y: y0 + H, rx: 0.25 * q, ox: lean * H, rot: Math.PI / 4 },
    { y: y0 + H + 0.02, rx: 0.3 * q, ox: lean * H, rot: Math.PI / 4 },
    { y: y0 + H + 0.14, rx: 0.3 * q, ox: lean * H, rot: Math.PI / 4 },
    { y: y0 + H + 0.56, rx: 0.03, ox: lean * H, rot: Math.PI / 4 },
  ];
  const V = ringVerts(rings, 4, 0.02, seed);
  const shaft = pick(r, [0x5a5852, 0x545660, 0x5e5a50]);
  stone(b, ringGeo(V, true), shaft, { jitter: 0.06 }, { patch: 0.9, patchSize: 0.6, top: 1.25, damp: 0, moss: 0.2, seed: seed + 2 });
  // a knocked-off corner lying at the foot
  stone(b, chunk(0.34, 0.26, 0.3, seed + 4, 0.05), shaft, { p: [0.82, 0.12, 0.62], r: [0.4, 0.9, 0.2] }, { seed: seed + 4 });
  addPebbles(b, 3, 0.9, 1.3, seed + 9, [0.1, 0.18]);
  const out = done(b, 'lore-stone', 1.6, 1.6, [{ x: 0, z: 0, r: 0.8 }]);
  // runes: three per face, all four faces, in one mesh
  const gb = new ModelBuilder();
  gb.aoHeight = 0;
  for (let f = 0; f < 4; f++) for (let i = 0; i < 3; i++) {
    gb.within(frameAtHeight(V, rings, f, y0 + 0.42 + i * 0.66), () => addRune(gb, seed * 7 + f * 3 + i, 0.4 - i * 0.03, propMaterials.lore, 0.18, 0.02));
  }
  const glow = gb.build('lore-glow').children[0] as THREE.Mesh;
  glow.castShadow = false;
  glow.name = 'lore-glow';
  out.object.add(glow);
  return { ...out, glow };
}

// ------------------------------------------------------------------ graves & digging

/** Earth colours in three steps (dark wet, base, pale dry clods) from position noise. */
function earthTones(seed: number, base: number, wet = 0.72, dry = 1.32): NonNullable<PartOpts['faceColor']> {
  return (c, n, _f, out) => {
    const v = noise3(c.x * 3.1 + seed, c.y * 4, c.z * 3.1 + seed * 2.3, seed);
    out.multiplyScalar(v > 0.62 ? dry : v < 0.38 ? wet : 1);
    if (n.y < 0.45) out.multiplyScalar(0.8);
    void base;
  };
}

function addClods(b: ModelBuilder, n: number, rx: number, rz: number, seed: number, color: number, y = 0.04, size: [number, number] = [0.05, 0.11]): void {
  const r = rng(seed * 41 + 7);
  for (let i = 0; i < n; i++) {
    const a = r() * 6.28, d = Math.sqrt(r());
    const s = range(r, size[0], size[1]);
    b.add(new THREE.IcosahedronGeometry(s, 0), pick(r, [color, tone(color, 0.75), tone(color, 1.3)]), {
      p: [Math.cos(a) * d * rx, y + s * 0.4, Math.sin(a) * d * rz], s: [1.2, 0.7, 1], r: [r() * 3, r() * 3, 0], surf: 'dirt', jitter: 0.06,
    });
  }
}

/** Lone grave with a leaning marker. Three kinds by seed: lashed wooden cross, rough headstone, a sword with a helm. */
export function createLoneGrave(seed = 1): Prop {
  setColorSeed(seed + 3300);
  const r = rng(seed * 17 + 1);
  const b = new ModelBuilder();
  b.aoHeight = 0.3;
  const kind = ((seed % 3) + 3) % 3;
  // the mound, heaped long ago and sunk a little
  b.add(moundGeo(0.56, 1.02, 0.27, seed, 10, 3, 0.3, 0.25), C.earth, { p: [0, 0, 0.35], surf: 'dirt', jitter: 0.04, faceColor: earthTones(seed, C.earth, 0.75, 1.25) });
  // border stones, a few missing
  for (let i = 0; i < 11; i++) {
    if (r() < 0.22) continue;
    const a = (i / 11) * Math.PI * 2 + 0.2;
    const s = range(r, 0.11, 0.19);
    stone(b, rockGeo(seed + i, 0), pick(r, STONES), { p: [Math.cos(a) * 0.62, s * 0.35, 0.35 + Math.sin(a) * 1.1], s: [s * 1.3, s * 0.8, s], r: [0, r() * 6, 0] }, { moss: 0.4, damp: 0.3, dampH: 0.1, seed: seed + i });
  }
  const mz = -0.82;
  const tilt: V3 = [range(r, -0.2, -0.05), range(r, -0.25, 0.25), range(r, -0.2, 0.2)];
  b.within(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...tilt)).setPosition(0, 0, mz), () => {
    if (kind === 0) {
      wood(b, bar(0.15, 1.75, 0.08, 0.02), C.woodPale, { p: [0, 0.72, 0] }, { seed });
      wood(b, barX(0.86, 0.14, 0.07, 0.02), 0x6c5c4a, { p: [0.03, 1.12, 0.07], r: [0, 0, 0.09] }, { seed: seed + 1 });
      b.add(cbox(0.2, 0.13, 0.2, 0.03), C.rope, { p: [0, 1.12, 0.035], surf: 'cloth', jitter: 0.05 });
      b.add(tatter(0.16, 0.62, seed, { nx: 2, ny: 4, torn: 0.3, fold: 0.05 }), C.ragRed, { p: [0.3, 1.1, 0.12], r: [0, 0.3, 0.12], mat: matCloth, surf: 'cloth', jitter: 0.06 });
    } else if (kind === 1) {
      const sv = ringVerts([{ y: -0.15, rx: 0.36, rz: 0.11 }, { y: 0.55, rx: 0.34, rz: 0.1 }, { y: 0.88, rx: 0.27, rz: 0.09 }, { y: 1.02, rx: 0.12, rz: 0.07 }], 6, 0.06, seed);
      stone(b, ringGeo(sv, true), pick(r, [C.ash, C.ashWarm, 0x66645c]), { jitter: 0.06 }, { patch: 1, patchSize: 0.35, moss: 0.5, damp: 0.5, dampH: 0.4, seed });
      for (const [yy, w] of [[0.72, 0.3], [0.58, 0.38], [0.44, 0.24]] as const) b.add(box(w, 0.05, 0.03), 0x1e1d1a, { p: [0, yy, 0.105], jitter: 0 });
    } else {
      iron(b, bar(0.1, 1.0, 0.035, 0.012), { p: [0, 0.42, 0] }, 0x7c7a72);
      iron(b, box(0.05, 0.5, 0.04), { p: [0.01, 0.3, 0] }, C.rust);
      iron(b, barX(0.4, 0.07, 0.07, 0.014), { p: [0, 0.93, 0] }, 0x5a4a3a);
      wood(b, bar(0.06, 0.24, 0.06, 0.012), C.woodDark, { p: [0, 1.07, 0] });
      iron(b, new THREE.IcosahedronGeometry(0.055, 0), { p: [0, 1.21, 0] }, C.brass);
      // dented helm hung on the hilt
      iron(b, lathe([[0.2, -0.03], [0.18, 0.0], [0.175, 0.16], [0.125, 0.27], [0.0, 0.31]], 8), { p: [0.02, 1.02, 0.02], r: [0.25, 0.4, -0.2] }, 0x77756c);
      b.add(box(0.22, 0.045, 0.03), C.black, { p: [0.02, 1.12, 0.17], r: [0.25, 0.4, -0.2], jitter: 0 });
    }
  });
  // what was left for the dead: a bowl, a candle stub, dry stalks
  b.add(lathe([[0.0, 0.0], [0.09, 0.0], [0.13, 0.07], [0.12, 0.08], [0.08, 0.03], [0.0, 0.03]], 7), C.clay, { p: [0.28, 0.02, -0.5], jitter: 0.05, faceColor: shade({ top: 1.1, damp: 0 }) });
  addCandle(b, -0.3, 0.02, -0.52, 0.09, false, 0.035);
  for (let i = 0; i < 3; i++) addTuft(b, range(r, -0.7, 0.7), range(r, -1.0, 1.4), seed * 3 + i, 0.3);
  return done(b, 'lone-grave', 1.5, 2.9, [{ x: 0, z: mz, r: 0.3 }]);
}

/** Dig mound: a low heap of fresh soft earth that marks a place to dig (walkable, no collider). */
export function createDigMound(seed = 1): Prop {
  setColorSeed(seed + 3400);
  const r = rng(seed * 11 + 5);
  const b = new ModelBuilder();
  b.aoHeight = 0;
  b.add(moundGeo(0.66, 0.54, 0.2, seed, 11, 3, 0.4, 0.1), C.earthFresh, { r: [0, r() * 6, 0], surf: 'dirt', jitter: 0.05, faceColor: earthTones(seed, C.earthFresh, 0.68, 1.4) });
  addClods(b, 9, 0.6, 0.5, seed, C.earthPale, 0.05, [0.045, 0.1]);
  // a root end and a flat stone turned up by whoever buried it
  wood(b, pole([-0.2, 0.08, 0.18], [0.12, 0.2, 0.34], 0.03, 0.018, 5), C.woodDark, { surf: 'bark' });
  stone(b, rockGeo(seed + 3, 0), C.ash, { p: [0.36, 0.05, -0.22], s: [0.16, 0.07, 0.12], r: [0, r() * 3, 0.2], surf: 'rock' }, { seed });
  return done(b, 'dig-mound', 1.3, 1.1);
}

/** Dug hole with its spoil heap (what a dig mound turns into). */
export function createDugHole(seed = 1): Prop {
  setColorSeed(seed + 3500);
  const r = rng(seed * 11 + 6);
  const b = new ModelBuilder();
  b.aoHeight = 0;
  const pit = lathe([[0.98, -0.03], [0.76, 0.14], [0.6, 0.19], [0.47, 0.08], [0.36, 0.025], [0.0, 0.025]], 11);
  jitterVerts(pit, [0.03, 0.012, 0.03], seed);
  const dark = new THREE.Color(0x070605);
  b.add(pit, C.earthFresh, {
    surf: 'dirt', jitter: 0.05,
    faceColor: (c, _n, _f, out) => {
      const d = Math.hypot(c.x, c.z);
      const v = noise3(c.x * 4 + seed, 0, c.z * 4, seed);
      out.multiplyScalar(v > 0.6 ? 1.3 : v < 0.4 ? 0.75 : 1);
      out.lerp(dark, 1 - smoothstep(0.4, 0.62, d));
    },
  });
  b.add(moundGeo(0.6, 0.48, 0.34, seed + 1, 10, 3, 0.4, 0.05), C.earthFresh, { p: [1.02, 0, 0.18], r: [0, 0.6, 0], surf: 'dirt', jitter: 0.05, faceColor: earthTones(seed + 1, C.earthFresh, 0.7, 1.38) });
  b.within(placeY(1.02, 0.08, 0.18), () => addClods(b, 7, 0.5, 0.4, seed + 2, C.earthPale, 0.05));
  addClods(b, 5, 0.9, 0.9, seed + 3, C.earthFresh, 0.02);
  void r;
  return done(b, 'dug-hole', 2.2, 1.6);
}

export type CacheKind = 'wood' | 'iron' | 'reliquary';

/** Shared chest maker: body + hinged lid (lid.rotation.x < 0 opens, like createChest). */
function chest(kind: CacheKind, W: number, H: number, D: number, seed: number, name: string, dirt = false): Prop & { lid: THREE.Object3D } {
  setColorSeed(seed + 3600);
  const r = rng(seed * 7 + 2);
  const b = new ModelBuilder();
  b.aoHeight = 0.12; b.aoStrength = 0.3;
  const body = kind === 'wood' ? 0x43382e : kind === 'iron' ? 0x2e2824 : 0x2a2226;
  const lock = kind === 'iron' ? C.brass : 0x8a8274;
  const metal = kind === 'reliquary' ? C.gold : kind === 'iron' ? 0x4a4743 : mixHex(C.iron, C.rust, 0.35);
  const planks: NonNullable<PartOpts['faceColor']> = (c, n, _f, out) => {
    if (Math.abs(n.y) < 0.5) out.multiplyScalar(Math.floor((c.y + 1) / (H / 3)) % 2 ? 0.8 : 1.06);
    if (n.y > 0.5) out.multiplyScalar(1.15);
  };
  b.add(cbox(W, H, D, 0.025), body, { p: [0, H / 2, 0], surf: 'wood', jitter: 0.04, faceColor: planks });
  const strapX = kind === 'iron' ? [-W * 0.34, 0, W * 0.34] : [-W * 0.3, W * 0.3];
  if (kind !== 'reliquary') {
    for (const x of strapX) iron(b, cbox(0.08, H + 0.02, D + 0.035, 0.012), { p: [x, H / 2, 0] }, metal);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) iron(b, cbox(0.1, 0.12, 0.1, 0.015), { p: [sx * (W / 2 - 0.035), 0.06, sz * (D / 2 - 0.035)] }, tone(metal, 1.25));
    if (kind === 'iron') {
      iron(b, cbox(W + 0.03, 0.07, D + 0.03, 0.012), { p: [0, H - 0.05, 0] }, metal);
      for (const x of strapX) for (const y of [0.12, H - 0.15]) iron(b, new THREE.OctahedronGeometry(0.035, 0), { p: [x, y, D / 2 + 0.03] }, 0x8a8880);
    }
    if (kind === 'iron') iron(b, cbox(0.17, 0.2, 0.05, 0.012), { p: [0, H - 0.1, D / 2 + 0.02] }, lock);
    else iron(b, cbox(0.13, 0.13, 0.05, 0.012), { p: [0, H - 0.085, D / 2 + 0.02] }, lock);
    b.add(box(0.035, 0.06, 0.02), C.black, { p: [0, H - 0.1, D / 2 + 0.045], jitter: 0 });
  } else {
    // gilded frame, feet and a violet stone
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      iron(b, bar(0.06, H, 0.06, 0.012), { p: [sx * (W / 2 - 0.01), H / 2, sz * (D / 2 - 0.01)] }, metal);
      iron(b, new THREE.IcosahedronGeometry(0.06, 0), { p: [sx * (W / 2 - 0.02), 0.02, sz * (D / 2 - 0.02)] }, tone(metal, 0.8));
    }
    for (const y of [0.04, H - 0.035]) {
      for (const sz of [-1, 1]) iron(b, barX(W, 0.06, 0.05, 0.012), { p: [0, y, sz * (D / 2)] }, metal);
      for (const sx of [-1, 1]) iron(b, barZ(D, 0.05, 0.06, 0.012), { p: [sx * (W / 2), y, 0] }, metal);
    }
    iron(b, new THREE.CylinderGeometry(0.1, 0.1, 0.03, 8).rotateX(Math.PI / 2), { p: [0, H / 2, D / 2 + 0.012] }, metal);
    b.add(new THREE.OctahedronGeometry(0.06, 0), 0xffffff, { p: [0, H / 2, D / 2 + 0.03], s: [1, 1, 0.5], mat: propMaterials.rune, jitter: 0 });
    for (const sx of [-1, 1]) b.add(box(0.05, H * 0.5, 0.02), tone(metal, 0.9), { p: [sx * W * 0.3, H / 2, D / 2 + 0.008], mat: matMetal, surf: 'metal', jitter: 0 });
  }
  const out = done(b, name, W, D, [{ x: 0, z: 0, r: Math.max(W, D) * 0.45 }]);

  // lid, authored from the hinge (back top edge): spans z 0..D
  const lb = new ModelBuilder();
  lb.aoHeight = 0;
  const lidCol = kind === 'wood' ? 0x56483b : kind === 'iron' ? 0x3a322c : 0x30262a;
  const arch = (h: number, grow = 0): [number, number][] => {
    if (kind === 'reliquary') return [[-grow, 0], [D + grow, 0], [D + grow, 0.05], [D / 2, h + grow], [-grow, 0.05]];
    const pts: [number, number][] = [[-grow, 0], [D + grow, 0]];
    for (let i = 0; i <= 5; i++) { const a = (i / 5) * Math.PI; pts.push([D / 2 + Math.cos(a) * (D / 2 + grow), 0.04 + Math.sin(a) * (h + grow)]); }
    return pts;
  };
  const lh = kind === 'wood' ? H * 0.3 : kind === 'iron' ? H * 0.42 : H * 0.62;
  lb.add(prismX(arch(lh), -W / 2, W / 2), lidCol, {
    surf: 'wood', jitter: 0.04,
    faceColor: (c, n, _f, out) => { if (Math.abs(n.x) < 0.5) out.multiplyScalar(Math.floor((c.x + 2) / (W / 5)) % 2 ? 0.82 : 1.08); if (n.y > 0.6) out.multiplyScalar(1.12); },
  });
  if (kind !== 'reliquary') {
    for (const x of strapX) lb.add(prismX(arch(lh, 0.018), x - 0.04, x + 0.04), metal, { mat: matMetal, surf: 'metal', jitter: 0.04 });
    lb.add(kind === 'iron' ? cbox(0.13, 0.12, 0.05, 0.012) : cbox(0.09, 0.1, 0.05, 0.012), lock, { p: [0, 0.02, D + 0.02], mat: matMetal, surf: 'metal' });
  } else {
    lb.add(barX(W + 0.04, 0.06, 0.06, 0.012), metal, { p: [0, lh, D / 2], mat: matMetal, surf: 'metal' });
    for (const x of [-W / 2, 0, W / 2]) lb.add(new THREE.OctahedronGeometry(0.055, 0), metal, { p: [x * 0.96, lh + 0.07, D / 2], s: [1, 1.5, 1], mat: matMetal, surf: 'metal' });
    for (const sx of [-1, 1]) lb.add(prismX(arch(lh, 0.012), sx * (W / 2) - 0.03, sx * (W / 2) + 0.03), metal, { mat: matMetal, surf: 'metal', jitter: 0.03 });
    for (const z of [0.0, D]) lb.add(barX(W, 0.05, 0.05, 0.012), metal, { p: [0, 0.03, z], mat: matMetal, surf: 'metal' });
  }
  if (dirt) for (let i = 0; i < 4; i++) lb.add(new THREE.IcosahedronGeometry(range(r, 0.04, 0.07), 0), pick(r, [C.earthFresh, C.earthPale]), { p: [range(r, -W * 0.4, W * 0.4), lh * 0.8, range(r, D * 0.2, D * 0.8)], s: [1.3, 0.6, 1], surf: 'dirt', jitter: 0.06 });
  const lid = lb.build(name + '-lid');
  lid.position.set(0, H, -D / 2);
  out.object.add(lid);
  return { ...out, lid };
}

/** Hidden cache chest: plain wood, iron-bound, or an ornate gilded reliquary. `lid.rotation.x < 0` opens it. */
export function createCacheChest(kind: CacheKind = 'wood', seed = 1): Prop & { lid: THREE.Object3D } {
  return kind === 'wood' ? chest('wood', 0.86, 0.46, 0.54, seed, 'cache-wood')
    : kind === 'iron' ? chest('iron', 0.98, 0.54, 0.6, seed, 'cache-iron')
    : chest('reliquary', 0.8, 0.42, 0.5, seed, 'cache-reliquary');
}

/** Small chest just dug out: sits askew in its own scrape of earth. */
export function createBuriedChest(seed = 1): Prop & { lid: THREE.Object3D } {
  const c = chest('wood', 0.62, 0.36, 0.42, seed + 50, 'buried-chest', true);
  const inner = new THREE.Group();
  inner.name = 'buried-chest-body';
  for (const ch of [...c.object.children]) inner.add(ch);
  inner.rotation.set(0.1, 0.25, -0.12);
  inner.position.y = -0.07;
  c.object.add(inner);
  const b = new ModelBuilder();
  b.aoHeight = 0;
  const ring = lathe([[0.82, -0.03], [0.66, 0.07], [0.5, 0.11], [0.34, 0.0]], 10);
  jitterVerts(ring, [0.03, 0.015, 0.03], seed);
  b.add(ring, C.earthFresh, { surf: 'dirt', jitter: 0.05, faceColor: earthTones(seed, C.earthFresh, 0.7, 1.35) });
  addClods(b, 6, 0.7, 0.7, seed, C.earthPale, 0.03);
  for (const m of b.build('buried-chest-earth').children.slice()) c.object.add(m);
  return { ...c, footprint: { w: 1.5, d: 1.5 } };
}

/** Bone pile: old bones heaped where something fed, or where someone tidied a battlefield. */
export function createBonePile(seed = 1): Prop {
  setColorSeed(seed + 3700);
  const r = rng(seed * 23 + 9);
  const b = new ModelBuilder();
  b.aoHeight = 0.25; b.aoStrength = 0.35;
  b.add(moundGeo(0.75, 0.62, 0.3, seed, 9, 3, 0.35, 0.2), 0x3a352c, { surf: 'dirt', jitter: 0.05, faceColor: earthTones(seed, 0x3a352c, 0.7, 1.2) });
  for (let i = 0; i < 10; i++) {
    const a = r() * 6.28, d = range(r, 0.05, 0.6);
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, r() * 6.28, range(r, -0.5, 0.5))).setPosition(Math.cos(a) * d, 0.3 * (1 - d / 0.75) + 0.02, Math.sin(a) * d * 0.8);
    addBone(b, m, range(r, 0.32, 0.55), range(r, 1, 1.35), pick(r, [C.bone, C.boneOld, tone(C.boneOld, 0.8)]));
  }
  addSkull(b, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.2, range(r, -0.6, 0.6), 0.1)).setPosition(0.05, 0.3, 0.12), 1.05);
  addSkull(b, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.5, 2.2, 1.2)).setPosition(-0.42, 0.14, 0.3), 0.95, true, C.boneOld);
  addSkull(b, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.3, -1.4, -0.6)).setPosition(0.5, 0.1, -0.25), 0.95, true, tone(C.boneOld, 0.85));
  addRibs(b, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.3, 0.8, 0.2)).setPosition(-0.2, 0.2, -0.3), 4, 1.1);
  return done(b, 'bone-pile', 1.6, 1.4, [{ x: 0, z: 0, r: 0.55 }]);
}

// ------------------------------------------------------------------ gallows & gibbet

/** Thick rope along a path. */
function ropeGeo(path: V3[], rad = 0.025): THREE.BufferGeometry {
  return sweep(path, rad, 5);
}

/** Gallows on a plank platform: open trapdoor, an empty noose and a rope someone cut. */
export function createGallows(seed = 1): Prop {
  setColorSeed(seed + 3800);
  const r = rng(seed * 5 + 3);
  const b = new ModelBuilder();
  b.aoHeight = 0.9; b.aoStrength = 0.3;
  const DW = 2.9, DD = 2.4, DY = 1.05;
  const w = () => pick(r, WOODS);
  // platform legs, rails under the deck and cross braces
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    wood(b, bar(0.2, DY + 0.1, 0.2, 0.03), w(), { p: [sx * (DW / 2 - 0.14), (DY + 0.1) / 2 - 0.08, sz * (DD / 2 - 0.14)], r: [range(r, -0.03, 0.03), 0, range(r, -0.03, 0.03)] });
  }
  for (const sz of [-1, 1]) {
    wood(b, barX(DW, 0.16, 0.12, 0.025), C.woodDark, { p: [0, DY - 0.16, sz * (DD / 2 - 0.14)] });
    wood(b, beam([-DW / 2 + 0.2, 0.12, sz * (DD / 2 - 0.2)], [DW / 2 - 0.2, DY - 0.25, sz * (DD / 2 - 0.2)], 0.1, 0.06), 0x4e3c2e);
  }
  for (const sx of [-1, 1]) wood(b, barZ(DD, 0.12, 0.16, 0.025), C.woodDark, { p: [sx * (DW / 2 - 0.14), DY - 0.16, 0] });
  // deck planks along x, cut around the trapdoor
  const hx0 = 0.15, hx1 = 1.05, hz = 0.44;
  const n = 8, pw = DD / n;
  for (let i = 0; i < n; i++) {
    const z = -DD / 2 + (i + 0.5) * pw;
    const col = i % 2 ? C.wood : C.woodPale;
    const y = DY + range(r, -0.012, 0.012);
    if (Math.abs(z) < hz) {
      wood(b, barX(hx0 + DW / 2, 0.07, pw - 0.025, 0.015), col, { p: [(hx0 - DW / 2) / 2, y, z] });
      wood(b, barX(DW / 2 - hx1, 0.07, pw - 0.025, 0.015), col, { p: [(hx1 + DW / 2) / 2, y, z] });
    } else wood(b, barX(DW + range(r, -0.08, 0.1), 0.07, pw - 0.025, 0.015), col, { p: [range(r, -0.03, 0.03), y, z], r: [0, range(r, -0.012, 0.012), 0] });
  }
  // the hole below is dark; the trap hangs open from its hinge side
  b.add(box(hx1 - hx0, 0.02, hz * 2), C.black, { p: [(hx0 + hx1) / 2, DY - 0.05, 0], jitter: 0 });
  wood(b, cbox(0.07, 0.86, hz * 2 - 0.06, 0.015), C.woodDark, { p: [hx0 + 0.06, DY - 0.47, 0], r: [0, 0, 0.12] });
  // upright, cross beam and braces
  const px = -1.0;
  wood(b, bar(0.27, 4.75, 0.27, 0.04), C.wood, { p: [px, 2.3, 0], r: [0, 0.1, 0.012] }, { dampH: 1.2, damp: 0.35 });
  wood(b, barX(2.7, 0.23, 0.23, 0.035), 0x4e3c2e, { p: [px + 1.05, 4.5, 0] });
  wood(b, beam([px, 3.45, 0], [px + 1.0, 4.42, 0], 0.15, 0.13), C.woodPale);
  wood(b, beam([px, 2.9, -0.02], [px, DY + 0.05, -DD / 2 + 0.2], 0.14, 0.12), C.woodPale);
  iron(b, cbox(0.33, 0.1, 0.33, 0.015), { p: [px, 4.32, 0] }, mixHex(C.iron, C.rust, 0.4));
  // the noose
  const rx = px + 1.85;
  b.add(cbox(0.13, 0.3, 0.3, 0.03), C.rope, { p: [rx, 4.5, 0], surf: 'cloth', jitter: 0.06 });
  b.add(ropeGeo([[rx, 4.36, 0], [rx + 0.01, 3.9, 0.01], [rx, 3.52, 0]]), C.rope, { surf: 'cloth', jitter: 0.06 });
  b.add(new THREE.CylinderGeometry(0.05, 0.05, 0.26, 6), tone(C.rope, 0.85), { p: [rx, 3.42, 0], surf: 'cloth', jitter: 0.08 });
  b.add(new THREE.TorusGeometry(0.17, 0.026, 5, 10), C.rope, { p: [rx, 3.13, 0], r: [0, 0.5, 0], s: [0.85, 1.1, 1], surf: 'cloth', jitter: 0.06 });
  // a second rope, cut short and frayed
  const cx2 = px + 1.2;
  b.add(cbox(0.12, 0.29, 0.29, 0.03), tone(C.rope, 0.8), { p: [cx2, 4.5, 0], surf: 'cloth', jitter: 0.06 });
  b.add(ropeGeo([[cx2, 4.36, 0], [cx2 + 0.02, 4.1, 0], [cx2 - 0.02, 3.86, 0.02]]), tone(C.rope, 0.8), { surf: 'cloth', jitter: 0.06 });
  b.add(new THREE.ConeGeometry(0.05, 0.14, 5), C.ragPale, { p: [cx2 - 0.02, 3.8, 0.02], r: [Math.PI, 0, 0], surf: 'cloth', jitter: 0.08 });
  // steps up the side
  const sx0 = DW / 2 + 0.05;
  for (const sz of [-1, 1]) wood(b, beam([sx0, DY - 0.1, sz * 0.5], [sx0 + 1.15, 0.05, sz * 0.5], 0.1, 0.2), C.woodDark);
  for (let i = 0; i < 4; i++) wood(b, barZ(1.16, 0.3, 0.07, 0.015), i % 2 ? C.woodPale : C.wood, { p: [sx0 + 0.16 + i * 0.28, DY - 0.2 - i * 0.24, 0], r: [0, range(r, -0.03, 0.03), 0] });
  // verdict board nailed to the post, and what fell through the trap
  wood(b, cbox(0.62, 0.4, 0.06, 0.015), C.woodPale, { p: [px + 0.05, 2.05, 0.17], r: [0, 0.1, range(r, -0.08, 0.08)] });
  for (const [yy, ww] of [[2.14, 0.4], [2.03, 0.46], [1.93, 0.3]] as const) b.add(box(ww, 0.045, 0.02), 0x1c1815, { p: [px + 0.05, yy, 0.205], r: [0, 0.1, 0], jitter: 0 });
  addSkull(b, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.2, 0.9, 0.5)).setPosition(0.55, 0.0, 0.3), 1, true, C.boneOld);
  addBone(b, placeY(0.2, 0, -0.35, 0.7), 0.42, 1.1, C.boneOld);
  addBone(b, placeY(0.9, 0, -0.1, 2.1), 0.36, 1.1, C.boneOld);
  for (let i = 0; i < 4; i++) addTuft(b, range(r, -1.6, 1.6), (i % 2 ? 1 : -1) * (DD / 2 + 0.15), seed + i, 0.36);
  return done(b, 'gallows', DW + 1.3, DD + 0.2, [
    { x: -0.7, z: -0.55, r: 0.85 }, { x: 0.7, z: -0.55, r: 0.85 }, { x: -0.7, z: 0.55, r: 0.85 }, { x: 0.7, z: 0.55, r: 0.85 }, { x: 2.05, z: 0, r: 0.6 },
  ]);
}

/** Gibbet: an iron cage on a leaning post, its tenant long past complaining. */
export function createGibbet(seed = 1): Prop {
  setColorSeed(seed + 3900);
  const r = rng(seed * 5 + 9);
  const b = new ModelBuilder();
  b.aoHeight = 0.7; b.aoStrength = 0.3;
  const px = -0.7, lean = range(r, 0.03, 0.07);
  // cairn holding the post
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2, s = range(r, 0.26, 0.4);
    stone(b, rockGeo(seed + i, 0), pick(r, [C.ash, C.ashDark, 0x5c5e5c, tone(C.ash, 1.2)]), { p: [px + Math.cos(a) * 0.42, s * 0.45, Math.sin(a) * 0.42], s: [s * 1.2, s * 0.8, s], r: [0, r() * 6, 0] }, { moss: 0.35, seed: seed + i });
  }
  const top: V3 = [px + lean * 5.1, 5.1, 0];
  wood(b, beam([px, -0.1, 0], top, 0.26, 0.26, 0.04), C.wood, {}, { dampH: 1.4, damp: 0.4 });
  const ay = 4.72, ax0 = px + lean * ay - 0.35, ax1 = ax0 + 2.15;
  wood(b, barX(ax1 - ax0, 0.2, 0.2, 0.035), 0x4e3c2e, { p: [(ax0 + ax1) / 2, ay, 0], r: [0, 0, -0.03] });
  wood(b, beam([px + lean * 3.7, 3.7, 0], [ax0 + 1.25, ay - 0.08, 0], 0.14, 0.12), C.woodPale);
  iron(b, cbox(0.32, 0.12, 0.32, 0.02), { p: [px + lean * 4.55, 4.55, 0] }, mixHex(C.iron, C.rust, 0.5));
  // chain
  const cx = ax1 - 0.28, cTop = ay - 0.12;
  iron(b, cbox(0.1, 0.26, 0.26, 0.02), { p: [cx, ay - 0.02, 0] });
  for (let i = 0; i < 5; i++) iron(b, cbox(0.07, 0.15, 0.03, 0.012), { p: [cx, cTop - 0.06 - i * 0.11, 0], r: [0, i % 2 ? Math.PI / 2 : 0, 0] }, i % 2 ? 0x45423e : C.iron);
  // cage: bulging bars, three hoops, cap straps, floor plate
  const y1 = cTop - 0.72, y0 = y1 - 1.62, ym = (y0 + y1) / 2;
  const cage = mixHex(C.iron, C.rust, 0.3);
  const R = (t: number) => 0.27 + 0.13 * Math.sin(t * Math.PI);
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2 + 0.2;
    const pt = (t: number): V3 => [cx + Math.cos(a) * R(t), y0 + t * (y1 - y0), Math.sin(a) * R(t)];
    iron(b, beam(pt(0), pt(0.5), 0.045, 0.045, 0.01, false), {}, cage);
    iron(b, beam(pt(0.5), pt(1), 0.045, 0.045, 0.01, false), {}, cage);
    if (i % 2 === 0) iron(b, beam(pt(1), [cx, y1 + 0.42, 0], 0.045, 0.045, 0.01, false), {}, cage);
  }
  for (const [yy, rr] of [[y0, R(0)], [ym, R(0.5)], [y1, R(1)]] as const) iron(b, new THREE.TorusGeometry(rr + 0.01, 0.028, 4, 10).rotateX(Math.PI / 2), { p: [cx, yy, 0] }, tone(cage, 0.85));
  iron(b, new THREE.CylinderGeometry(R(0), R(0) - 0.03, 0.05, 8), { p: [cx, y0 - 0.02, 0] }, tone(cage, 0.8));
  iron(b, new THREE.TorusGeometry(0.07, 0.022, 4, 8), { p: [cx, y1 + 0.47, 0] }, C.iron);
  // the tenant
  addSkull(b, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.5, 0.5, 0.2)).setPosition(cx - 0.02, y0 + 0.86, 0.06), 1, false, C.boneOld);
  addRibs(b, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.PI / 2 - 0.25, 0.3, 0)).setPosition(cx, y0 + 0.5, 0.02), 3, 1.0);
  addBone(b, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, 0, -1.35)).setPosition(cx + 0.12, y0 - 0.12, 0.1), 0.5, 1.1, C.boneOld);
  b.add(tatter(0.34, 0.8, seed, { nx: 3, ny: 4, torn: 0.5, fold: 0.07 }), C.rag, { p: [cx - 0.05, y0 + 0.42, 0.3], r: [0.15, 0.2, 0], mat: matCloth, surf: 'cloth', jitter: 0.07 });
  // warning board
  wood(b, cbox(0.7, 0.34, 0.06, 0.015), C.woodPale, { p: [px + lean * 1.8 + 0.02, 1.8, 0.17], r: [0, 0, range(r, -0.12, 0.12)] });
  for (const [yy, ww] of [[1.87, 0.46], [1.76, 0.36]] as const) b.add(box(ww, 0.045, 0.02), 0x1c1815, { p: [px + lean * 1.8 + 0.02, yy, 0.205], jitter: 0 });
  for (let i = 0; i < 3; i++) addTuft(b, px + range(r, -0.9, 0.9), range(r, -0.8, 0.8), seed + i, 0.36);
  return done(b, 'gibbet', 2.9, 1.3, [{ x: px, z: 0, r: 0.6 }]);
}

// ------------------------------------------------------------------ ruined masonry

export interface WallSpec {
  /** length along local x (centred), thickness along z */
  len: number; t?: number;
  bw?: number; bh?: number;
  /** wall height (m) at local x: the ragged top */
  height: (x: number) => number;
  /** openings: x0, x1, y0, y1 */
  holes?: [number, number, number, number][];
  seed: number;
  cols?: readonly number[];
  shade?: ShadeOpts;
}

/**
 * Ruined wall of separate blocks in running bond (local x, standing on y = 0): a few blocks are
 * strongly darker or lighter, joints are dark gaps over a black core, the top is ragged.
 */
export function blockWall(b: ModelBuilder, o: WallSpec): void {
  const r = rng(o.seed * 37 + 11);
  const t = o.t ?? 0.58, bw = o.bw ?? 0.64, bh = o.bh ?? 0.35;
  const cols = o.cols ?? WALLS;
  const holes = o.holes ?? [];
  const inHole = (x: number, y: number) => holes.some(([x0, x1, y0, y1]) => x > x0 && x < x1 && y > y0 && y < y1);
  let maxH = 0;
  for (let i = 0; i <= 24; i++) maxH = Math.max(maxH, o.height(-o.len / 2 + (o.len * i) / 24));
  const rows = Math.ceil(maxH / bh);
  for (let j = 0; j < rows; j++) {
    const y = j * bh;
    let x = -o.len / 2 - (j % 2 ? bw * range(r, 0.4, 0.6) : 0);
    while (x < o.len / 2 - 0.05) {
      const w = bw * range(r, 0.78, 1.28);
      const x0 = Math.max(x, -o.len / 2), x1 = Math.min(x + w, o.len / 2);
      x += w;
      if (x1 - x0 < 0.2) continue;
      const xc = (x0 + x1) / 2, yc = y + bh / 2;
      if (yc > o.height(xc) || inHole(xc, yc)) continue;
      const f = blockTone(r, xc + o.seed * 9, yc);
      const g = box(x1 - x0 - 0.04, bh - 0.04, t + range(r, -0.05, 0.08));
      jitterVerts(g, 0.016, o.seed * 131 + j * 31 + Math.round(xc * 20));
      stone(b, g, tone(pick(r, cols), f), { p: [xc, yc, range(r, -0.025, 0.025)], jitter: 0.03 }, { seed: o.seed + j * 7 + Math.round(xc * 3), top: 1.28, moss: 0.4, dampH: 0.7, damp: 0.45, ...o.shade });
    }
  }
  // black core behind the joints, split around the openings
  const n = Math.max(1, Math.ceil(o.len / 0.6));
  for (let i = 0; i < n; i++) {
    const cw = o.len / n, xc = -o.len / 2 + (i + 0.5) * cw;
    const h = Math.floor(o.height(xc) / bh) * bh - 0.1;
    if (h <= 0.1) continue;
    let spans: [number, number][] = [[0, h]];
    for (const [x0, x1, y0, y1] of holes) {
      if (xc < x0 - cw / 2 || xc > x1 + cw / 2) continue;
      const next: [number, number][] = [];
      for (const [a, e] of spans) { if (y0 > a) next.push([a, Math.min(e, y0)]); if (y1 < e) next.push([Math.max(a, y1), e]); }
      spans = next;
    }
    for (const [a, e] of spans) if (e - a > 0.08) b.add(box(cw + 0.01, e - a, t - 0.16), 0x151413, { p: [xc, (a + e) / 2, 0], jitter: 0 });
  }
}

export interface RingWallSpec {
  R: number; t?: number; bw?: number; bh?: number;
  /** wall height at angle a (radians, 0 = +x, pi/2 = +z) */
  height: (a: number) => number;
  /** openings: a0, a1, y0, y1 */
  holes?: [number, number, number, number][];
  seed: number;
  cols?: readonly number[];
  shade?: ShadeOpts;
}

/** Round ruined wall (tower shell) of separate blocks, centred on the origin. */
export function ringWall(b: ModelBuilder, o: RingWallSpec): void {
  const r = rng(o.seed * 41 + 13);
  const t = o.t ?? 0.75, bw = o.bw ?? 0.66, bh = o.bh ?? 0.36;
  const cols = o.cols ?? WALLS;
  const holes = o.holes ?? [];
  const TAU = Math.PI * 2;
  const wrap = (a: number) => ((a % TAU) + TAU) % TAU;
  const inHole = (a: number, y: number) => holes.some(([a0, a1, y0, y1]) => wrap(a - a0) < wrap(a1 - a0) && y > y0 && y < y1);
  const nb = Math.round((TAU * o.R) / bw);
  let maxH = 0;
  for (let i = 0; i < 48; i++) maxH = Math.max(maxH, o.height((i / 48) * TAU));
  const rows = Math.ceil(maxH / bh);
  const da = TAU / nb;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < nb; i++) {
      const a = (i + (j % 2) * 0.5 + range(r, -0.06, 0.06)) * da;
      const yc = (j + 0.5) * bh;
      if (yc > o.height(a) || inHole(a, yc)) continue;
      const f = blockTone(r, a * o.R + o.seed * 9, yc);
      const g = box(da * (o.R + t / 2) - 0.03, bh - 0.04, t + range(r, -0.05, 0.08));
      jitterVerts(g, 0.016, o.seed * 151 + j * 31 + i);
      stone(b, g, tone(pick(r, cols), f), { p: [Math.cos(a) * o.R, yc, Math.sin(a) * o.R], r: [0, Math.PI / 2 - a, 0], jitter: 0.03 }, { seed: o.seed + j * 7 + i, top: 1.28, moss: 0.4, dampH: 0.7, damp: 0.45, ...o.shade });
    }
  }
  for (let i = 0; i < nb; i++) {
    const a = (i + 0.5) * da;
    const h = Math.floor(o.height(a) / bh) * bh - 0.1;
    if (h <= 0.1) continue;
    let spans: [number, number][] = [[0, h]];
    for (const [a0, a1, y0, y1] of holes) {
      if (!(wrap(a - a0 + da / 2) < wrap(a1 - a0) + da)) continue;
      const next: [number, number][] = [];
      for (const [s, e] of spans) { if (y0 > s) next.push([s, Math.min(e, y0)]); if (y1 < e) next.push([Math.max(s, y1), e]); }
      spans = next;
    }
    for (const [s, e] of spans) if (e - s > 0.08) b.add(box(da * o.R + 0.04, e - s, t - 0.18), 0x151413, { p: [Math.cos(a) * o.R, (s + e) / 2, Math.sin(a) * o.R], r: [0, Math.PI / 2 - a, 0], jitter: 0 });
  }
}

/** Wall stone greys: close in value, so a wall reads as one surface with a few odd blocks. */
export const WALLS: readonly number[] = [C.ash, 0x626462, 0x5c5e5c, 0x727472];

/** Value of one wall block: mostly even, one in ten clearly darker or paler, with slow stains across the wall. */
function blockTone(r: () => number, u: number, v: number): number {
  const k = r();
  const stain = 0.9 + 0.2 * noise3(u * 0.45, v * 0.45, 0.3, 7);
  return (k < 0.1 ? 0.72 : k > 0.9 ? 1.24 : range(r, 0.93, 1.07)) * stain;
}

/** Fallen blocks strewn inside an ellipse around (cx, cz). */
export function addRubble(b: ModelBuilder, n: number, cx: number, cz: number, rx: number, rz: number, seed: number, cols: readonly number[] = WALLS, size: [number, number] = [0.28, 0.6], sh: ShadeOpts = {}): void {
  const r = rng(seed * 53 + 17);
  for (let i = 0; i < n; i++) {
    const a = r() * 6.28, d = Math.sqrt(r());
    const s = range(r, size[0], size[1]);
    stone(b, chunk(s * 1.5, s * 0.8, s, seed + i, s * 0.07), tone(pick(r, cols), range(r, 0.7, 1.25)), {
      p: [cx + Math.cos(a) * d * rx, s * 0.22, cz + Math.sin(a) * d * rz], r: [range(r, -0.4, 0.4), r() * 6, range(r, -0.3, 0.3)],
    }, { moss: 0.45, seed: seed + i, damp: 0.5, dampH: 0.25, ...sh });
  }
}

/** Burnt timber between two points: black, split grey where the char has flaked, thinner toward p1. */
export function charred(b: ModelBuilder, p0: V3, p1: V3, w = 0.16, seed = 1): void {
  const ash = new THREE.Color(C.charAsh);
  b.add(pole(p0, p1, w * 0.62, w * 0.4, 5), C.char, {
    surf: 'bark', jitter: 0.1,
    faceColor: (c, n, f, out) => { if (noise3(c.x * 3 + seed, c.y * 3, c.z * 3, seed) > 0.62) out.lerp(ash, 0.6); if (n.y > 0.4) out.multiplyScalar(1.5); void f; },
  });
}

/** Ragged height profile: `base(x)` plus stepped noise of the given amplitude. */
function ragged(seed: number, amp: number, base: (x: number) => number): (x: number) => number {
  return (x) => base(x) + (noise3(x * 0.85 + seed * 3.7, seed * 0.31, 0.5, seed) - 0.5) * 2 * amp;
}

/** Burnt-out farmhouse: one gable and its chimney still stand over black rafters and an ash floor. */
export function createFarmRuin(seed = 1): Prop {
  setColorSeed(seed + 4100);
  const r = rng(seed * 19 + 5);
  const b = new ModelBuilder();
  b.aoHeight = 1.0; b.aoStrength = 0.3;
  const W = 7.6, D = 5.6, T = 0.56;
  const cols = [0x66645f, 0x5c5a56, 0x6e6c66, 0x545250];
  const soot: ShadeOpts = { soot: 1.7 };
  b.within(placeY(0, 0, D / 2 - T / 2), () => blockWall(b, {
    len: W, t: T, seed: seed * 4 + 1, cols, shade: soot,
    height: ragged(seed + 1, 0.9, (x) => (x < 1.2 ? 2.5 : 1.3)), holes: [[-0.75, 0.75, 0, 2.15], [-2.95, -1.95, 1.0, 1.95]],
  }));
  b.within(placeY(0, 0, -D / 2 + T / 2, Math.PI), () => blockWall(b, { len: W, t: T, seed: seed * 4 + 2, cols, shade: soot, height: ragged(seed + 2, 1.0, (x) => (x > 0.5 ? 2.3 : 1.1)) }));
  b.within(placeY(-W / 2 + T / 2, 0, 0, Math.PI / 2), () => blockWall(b, {
    len: D - 2 * T + 0.1, t: T, seed: seed * 4 + 3, cols, shade: soot,
    height: (x) => 2.6 + (1 - Math.abs(x) / (D / 2)) * 2.3 - (x > 0.9 ? 1.2 : 0),
  }));
  b.within(placeY(W / 2 - T / 2, 0, 0, -Math.PI / 2), () => blockWall(b, { len: D - 2 * T + 0.1, t: T, seed: seed * 4 + 4, cols, shade: soot, height: ragged(seed + 4, 0.7, () => 0.9) }));
  // chimney stack outside the gable, fireplace mouth inside
  b.within(placeY(-W / 2 - 0.42, 0, -0.1, Math.PI / 2), () => blockWall(b, { len: 1.3, t: 0.95, bw: 0.6, seed: seed * 4 + 5, cols, shade: { soot: 3.2 }, height: () => 6.0 }));
  stone(b, chunk(1.25, 0.26, 1.6, seed + 6, 0.03), C.ashDark, { p: [-W / 2 - 0.42, 6.08, -0.1] }, { soot: 5 });
  b.add(box(0.5, 0.1, 0.7), C.black, { p: [-W / 2 - 0.42, 6.2, -0.1], jitter: 0 });
  b.add(box(0.12, 1.1, 1.0), C.black, { p: [-W / 2 + T + 0.02, 0.6, -0.1], jitter: 0 });
  stone(b, chunk(0.3, 0.3, 1.5, seed + 7, 0.03), C.ashPale, { p: [-W / 2 + T + 0.12, 1.3, -0.1] }, { soot: 0.8 });
  iron(b, lathe([[0.2, 0.0], [0.26, 0.14], [0.22, 0.3], [0.24, 0.32]], 7), { p: [-W / 2 + T + 0.45, 0.12, -0.1] }, 0x2a2826);
  // ash floor and what is left of the roof
  b.add(moundGeo(W / 2 - 0.7, D / 2 - 0.7, 0.34, seed, 12, 3, 0.4, 0.5), 0x3a3734, { surf: 'dirt', jitter: 0.05, faceColor: earthTones(seed, 0x3a3734, 0.6, 1.55) });
  const gx = -W / 2 + T + 0.1;
  charred(b, [gx, 4.7, 0], [1.9, 0.35, 0.5], 0.3, seed);
  for (const [x, dir] of [[gx + 0.5, 1], [gx + 1.5, 1], [gx + 0.6, -1]] as const) charred(b, [x, 4.5 - (x - gx) * 0.5, 0.1 * dir], [x + 0.2, 2.2, dir * (D / 2 - 0.25)], 0.2, seed + x);
  charred(b, [gx + 2.6, 2.9, 0.4], [gx + 2.9, 2.3, D / 2 - 0.3], 0.2, seed + 3);
  charred(b, [-1.2, 0.3, -1.6], [2.6, 0.6, -0.4], 0.24, seed + 4);
  charred(b, [0.6, 0.25, 1.4], [3.0, 1.2, -1.9], 0.2, seed + 5);
  charred(b, [-2.2, 0.3, 1.0], [-0.4, 0.3, -1.2], 0.18, seed + 6);
  // door frame: one post stands, the lintel hangs from it
  charred(b, [-0.72, 0, D / 2 - T / 2], [-0.72, 2.25, D / 2 - T / 2], 0.24, seed + 7);
  charred(b, [-0.8, 2.2, D / 2 - T / 2], [0.7, 1.5, D / 2 - T / 2 + 0.1], 0.22, seed + 8);
  for (const sx of [-1, 1]) stone(b, chunk(1.3, 0.22, 0.66, seed + 9 + sx, 0.03), C.ashPale, { p: [-2.45, sx > 0 ? 2.05 : 0.92, D / 2 - T / 2] }, { soot: 1.8 });
  addRubble(b, 6, W / 2 + 0.5, 0.3, 0.9, 2.2, seed + 11, cols);
  addRubble(b, 5, 1.5, -D / 2 - 0.6, 2.4, 0.6, seed + 12, cols);
  addRubble(b, 4, 2.2, D / 2 + 0.6, 1.4, 0.5, seed + 13, cols, [0.22, 0.4]);
  addRubble(b, 5, 1.0, 0.2, 2.2, 1.6, seed + 14, [C.ashDark, C.soot, 0x4a4844], [0.2, 0.42]);
  for (let i = 0; i < 6; i++) addTuft(b, range(r, -W / 2, W / 2), (i % 2 ? 1 : -1) * (D / 2 + range(r, 0.2, 0.5)), seed + i, 0.4);
  const cz = D / 2 - T / 2;
  return done(b, 'farm-ruin', W + 1.2, D + 0.4, [
    ...wallCircles(-W / 2 + 0.3, cz, -1.1, cz, 0.42), ...wallCircles(1.1, cz, W / 2 - 0.3, cz, 0.42),
    ...wallCircles(-W / 2 + 0.3, -cz, W / 2 - 0.3, -cz, 0.42),
    ...wallCircles(-W / 2 + 0.3, -cz + 0.6, -W / 2 + 0.3, cz - 0.6, 0.42), ...wallCircles(W / 2 - 0.3, -cz + 0.6, W / 2 - 0.3, cz - 0.6, 0.42),
    { x: -W / 2 - 0.45, z: -0.1, r: 0.7 },
  ]);
}

/** Ruined tower stub: the shell stands tall on one side and has fallen away on the other; you can walk in. */
export function createTowerStub(seed = 1): Prop {
  setColorSeed(seed + 4200);
  const r = rng(seed * 23 + 3);
  const b = new ModelBuilder();
  b.aoHeight = 1.2; b.aoStrength = 0.3;
  const R = 3.0, T = 0.78;
  const door = Math.PI / 2, tall = -Math.PI / 2 + range(r, -0.5, 0.5), gap = door + (seed % 2 ? 1.75 : -1.75);
  const dAng = (a: number, c: number) => Math.abs(Math.atan2(Math.sin(a - c), Math.cos(a - c)));
  const cols = WALLS;
  const height = (a: number) => {
    const up = Math.max(0, Math.cos(a - tall)) ** 1.4 * 5.4;
    const fall = smoothstep(0.75, 0.15, dAng(a, gap));
    const h = (2.7 + up + (noise3(a * 2.2 + seed, seed * 0.7, 0.3, seed) - 0.5) * 1.6) * (1 - fall * 0.82);
    return dAng(a, door) < 0.42 ? Math.max(h, 3.0) : h;
  };
  ringWall(b, { R, t: T, seed: seed * 5 + 1, cols, height, holes: [[door - 0.24, door + 0.24, 0, 2.25]] });
  // door lintel, slit windows on the tall side, two merlons left on the crown
  stone(b, chunk(2.3, 0.4, T + 0.2, seed + 2, 0.03), C.ashPale, { p: [0, 2.46, R - 0.08] }, { seed });
  for (const s of [-1, 1]) stone(b, chunk(0.42, 2.3, T + 0.16, seed + 2 + s, 0.03), 0x86867e, { p: [s * 0.95, 1.13, R - 0.12], r: [0, -s * 0.3, 0] }, { seed: seed + s, moss: 0.2 });
  for (const k of [-0.55, 0.5]) {
    const a = tall + k;
    b.add(box(0.2, 1.1, 0.12), C.black, { p: [Math.cos(a) * (R + T / 2 + 0.02), 4.3, Math.sin(a) * (R + T / 2 + 0.02)], r: [0, Math.PI / 2 - a, 0], jitter: 0 });
  }
  for (const k of [-0.3, 0.22]) {
    const a = tall + k;
    stone(b, chunk(0.95, 0.8, T, seed + 3, 0.04), C.ash, { p: [Math.cos(a) * R, height(a) + 0.25, Math.sin(a) * R], r: [0, Math.PI / 2 - a, 0] }, { moss: 0.6, seed: seed + 3 });
  }
  // inside: stair stubs climbing the wall, rotten joists, rubble
  for (let i = 0; i < 9; i++) {
    const a = door - 0.6 - i * 0.36;
    stone(b, cbox(1.15, 0.2, 0.5, 0.03), i % 3 === 0 ? C.ashPale : C.ash, { p: [Math.cos(a) * (R - T / 2 - 0.55), 0.3 + i * 0.3, Math.sin(a) * (R - T / 2 - 0.55)], r: [0, -a, 0] }, { damp: 0, seed: seed + i });
    if (i % 2 === 0) stone(b, box(0.9, 0.3 + i * 0.3, 0.36), tone(C.ashDark, 0.8), { p: [Math.cos(a) * (R - T / 2 - 0.45), (0.3 + i * 0.3) / 2 - 0.1, Math.sin(a) * (R - T / 2 - 0.45)], r: [0, -a, 0] }, { seed: seed + i });
  }
  for (const [k, len] of [[-0.9, 1], [0, 1], [0.8, 0.55]] as const) {
    const x = Math.cos(tall) * 0 + k * 1.1;
    const half = Math.sqrt(Math.max(0.2, (R - T / 2) ** 2 - (k * 1.1) ** 2));
    const dir = new THREE.Vector3(Math.cos(tall), 0, Math.sin(tall)), side = new THREE.Vector3(-Math.sin(tall), 0, Math.cos(tall));
    const p0 = dir.clone().multiplyScalar(half).addScaledVector(side, k * 1.1), p1 = dir.clone().multiplyScalar(half - len * half * 1.5).addScaledVector(side, k * 1.1);
    wood(b, beam([p0.x, 4.0, p0.z], [p1.x, 4.0 - (len < 1 ? 0.5 : 0.05), p1.z], 0.2, 0.24, 0.03), pick(r, [C.woodDark, 0x41372e]), {}, { damp: 0 });
    void x;
  }
  b.add(moundGeo(R - T - 0.2, R - T - 0.2, 0.5, seed, 10, 3, 0.4, 0.2), 0x3c3a36, { surf: 'dirt', jitter: 0.05, faceColor: earthTones(seed, 0x3c3a36, 0.7, 1.3) });
  addRubble(b, 7, 0.2, -0.3, R - T - 0.6, R - T - 0.6, seed + 5, cols, [0.3, 0.55]);
  // the fallen side: a slab of wall lying where it landed, and loose blocks down the slope
  const gx = Math.cos(gap), gz = Math.sin(gap);
  b.add(moundGeo(2.3, 1.9, 0.85, seed + 9, 10, 3, 0.5, 0.1), 0x4a4946, { p: [gx * (R + 1.5), 0, gz * (R + 1.5)], surf: 'dirt', jitter: 0.05, faceColor: earthTones(seed, 0x4a4946, 0.65, 1.3) });
  addRubble(b, 12, gx * (R + 1.5), gz * (R + 1.5), 2.0, 1.7, seed + 6, cols, [0.4, 0.75]);
  addRubble(b, 6, gx * (R + 2.6), gz * (R + 2.6), 2.2, 2.2, seed + 16, cols, [0.25, 0.5]);
  addRubble(b, 4, -gx * (R + 0.8), -gz * (R + 0.8) - 0.5, 1.2, 1.0, seed + 7, cols, [0.25, 0.45]);
  for (let i = 0; i < 7; i++) { const a = r() * 6.28; addTuft(b, Math.cos(a) * (R + 0.75), Math.sin(a) * (R + 0.75), seed + i, 0.42); }
  const col: Circle[] = [];
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    if (dAng(a, door) < 0.36 || height(a) < 1.0) continue;
    col.push({ x: Math.cos(a) * R, z: Math.sin(a) * R, r: 0.72 });
  }
  col.push({ x: gx * (R + 2.0), z: gz * (R + 2.0), r: 1.1 });
  return done(b, 'tower-stub', (R + T) * 2 + 3, (R + T) * 2 + 1, col);
}

/** Stepped buttress with two sloped set-offs: stands on the frame origin against a wall at -x, projecting along +x. */
function buttress(b: ModelBuilder, m: THREE.Matrix4, h: number, seed: number, col: number): void {
  b.within(m, () => {
    const w1 = 0.95, w2 = 0.58, d = 0.82, h1 = h * 0.52, h2 = h - h1 - 0.8;
    stone(b, chunk(w1, h1, d, seed, 0.03), col, { p: [w1 / 2, h1 / 2, 0] }, { moss: 0.3, seed });
    stone(b, taperBox(w1, d, w2, d * 0.92, 0.4, -(w1 - w2) / 2, 0), tone(col, 1.18), { p: [w1 / 2, h1, 0] }, { moss: 0.6, seed: seed + 1 });
    stone(b, chunk(w2, h2, d * 0.92, seed + 2, 0.03), tone(col, 0.92), { p: [w2 / 2, h1 + 0.4 + h2 / 2, 0] }, { damp: 0, seed: seed + 2 });
    stone(b, taperBox(w2, d * 0.92, 0.1, d * 0.92, 0.4, -(w2 - 0.1) / 2, 0), tone(col, 1.18), { p: [w2 / 2, h1 + 0.4 + h2, 0] }, { moss: 0.6, damp: 0, seed: seed + 3 });
  });
}

/** Ruined wayside chapel: gable with its doorway, lancet windows, a fallen bell and the altar open to the sky. */
export function createChapelRuin(seed = 1): Prop {
  setColorSeed(seed + 4300);
  const r = rng(seed * 29 + 7);
  const b = new ModelBuilder();
  b.aoHeight = 1.2; b.aoStrength = 0.3;
  const W = 5.6, L = 8.4, T = 0.6;
  const cols = [0x86867e, 0x7c7c76, 0x8e8e86, 0x747470];
  const sh: ShadeOpts = { moss: 0.5 };
  const hz = L / 2 - T / 2, hx = W / 2 - T / 2;
  const broke = seed % 2 ? 1 : -1;
  // west front: gable, pointed door, a round eye above it
  b.within(placeY(0, 0, hz), () => blockWall(b, {
    len: W, t: T, seed: seed * 6 + 1, cols, shade: sh,
    height: (x) => 3.5 + (1 - Math.abs(x) / (W / 2)) * 3.3 - (x * broke > 0.9 ? 1.4 + (x * broke - 0.9) * 0.9 : 0),
    holes: [[-0.8, 0.8, 0, 2.3], [-0.42, 0.42, 2.3, 2.95], [-0.45, 0.45, 4.05, 4.75]],
  }));
  // pointed arch stones around the door
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const t = (i + 0.5) / 3;
    stone(b, chunk(0.36, 0.52, T + 0.2, seed + i, 0.03), i === 1 ? C.ashPale : 0x8a8a82, { p: [s * (0.98 - t * 0.78), 2.25 + t * 0.95, hz], r: [0, 0, s * (0.35 + t * 0.6)] }, { seed: seed + i });
  }
  stone(b, chunk(0.4, 0.5, T + 0.26, seed + 4, 0.03), C.ashPale, { p: [0, 3.32, hz] }, { seed });
  for (const s of [-1, 1]) stone(b, chunk(0.42, 2.3, T + 0.18, seed + 5 + s, 0.03), 0x86867e, { p: [s * 1.0, 1.1, hz] }, { seed: seed + 5, moss: 0.2 });
  // side walls with lancets; the east end keeps a tall window jamb
  for (const s of [-1, 1]) {
    b.within(placeY(s * hx, 0, 0, s * Math.PI / 2), () => blockWall(b, {
      len: L - 2 * T + 0.1, t: T, seed: seed * 6 + 2 + s, cols, shade: sh,
      height: ragged(seed + 3 + s, 0.9, (x) => (s * broke > 0 ? 2.2 : 3.3) - (Math.abs(x + s * 1.2) < 1 ? 0.6 : 0)),
      holes: [[-2.7, -2.05, 1.25, 2.9], [0.2, 0.85, 1.25, 2.9]],
    }));
  }
  b.within(placeY(0, 0, -hz, Math.PI), () => blockWall(b, {
    len: W, t: T, seed: seed * 6 + 5, cols, shade: sh,
    height: (x) => 1.7 + Math.max(0, 1 - Math.abs(x + 0.5 * broke) / 1.5) * 3.6 + (noise3(x + seed, 0, 0, seed) - 0.5),
    holes: [[-0.55, 0.55, 1.5, 4.3]],
  }));
  // corner and mid buttresses
  for (const sx of [-1, 1]) for (const z of [hz - 0.2, 0, -hz + 0.2]) {
    const h = z === 0 ? 2.2 : sx * broke > 0 ? 2.6 : 3.4;
    buttress(b, placeY(sx * (W / 2 - 0.05), 0, z, sx > 0 ? 0 : Math.PI), h, seed + sx + Math.round(z), 0x7c7c76);
  }
  // inside: flagstones, altar, pews, the bell where it fell
  for (let i = 0; i < 9; i++) {
    const x = range(r, -1.6, 1.6), z = range(r, -3, 3);
    stone(b, chunk(range(r, 0.8, 1.3), 0.1, range(r, 0.7, 1.1), seed + i, 0.02), pick(r, [C.ashDark, 0x56585a, C.ash]), { p: [x, 0.03, z], r: [0, range(r, -0.2, 0.2), 0] }, { damp: 0, moss: 0.3, seed: seed + i });
  }
  for (const s of [-1, 1]) stone(b, chunk(0.5, 0.85, 0.7, seed + 20 + s, 0.03), C.ash, { p: [s * 0.6, 0.42, -hz + 1.35] }, { seed: seed + 20 });
  stone(b, chunk(2.0, 0.26, 1.0, seed + 22, 0.03), C.ashPale, { p: [0, 0.98, -hz + 1.35], r: [0, 0.03, 0.02] }, { moss: 0.3, seed: seed + 22 });
  for (const [x, z, ry, fallen] of [[-1.3, 0.4, 0.05, 0], [1.25, 1.5, -0.1, 0], [1.1, -0.6, 0.5, 1]] as const) {
    b.within(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(fallen ? 1.3 : 0, ry, 0)).setPosition(x, fallen ? 0.2 : 0, z), () => {
      wood(b, barX(1.5, 0.08, 0.42, 0.02), C.woodPale, { p: [0, 0.48, 0] });
      wood(b, barX(1.5, 0.5, 0.07, 0.02), C.wood, { p: [0, 0.78, -0.2] });
      for (const s of [-1, 1]) wood(b, cbox(0.08, 0.5, 0.42, 0.02), C.woodDark, { p: [s * 0.66, 0.24, 0] });
    });
  }
  const bell = 0x4c6456;
  b.within(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(1.25, 0.5, 0.2)).setPosition(-1.35, 0.42, 2.5), () => {
    b.add(lathe([[0.5, 0.0], [0.44, 0.12], [0.36, 0.45], [0.26, 0.72], [0.1, 0.8], [0.0, 0.82]], 9), bell, { mat: matMetal, surf: 'metal', jitter: 0.07 });
    b.add(new THREE.CircleGeometry(0.47, 9).rotateX(Math.PI / 2), C.black, { p: [0, 0.03, 0], jitter: 0 });
    iron(b, new THREE.TorusGeometry(0.11, 0.035, 4, 8), { p: [0, 0.9, 0] }, tone(bell, 0.8));
  });
  wood(b, beam([-0.3, 0.25, 1.2], [2.3, 2.9, 0.9], 0.2, 0.2, 0.03), C.woodDark, {}, { damp: 0.4 });
  wood(b, beam([-2.2, 0.2, -1.8], [0.9, 0.5, -2.6], 0.2, 0.2, 0.03), 0x41372e, {}, { damp: 0.4 });
  addRubble(b, 7, broke * (W / 2 + 0.7), 1.0, 0.9, 3.0, seed + 30, cols, [0.3, 0.55]);
  addRubble(b, 5, 0, -hz - 0.8, 2.2, 0.6, seed + 31, cols, [0.3, 0.5]);
  addRubble(b, 6, broke * 0.8, 0.5, 1.6, 2.6, seed + 32, cols, [0.22, 0.4]);
  for (let i = 0; i < 8; i++) addTuft(b, (i % 2 ? 1 : -1) * (W / 2 + range(r, 0.3, 0.9)), range(r, -L / 2, L / 2), seed + i, 0.42);
  return done(b, 'chapel-ruin', W + 1.6, L + 0.6, [
    ...wallCircles(-W / 2 + 0.3, hz, -1.25, hz, 0.45), ...wallCircles(1.25, hz, W / 2 - 0.3, hz, 0.45),
    ...wallCircles(-hx, -hz, -hx, hz, 0.45), ...wallCircles(hx, -hz, hx, hz, 0.45), ...wallCircles(-hx, -hz, hx, -hz, 0.45),
    { x: 0, z: -hz + 1.35, r: 0.95 }, { x: -1.35, z: 2.5, r: 0.55 },
  ]);
}

// ------------------------------------------------------------------ sacred and buried places

/**
 * Rows of carved writing in the current frame's xy plane (centred on x, from y = 0 up to h, lifted
 * off the surface): dashes in `color`; `scratch` is the share of rows gouged through in `scratchCol`.
 */
export function addWriting(b: ModelBuilder, w: number, h: number, rows: number, seed: number, color: number, scratch = 0, scratchCol = 0xb4b2a6): void {
  const r = rng(seed * 11 + 3);
  const rh = h / rows;
  for (let j = 0; j < rows; j++) {
    const y = h - (j + 0.5) * rh;
    let x = -w / 2;
    while (x < w / 2 - 0.08) {
      const len = Math.min(range(r, 0.08, 0.3), w / 2 - x);
      b.add(box(len, rh * 0.45, 0.02), color, { p: [x + len / 2, y, 0.008], jitter: 0 });
      x += len + range(r, 0.05, 0.09);
    }
    if (r() < scratch) b.add(box(w * range(r, 0.55, 1), rh * 0.3, 0.024), scratchCol, { p: [range(r, -0.08, 0.08), y, 0.01], r: [0, 0, range(r, -0.07, 0.07)], jitter: 0 });
  }
}

/** Hanging lantern: iron cage with a glowing core. Hangs from (x, y, z) downward; the core is at y - 0.24 * s. */
export function addLantern(b: ModelBuilder, x: number, y: number, z: number, s = 1, glow: THREE.Material = propMaterials.wisp): void {
  iron(b, new THREE.TorusGeometry(0.05 * s, 0.018 * s, 4, 6), { p: [x, y - 0.04 * s, z] }, 0x3a3734);
  iron(b, new THREE.ConeGeometry(0.15 * s, 0.12 * s, 4), { p: [x, y - 0.13 * s, z], r: [0, Math.PI / 4, 0] }, 0x2c2a28);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) iron(b, box(0.03 * s, 0.24 * s, 0.03 * s), { p: [x + sx * 0.09 * s, y - 0.3 * s, z + sz * 0.09 * s] }, 0x2c2a28);
  iron(b, box(0.24 * s, 0.04 * s, 0.24 * s), { p: [x, y - 0.43 * s, z] }, 0x2c2a28);
  b.add(new THREE.OctahedronGeometry(0.075 * s, 0), 0xffffff, { p: [x, y - 0.29 * s, z], s: [1, 1.35, 1], mat: glow, jitter: 0 });
}

/**
 * Shrine. kind 0: wayside altar under a small shingled roof; 1: round island altar ringed with
 * green lanterns on poles; 2: oath altar with a tall stele of names, nearly all gouged out.
 * `fireAnchor` is the flame of the main candle (kind 1: the top of the altar).
 */
export function createShrine(seed = 1, kind = seed % 3, cold = false): Prop & { fireAnchor: THREE.Object3D } {
  setColorSeed(seed + 4400);
  const r = rng(seed * 31 + 9);
  const b = new ModelBuilder();
  b.aoHeight = 0.5; b.aoStrength = 0.3;
  const sh: ShadeOpts = { moss: cold ? 0 : 0.5, rime: cold ? 1 : 0, lichen: 0.5, seed };
  let fire: V3 = [0, 1.3, 0];
  const col: Circle[] = [];
  let fw = 3, fd = 3;
  if (kind === 0) {
    stone(b, chunk(2.3, 0.2, 1.7, seed, 0.03), C.ashDark, { p: [0, 0.1, 0] }, sh);
    stone(b, chunk(1.3, 0.72, 0.75, seed + 1, 0.04), C.ash, { p: [0, 0.56, -0.05] }, { ...sh, moss: 0.2 });
    stone(b, chunk(1.5, 0.14, 0.9, seed + 2, 0.03), C.ashPale, { p: [0, 0.99, -0.05] }, { ...sh, moss: 0.25 });
    // the stele behind it, with the ring of the road carved in
    stone(b, chunk(0.9, 2.1, 0.3, seed + 3, 0.04), 0x7c7c76, { p: [0, 1.05, -0.62], r: [-0.04, 0, 0.02] }, sh);
    b.add(new THREE.TorusGeometry(0.2, 0.05, 4, 8), 0x1c1b1a, { p: [0, 1.72, -0.47], jitter: 0 });
    b.add(box(0.07, 0.32, 0.03), 0x1c1b1a, { p: [0, 1.33, -0.465], jitter: 0 });
    // roof on two posts: the gable faces the road
    for (const s of [-1, 1]) {
      wood(b, beam([s * 1.02, 0.15, -0.78], [s * 1.02, 2.5, -0.78], 0.14, 0.14, 0.03), pick(r, WOODS));
      wood(b, beam([s * 1.02, 2.3, -0.78], [s * 1.12, 2.5, 0.42], 0.1, 0.1, 0.02), C.woodDark);
      b.add(cbox(1.5, 0.09, 1.5, 0.02), s > 0 ? 0x4a3e34 : 0x41372e, {
        p: [s * 0.64, 2.8, -0.22], r: [0, 0, -s * 0.5], surf: 'wood', jitter: 0.05,
        faceColor: (c, _n, _f, out) => { out.multiplyScalar(Math.floor((c.z + 3) / 0.3) % 2 ? 0.78 : 1.1); },
      });
    }
    wood(b, barZ(1.64, 0.13, 0.13, 0.03), C.woodDark, { p: [0, 3.16, -0.22] });
    // what travellers left: leave one, take one
    iron(b, lathe([[0.05, 0], [0.13, 0.03], [0.17, 0.1], [0.15, 0.1], [0.1, 0.04]], 7), { p: [0.36, 1.06, 0.12] }, C.brass);
    addCandle(b, -0.42, 1.06, 0.08, 0.22, true);
    addCandle(b, -0.26, 1.06, -0.18, 0.12, true);
    b.add(blob(0.11, { detail: 0, amp: 0.15, seed }), 0x8a6a40, { p: [0.05, 1.11, 0.12], s: [1.4, 0.7, 1], jitter: 0.06 });
    for (const [x, z] of [[0.72, 0.62], [0.9, 0.55]]) b.add(cbox(0.13, 0.26, 0.26, 0.03), 0x33261c, { p: [x, 0.33, z], r: [0, 0.3, 0], surf: 'leather', jitter: 0.06 });
    for (let i = 0; i < 4; i++) b.add(box(0.06, 0.015, 0.06), C.gold, { p: [range(r, -0.1, 0.3), 1.068, range(r, -0.3, -0.05)], r: [0, r() * 3, 0], mat: matMetal, surf: 'metal', jitter: 0 });
    fire = [-0.42, 1.34, 0.08];
    col.push({ x: 0, z: -0.25, r: 1.05 });
    fw = 3.0; fd = 2.4;
  } else if (kind === 1) {
    stone(b, lathe([[1.9, 0], [1.8, 0.22], [1.4, 0.22], [1.35, 0.42], [0, 0.42]], 10), C.ash, { jitter: 0.08, group: 2 }, { ...sh, moss: 0.7, damp: 0.5 });
    stone(b, chunk(1.0, 0.7, 0.72, seed + 1, 0.04), 0x5c5e5c, { p: [0, 0.77, 0] }, sh);
    stone(b, chunk(1.25, 0.13, 0.9, seed + 2, 0.03), C.ashPale, { p: [0, 1.18, 0] }, { ...sh, moss: 0.3 });
    // the cured hung a lantern here on their way home
    for (let i = 0; i < 5; i++) {
      const a = (i / 5) * Math.PI * 2 + 0.6 + range(r, -0.2, 0.2), d = range(r, 2.3, 2.9), h = range(r, 2.1, 3.0);
      const x = Math.cos(a) * d, z = Math.sin(a) * d, lx = range(r, -0.25, 0.25), lz = range(r, -0.2, 0.2);
      wood(b, pole([x, -0.1, z], [x + lx, h, z + lz], 0.07, 0.045, 5), pick(r, WOODS), { surf: 'bark' }, { dampH: 0.8, damp: 0.5 });
      const hx = x + lx - Math.cos(a) * 0.42, hz = z + lz - Math.sin(a) * 0.42;
      wood(b, beam([x + lx, h - 0.12, z + lz], [hx, h - 0.02, hz], 0.05, 0.05, 0.012), C.woodDark);
      addLantern(b, hx, h - 0.04, hz, i % 2 ? 1.0 : 1.25);
      if (i % 2) b.add(tatter(0.22, 0.6, seed + i, { nx: 2, ny: 3, torn: 0.5 }), pick(r, [C.ragPale, C.rag, C.ragRed]), { p: [x + lx, h - 0.3, z + lz + 0.06], mat: matCloth, surf: 'cloth', jitter: 0.08 });
      col.push({ x, z, r: 0.2 });
    }
    for (let i = 0; i < 3; i++) b.add(lathe([[0.05, 0], [0.08, 0.04], [0.07, 0.16], [0.03, 0.2], [0.04, 0.25]], 6), pick(r, [0x4a5a40, 0x6a5a3a, 0x3a4a52]), { p: [-0.35 + i * 0.3, 1.245, range(r, -0.2, 0.2)], jitter: 0.05 });
    addLantern(b, 0.42, 1.76, -0.1, 1.2);
    fire = [0, 1.3, 0];
    col.push({ x: 0, z: 0, r: 1.5 });
    fw = 6.4; fd = 6.4;
  } else {
    stone(b, chunk(3.4, 0.22, 2.6, seed, 0.03), C.ashDark, { p: [0, 0.11, 0] }, sh);
    stone(b, chunk(2.6, 0.2, 1.8, seed + 1, 0.03), C.ash, { p: [0, 0.32, -0.2] }, sh);
    stone(b, chunk(1.5, 3.0, 0.42, seed + 2, 0.04), 0x82827c, { p: [0, 1.9, -0.8], r: [-0.03, 0, 0] }, sh);
    stone(b, taperBox(1.6, 0.5, 0.4, 0.46, 0.5), 0x8c8c84, { p: [0, 3.4, -0.85], jitter: 0.04 }, sh);
    b.within(new THREE.Matrix4().makeRotationX(-0.03).setPosition(0, 0.78, -0.58), () => addWriting(b, 1.2, 2.4, 14, seed, 0x24231f, 0.85));
    stone(b, chunk(1.6, 0.5, 0.7, seed + 3, 0.03), C.ash, { p: [0, 0.67, 0.05] }, sh);
    stone(b, chunk(1.8, 0.12, 0.86, seed + 4, 0.03), C.ashPale, { p: [0, 0.98, 0.05] }, { ...sh, moss: 0.15 });
    // the sword they swore on, left to rust
    b.within(new THREE.Matrix4().makeRotationY(0.12).setPosition(0.05, 1.045, 0.08), () => {
      iron(b, box(1.0, 0.03, 0.09), { p: [0.2, 0.015, 0] }, mixHex(0x8a8880, C.rust, 0.45));
      iron(b, box(0.07, 0.05, 0.34), { p: [-0.32, 0.02, 0] }, 0x45423e);
      b.add(box(0.24, 0.05, 0.06), 0x33261c, { p: [-0.46, 0.02, 0], surf: 'leather', jitter: 0.05 });
      iron(b, new THREE.OctahedronGeometry(0.05, 0), { p: [-0.6, 0.02, 0] }, 0x45423e);
    });
    // where they knelt: two worn hollows
    stone(b, chunk(1.0, 0.2, 0.5, seed + 5, 0.03), 0x5c5e5c, { p: [0, 0.32, 1.0] }, { ...sh, moss: 0 });
    for (const s of [-1, 1]) b.add(new THREE.CircleGeometry(0.13, 6).rotateX(-Math.PI / 2), 0x2a2927, { p: [s * 0.2, 0.425, 1.0], jitter: 0 });
    for (const s of [-1, 1]) {
      stone(b, chunk(0.42, 0.95, 0.42, seed + 6 + s, 0.04), C.ash, { p: [s * 1.3, 0.69, -0.3] }, sh);
      iron(b, lathe([[0.1, 1.16], [0.3, 1.22], [0.36, 1.4], [0.3, 1.4], [0.26, 1.3]], 7), { p: [s * 1.3, 0, -0.3] }, 0x33312e);
      b.add(new THREE.CylinderGeometry(0.27, 0.27, 0.03, 7), cold ? 0xc4d2da : 0x4c4a48, { p: [s * 1.3, 1.33, -0.3], jitter: 0.1 });
      col.push({ x: s * 1.3, z: -0.3, r: 0.36 });
    }
    addCandle(b, -0.62, 1.04, 0.2, 0.2, true);
    addCandle(b, 0.66, 1.04, -0.05, 0.14, false);
    fire = [-0.62, 1.3, 0.2];
    col.push({ x: 0, z: -0.45, r: 1.15 });
    fw = 3.6; fd = 3.0;
  }
  for (let i = 0; i < 5; i++) { const a = r() * 6.28, d = fw * 0.5 + range(r, 0, 0.5); addTuft(b, Math.cos(a) * d, Math.sin(a) * d * (fd / fw), seed + i, 0.36); }
  const o = done(b, 'shrine', fw, fd, col);
  return { ...o, fireAnchor: anchorAt(o.object, 'fire', fire[0], fire[1], fire[2]) };
}

/** Turf shading for mounds: three value steps in patches, darker where steep; `snow` whitens patches that face up, `wet` darkens below that height. */
function turf(seed: number, snow = 0, wet = 0): NonNullable<PartOpts['faceColor']> {
  const white = new THREE.Color(0xc9d6de), dark = new THREE.Color(0x191d18);
  return (c, n, _f, out) => {
    const v = noise3(c.x * 0.5 + seed, c.y * 0.9, c.z * 0.5 + seed * 2.3, seed);
    out.multiplyScalar(v > 0.6 ? 1.22 : v < 0.4 ? 0.8 : 1);
    if (n.y < 0.75) out.multiplyScalar(0.82);
    if (snow && n.y > 0.5 && noise3(c.x * 0.35, 0.5, c.z * 0.35, seed + 9) < snow) out.lerp(white, 0.85);
    if (wet && c.y < wet) out.lerp(dark, 0.6);
  };
}

/** Flat black water with a few pale glints (a pool, a flooded threshold). */
function addWater(b: ModelBuilder, x: number, z: number, rx: number, rz: number, seed: number): void {
  const r = rng(seed * 7 + 1);
  // a ragged shore: mud first, the water inside it
  const shore = (k: number) => {
    const g = new THREE.CircleGeometry(1, 16).rotateX(-Math.PI / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 1; i < pos.count; i++) { const a = Math.atan2(pos.getZ(i), pos.getX(i)), f = k * (0.78 + 0.44 * noise3(Math.cos(a) * 1.3 + seed, Math.sin(a) * 1.3, seed * 0.7, seed)); pos.setX(i, pos.getX(i) * f); pos.setZ(i, pos.getZ(i) * f); }
    return g;
  };
  b.add(shore(1.1), 0x2a2620, { p: [x, 0.02, z], s: [rx, 1, rz], surf: 'dirt', jitter: 0.1 });
  b.add(shore(1), 0x121b1a, { p: [x, 0.035, z], s: [rx, 1, rz], jitter: 0.03 });
  for (let i = 0; i < 6; i++) b.add(box(range(r, 0.3, 0.7), 0.004, 0.06), 0x6a7c74, { p: [x + range(r, -0.5, 0.5) * rx, 0.04, z + range(r, -0.5, 0.5) * rz], jitter: 0 });
}

/**
 * Barrow: a turf mound with a megalithic passage and a door stone pushed half aside.
 * kind 0: bare and windy (rag poles on top); 1: mossy, wolf and woman carved on the door stone;
 * 2: half drowned in black water; 3: under snow, ice over the door; 4: a low mound ringed by small name stones.
 * `doorAnchor` stands on the threshold, +z pointing out.
 */
export function createBarrow(seed = 1, kind = seed % 5): Prop & { doorAnchor: THREE.Object3D } {
  setColorSeed(seed + 4500);
  const r = rng(seed * 37 + 11);
  const b = new ModelBuilder();
  b.aoHeight = 0.8; b.aoStrength = 0.25;
  const low = kind === 4, frost = kind === 3, drowned = kind === 2, mossy = kind === 1;
  const R = low ? 4.6 : 6.0, MH = low ? 1.9 : 3.0, cz = -1.6, k = low ? 0.72 : 1;
  const z0 = low ? 2.35 : 3.3, pw = 0.72;
  const grass = frost ? 0x4a5348 : mossy ? 0x34401f : drowned ? 0x2c3324 : 0x3c4628;
  b.add(moundGeo(R, R * 0.9, MH, seed, 16, 6, 0.2, 0.2), grass, { p: [0, 0, cz], surf: 'dirt', jitter: 0.06, group: 2, faceColor: turf(seed, frost ? 0.5 : 0, drowned ? 0.5 : 0) });
  const st: ShadeOpts = { moss: frost ? 0 : mossy ? 0.9 : 0.35, lichen: 0.5, rime: frost ? 1 : 0, seed };
  const cols = mossy ? [0x5a5e52, 0x4c5046, 0x666a5c] : frost ? [0x626c76, 0x566068, 0x6e7882] : [C.ash, C.ashDark, 0x5c5e5c];
  // the passage: uprights in two rows, capstones across, running back under the turf
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++) {
    const h = range(r, 1.75, 2.1) * k;
    stone(b, column([{ y: -0.1, rx: 0.3, rz: 0.42 }, { y: h * 0.5, rx: 0.31, rz: 0.44 }, { y: h, rx: 0.2, rz: 0.3 }], 6, 0.08, seed + i * 3 + s), pick(r, cols), {
      p: [s * (pw + 0.3), 0, z0 - 0.45 - i * 0.85], r: [0, range(r, -0.15, 0.15), s * range(r, 0, 0.08)],
    }, st);
  }
  for (let i = 0; i < 3; i++) stone(b, chunk(2.5 - i * 0.15, 0.42, 1.0, seed + 20 + i, 0.07), tone(pick(r, cols), 1.12), {
    p: [range(r, -0.08, 0.08), 2.2 * k + i * 0.04, z0 - 0.4 - i * 0.82], r: [range(r, -0.05, 0.05), range(r, -0.1, 0.1), range(r, -0.04, 0.04)],
  }, st);
  b.add(new THREE.PlaneGeometry(pw * 2 + 0.3, 2.05 * k), C.black, { p: [0, 1.02 * k, z0 - 0.75], jitter: 0 });
  const door = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.04, 0.3, 0.05)).setPosition(0.22, 0.9 * k, z0 - 0.42);
  b.within(door, () => {
    stone(b, chunk(1.25, 1.85 * k, 0.26, seed + 30, 0.05), mossy ? 0x70746a : 0x77756e, {}, { ...st, moss: mossy ? 0.5 : 0.2 });
    const ink = 0x1d1c19;
    if (mossy) {
      // a woman and a wolf, side by side
      for (const [w, y] of [[0.13, 0.52], [0.13, 0.36], [0.2, 0.2], [0.28, 0.04]]) b.add(box(w, 0.15, 0.02), ink, { p: [-0.27, y, 0.136], jitter: 0 });
      b.add(box(0.14, 0.14, 0.02), ink, { p: [-0.27, 0.7, 0.136], r: [0, 0, 0.78], jitter: 0 });
      b.add(box(0.42, 0.15, 0.02), ink, { p: [0.24, 0.2, 0.136], jitter: 0 });
      b.add(box(0.16, 0.14, 0.02), ink, { p: [0.47, 0.32, 0.136], r: [0, 0, 0.4], jitter: 0 });
      b.add(box(0.06, 0.16, 0.02), ink, { p: [0.42, 0.44, 0.136], jitter: 0 });
      for (const x of [0.07, 0.17, 0.33, 0.42]) b.add(box(0.055, 0.2, 0.02), ink, { p: [x, 0.04, 0.136], jitter: 0 });
      b.add(box(0.2, 0.055, 0.02), ink, { p: [-0.02, 0.28, 0.136], r: [0, 0, -0.5], jitter: 0 });
    } else if (frost) {
      // ice over the stone: whatever scratches is under it
      b.add(box(1.32, 1.9 * k, 0.07), 0xa9c9e2, { p: [0, 0, 0.15], jitter: 0.05 });
      for (let i = 0; i < 4; i++) b.add(box(0.05, range(r, 0.4, 0.9), 0.02), 0xe4eef4, { p: [range(r, -0.45, 0.45), range(r, -0.4, 0.4), 0.19], r: [0, 0, range(r, -0.5, 0.5)], jitter: 0 });
    } else if (!low) b.within(new THREE.Matrix4().makeTranslation(0, -0.35, 0.135), () => addRune(b, seed, 0.6, matStandard, 0.17, 0.006, ink));
  });
  if (frost) for (let i = 0; i < 5; i++) { const len = range(r, 0.25, 0.7); b.add(new THREE.ConeGeometry(0.07, len, 4).rotateX(Math.PI), 0xb4d2ea, { p: [range(r, -1.0, 1.0), 2.0 - len / 2, z0 + 0.05], jitter: 0.08 }); }
  // kerb stones round the foot
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2 + range(r, -0.08, 0.08);
    if (Math.abs(Math.atan2(Math.sin(a - Math.PI / 2), Math.cos(a - Math.PI / 2))) < 0.42 || r() < 0.18) continue;
    const s = range(r, 0.4, 0.75);
    stone(b, rockGeo(seed + i, 0), pick(r, cols), { p: [Math.cos(a) * R * 0.97, s * 0.3, cz + Math.sin(a) * R * 0.88], s: [s * 1.2, s * 0.8, s], r: [0, r() * 6, 0] }, st);
  }
  const col: Circle[] = [{ x: 0, z: cz, r: R * 0.8 }, { x: 0, z: z0 - 0.6, r: 0.8 }];
  for (const s of [-1, 1]) for (const z of [z0 - 0.5, z0 - 1.5]) col.push({ x: s * 1.05, z, r: 0.5 });
  if (kind === 0) {
    // rag poles on the crown: the wind is never still up here
    for (let i = 0; i < 3; i++) {
      const x = range(r, -1.6, 1.6), z = cz + range(r, -1.2, 0.8), h = range(r, 1.6, 2.6);
      wood(b, pole([x, MH - 0.5, z], [x + range(r, 0.2, 0.5), MH + h, z + range(r, -0.2, 0.2)], 0.06, 0.035, 5), pick(r, WOODS), { surf: 'bark' }, { damp: 0 });
      b.add(tatter(0.34, 1.0, seed + i, { nx: 3, ny: 5, torn: 0.55, fold: 0.1 }), pick(r, [C.ragPale, C.ragRed, C.rag]), { p: [x + 0.55, MH + h - 0.1, z], r: [0, 0, 1.1], mat: matCloth, surf: 'cloth', jitter: 0.08 });
    }
  } else if (drowned) {
    addWater(b, 0.6, z0 + 1.7, 4.6, 2.6, seed);
    for (let i = 0; i < 9; i++) addTuft(b, range(r, -5, 5.5), z0 + range(r, 0.4, 4.8), seed + i, range(r, 0.6, 1.1), 0x4a5030);
  } else if (low) {
    // every hound has its stone, and its name on it
    for (let i = 0; i < 7; i++) {
      const a = Math.PI / 2 + (i - 3) * 0.36 + (i > 2 ? 0.12 : -0.12), d = R + range(r, 0.5, 1.5);
      if (Math.abs(i - 3) < 1) continue;
      const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(range(r, -0.1, 0.1), Math.PI / 2 - a + range(r, -0.3, 0.3), range(r, -0.12, 0.12))).setPosition(Math.cos(a) * d, 0, cz + Math.sin(a) * d * 0.9);
      b.within(m, () => {
        stone(b, chunk(0.5, 0.8, 0.2, seed + 40 + i, 0.04), pick(r, cols), { p: [0, 0.36, 0] }, st);
        b.within(new THREE.Matrix4().makeTranslation(0, 0.42, 0.1), () => addWriting(b, 0.36, 0.22, 2, seed + i, 0x1d1c19));
      });
      col.push({ x: Math.cos(a) * d, z: cz + Math.sin(a) * d * 0.9, r: 0.3 });
    }
    addBone(b, placeY(1.6, 0, z0 + 0.9, 0.7), 0.4, 1.2, C.boneOld);
  }
  for (let i = 0; i < 6; i++) addTuft(b, range(r, -R, R), cz + R * 0.9 + range(r, -0.2, 0.8), seed + 50 + i, 0.4);
  const o = done(b, 'barrow', R * 2 + 0.6, R * 1.8 + 2.4, col);
  return { ...o, doorAnchor: anchorAt(o.object, 'door', 0, 0, z0 + 0.9) };
}

/**
 * Way down into a crypt: a small stone mausoleum with a heavy door.
 * kind 0: village crypt, the door chained from outside; 1: sunken shrine, tilted and half under
 * black water; 2: royal tomb: a porch on two columns, two crowns over the door, rime on every ledge.
 */
export function createCryptEntrance(seed = 1, kind = seed % 3): Prop & { doorAnchor: THREE.Object3D } {
  setColorSeed(seed + 4600);
  const r = rng(seed * 43 + 5);
  const b = new ModelBuilder();
  b.aoHeight = 0.9; b.aoStrength = 0.28;
  const royal = kind === 2, sunk = kind === 1;
  const W = royal ? 6.2 : 5.0, D = royal ? 4.4 : 3.8, WH = royal ? 3.85 : 3.3, T = 0.6, fz = D / 2 - T / 2;
  const cols = sunk ? [0x4a544c, 0x424c46, 0x525c52, 0x3a443e] : royal ? [0x7c8690, 0x727c88, 0x868f98, 0x6a747e] : WALLS;
  const sh: ShadeOpts = { moss: royal ? 0 : sunk ? 0.8 : 0.4, rime: royal ? 1 : 0 };
  const pale = tone(cols[2], 1.2);
  const body = () => {
    b.within(placeY(0, 0, fz), () => blockWall(b, { len: W, t: T, seed: seed * 3 + 1, cols, shade: sh, height: () => WH, holes: [[-0.85, 0.85, 0, 2.5]] }));
    b.within(placeY(0, 0, -fz, Math.PI), () => blockWall(b, { len: W, t: T, seed: seed * 3 + 2, cols, shade: sh, height: () => WH }));
    for (const s of [-1, 1]) b.within(placeY(s * (W / 2 - T / 2), 0, 0, (s * Math.PI) / 2), () => blockWall(b, { len: D - 2 * T + 0.1, t: T, seed: seed * 3 + 3 + s, cols, shade: sh, height: () => WH }));
    // cornice, and a roof whose gable faces the visitor
    const pd = royal ? 2.2 : 0;
    stone(b, chunk(W + 0.5, 0.3, D + 0.5 + pd, seed + 5, 0.03), pale, { p: [0, WH + 0.15, pd / 2] }, sh);
    stone(b, taperBox(W + 0.3, D + 0.3 + pd, 0.3, D + 0.3 + pd, royal ? 1.5 : 1.2), tone(cols[1], 0.85), { p: [0, WH + 0.3, pd / 2], jitter: 0.04 }, { ...sh, moss: royal ? 0 : 0.6 });
    // the doorway: dark, a door of black oak and iron, a pale frame
    b.add(box(1.7, 2.5, 0.1), C.black, { p: [0, 1.25, fz - 0.26], jitter: 0 });
    b.add(cbox(1.62, 2.42, 0.12, 0.02), 0x2c2826, { p: [0, 1.21, fz - 0.14], surf: 'wood', jitter: 0.05, faceColor: (c, _n, _f, out) => { out.multiplyScalar(Math.floor((c.x + 4) / 0.27) % 2 ? 0.8 : 1.12); } });
    for (const y of [0.45, 1.25, 2.05]) iron(b, box(1.62, 0.13, 0.05), { p: [0, y, fz - 0.06] }, 0x4a4743);
    for (const s of [-1, 1]) stone(b, chunk(0.42, 2.5, T + 0.2, seed + 7 + s, 0.03), pale, { p: [s * 1.06, 1.25, fz] }, { ...sh, moss: 0.15 });
    stone(b, chunk(2.7, 0.44, T + 0.28, seed + 9, 0.03), pale, { p: [0, 2.72, fz] }, sh);
    stone(b, chunk(3.3, 0.2, 0.8, seed + 10, 0.03), tone(cols[0], 0.9), { p: [0, 0.1, fz + T / 2 + 0.34] }, sh);
    stone(b, chunk(4.0, 0.12, 0.7, seed + 11, 0.03), tone(cols[1], 0.8), { p: [0, 0.06, fz + T / 2 + 0.98] }, sh);
    if (kind === 0) {
      // chained shut, from outside
      const zc = fz + 0.02;
      for (const s of [-1, 1]) for (let i = 0; i < 10; i++) {
        const t = i / 9;
        iron(b, cbox(0.11, 0.2, 0.05, 0.015), { p: [s * (-0.95 + t * 1.9), 2.25 - t * 1.75, zc + (i % 2) * 0.03], r: [0, i % 2 ? Math.PI / 2 : 0, s * 0.82] }, i % 2 ? 0x55524c : 0x33312e);
      }
      iron(b, cbox(0.3, 0.34, 0.12, 0.02), { p: [0, 1.3, zc + 0.08] }, mixHex(C.iron, C.rust, 0.55));
      iron(b, new THREE.TorusGeometry(0.11, 0.035, 4, 7, Math.PI), { p: [0, 1.47, zc + 0.08] }, 0x45423e);
      for (const s of [-1, 1]) iron(b, new THREE.TorusGeometry(0.1, 0.035, 4, 7), { p: [s * 1.0, s > 0 ? 0.45 : 2.3, zc] }, 0x45423e);
    } else if (royal) {
      // two crowns over the door, and the porch on its columns
      for (const s of [-1, 1]) b.within(new THREE.Matrix4().makeTranslation(s * 0.62, 3.2, fz + T / 2 + 0.03), () => {
        b.add(box(0.56, 0.13, 0.05), 0xb8a45c, { jitter: 0 });
        for (const x of [-0.22, 0, 0.22]) b.add(box(0.13, 0.13, 0.05), 0xb8a45c, { p: [x, 0.14, 0], r: [0, 0, Math.PI / 4], jitter: 0 });
      });
      for (const s of [-1, 1]) {
        const x = s * (W / 2 - 0.55), z = fz + 2.0;
        stone(b, chunk(0.85, 0.3, 0.85, seed + 12 + s, 0.03), pale, { p: [x, 0.15, z] }, sh);
        stone(b, column([{ y: 0.3, rx: 0.36 }, { y: 0.5, rx: 0.3 }, { y: WH - 0.35, rx: 0.27 }, { y: WH - 0.15, rx: 0.4 }, { y: WH, rx: 0.42 }], 8, 0, seed + s, false), cols[2], { p: [x, 0, z], r: [0, Math.PI / 8, 0] }, sh);
      }
    } else {
      for (let i = 0; i < 7; i++) { const len = range(r, 0.3, 1.1); b.add(box(0.09, len, 0.05), tone(0x5c7c2c, range(r, 0.7, 1.1)), { p: [range(r, -W / 2, W / 2), WH - len / 2, fz + T / 2 + 0.2], jitter: 0.05 }); }
    }
  };
  if (sunk) b.within(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-0.07, 0, 0.09)).setPosition(0.2, -0.75, 0), body); else body();
  if (sunk) {
    addWater(b, 0.4, 0.6, 5.6, 4.4, seed);
    for (let i = 0; i < 10; i++) { const a = r() * 6.28; addTuft(b, 0.4 + Math.cos(a) * range(r, 4.5, 6.2), 1.0 + Math.sin(a) * range(r, 3.6, 4.8), seed + i, range(r, 0.6, 1.1), 0x4a5030); }
  }
  const hw = W / 2 - 0.3, hd = D / 2 - 0.3;
  const col = [...wallCircles(-hw, -hd, hw, -hd, 0.6), ...wallCircles(-hw, hd, hw, hd, 0.6), ...wallCircles(-hw, -hd, -hw, hd, 0.6), ...wallCircles(hw, -hd, hw, hd, 0.6), { x: 0, z: 0, r: Math.min(hw, hd) }];
  if (royal) for (const s of [-1, 1]) col.push({ x: s * (W / 2 - 0.55), z: fz + 2.0, r: 0.45 });
  const o = done(b, 'crypt-entrance', W + 1, D + (royal ? 5.4 : 3.4), col);
  return { ...o, doorAnchor: anchorAt(o.object, 'door', 0, 0, D / 2 + (royal ? 1.2 : 1.5)) };
}

/** Cave mouth in a rock face, hung with old webs and the small bones caught in them. */
export function createCaveMouth(seed = 1): Prop & { doorAnchor: THREE.Object3D } {
  setColorSeed(seed + 4700);
  const r = rng(seed * 47 + 3);
  const b = new ModelBuilder();
  b.aoHeight = 1.0; b.aoStrength = 0.3;
  const cols = [0x55575a, 0x4a4c50, 0x606266, 0x3f4144];
  const rock = (x: number, y: number, z: number, sx: number, sy: number, sz: number, sd: number, f = 1, detail = 1) =>
    stone(b, rockGeo(seed * 7 + sd, detail), tone(pick(r, cols), f), { p: [x, y, z], s: [sx, sy, sz], r: [range(r, -0.15, 0.15), r() * 6.28, range(r, -0.15, 0.15)], jitter: 0.07 }, { moss: 0.14, mossCol: 0x47502e, lichen: 0.4, seed: seed + sd, dampH: 1.2, damp: 0.5 });
  // the cliff: two shoulders, a brow over the mouth and a mass behind
  rock(-3.7, 1.9, -1.2, 2.9, 2.9, 2.6, 1, 1, 2);
  rock(3.8, 2.1, -1.0, 3.0, 3.2, 2.7, 2, 1, 2);
  rock(-6.3, 1.0, -1.6, 2.2, 1.8, 2.2, 3, 0.9);
  rock(6.5, 1.1, -1.8, 2.4, 1.9, 2.2, 4, 0.9);
  rock(0, 4.7, -1.6, 4.3, 1.9, 3.0, 5, 1.05, 2);
  rock(-1.4, 5.9, -3.2, 3.6, 2.2, 3.0, 6, 0.85);
  rock(2.6, 5.5, -3.4, 3.4, 2.0, 2.8, 7, 0.85);
  rock(0, 2.0, -4.8, 5.5, 3.6, 2.6, 8, 0.7);
  b.add(new THREE.PlaneGeometry(4.4, 3.6), C.black, { p: [0, 1.7, -1.3], jitter: 0 });
  rock(-1.55, 0.5, 0.35, 0.7, 0.9, 0.7, 9);
  rock(1.6, 0.4, 0.5, 0.6, 0.7, 0.6, 10);
  for (let i = 0; i < 4; i++) { const len = range(r, 0.45, 0.9); stone(b, new THREE.ConeGeometry(range(r, 0.14, 0.22), len, 5).rotateX(Math.PI), cols[i % 4], { p: [-1.0 + i * 0.66 + range(r, -0.1, 0.1), 3.2 - len / 2, range(r, -0.5, 0.0)] }, { moss: 0 }); }
  // webs across the upper corners, grey with dust
  const web = 0xb4b3aa;
  const strand = (p0: V3, p1: V3, w = 0.04) => b.add(beam(p0, p1, w, 0.025, 0.006, false), web, { jitter: 0.05 });
  for (const s of [-1, 1]) {
    const c0: V3 = [s * 1.75, 3.05, 0.2];
    const ends: V3[] = [];
    for (let i = 0; i < 5; i++) { const a = -0.15 - i * 0.36; ends.push([c0[0] - s * Math.cos(a) * range(r, 1.5, 2.1), c0[1] + Math.sin(a) * range(r, 1.5, 2.1), 0.2 + i * 0.03]); strand(c0, ends[i]); }
    for (const t of [0.45, 0.8]) for (let i = 0; i < 4; i++) {
      const p = (e: V3): V3 => [c0[0] + (e[0] - c0[0]) * t, c0[1] + (e[1] - c0[1]) * t - 0.05, c0[2] + (e[2] - c0[2]) * t];
      strand(p(ends[i]), p(ends[i + 1]), 0.035);
    }
  }
  // what the webs caught
  for (let i = 0; i < 4; i++) {
    const x = -1.2 + i * 0.75 + range(r, -0.15, 0.15), len = range(r, 0.4, 0.9);
    b.add(box(0.03, len, 0.02), web, { p: [x, 2.7 - len / 2, 0.25], jitter: 0 });
    if (i % 2) addBone(b, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, 0, 1.3)).setPosition(x, 2.7 - len - 0.1, 0.25), 0.22, 0.8, C.bone);
    else b.add(blob(0.16, { detail: 0, amp: 0.2, seed: seed + i, scale: [0.8, 1.5, 0.8] }), 0xc4c2b6, { p: [x, 2.7 - len - 0.2, 0.25], jitter: 0.06 });
  }
  addRubble(b, 8, 0, 1.8, 3.6, 1.0, seed, cols, [0.25, 0.6]);
  for (let i = 0; i < 6; i++) addTuft(b, range(r, -6, 6), range(r, 0.8, 2.4), seed + i, 0.4);
  const o = done(b, 'cave-mouth', 17, 9, [
    { x: -3.8, z: -1.2, r: 2.6 }, { x: 3.9, z: -1.0, r: 2.7 }, { x: -6.3, z: -1.6, r: 1.8 }, { x: 6.5, z: -1.8, r: 1.9 }, { x: 0, z: -3.4, r: 3.2 }, { x: 0, z: -1.2, r: 1.5 },
  ]);
  return { ...o, doorAnchor: anchorAt(o.object, 'door', 0, 0, 1.3) };
}

// ------------------------------------------------------------------ wrecks, camps and what the road leaves

/** Bakes a finished prop into a builder (its meshes keep their materials), placed by `m`. */
export function bakeInto(b: ModelBuilder, p: { object: THREE.Object3D }, m: THREE.Matrix4): void {
  p.object.updateMatrixWorld(true);
  const frame = b.frame ? b.frame.clone().multiply(m) : m;
  p.object.traverse((n) => {
    const mesh = n as THREE.Mesh;
    if (!mesh.isMesh) return;
    b.addColored(mesh.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(frame, mesh.matrixWorld)), mesh.material as THREE.Material);
    mesh.geometry.dispose();
  });
}

/** Drops whole quads from a grid geometry: torn cloth. */
function tear(g: THREE.BufferGeometry, p: number, seed: number): THREE.BufferGeometry {
  const src = (g.index ? g.toNonIndexed() : g).attributes.position as THREE.BufferAttribute;
  const r = rng(seed * 3 + 1), out: number[] = [];
  for (let i = 0; i < src.count; i += 6) {
    if (r() < p) continue;
    for (let k = i; k < Math.min(i + 6, src.count); k++) out.push(src.getX(k), src.getY(k), src.getZ(k));
  }
  const o = new THREE.BufferGeometry();
  o.setAttribute('position', new THREE.Float32BufferAttribute(out, 3));
  o.computeVertexNormals();
  return o;
}

/** Cloth sheet over a point function P(u, v), u and v in 0..1 (for matCloth). */
function sheet(P: (u: number, v: number) => V3, nu: number, nv: number): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) pos.push(...P(i / nu, j / nv));
  for (let j = 0; j < nv; j++) for (let i = 0; i < nu; i++) { const a = j * (nu + 1) + i, c = a + nu + 1; idx.push(a, c, a + 1, a + 1, c, c + 1); }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Spoked cart wheel in the frame's xy plane (axle along z). */
function addWheel(b: ModelBuilder, m: THREE.Matrix4, R = 0.55, broken = false): void {
  b.within(m, () => {
    b.add(new THREE.TorusGeometry(R, 0.065, 4, 10, broken ? Math.PI * 1.45 : Math.PI * 2), C.woodDark, { surf: 'wood', jitter: 0.08 });
    for (let i = 0; i < (broken ? 4 : 6); i++) { const a = (i / 6) * Math.PI * 2 + 0.3; b.add(beam([0, 0, 0], [Math.cos(a) * R, Math.sin(a) * R, 0], 0.07, 0.06, 0.012, false), C.wood, { surf: 'wood', jitter: 0.06 }); }
    b.add(new THREE.CylinderGeometry(0.12, 0.12, 0.2, 6).rotateX(Math.PI / 2), C.woodPale, { surf: 'wood', jitter: 0.06 });
    iron(b, new THREE.CylinderGeometry(0.07, 0.07, 0.24, 5).rotateX(Math.PI / 2), {}, 0x33312e);
  });
}

/** Someone wrapped for burial: a long bundle bound with cord, lying along the frame's x. */
function addShroud(b: ModelBuilder, m: THREE.Matrix4, seed: number, len = 1.7): void {
  b.within(m, () => {
    b.add(blob(0.25, { detail: 1, amp: 0.14, seed, scale: [len / 0.5, 0.8, 1] }), pick(rng(seed), [C.rag, C.ragPale, 0x7a705c]), { p: [0, 0.2, 0], surf: 'cloth', jitter: 0.08, faceColor: (_c, n, _f, out) => { out.multiplyScalar(n.y > 0.3 ? 1.15 : 0.72); } });
    for (const k of [-0.3, 0.02, 0.32]) b.add(box(0.05, 0.42, 0.52), tone(C.rope, 0.55), { p: [k * len, 0.2, 0], jitter: 0 });
  });
}

/**
 * Broken cart. kind 0: a covered wagon down on one axle, gone through, a child's shoe left behind;
 * 1: a flat cart thrown on its side, its shrouded load spilled, the horse's bones still in the shafts.
 */
export function createBrokenCart(seed = 1, kind = seed % 2): Prop {
  setColorSeed(seed + 4800);
  const r = rng(seed * 53 + 7);
  const b = new ModelBuilder();
  b.aoHeight = 0.5; b.aoStrength = 0.3;
  const L = 2.9, W = 1.45;
  const bed = () => {
    for (let i = 0; i < 5; i++) wood(b, barX(L, 0.08, W / 5 - 0.02, 0.015), WOODS[(i + seed) % 5], { p: [0, 0, (i - 2) * (W / 5)] });
    for (const s of [-1, 1]) {
      for (const y of [0.2, 0.42]) wood(b, barX(L, 0.17, 0.06, 0.015), WOODS[(s + 2 + seed) % 5], { p: [0, y, s * (W / 2 - 0.03)] });
      for (const x of [-L / 2 + 0.15, 0, L / 2 - 0.15]) wood(b, bar(0.08, 0.62, 0.08, 0.015), C.woodDark, { p: [x, 0.3, s * (W / 2 + 0.03)] });
    }
  };
  const axle = (x: number) => wood(b, barZ(W + 0.5, 0.12, 0.12, 0.02), C.woodDark, { p: [x, -0.12, 0] });
  if (kind === 0) {
    const M = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.1, 0, -0.13)).setPosition(0, 0.74, 0);
    b.within(M, () => {
      bed();
      for (const x of [-L / 2 + 0.55, L / 2 - 0.55]) axle(x);
      for (const [x, s] of [[-L / 2 + 0.55, 1], [-L / 2 + 0.55, -1], [L / 2 - 0.55, -1]]) addWheel(b, new THREE.Matrix4().makeTranslation(x, -0.12, s * (W / 2 + 0.24)));
      wood(b, barZ(W, 0.07, 0.3, 0.015), C.woodPale, { p: [L / 2 - 0.25, 0.62, 0] });
      // hoops, and what is left of the cover
      for (let i = 0; i < 4; i++) b.add(new THREE.TorusGeometry(W / 2, 0.035, 4, 8, Math.PI).rotateY(Math.PI / 2), C.woodPale, { p: [-L / 2 + 0.2 + i * ((L - 0.4) / 3), 0.5, 0], surf: 'wood', jitter: 0.06 });
      b.add(tear(new THREE.CylinderGeometry(W / 2 + 0.04, W / 2 + 0.04, L * 0.7, 8, 4, true, 0, Math.PI).rotateZ(Math.PI / 2), 0.3, seed), C.ragPale, { p: [-0.35, 0.5, 0], mat: matCloth, surf: 'cloth', jitter: 0.1 });
      for (const s of [-1, 1]) wood(b, pole([L / 2, -0.05, s * 0.4], [L / 2 + 2.1, -0.5, s * 0.5], 0.05, 0.04, 5), C.wood, {}, { damp: 0 });
    });
    addWheel(b, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.PI / 2 - 0.12, 0, 0.4)).setPosition(2.3, 0.1, 1.7), 0.55, true);
    // gone through: an emptied chest, slit sacks, and one small shoe nobody came back for
    const ch = createCacheChest('wood', seed);
    ch.lid.rotation.x = -1.9;
    bakeInto(b, ch, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, 0.7, 1.35)).setPosition(-0.6, 0.3, 2.0));
    for (let i = 0; i < 3; i++) b.add(blob(0.27, { detail: 1, amp: 0.2, seed: seed + i, flatBottom: -0.12 }), pick(r, [C.ragPale, C.rag, 0x7a705c]), { p: [range(r, 0.2, 1.6), 0.14, range(r, -2.2, -1.5)], s: [1.3, 0.75, 1], r: [0, r() * 3, 0], surf: 'cloth', jitter: 0.08 });
    b.add(new THREE.CircleGeometry(0.4, 7).rotateX(-Math.PI / 2), 0x9a8c62, { p: [1.3, 0.02, -1.45], s: [1.3, 1, 0.8], surf: 'dirt', jitter: 0.14 });
    b.add(tatter(0.7, 0.9, seed, { nx: 3, ny: 3, torn: 0.5 }).rotateX(-Math.PI / 2), C.ragBlue, { p: [-1.8, 0.03, 1.5], r: [0, 0.6, 0], mat: matCloth, surf: 'cloth', jitter: 0.1 });
    b.add(cbox(0.1, 0.05, 0.2, 0.015), 0x2a1d14, { p: [0.9, 0.025, 2.3], r: [0, 0.5, 0], surf: 'leather', jitter: 0.04 });
    b.add(cbox(0.1, 0.09, 0.11, 0.02), 0x6a4a30, { p: [0.875, 0.09, 2.26], r: [0, 0.5, 0], surf: 'leather', jitter: 0.04 });
  } else {
    const M = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(1.32, 0, 0.06)).setPosition(0, 0.82, -0.3);
    b.within(M, () => {
      bed();
      axle(0);
      for (const s of [-1, 1]) addWheel(b, new THREE.Matrix4().makeTranslation(0, -0.12, s * (W / 2 + 0.24)), 0.6);
    });
    // the shafts, and the horse that died in them
    for (const s of [-1, 1]) wood(b, pole([L / 2 - 0.2, 0.12, s * 0.45 + 0.5], [L / 2 + 2.5, 0.07, s * 0.5 + 0.9], 0.055, 0.04, 5), C.wood, {}, { damp: 0.3 });
    const hx = L / 2 + 1.3, hz = 0.75;
    for (let i = 0; i < 7; i++) bonePart(b, new THREE.IcosahedronGeometry(0.075, 0), { p: [hx - 0.8 + i * 0.24, 0.3 - Math.abs(i - 3) * 0.035, hz], s: [1.2, 0.85, 1], jitter: 0 }, C.boneOld);
    addRibs(b, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.2, Math.PI / 2, 0.1)).setPosition(hx - 0.2, 0.02, hz), 5, 2.0);
    b.within(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, -0.4, -0.25)).setPosition(hx + 1.1, 0.12, hz + 0.25), () => {
      bonePart(b, taperBox(0.24, 0.26, 0.13, 0.14, 0.58).rotateZ(-Math.PI / 2), { jitter: 0.03 }, C.bone);
      for (const s of [-1, 1]) b.add(box(0.09, 0.08, 0.04), C.black, { p: [0.14, 0.03, s * 0.115], jitter: 0 });
      bonePart(b, box(0.42, 0.05, 0.12), { p: [0.3, -0.1, 0], r: [0, 0, -0.12], jitter: 0.03 }, C.boneOld);
    });
    for (const [x, z, ry] of [[hx - 0.7, hz + 0.6, 0.4], [hx - 0.5, hz - 0.55, -0.5], [hx + 0.4, hz + 0.65, 0.9], [hx + 0.5, hz - 0.5, 0.1]]) addBone(b, placeY(x, 0, z, ry), 0.62, 1.7, C.boneOld);
    b.add(new THREE.TorusGeometry(0.3, 0.07, 4, 8), 0x33261c, { p: [hx + 0.62, 0.24, hz + 0.1], r: [0.5, 1.3, 0], surf: 'leather', jitter: 0.08 });
    // the load
    addShroud(b, new THREE.Matrix4().makeRotationY(0.3).setPosition(-0.4, 0, 1.3), seed);
    addShroud(b, new THREE.Matrix4().makeRotationY(-0.5).setPosition(0.9, 0, 2.0), seed + 1, 1.5);
    addShroud(b, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, 1.2, 0.25)).setPosition(-1.3, 0.12, 0.7), seed + 2, 1.2);
    // the bell that warned the road
    wood(b, pole([-L / 2 - 0.1, 0, -0.9], [-L / 2 - 0.5, 1.5, -1.0], 0.05, 0.04, 5), C.woodDark, {}, { damp: 0.3 });
    iron(b, lathe([[0.15, 0], [0.13, 0.05], [0.09, 0.17], [0.03, 0.21]], 6), { p: [-L / 2 - 0.42, 1.2, -0.87] }, mixHex(C.brass, C.rust, 0.5));
  }
  for (let i = 0; i < 5; i++) addTuft(b, range(r, -2.6, 2.6), range(r, -2.2, 2.4), seed + i, 0.36);
  return done(b, 'broken-cart', kind === 0 ? 6.2 : 6.6, 5.0, kind === 0 ? [{ x: -0.5, z: 0, r: 1.25 }, { x: 0.8, z: 0, r: 1.1 }] : [{ x: 0, z: -0.3, r: 1.5 }]);
}

/** Boat wreck: the ribs of a clinker hull heeled over on the shore, a snapped mast across it. */
export function createBoatWreck(seed = 1): Prop {
  setColorSeed(seed + 4900);
  const r = rng(seed * 59 + 3);
  const b = new ModelBuilder();
  b.aoHeight = 0.5; b.aoStrength = 0.3;
  b.add(moundGeo(3.6, 1.7, 0.3, seed, 12, 3, 0.35, 0.3), 0x3a352c, { surf: 'dirt', jitter: 0.08, faceColor: earthTones(seed, 0x3a352c, 0.7, 1.25) });
  b.within(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.48, 0.08, 0.03)).setPosition(0, 0.2, 0.1), () => {
    wood(b, beam([-2.6, 0.05, 0], [2.2, 0.05, 0], 0.16, 0.2, 0.03), C.woodDark, {}, null);
    wood(b, beam([2.2, 0.05, 0], [3.05, 1.2, 0], 0.15, 0.18, 0.03), C.woodDark, {}, null);
    wood(b, beam([-2.6, 0.05, 0], [-2.95, 0.85, 0], 0.15, 0.18, 0.03), C.woodDark, {}, null);
    const tips: V3[][] = [[], []];
    for (let i = 0; i < 7; i++) {
      const x = -2.2 + i * 0.72, w = 1.0 * Math.pow(Math.sin((Math.PI * (i + 1)) / 8), 0.7);
      for (const [si, s] of [[0, -1], [1, 1]]) {
        const gone = s > 0 && (i === 2 || i === 5);
        if (!gone) {
          wood(b, beam([x, 0.05, 0], [x, 0.3, s * w * 0.78], 0.09, 0.1, 0.02, false), WOODS[(i + seed) % 5], {}, null);
          wood(b, beam([x, 0.3, s * w * 0.78], [x, 0.9, s * w], 0.09, 0.1, 0.02), WOODS[(i + seed) % 5], {}, null);
        }
        tips[si].push([x, 0.9, s * w]);
      }
    }
    // strakes: most of the low side, a few lengths of the high one
    for (let i = 0; i < 6; i++) for (const [h, k] of [[0.3, 0.78], [0.6, 0.9], [0.88, 1.0]]) {
      const a = tips[0][i], c = tips[0][i + 1];
      if (r() < 0.86) wood(b, beam([a[0] - 0.05, h, a[2] * k - 0.04], [c[0] + 0.05, h, c[2] * k - 0.04], 0.26, 0.04, 0.01, false), WOODS[(i + Math.round(h * 9)) % 5], {}, null);
      const a2 = tips[1][i], c2 = tips[1][i + 1];
      if (h > 0.8 && i % 3 !== 1) wood(b, beam([a2[0], h, a2[2] + 0.04], [c2[0], h, c2[2] + 0.04], 0.24, 0.04, 0.01, false), C.woodPale, {}, null);
    }
    wood(b, barZ(1.7, 0.26, 0.06, 0.015), C.woodPale, { p: [-0.4, 0.6, 0] }, null);
    wood(b, pole([0.35, 0.1, 0], [0.4, 1.5, 0.05], 0.1, 0.09, 6), C.wood, {}, { damp: 0 });
  });
  wood(b, pole([0.2, 1.2, 0.6], [-2.9, 0.25, 2.3], 0.09, 0.06, 6), C.woodPale, {}, { damp: 0.3 });
  b.add(tatter(1.3, 1.1, seed, { nx: 4, ny: 4, torn: 0.6, fold: 0.1 }), 0x777060, { p: [-1.4, 0.82, 1.5], r: [0.9, 0.5, 0.3], mat: matCloth, surf: 'cloth', jitter: 0.1 });
  wood(b, pole([1.4, 0.06, 1.7], [3.4, 0.1, 2.2], 0.035, 0.035, 5), C.wood, {}, { damp: 0 });
  wood(b, cbox(0.5, 0.04, 0.2, 0.01), C.woodPale, { p: [3.5, 0.1, 2.23], r: [0, -0.25, 0] }, { damp: 0 });
  b.add(new THREE.TorusGeometry(0.24, 0.06, 4, 8).rotateX(Math.PI / 2), C.rope, { p: [2.4, 0.08, -1.2], surf: 'cloth', jitter: 0.08 });
  for (let i = 0; i < 5; i++) addTuft(b, range(r, -3.2, 3.2), range(r, -1.6, 2.2), seed + i, 0.5, 0x4a5030);
  return done(b, 'boat-wreck', 7.0, 4.6, [{ x: -1.2, z: 0.1, r: 1.3 }, { x: 1.0, z: 0.1, r: 1.3 }]);
}

/** One weapon left standing in the ground. kind 0 spear, 1 sword. */
function addStuck(b: ModelBuilder, x: number, z: number, kind: number, seed: number): void {
  const r = rng(seed * 7 + 5);
  const rust = mixHex(0x8a8880, C.rust, range(r, 0.4, 0.75));
  const lx = range(r, -0.5, 0.5), lz = range(r, -0.4, 0.4);
  if (kind === 0) {
    const h = range(r, 1.7, 2.3), top: V3 = [x + lx, h, z + lz];
    wood(b, pole([x, -0.1, z], top, 0.032, 0.028, 5), pick(r, WOODS), {}, { damp: 0.4 });
    iron(b, pole(top, [x + lx * 1.16, h * 1.16, z + lz * 1.16], 0.055, 0.006, 4), {}, rust);
  } else {
    const dir = new THREE.Vector3(lx * 0.5, 1, lz * 0.5).normalize();
    const p = (t: number): V3 => [x + dir.x * t, dir.y * t, z + dir.z * t];
    iron(b, beam(p(-0.1), p(0.72), 0.075, 0.025, 0.006), {}, rust);
    iron(b, beam([p(0.74)[0] - 0.17, p(0.74)[1], p(0.74)[2]], [p(0.74)[0] + 0.17, p(0.74)[1], p(0.74)[2]], 0.05, 0.05, 0.01), {}, 0x45423e);
    b.add(beam(p(0.76), p(0.96), 0.05, 0.05, 0.01), 0x33261c, { surf: 'leather', jitter: 0.05 });
    iron(b, new THREE.OctahedronGeometry(0.055, 0), { p: p(1.0) }, 0x45423e);
  }
}

/** Battlefield debris: a spear and a sword left standing, a split shield, a helm, spent arrows. */
export function createBattleDebris(seed = 1): Prop {
  setColorSeed(seed + 5000);
  const r = rng(seed * 61 + 9);
  const b = new ModelBuilder();
  b.aoHeight = 0.3; b.aoStrength = 0.3;
  addStuck(b, range(r, -0.9, -0.3), range(r, -0.5, 0.2), 0, seed);
  if (seed % 3 !== 2) addStuck(b, range(r, 0.3, 0.9), range(r, -0.2, 0.5), 1, seed + 1);
  else addStuck(b, range(r, 0.3, 0.9), range(r, -0.2, 0.5), 0, seed + 1);
  // split shield: half a round one, boss and rim, the faded device of whoever paid for it
  const paint = pick(r, [C.ragRed, C.ragBlue, 0x4c4a30]);
  b.within(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(-1.25, range(r, 0, 3), 0.1)).setPosition(range(r, -0.3, 0.4), 0.12, range(r, 0.5, 0.9)), () => {
    b.add(new THREE.CylinderGeometry(0.42, 0.42, 0.05, 10, 1, false, 0, Math.PI * 1.15).rotateX(Math.PI / 2), paint, { surf: 'wood', jitter: 0.08, faceColor: (c, _n, _f, out) => { if (Math.abs(c.x) < 0.09) out.multiplyScalar(1.7); } });
    iron(b, new THREE.TorusGeometry(0.42, 0.03, 4, 10, Math.PI * 1.15).rotateZ(-Math.PI / 2), {}, 0x45423e);
    iron(b, lathe([[0.13, 0], [0.1, 0.05], [0, 0.08]], 6).rotateX(Math.PI / 2), { p: [0, 0, 0.03] }, 0x55524c);
  });
  // helm, rolled where it fell
  b.within(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(range(r, -0.6, 0.6), r() * 6, range(r, 0.3, 1.2))).setPosition(range(r, 0.4, 1.0), 0.14, range(r, -0.9, -0.4)), () => {
    iron(b, lathe([[0.2, -0.03], [0.18, 0], [0.175, 0.16], [0.125, 0.27], [0, 0.31]], 7), {}, mixHex(0x6a6862, C.rust, 0.4));
    b.add(box(0.2, 0.04, 0.03), C.black, { p: [0, 0.1, 0.175], jitter: 0 });
  });
  for (let i = 0; i < 3; i++) {
    const x = range(r, -1.1, 1.1), z = range(r, -1.0, 1.0), lx = range(r, -0.3, 0.3), lz = range(r, -0.3, 0.3);
    wood(b, pole([x, -0.05, z], [x + lx, 0.62, z + lz], 0.022, 0.02, 4), C.woodPale, {}, { damp: 0 });
    b.add(box(0.1, 0.16, 0.015), 0x9a988c, { p: [x + lx * 0.9, 0.56, z + lz * 0.9], r: [0, r() * 3, 0], jitter: 0 });
  }
  for (let i = 0; i < 4; i++) addTuft(b, range(r, -1.2, 1.2), range(r, -1.1, 1.1), seed + i, 0.4);
  return done(b, 'battle-debris', 2.6, 2.4, []);
}

/** Torn banner on a leaning pole. */
export function createTornBanner(seed = 1): Prop {
  setColorSeed(seed + 5050);
  const r = rng(seed * 67 + 1);
  const b = new ModelBuilder();
  b.aoHeight = 0.4; b.aoStrength = 0.3;
  const top: V3 = [range(r, 0.3, 0.6), 3.7, range(r, -0.2, 0.2)];
  wood(b, pole([0, -0.1, 0], top, 0.06, 0.045, 6), C.woodDark, {}, { dampH: 1, damp: 0.4 });
  wood(b, beam([top[0] - 0.1, 3.45, top[2]], [top[0] + 1.05, 3.5, top[2]], 0.06, 0.06, 0.012), C.wood, {}, { damp: 0 });
  const col = pick(r, [C.ragRed, C.ragBlue]);
  b.add(tatter(0.95, 1.9, seed, { nx: 5, ny: 7, torn: 0.6, holes: 0.12, fold: 0.09 }), col, { p: [top[0] + 0.5, 3.46, top[2]], mat: matCloth, surf: 'cloth', jitter: 0.08, faceColor: (c, _n, _f, out) => { if (Math.abs(c.x - top[0] - 0.5) < 0.12) out.lerp(new THREE.Color(0xa69c82), 0.8); } });
  iron(b, pole(top, [top[0] * 1.08, 4.0, top[2] * 1.08], 0.05, 0.006, 4), {}, mixHex(0x8a8880, C.rust, 0.5));
  for (let i = 0; i < 3; i++) { const a = r() * 6.28, s = range(r, 0.2, 0.32); stone(b, rockGeo(seed + i, 0), pick(r, STONES), { p: [Math.cos(a) * 0.3, s * 0.4, Math.sin(a) * 0.3], s: [s, s * 0.8, s] }, { moss: 0.3, seed: seed + i }); }
  return done(b, 'torn-banner', 2.0, 1.2, [{ x: 0, z: 0, r: 0.3 }]);
}

/** Hermit's hut: woven reed walls under tiers of thatch, a cold pan by the door, the walls covered in writing. */
export function createHermitHut(seed = 1): Prop {
  setColorSeed(seed + 5100);
  const r = rng(seed * 71 + 3);
  const b = new ModelBuilder();
  b.aoHeight = 0.8; b.aoStrength = 0.3;
  const R = 2.1;
  b.add(new THREE.CylinderGeometry(R, R * 1.05, 1.3, 10, 4, true), 0x5a5034, { p: [0, 0.65, 0], surf: 'thatch', jitter: 0.1, group: 2, faceColor: (c, _n, _f, out) => { out.multiplyScalar(Math.floor(c.y / 0.33) % 2 ? 0.74 : 1.08); } });
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2 + 0.31; wood(b, pole([Math.cos(a) * (R + 0.05), 0, Math.sin(a) * (R + 0.05)], [Math.cos(a) * (R + 0.02), 1.4, Math.sin(a) * (R + 0.02)], 0.06, 0.05, 5), C.woodDark, { surf: 'bark' }, { damp: 0.4 }); }
  // thatch in three tiers, each darker under its eave
  const tiers: [number, number, number, number, number][] = [[2.8, 1.9, 1.0, 1.95, 0x5e5434], [2.1, 1.1, 1.8, 2.8, 0x6a5e3a], [1.3, 0.14, 2.65, 3.75, 0x574e32]];
  for (const [rb, rt, y0, y1, col] of tiers) b.add(new THREE.CylinderGeometry(rt, rb, y1 - y0, 10, 1, true), col, {
    p: [0, (y0 + y1) / 2, 0], surf: 'thatch', jitter: 0.12,
    faceColor: (c, _n, _f, out) => { out.multiplyScalar((c.y < y0 + (y1 - y0) * 0.3 ? 0.66 : 1) * (0.85 + 0.3 * noise3(Math.atan2(c.z, c.x) * 3, 0, 0, seed))); },
  });
  for (const [rb, y] of [[2.8, 1.0], [2.1, 1.8], [1.3, 2.65]]) b.add(new THREE.RingGeometry(rb - 0.5, rb, 10).rotateX(Math.PI / 2), 0x1d1a14, { p: [0, y, 0], jitter: 0 });
  b.add(blob(0.24, { detail: 0, amp: 0.2, seed }), 0x4e4630, { p: [0, 3.82, 0], s: [1, 1.4, 1], surf: 'thatch', jitter: 0.1 });
  // the door: dark, a hide half drawn across
  b.add(box(1.0, 1.5, 0.5), C.black, { p: [0, 0.75, R - 0.12], jitter: 0 });
  for (const s of [-1, 1]) wood(b, bar(0.13, 1.7, 0.13, 0.03), C.woodDark, { p: [s * 0.58, 0.85, R + 0.14] });
  wood(b, barX(1.5, 0.14, 0.16, 0.03), C.wood, { p: [0, 1.7, R + 0.14] });
  b.add(tatter(0.62, 1.35, seed, { nx: 3, ny: 4, torn: 0.3, fold: 0.05 }), 0x4a3c2c, { p: [-0.2, 1.62, R + 0.16], mat: matCloth, surf: 'leather', jitter: 0.08 });
  // bark sheets pinned up outside, every one written to its edge
  for (const a of [-0.62, 0.66, 1.05]) b.within(new THREE.Matrix4().makeRotationY(a).multiply(new THREE.Matrix4().makeTranslation(0, 0.38, R + 0.06)), () => {
    b.add(box(0.56, 0.8, 0.03), 0x9c9480, { p: [0, 0.4, 0], jitter: 0.05 });
    b.within(new THREE.Matrix4().makeTranslation(0, 0.04, 0.012), () => addWriting(b, 0.46, 0.72, 7, seed + Math.round(a * 10), 0x1d1a14));
  });
  // cold pan on three stones, a drying rack, a seat
  for (let i = 0; i < 3; i++) { const a = (i / 3) * 6.28; stone(b, rockGeo(seed + i, 0), pick(r, STONES), { p: [1.9 + Math.cos(a) * 0.3, 0.12, R + 1.5 + Math.sin(a) * 0.3], s: [0.2, 0.16, 0.2] }, { moss: 0.2 }); }
  iron(b, lathe([[0.1, 0.22], [0.36, 0.28], [0.4, 0.38], [0.34, 0.38], [0.3, 0.32]], 8), { p: [1.9, 0, R + 1.5] }, 0x2c2a28);
  b.add(new THREE.CylinderGeometry(0.3, 0.3, 0.03, 8), 0x5a5854, { p: [1.9, 0.335, R + 1.5], jitter: 0.12 });
  for (const s of [-1, 1]) wood(b, pole([-2.2 + s * 0.7, 0, R + 0.9], [-2.2 + s * 0.66, 1.5, R + 0.9], 0.045, 0.04, 5), C.wood, { surf: 'bark' }, { damp: 0.3 });
  wood(b, pole([-3.0, 1.42, R + 0.9], [-1.4, 1.46, R + 0.9], 0.035, 0.03, 5), C.woodPale, {}, { damp: 0 });
  for (let i = 0; i < 4; i++) b.add(blob(0.09, { detail: 0, amp: 0.2, seed: seed + i, scale: [0.7, 2.2, 0.4] }), pick(r, [0x5a5648, 0x6a5e44, 0x4a5040]), { p: [-2.8 + i * 0.4, 1.18, R + 0.9], jitter: 0.08 });
  wood(b, new THREE.CylinderGeometry(0.22, 0.24, 0.36, 7), C.wood, { p: [0.95, 0.18, R + 1.2], surf: 'bark' }, { damp: 0.3 });
  for (let i = 0; i < 3; i++) b.add(cbox(0.3, 0.07, 0.22, 0.012), pick(r, [0x4a2c22, 0x2c3646, 0x3c3426]), { p: [0.95, 0.4 + i * 0.075, R + 1.2], r: [0, range(r, -0.4, 0.4), 0], surf: 'leather', jitter: 0.05 });
  for (let i = 0; i < 6; i++) { const a = r() * 6.28; addTuft(b, Math.cos(a) * 3.2, Math.sin(a) * 3.2, seed + i, range(r, 0.5, 0.9), 0x5a5a34); }
  return done(b, 'hermit-hut', 6.6, 7.4, [{ x: 0, z: 0, r: R + 0.15 }, { x: 1.9, z: R + 1.5, r: 0.4 }]);
}

/** Dry well: a ragged stone ring, a windlass with a frayed rope, coins lying thick on the bottom. */
export function createDryWell(seed = 1): Prop {
  setColorSeed(seed + 5200);
  const r = rng(seed * 73 + 7);
  const b = new ModelBuilder();
  b.aoHeight = 0.4; b.aoStrength = 0.3;
  ringWall(b, { R: 1.0, t: 0.36, bw: 0.52, bh: 0.3, seed, height: (a) => 0.92 + (noise3(a * 1.6, seed, 0.4, seed) - 0.5) * 0.5, shade: { moss: 0.55 } });
  b.add(new THREE.CircleGeometry(0.84, 10).rotateX(-Math.PI / 2), 0x0f0d0b, { p: [0, 0.3, 0], jitter: 0.04 });
  for (let i = 0; i < 14; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 0.68; b.add(box(0.09, 0.012, 0.09), pick(r, [C.gold, C.brass, 0xd0aa48]), { p: [Math.cos(a) * d, 0.31, Math.sin(a) * d], r: [0, r() * 3, 0], mat: matMetal, surf: 'metal', jitter: 0 }); }
  // windlass: one post still true, the other gone over
  wood(b, bar(0.16, 2.5, 0.16, 0.03), C.woodDark, { p: [-1.3, 1.2, 0] }, { dampH: 0.8, damp: 0.4 });
  wood(b, beam([1.3, -0.1, 0], [1.72, 2.2, 0.25], 0.16, 0.16, 0.03), C.wood, {}, { dampH: 0.8, damp: 0.4 });
  wood(b, pole([-1.4, 2.05, 0], [1.6, 1.92, 0.2], 0.09, 0.09, 6), C.woodPale, {}, { damp: 0 });
  b.add(new THREE.TorusGeometry(0.14, 0.05, 4, 8).rotateY(Math.PI / 2), C.rope, { p: [-0.2, 2.0, 0.03], surf: 'cloth', jitter: 0.08 });
  b.add(ropeGeo([[-0.05, 1.95, 0.05], [0, 1.4, 0.05], [0.04, 0.9, 0.02]], 0.028), C.rope, { surf: 'cloth', jitter: 0.08 });
  iron(b, beam([-1.42, 2.05, 0], [-1.62, 2.05, 0], 0.05, 0.05, 0.01), {}, 0x33312e);
  iron(b, beam([-1.62, 2.05, 0], [-1.62, 1.75, 0.12], 0.05, 0.05, 0.01), {}, 0x33312e);
  for (let i = 0; i < 2; i++) b.add(tatter(0.16, 0.5, seed + i, { nx: 2, ny: 3, torn: 0.5 }), pick(r, [C.ragRed, C.ragPale, C.ragBlue]), { p: [-1.3, 1.9 - i * 0.4, 0.1], r: [0, i * 1.5, 0], mat: matCloth, surf: 'cloth', jitter: 0.08 });
  // bucket on its side, paving round the ring
  b.within(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, 0.6, 1.45)).setPosition(1.5, 0.2, 1.3), () => {
    wood(b, lathe([[0.15, 0], [0.2, 0.36], [0.17, 0.36], [0.13, 0.04]], 7), C.wood, {}, null);
    for (const y of [0.07, 0.29]) iron(b, new THREE.TorusGeometry(0.19, 0.022, 4, 7).rotateX(Math.PI / 2), { p: [0, y, 0] }, 0x33312e);
  });
  for (let i = 0; i < 8; i++) { const a = (i / 8) * 6.28 + range(r, -0.2, 0.2), d = range(r, 1.55, 2.0); stone(b, chunk(range(r, 0.5, 0.85), 0.08, range(r, 0.4, 0.7), seed + i, 0.02), pick(r, [C.ashDark, 0x56585a, C.ash]), { p: [Math.cos(a) * d, 0.02, Math.sin(a) * d], r: [0, r() * 3, 0] }, { damp: 0, moss: 0.4, seed: seed + i }); }
  for (let i = 0; i < 5; i++) { const a = r() * 6.28; addTuft(b, Math.cos(a) * 2.3, Math.sin(a) * 2.3, seed + i, 0.4); }
  return done(b, 'dry-well', 4.4, 4.4, [{ x: 0, z: 0, r: 1.25 }, { x: -1.3, z: 0, r: 0.25 }, { x: 1.4, z: 0.05, r: 0.25 }]);
}
