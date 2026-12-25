// Procedural buildings, props and landmarks. Every builder returns { object, footprint }
// where footprint is the local XZ collision box size centered at the origin.
//
// Look: stylized hi-fi medieval. Chamfered (beveled) members catch a highlight on every edge;
// surfaces carry procedural detail from the shared surface shader (masonry, plaster, wood grain,
// roof tiles, thatch, metal); colour is weathered per vertex (grime at the foot of walls, moss).
// At most four materials (draw calls) per structure.
import * as THREE from 'three';
import { colored, matCloth, matEmissive, matMetal, matStandard, setColorSeed, SURF, type SurfaceKind } from './materials';
import {
  ModelBuilder, blob, creased, fixWinding, lathe, noise3, pick, placeY, prism, range, rng, smoothstep, sweep,
  taperBox, xform, type PartOpts, type V3,
} from './util';

export interface Built {
  object: THREE.Group;
  footprint: { w: number; d: number };
  /** local collision boxes to use instead of the single footprint box (body + outbuildings, gate posts) */
  boxes?: LocalBox[];
  /** chimney top of a lived-in house: where smoke would rise */
  smokeAnchor?: THREE.Object3D;
}

/** Night-glowing window glass. The game can lower emissiveIntensity by day. */
export const structureMaterials: { windowGlow: THREE.MeshStandardMaterial } = {
  windowGlow: new THREE.MeshStandardMaterial({
    color: 0x3a2a1c,
    emissive: 0xffa748,
    emissiveIntensity: 1.1,
    roughness: 0.4,
    metalness: 0,
    flatShading: true,
  }),
};
structureMaterials.windowGlow.name = 'or-window-glow';

const P = {
  plaster: 0xe2d6bc,
  plasterDark: 0xd2c3a2,
  plasterWarm: 0xdcc39c,
  timber: 0x3d2b1f,
  timberLight: 0x5b4130,
  stone: 0x8a857a,
  stoneDark: 0x6a665e,
  stoneWarm: 0x928473,
  stonePale: 0xa29c8e,
  thatch: 0xa08245,
  thatchDark: 0x76603a,
  shingle: 0x9a5038,
  slate: 0x56606c,
  door: 0x5a3a24,
  iron: 0x3c3a38,
  moss: 0x5a6e34,
  wood: 0x7a5636,
  woodDark: 0x4e3826,
  straw: 0xc4a65e,
  canvas: 0xd8cbab,
  gold: 0xc9a03e,
  bone: 0xd8cfb8,
};
const SHUTTERS = [0x4d6a4a, 0x3f5a72, 0x7a3b2e, 0x6b5a3a, 0x5a4a62];
const TIMBERS = [0x3d2b1f, 0x43301f, 0x372619];

function shade(hex: number, f: number): number {
  return new THREE.Color(hex).multiplyScalar(f).getHex();
}

function finish(b: ModelBuilder, name: string, w: number, d: number): Built {
  return { object: b.build(name), footprint: { w, d } };
}

function mossy(base: number, amount = 0.6, seed = 1): PartOpts['faceColor'] {
  const r = rng(seed);
  const moss = new THREE.Color(P.moss);
  return (c, n, _f, out) => {
    if (n.y > 0.6 && r() < amount) out.copy(moss).multiplyScalar(0.9 + r() * 0.25);
    else if (c.y < 0.5 && r() < amount * 0.5) out.lerp(moss, 0.6);
    else void base;
  };
}

// ------------------------------------------------------------------ geometry helpers

/**
 * Chamfered box (44 tris): six faces, twelve 45° edge strips and eight corner facets, with
 * crisp normals, so every edge catches a thin highlight like a beveled game asset.
 */
function cbox(w: number, h: number, d: number, c = 0.03): THREE.BufferGeometry {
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

/** Plain 12-tri box with hard normals (cheap repeated parts). */
function box(w: number, h: number, d: number): THREE.BufferGeometry {
  return new THREE.BoxGeometry(w, h, d);
}

/**
 * Bar along local Y with a chamfered rectangular section (8 sides): 16 tris, +12 with caps.
 * Cheaper than cbox for long members whose ends are hidden.
 */
function bar(w: number, h: number, d: number, c = 0.022, caps = true): THREE.BufferGeometry {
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

/** Bar along local X (len), section h (y) × d (z). */
function barX(len: number, h: number, d: number, c = 0.022, caps = true): THREE.BufferGeometry {
  return bar(h, len, d, c, caps).rotateZ(Math.PI / 2);
}

/** Adds a part whose colour fades with height (grime at the foot of walls, sun-bleached tops). */
function addGrad(b: ModelBuilder, geo: THREE.BufferGeometry, color: number, o: PartOpts, grad: (y: number, n: THREE.Vector3) => number, tintCol?: number): void {
  const g = colored(geo, color, o.jitter ?? 0, o.group ?? 1, o.surf ?? 'plain');
  xform(g, o);
  if (b.frame) g.applyMatrix4(b.frame);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const col = g.attributes.color as THREE.BufferAttribute;
  const n = new THREE.Vector3();
  const tc = tintCol !== undefined ? new THREE.Color(tintCol) : null;
  for (let i = 0; i < pos.count; i++) {
    n.fromBufferAttribute(nor, i);
    const f = grad(pos.getY(i), n);
    let r0 = col.getX(i) * f, g0 = col.getY(i) * f, b0 = col.getZ(i) * f;
    if (tc) {
      const t = Math.max(0, Math.min(1, 1 - f)) * 0.8;
      r0 += (tc.r * f - r0) * t; g0 += (tc.g * f - g0) * t; b0 += (tc.b * f - b0) * t;
    }
    col.setXYZ(i, r0, g0, b0);
  }
  b.addColored(g, o.mat ?? matStandard);
}

/** Standard wall grime: darker and a little greener over the first ~1.2 m. */
const grime = (y0 = 0, span = 1.4, k = 0.32) => (y: number) => 1 - k * (1 - smoothstep(y0, y0 + span, y));

/** Wood part with a little brightness jitter per face. */
function wood(b: ModelBuilder, geo: THREE.BufferGeometry, color: number, o: PartOpts = {}): void {
  b.add(geo, color, { jitter: 0.05, surf: 'wood', ...o });
}

function iron(b: ModelBuilder, geo: THREE.BufferGeometry, o: PartOpts = {}, color = P.iron): void {
  b.add(geo, color, { jitter: 0.04, surf: 'metal', mat: matMetal, ...o });
}

function stoneP(b: ModelBuilder, geo: THREE.BufferGeometry, color: number, o: PartOpts = {}): void {
  b.add(geo, color, { jitter: 0.05, surf: 'stone', ...o });
}

/** Beam between two points in the builder's current frame (rotated in the xy plane). */
function beamXY(b: ModelBuilder, x0: number, y0: number, x1: number, y1: number, z: number, t: number, d: number, color: number): void {
  const L = Math.hypot(x1 - x0, y1 - y0);
  wood(b, bar(t, L, d, 0.022), color, { p: [(x0 + x1) / 2, (y0 + y1) / 2, z], r: [0, 0, -Math.atan2(x1 - x0, y1 - y0)] });
}

/** Barrel: bellied staves with alternating tone, lid, three iron hoops. */
function addBarrel(b: ModelBuilder, x: number, y: number, z: number, s = 1, rotY = 0, seg = 12): void {
  const prof: [number, number][] = [];
  for (let i = 0; i <= 5; i++) {
    const t = i / 5;
    prof.push([(0.3 + Math.sin(t * Math.PI) * 0.055) * s, t * 0.9 * s]);
  }
  const rows = prof.length - 1;
  b.add(lathe(prof, seg), P.wood, {
    p: [x, y, z], r: [0, rotY, 0], jitter: 0, surf: 'wood',
    faceColor: (_c, _n, f, out) => { const col = Math.floor(f / (rows * 2)); out.multiplyScalar(col % 2 ? 0.84 : 1.02 + (col % 3) * 0.03); },
  });
  b.add(new THREE.CircleGeometry(0.3 * s, seg).rotateX(-Math.PI / 2), shade(P.wood, 0.8), { p: [x, y + 0.885 * s, z], jitter: 0, surf: 'wood' });
  for (const t of [0.1, 0.5, 0.9]) {
    const rr = (0.3 + Math.sin(t * Math.PI) * 0.055) * s + 0.008;
    iron(b, new THREE.CylinderGeometry(rr, rr, 0.05 * s, seg, 1, true), { p: [x, y + t * 0.9 * s, z] });
  }
}

/** Crate: plank box with a darker frame on all edges and a diagonal brace. */
function addCrate(b: ModelBuilder, x: number, y: number, z: number, S = 0.85, rotY = 0): void {
  b.within(placeY(x, y, z, rotY), () => {
    wood(b, box(S - 0.02, S - 0.02, S - 0.02), 0x8a6a44, { p: [0, S / 2, 0], faceColor: (c, n, _f, out) => { const u = Math.abs(n.y) > 0.5 ? c.x : (Math.abs(n.x) > 0.5 ? c.y : c.y); out.multiplyScalar(Math.floor((u + 5) / (S / 4)) % 2 ? 0.86 : 1); } });
    const e = 0.075;
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) wood(b, box(e, S, e), P.woodDark, { p: [sx * (S / 2 - e / 2 + 0.006), S / 2, sz * (S / 2 - e / 2 + 0.006)] });
    for (const yy of [e / 2, S - e / 2]) {
      for (const sz of [-1, 1]) wood(b, box(S - 2 * e, e, e), P.woodDark, { p: [0, yy, sz * (S / 2 - e / 2 + 0.006)] });
      for (const sx of [-1, 1]) wood(b, box(e, e, S - 2 * e), P.woodDark, { p: [sx * (S / 2 - e / 2 + 0.006), yy, 0] });
    }
    for (const sz of [-1, 1]) wood(b, box(0.07, S * 1.12, 0.03), P.woodDark, { p: [0, S / 2, sz * (S / 2 + 0.003)], r: [0, 0, Math.PI / 4] });
  });
}

/** Small foliage tuft (flower boxes, ivy). */
function addTuft(b: ModelBuilder, x: number, y: number, z: number, rr: number, seed: number, color = 0x3f6a2a): void {
  b.add(blob(rr, { detail: 0, amp: 0.25, seed }), color, { p: [x, y, z], jitter: 0.08, surf: 'foliage', s: [1, 0.8, 1] });
}

// ------------------------------------------------------------------ timber houses

interface HouseSpec {
  w: number;
  d: number;
  storeys: number;
  groundStone: boolean;
  roof: 'thatch' | 'shingle' | 'slate';
  chimneys: number;
  shutter: number;
  porch: boolean;
  sign: boolean;
  seed: number;
}

const FOUND_H = 0.5;
const STOREY_H = 2.6;

type Opening = [number, number, number, number, number]; // x0, x1, y0, y1 (wall-local), 1 = window (framed by full posts)

function window_(b: ModelBuilder, u: number, v: number, w: number, h: number, shutter: number, stone: boolean, r: () => number, flowers = false, framed = true): void {
  // wall-local coords: x along wall, y up, z out of wall (wall surface at z=0)
  const fr = stone ? P.stonePale : pick(r, TIMBERS);
  b.add(new THREE.PlaneGeometry(w, h), 0xffffff, { p: [u, v, 0.014], mat: structureMaterials.windowGlow, jitter: 0 });
  const frameOpts = (o: PartOpts): PartOpts => (stone ? { surf: 'stone', jitter: 0.06, ...o } : { surf: 'wood', jitter: 0.05, ...o });
  // jambs, head and sill
  if (stone || framed) for (const s of [-1, 1]) b.add(bar(stone ? 0.16 : 0.1, h + 0.12, stone ? 0.14 : 0.12, 0.025), fr, frameOpts({ p: [u + s * (w / 2 + (stone ? 0.08 : 0.05)), v, 0.04] }));
  b.add(barX(w + (stone ? 0.5 : 0.3), stone ? 0.2 : 0.13, stone ? 0.18 : 0.14, 0.025), fr, frameOpts({ p: [u, v + h / 2 + (stone ? 0.1 : 0.065), 0.05] }));
  b.add(barX(w + 0.36, 0.08, 0.22, 0.02), stone ? P.stonePale : fr, frameOpts({ p: [u, v - h / 2 - 0.04, 0.09] }));
  // mullion + transom (leaded lights)
  wood(b, box(0.045, h, 0.04), P.timber, { p: [u, v, 0.035] });
  wood(b, box(w, 0.045, 0.04), P.timber, { p: [u, v + h * 0.18, 0.036] });
  // open board shutters with battens
  for (const s of [-1, 1]) {
    const sw = w / 2 + 0.02;
    const hx = u + s * (w / 2 + 0.1);
    b.within(placeY(hx, v, 0.06, -s * 0.45), () => {
      wood(b, bar(sw, h + 0.04, 0.045, 0.012), shutter, {
        p: [s * sw / 2, 0, 0], jitter: 0.03,
        faceColor: (c, n, _f, out) => { if (Math.abs(n.z) > 0.5) out.multiplyScalar(Math.floor((c.x + 10) / 0.11) % 2 ? 0.9 : 1.03); },
      });
      for (const yy of [-h * 0.32, h * 0.32]) wood(b, box(sw - 0.06, 0.07, 0.03), shade(shutter, 0.8), { p: [s * sw / 2, yy, 0.035] });
    });
  }
  if (flowers) {
    wood(b, barX(w + 0.2, 0.18, 0.2, 0.02), P.woodDark, { p: [u, v - h / 2 - 0.17, 0.16] });
    for (let i = 0; i < 3; i++) {
      const x = u - w / 2 + (i + 0.5) * (w / 3);
      addTuft(b, x, v - h / 2 - 0.05, 0.16, 0.13, i + 3);
      b.add(new THREE.OctahedronGeometry(0.035, 0), pick(r, [0xd8443a, 0xe8c24a, 0xe8e0f0, 0xb85ac8]), { p: [x + 0.04, v - h / 2 + 0.04, 0.24], jitter: 0 });
    }
  }
}

function door_(b: ModelBuilder, u: number, w: number, h: number, stone: boolean, r: () => number): void {
  const planks = 5;
  const pw = w / planks;
  for (let i = 0; i < planks; i++) {
    wood(b, bar(pw - 0.012, h, 0.065, 0.012), i % 2 ? P.door : shade(P.door, 1.12), { p: [u - w / 2 + (i + 0.5) * pw, h / 2, 0.034 + range(r, -0.004, 0.004)] });
  }
  // iron strap hinges with round ends + ring pull + studs
  for (const y of [0.35, h - 0.4]) {
    iron(b, box(w * 0.78, 0.07, 0.016), { p: [u - w * 0.1, y, 0.074] });
    iron(b, new THREE.CylinderGeometry(0.055, 0.055, 0.016, 8), { p: [u + w * 0.29, y, 0.074], r: [Math.PI / 2, 0, 0] });
    for (let k = 0; k < 3; k++) iron(b, new THREE.OctahedronGeometry(0.018, 0), { p: [u - w * 0.4 + k * w * 0.25, y, 0.086] });
  }
  iron(b, new THREE.TorusGeometry(0.06, 0.012, 3, 8), { p: [u + w * 0.3, h * 0.5, 0.09] });
  iron(b, new THREE.CylinderGeometry(0.03, 0.03, 0.02, 8), { p: [u + w * 0.3, h * 0.5 + 0.06, 0.08], r: [Math.PI / 2, 0, 0] });
  if (stone) {
    // stone jambs + lintel with a keystone
    for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
      const hh = (h + 0.05) / 4;
      stoneP(b, cbox(k % 2 ? 0.26 : 0.36, hh - 0.02, 0.2, 0.03), k % 2 ? P.stonePale : P.stoneWarm, { p: [u + s * (w / 2 + (k % 2 ? 0.13 : 0.18)), hh * (k + 0.5), 0.06] });
    }
    stoneP(b, cbox(w + 0.7, 0.28, 0.22, 0.035), P.stonePale, { p: [u, h + 0.16, 0.07] });
    stoneP(b, cbox(0.26, 0.4, 0.26, 0.04), P.stoneWarm, { p: [u, h + 0.2, 0.09] });
  } else {
    for (const s of [-1, 1]) wood(b, bar(0.16, h + 0.14, 0.17, 0.025), P.timber, { p: [u + s * (w / 2 + 0.08), h / 2, 0.06] });
    wood(b, barX(w + 0.56, 0.22, 0.2, 0.03), P.timber, { p: [u, h + 0.13, 0.08] });
  }
}

/** Timber framing (plates, rails, studs, braces) on one wall face of length len, skipping openings. */
function timberFrame(b: ModelBuilder, len: number, h: number, openings: Opening[], r: () => number): void {
  const z = 0.025, dz = 0.12;
  const L = len - 0.32;
  const tc = () => pick(r, TIMBERS);
  wood(b, barX(L, 0.2, dz + 0.02, 0.025, false), tc(), { p: [0, 0.1, z] });
  wood(b, barX(L, 0.18, dz, 0.025, false), tc(), { p: [0, h - 0.09, z] });
  const inX = (x: number, o: Opening, pad = 0.06) => x > o[0] - pad && x < o[1] + pad;
  const inY = (y: number, o: Opening, pad = 0.06) => y > o[2] - pad && y < o[3] + pad;
  // vertical studs (short studs under/over openings)
  const step = 1.15;
  const n = Math.max(1, Math.round(L / step));
  const edges: number[] = [];
  for (const o of openings) edges.push(o[0], o[1]);
  for (let i = 1; i < n; i++) {
    const x = -L / 2 + (i * L) / n;
    if (edges.some((e) => Math.abs(e - x) < 0.28)) continue;
    let segs: [number, number][] = [[0.2, h - 0.18]];
    for (const o of openings) {
      if (!inX(x, o, 0.1)) continue;
      const next: [number, number][] = [];
      for (const [a, c] of segs) {
        if (o[3] <= a || o[2] >= c) { next.push([a, c]); continue; }
        if (o[2] - a > 0.22) next.push([a, o[2]]);
        if (c - o[3] > 0.22) next.push([o[3], c]);
      }
      segs = next;
    }
    for (const [a, c] of segs) wood(b, bar(0.13, c - a, dz, 0.022, false), tc(), { p: [x + range(r, -0.02, 0.02), (a + c) / 2, z], r: [0, 0, range(r, -0.012, 0.012)] });
  }
  // full-height posts framing each window (the window's own jambs)
  for (const o of openings) {
    if (o[4] === 0) continue;
    for (const x of [o[0] + 0.07, o[1] - 0.07]) if (Math.abs(x) < L / 2 - 0.05) wood(b, bar(0.12, h - 0.38, dz, 0.022, false), tc(), { p: [x, h / 2, z] });
  }
  // mid rail, split around openings
  const midY = h * 0.47;
  let rails: [number, number][] = [[-L / 2, L / 2]];
  for (const o of openings) {
    if (!inY(midY, o, 0.08)) continue;
    const next: [number, number][] = [];
    for (const [a, c] of rails) {
      if (o[1] <= a || o[0] >= c) { next.push([a, c]); continue; }
      if (o[0] - a > 0.3) next.push([a, o[0]]);
      if (c - o[1] > 0.3) next.push([o[1], c]);
    }
    rails = next;
  }
  for (const [a, c] of rails) wood(b, barX(c - a, 0.14, dz - 0.01, 0.022, false), tc(), { p: [(a + c) / 2, midY, z - 0.004] });
  // corner braces (lower and upper) where the bay is free
  for (const s of [-1, 1]) {
    const x0 = s * (L / 2 - 0.05), x1 = s * (L / 2 - 0.85);
    const free = (ya: number, yb: number) => openings.every((o) => !(Math.min(x0, x1) - 0.05 < o[1] && Math.max(x0, x1) + 0.05 > o[0] && ya < o[3] && yb > o[2]));
    if (free(0.2, midY)) beamXY(b, x0, 0.2, x1, midY - 0.07, z + 0.006, 0.12, dz - 0.02, tc());
    if (free(midY, h - 0.18)) beamXY(b, x1, midY + 0.07, x0, h - 0.18, z + 0.006, 0.12, dz - 0.02, tc());
  }
}

/** Wall face frame: origin at face center bottom, rotated so local +z is the outward normal. */
function faceMatrix(face: 0 | 1 | 2 | 3, W: number, D: number, y: number): THREE.Matrix4 {
  switch (face) {
    case 0: return placeY(0, y, D / 2, 0);
    case 1: return placeY(0, y, -D / 2, Math.PI);
    case 2: return placeY(W / 2, y, 0, Math.PI / 2);
    default: return placeY(-W / 2, y, 0, -Math.PI / 2);
  }
}

/** Thick thatch slab: lumpy courses, rounded eave. Local: x along ridge, z down the slope, y = thickness. */
function thatchSlab(len: number, t: number, slant: number, seed: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(len, t, slant, Math.max(4, Math.round(len / 0.8)), 1, Math.max(3, Math.round(slant / 0.7)));
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const n = noise3(x * 0.9, z * 1.3, 0.5, seed);
    let ny = y;
    if (y > 0) ny += (n - 0.5) * 0.05;
    // eave end swells and rounds over
    const e = smoothstep(slant / 2 - 0.6, slant / 2, z);
    ny += e * (y > 0 ? -0.06 : 0.1);
    pos.setXYZ(i, x + (Math.abs(x) > len / 2 - 0.01 ? (n - 0.5) * 0.08 : 0), ny, z);
  }
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  return creased(g, 0.75);
}

function gableRoof(b: ModelBuilder, W: number, D: number, topY: number, spec: HouseSpec, r: () => number): number {
  const thatch = spec.roof === 'thatch';
  const ovX = thatch ? 0.5 : 0.42, ovZ = thatch ? 0.62 : 0.52;
  const pitch = thatch ? 0.85 : 0.72;
  const rise = (D / 2) * Math.tan(pitch);
  const hs = D / 2 + ovZ;
  const slant = hs / Math.cos(pitch) + (thatch ? 0.05 : 0.02);
  const t = thatch ? 0.38 : 0.16;
  const col = thatch ? P.thatch : spec.roof === 'shingle' ? P.shingle : P.slate;
  const len = W + ovX * 2;
  for (const s of [-1, 1]) {
    const ny = Math.cos(pitch), nz = s * Math.sin(pitch);
    const cy = topY + rise - (hs / 2) * Math.tan(pitch) + ny * (t / 2);
    const zc = s * (hs / 2) + nz * (t / 2);
    const under = (_c: THREE.Vector3, nn: THREE.Vector3, _f: number, out: THREE.Color) => { if (nn.y < -0.3) out.multiplyScalar(0.45); };
    if (thatch) {
      b.add(thatchSlab(len, t, slant, spec.seed * 3 + (s > 0 ? 1 : 2)), col, { p: [0, cy, zc], r: [s * pitch, 0, 0], surf: 'thatch', jitter: 0.03, faceColor: under });
    } else {
      b.add(cbox(len, t, slant, 0.03), col, { p: [0, cy, zc], r: [s * pitch, 0, 0], surf: 'tile', jitter: 0, faceColor: under });
      // fascia board under the eave + bargeboards along the verges
      const ez = s * hs, ey = topY + rise - hs * Math.tan(pitch);
      wood(b, cbox(len + 0.04, 0.2, 0.06, 0.015), P.timber, { p: [0, ey - 0.02, ez + s * 0.02], r: [s * pitch * 0.15, 0, 0] });
      for (const sx of [-1, 1]) wood(b, cbox(0.07, 0.24, slant + 0.04, 0.015), P.timber, { p: [sx * (len / 2 + 0.035), cy - ny * 0.06, zc - nz * 0.06], r: [s * pitch, 0, 0] });
    }
  }
  const ridgeY = topY + rise + t / Math.cos(pitch);
  if (thatch) {
    // woven ridge roll with pegged liggers
    b.add(new THREE.CylinderGeometry(0.3, 0.3, len + 0.12, 10, 4), P.thatchDark, { p: [0, ridgeY - 0.12, 0], r: [0, 0, Math.PI / 2], s: [1, 1, 0.85], surf: 'thatch', jitter: 0.04, bumpy: 0.02, seed: spec.seed });
    for (const s of [-1, 1]) wood(b, box(len, 0.035, 0.035), 0x6a5434, { p: [0, ridgeY - 0.28, s * 0.27], r: [s * pitch, 0, 0] });
  } else {
    b.add(new THREE.CylinderGeometry(0.15, 0.15, len + 0.1, 10, 1), shade(col, 0.82), { p: [0, ridgeY - 0.06, 0], r: [0, 0, Math.PI / 2], surf: 'stone', jitter: 0 });
  }
  // gable triangles (plaster with timber)
  for (const s of [-1, 1]) {
    b.add(prism(D, rise, 0.2), P.plaster, { p: [s * (W / 2 - 0.1), topY, 0], r: [0, Math.PI / 2, 0], jitter: 0, surf: 'plaster' });
    b.within(placeY(s * W / 2, topY, 0, s * Math.PI / 2), () => {
      const z = 0.03;
      wood(b, barX(D - 0.1, 0.16, 0.12, 0.022, false), pick(r, TIMBERS), { p: [0, 0.08, z] });
      wood(b, bar(0.14, rise * 0.9, 0.12, 0.022, false), pick(r, TIMBERS), { p: [0, rise * 0.45, z] });
      wood(b, barX(D * 0.55, 0.13, 0.11, 0.022, false), pick(r, TIMBERS), { p: [0, rise * 0.42, z] });
      for (const k of [-1, 1]) beamXY(b, k * (D / 2 - 0.15), 0.1, 0, rise - 0.1, z + 0.004, 0.14, 0.11, pick(r, TIMBERS));
      for (const k of [-1, 1]) beamXY(b, k * D * 0.24, 0.16, k * 0.08, rise * 0.42, z + 0.008, 0.1, 0.1, pick(r, TIMBERS));
      if (spec.storeys === 1 && r() < 0.7) window_(b, 0.32, rise * 0.22 + 0.12, 0.36, 0.4, spec.shutter, false, r);
    });
  }
  return rise;
}

function timberHouse(spec: HouseSpec): THREE.Group {
  const r = rng(spec.seed * 101 + 13);
  setColorSeed(spec.seed);
  const b = new ModelBuilder();
  b.aoStrength = 0.15;
  const { w: W, d: D } = spec;
  // door position: same random stream as before (doors stay where they were)
  const rd = rng(spec.seed);
  for (let i = 0; i < 48; i++) rd();
  const doorU = range(rd, -W * 0.2, W * 0.2);
  const doorW = 1.05, doorH = 2.05;

  // stone plinth with a cap course + a few proud stones
  addGrad(b, cbox(W + 0.34, FOUND_H + 0.3, D + 0.34, 0.05), P.stone, { p: [0, (FOUND_H - 0.3) / 2, 0], surf: 'masonry' }, grime(-0.1, 0.6, 0.3), P.moss);
  let y = FOUND_H;
  const plasterCol = pick(r, [P.plaster, P.plaster, P.plasterDark, P.plasterWarm]);
  for (let st = 0; st < spec.storeys; st++) {
    const jet = st > 0 ? 0.3 : 0;
    const Ws = W, Ds = D + jet * 2;
    const stone = st === 0 && spec.groundStone;
    if (stone) addGrad(b, box(Ws, STOREY_H, Ds), P.stoneWarm, { p: [0, y + STOREY_H / 2, 0], surf: 'masonry' }, grime(y, 1.2, 0.25));
    else addGrad(b, new THREE.BoxGeometry(Ws, STOREY_H, Ds, 1, 3, 1), plasterCol, { p: [0, y + STOREY_H / 2, 0], surf: 'plaster' }, grime(y, 0.9, st === 0 ? 0.2 : 0.06), 0x8a7a5a);
    if (jet > 0) {
      // floor beam + joist ends + curved brackets under the jetty
      wood(b, cbox(Ws + 0.12, 0.22, Ds + 0.12, 0.03), P.timber, { p: [0, y + 0.11, 0] });
      for (const s of [-1, 1]) for (let x = -Ws / 2 + 0.45; x <= Ws / 2 - 0.4; x += 1.0) {
        wood(b, box(0.12, 0.12, 0.3), shade(P.timber, 1.1), { p: [x, y - 0.06, s * (D / 2 + 0.12)] });
      }
      for (const s of [-1, 1]) for (const x of [-Ws / 2 + 0.25, Ws / 2 - 0.25]) {
        b.within(placeY(x, y - 0.05, s * (D / 2), s > 0 ? -Math.PI / 2 : Math.PI / 2), () => beamXY(b, 0.02, -0.8, 0.28, -0.04, 0, 0.12, 0.12, P.timber));
      }
    }
    if (!stone) {
      // corner posts
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) wood(b, bar(0.24, STOREY_H, 0.24, 0.03), P.timber, { p: [sx * (Ws / 2 - 0.05), y + STOREY_H / 2, sz * (Ds / 2 - 0.05)] });
    } else {
      // quoins on the stone storey
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) for (let k = 0; k < 4; k++) {
        const long = k % 2 === 0;
        stoneP(b, box(long ? 0.6 : 0.36, 0.6, long ? 0.36 : 0.6), k % 2 ? P.stonePale : shade(P.stonePale, 0.93), { p: [sx * (Ws / 2 - (long ? 0.28 : 0.16)), y + 0.32 + k * 0.62, sz * (Ds / 2 - (long ? 0.16 : 0.28))] });
      }
    }
    for (const face of [0, 1, 2, 3] as const) {
      const len = face < 2 ? Ws : Ds;
      const openings: Opening[] = [];
      const wins: number[] = [];
      if (face < 2) {
        const n = Math.max(1, Math.floor(len / 2.6));
        for (let i = 0; i < n; i++) {
          const u = -len / 2 + (i + 0.5) * (len / n);
          if (st === 0 && face === 0 && Math.abs(u - doorU) < 1.3) continue;
          wins.push(u);
        }
      } else if (st === 0 && r() < 0.75) wins.push(range(r, -0.6, 0.6));
      const wv = 1.45, ww = 0.72, wh = 0.85;
      for (const u of wins) openings.push([u - ww / 2 - 0.12, u + ww / 2 + 0.12, wv - wh / 2 - 0.12, wv + wh / 2 + 0.16, stone ? 0 : 1]);
      if (st === 0 && face === 0) openings.push([doorU - doorW / 2 - 0.18, doorU + doorW / 2 + 0.18, 0, doorH + 0.26, 0]);
      b.within(faceMatrix(face, Ws, Ds, y), () => {
        if (!stone) timberFrame(b, len, STOREY_H, openings, r);
        for (const u of wins) window_(b, u, wv, ww, wh, spec.shutter, stone, r, !stone && face === 0 && st === 0 && r() < 0.6, false);
        if (st === 0 && face === 0) {
          door_(b, doorU, doorW, doorH, stone, r);
          // step stones down to the ground
          stoneP(b, cbox(1.5, 0.24, 0.5, 0.04), P.stoneDark, { p: [doorU, -0.12, 0.36], surf: 'masonry' });
          stoneP(b, cbox(1.75, 0.24, 0.52, 0.04), P.stone, { p: [doorU, -0.36, 0.7], surf: 'masonry' });
          // lantern on an iron bracket
          const lx = doorU + 0.88;
          iron(b, cbox(0.04, 0.04, 0.42, 0.008), { p: [lx, doorH + 0.18, 0.21] });
          iron(b, cbox(0.03, 0.2, 0.03, 0.006), { p: [lx, doorH + 0.08, 0.05] });
          b.add(box(0.13, 0.2, 0.13), 0xffffff, { p: [lx, doorH - 0.04, 0.4], mat: structureMaterials.windowGlow, jitter: 0 });
          for (const [qx, qz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) iron(b, box(0.022, 0.22, 0.022), { p: [lx + qx * 0.07, doorH - 0.04, 0.4 + qz * 0.07] });
          iron(b, new THREE.ConeGeometry(0.12, 0.12, 4), { p: [lx, doorH + 0.12, 0.4], r: [0, Math.PI / 4, 0] });
          iron(b, box(0.16, 0.025, 0.16), { p: [lx, doorH - 0.15, 0.4] });
          // a barrel and a crate by the door
          if (!spec.porch) {
            addBarrel(b, doorU - 1.05, -FOUND_H + 0.02, 0.55, 0.8, r() * 3, 10);
            if (r() < 0.5) addCrate(b, doorU + 1.25, -FOUND_H + 0.02, 0.6, 0.6, range(r, -0.3, 0.3));
          }
          if (spec.porch) {
            for (const s of [-1, 1]) {
              wood(b, cbox(0.2, 2.75, 0.2, 0.03), P.timber, { p: [doorU + s * 1.25, 1.375 - FOUND_H, 1.6] });
              beamXY(b, doorU + s * 1.25, 2.05 - FOUND_H + 0.3, doorU + s * 0.75, 2.55, 1.6, 0.12, 0.12, P.timber);
              stoneP(b, cbox(0.34, 0.2, 0.34, 0.04), P.stone, { p: [doorU + s * 1.25, -FOUND_H + 0.1, 1.6] });
            }
            wood(b, cbox(2.9, 0.18, 0.18, 0.03), P.timber, { p: [doorU, 2.6, 1.6] });
            b.add(cbox(3.3, 0.12, 2.1, 0.03), P.shingle, { p: [doorU, 2.86, 0.9], r: [0.3, 0, 0], surf: 'tile', jitter: 0 });
            for (const s of [-1, 1]) wood(b, cbox(0.1, 0.14, 2.1, 0.015), P.timber, { p: [doorU + s * 1.66, 2.8, 0.9], r: [0.3, 0, 0] });
            addBarrel(b, doorU - 1.75, -FOUND_H + 0.02, 0.9, 0.85, 1.2, 10);
            addBarrel(b, doorU - 1.75, -FOUND_H + 0.02 + 0.77, 0.9, 0.85, 0.3, 10);
            addCrate(b, doorU + 1.9, -FOUND_H + 0.02, 0.8, 0.7, 0.2);
          }
        }
      });
    }
    y += STOREY_H;
  }
  const topD = D + (spec.storeys > 1 ? 0.6 : 0);
  // wall plate under the eaves
  wood(b, cbox(W + 0.08, 0.16, topD + 0.08, 0.025), P.timber, { p: [0, y - 0.06, 0] });
  const rise = gableRoof(b, W, topD, y, spec, r);
  // chimneys
  for (let i = 0; i < spec.chimneys; i++) {
    const cx = (i === 0 ? 1 : -1) * (W / 2 - 0.9);
    const cz = (i === 0 ? -1 : 1) * topD * 0.22;
    const top = y + rise + 0.9;
    addGrad(b, cbox(0.78, top - FOUND_H, 0.78, 0.04), P.stone, { p: [cx, (top + FOUND_H) / 2, cz], surf: 'masonry' }, (yy) => 0.8 + 0.2 * smoothstep(top - 1.5, top - 3.5, yy) + 0 * yy, 0x2a2420);
    stoneP(b, cbox(0.98, 0.16, 0.98, 0.04), P.stoneDark, { p: [cx, top + 0.02, cz] });
    stoneP(b, cbox(0.86, 0.12, 0.86, 0.03), P.stone, { p: [cx, top + 0.15, cz] });
    for (const s of [-1, 1]) b.add(new THREE.CylinderGeometry(0.11, 0.13, 0.36, 8), 0x8a4a34, { p: [cx + s * 0.18, top + 0.38, cz], surf: 'stone', jitter: 0 });
    b.add(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 8), 0x1a1612, { p: [cx - 0.18, top + 0.565, cz], jitter: 0 });
    b.add(new THREE.CylinderGeometry(0.075, 0.075, 0.02, 8), 0x1a1612, { p: [cx + 0.18, top + 0.565, cz], jitter: 0 });
  }
  if (spec.sign) {
    // hanging tavern sign on a scrolled iron bracket (upper floor, front)
    const sx = W / 2 - 1.2, sy = FOUND_H + STOREY_H + 0.6, sz = topD / 2 + 0.1;
    iron(b, cbox(0.07, 0.07, 1.3, 0.01), { p: [sx, sy + 0.9, sz + 0.6] });
    iron(b, cbox(0.05, 0.75, 0.05, 0.008), { p: [sx, sy + 0.58, sz + 0.25], r: [0.75, 0, 0] });
    iron(b, new THREE.TorusGeometry(0.16, 0.018, 4, 10, Math.PI * 1.5), { p: [sx, sy + 0.72, sz + 0.5], r: [0, Math.PI / 2, 0] });
    for (const s of [-1, 1]) iron(b, box(0.02, 0.25, 0.02), { p: [sx, sy + 0.75, sz + 1.0 + s * 0.3] });
    wood(b, cbox(0.07, 0.8, 0.85, 0.015), P.wood, { p: [sx, sy + 0.25, sz + 1.0] });
    wood(b, cbox(0.1, 0.9, 0.95, 0.02), P.timber, { p: [sx, sy + 0.25, sz + 1.0], s: [1, 1, 1], faceColor: (_c, n, _f, out) => { if (Math.abs(n.x) > 0.9) out.multiplyScalar(1); } });
    for (const s of [-1, 1]) {
      // painted tankard on both faces
      b.add(cbox(0.02, 0.36, 0.26, 0.008), P.gold, { p: [sx + s * 0.06, sy + 0.22, sz + 0.98], jitter: 0 });
      b.add(cbox(0.02, 0.07, 0.3, 0.008), 0xf0e8d0, { p: [sx + s * 0.06, sy + 0.43, sz + 0.98], jitter: 0 });
      b.add(new THREE.TorusGeometry(0.08, 0.022, 4, 8, Math.PI), P.gold, { p: [sx + s * 0.06, sy + 0.22, sz + 0.84], r: [0, Math.PI / 2, Math.PI / 2], jitter: 0 });
    }
  }
  return b.build('house');
}

/** What kind of house a seed should grow into (default: picked by the seed). */
export type HouseVariant = 'cottage' | 'town' | 'abandoned';

/**
 * Village house: crooked half-timbering on a stone plinth, a steep sagging roof, by seed a jettied
 * upper floor, a gable over the door, an outside chimney, a woodshed, a dormer. Door on local +z.
 * `boxes` lists the body and its outbuildings; `smokeAnchor` marks the chimney top of lived-in houses.
 */
export function createHouse(seed: number, variant?: HouseVariant): Built {
  const r = rng(seed * 31 + 7);
  const dead = variant === 'abandoned';
  const two = variant === 'town' ? true : variant === 'cottage' ? false : r() < 0.5;
  const gableFront = two && r() < 0.4;
  const W = gableFront ? range(r, 4.9, 5.7) : two ? range(r, 5.4, 6.9) : range(r, 5.6, 7.4);
  const Dp = gableFront ? range(r, 5.6, 6.6) : range(r, 4.4, 5.3);
  const roofT = r();
  const roof: RoofKind = two ? (roofT < 0.45 ? 'shingle' : roofT < 0.72 ? 'slate' : 'thatch') : roofT < 0.7 ? 'thatch' : 'shingle';
  return buildHouse({
    seed, w: W, d: Dp, storeys: two ? 2 : 1,
    ground: two && r() < 0.55 ? 'stone' : 'timber',
    roof, gableFront,
    jetty: two ? (r() < 0.8 ? range(r, 0.36, 0.52) : 0) : 0,
    chimney: dead && r() < 0.3 ? 'none' : gableFront ? 'ridge' : r() < 0.62 ? 'gable' : 'ridge',
    leanTo: !gableFront && r() < 0.45,
    dormer: two && !gableFront && r() < 0.35,
    finial: r() < 0.4,
    sign: '',
    state: dead ? 'abandoned' : 'lived',
    lit: 0.5,
    shutter: pick(r, SHUT),
    plaster: pick(r, D.plaster),
    clutter: 0.7,
  });
}

/** The inn: a long two-storey house with a stone ground floor, jetty, dormer, horned gables and a sign. */
export function createLonghouse(seed: number): Built {
  const r = rng(seed * 17 + 3);
  const W = range(r, 11, 12.4), Dp = 6.4;
  return buildHouse({
    seed: seed + 400, w: W, d: Dp, storeys: 2, ground: 'stone', roof: r() < 0.5 ? 'shingle' : 'slate', gableFront: false,
    jetty: 0.5, chimney: 'gable', leanTo: true, dormer: true, finial: true, sign: 'inn', state: 'lived', lit: 0.85,
    shutter: SHUT[2], plaster: D.plaster[0], clutter: 1, doorW: 1.35,
  });
}

// -------------------------------------------------------------------- village props

export function createBlacksmith(): Built & { fireAnchor: THREE.Object3D } {
  setColorSeed(301);
  const r = rng(301);
  const b = new ModelBuilder();
  const W = 7, D = 5.5;
  const ember = matEmissive(0xff7a26, 2.0);
  // flagstone floor
  addGrad(b, cbox(W + 0.4, 0.3, D + 0.4, 0.04), P.stoneDark, { p: [0, 0.1, 0], surf: 'masonry' }, grime(-0.05, 0.3, 0.2));
  // back + side stone walls with a dressed cap
  addGrad(b, cbox(W, 4.05, 0.5, 0.04), P.stone, { p: [0, 0.25 + 4.05 / 2, -D / 2 + 0.25], surf: 'masonry' }, grime(0.25, 1.2), P.moss);
  addGrad(b, cbox(0.5, 1.5, D - 0.5, 0.04), P.stone, { p: [-W / 2 + 0.25, 1.0, 0.25], surf: 'masonry' }, grime(0.25, 1.0), P.moss);
  stoneP(b, cbox(0.62, 0.14, D - 0.4, 0.03), P.stonePale, { p: [-W / 2 + 0.25, 1.8, 0.25] });
  // front posts on stone pads + beams + knee braces
  for (const x of [-W / 2 + 0.25, 0, W / 2 - 0.25]) {
    wood(b, cbox(0.26, 3.0, 0.26, 0.035), P.timber, { p: [x, 1.75, D / 2 - 0.2] });
    stoneP(b, cbox(0.4, 0.25, 0.4, 0.04), P.stone, { p: [x, 0.37, D / 2 - 0.2] });
  }
  wood(b, bar(0.26, 3.95, 0.26, 0.035), P.timber, { p: [W / 2 - 0.25, 0.25 + 3.95 / 2, -D / 2 + 0.6] });
  wood(b, cbox(W + 0.2, 0.26, 0.26, 0.035), P.timber, { p: [0, 3.2, D / 2 - 0.2] });
  for (const x of [-W / 2 + 0.25, 0, W / 2 - 0.25]) for (const s of [-1, 1]) {
    if ((x < 0 && s < 0) || (x > 0 && s > 0)) continue;
    b.within(placeY(x, 0, D / 2 - 0.2, 0), () => beamXY(b, 0, 2.45, s * 0.7, 3.1, 0, 0.12, 0.14, P.timber));
  }
  // lean-to roof sloping to the front (thick, tiled, with fascia) on raking side beams
  const pitch = 0.2;
  const len = (D + 1.2) / Math.cos(pitch);
  const RY = 3.95;
  for (const s of [-1, 1]) wood(b, bar(0.22, D + 0.5, 0.22, 0.03).rotateX(Math.PI / 2), P.timber, { p: [s * (W / 2 - 0.25), RY - 0.2 * Math.cos(pitch), 0.1 - 0.2 * Math.sin(pitch)], r: [pitch, 0, 0] });
  b.add(cbox(W + 0.8, 0.18, len, 0.03), P.shingle, {
    p: [0, RY, 0.1], r: [pitch, 0, 0], surf: 'tile', jitter: 0,
    faceColor: (_c, n, _f, out) => { if (n.y < -0.3) out.multiplyScalar(0.45); },
  });
  wood(b, barX(W + 0.84, 0.22, 0.07, 0.015), P.timber, { p: [0, RY - Math.sin(pitch) * len / 2 - 0.05, 0.1 + Math.cos(pitch) * len / 2 + 0.02] });
  for (const s of [-1, 1]) wood(b, cbox(0.07, 0.22, len, 0.015), P.timber, { p: [s * ((W + 0.8) / 2 + 0.035), RY - 0.03, 0.1], r: [pitch, 0, 0] });
  // forge
  const fx = -W / 2 + 1.5, fz = -D / 2 + 1.1;
  addGrad(b, cbox(2.0, 1.0, 1.4, 0.05), P.stoneWarm, { p: [fx, 0.75, fz], surf: 'masonry' }, grime(0.25, 0.6, 0.2));
  stoneP(b, cbox(2.12, 0.12, 1.52, 0.03), P.stoneDark, { p: [fx, 1.26, fz] });
  b.add(box(1.6, 0.06, 1.0), 0x1e1a16, { p: [fx, 1.3, fz], jitter: 0, surf: 'dirt' });
  for (let i = 0; i < 14; i++) {
    b.add(new THREE.IcosahedronGeometry(range(r, 0.07, 0.13), 0), 0xffffff, {
      p: [fx + range(r, -0.65, 0.65), 1.34, fz + range(r, -0.38, 0.38)], s: [1, 0.55, 1], r: [r(), r(), r()], mat: ember, jitter: 0,
    });
  }
  // hood + chimney (soot-blackened toward the top)
  b.add(taperBox(2.1, 1.5, 0.8, 0.7, 1.1), P.stoneDark, { p: [fx, 2.2, fz - 0.05], surf: 'masonry', jitter: 0, faceColor: (c, _n, _f, out) => out.multiplyScalar(0.75 + 0.25 * smoothstep(3.3, 2.2, c.y)) });
  addGrad(b, cbox(0.8, 2.4, 0.7, 0.04), P.stone, { p: [fx, 4.4, fz - 0.05], surf: 'masonry' }, (yy) => 1 - 0.3 * smoothstep(4.5, 5.6, yy), 0x2a2420);
  stoneP(b, cbox(1.0, 0.15, 0.9, 0.03), P.stoneDark, { p: [fx, 5.65, fz - 0.05] });
  // bellows: leather body between two boards + nozzle
  b.add(prism(0.7, 0.35, 0.5), 0x5a3a26, { p: [fx + 1.35, 0.95, fz + 0.1], r: [0, 0, -Math.PI / 2], surf: 'leather', jitter: 0 });
  for (const s of [-1, 1]) wood(b, cbox(0.72, 0.04, 0.54, 0.01), P.wood, { p: [fx + 1.35, 0.95 + s * 0.2, fz + 0.1] });
  iron(b, new THREE.CylinderGeometry(0.04, 0.06, 0.4, 6), { p: [fx + 0.98, 0.95, fz + 0.1], r: [0, 0, Math.PI / 2] });
  wood(b, cbox(0.06, 0.06, 0.6, 0.01), P.wood, { p: [fx + 1.75, 1.18, fz + 0.1] });
  // anvil on a stump
  const ax = 0.6, az = 0.4;
  b.add(new THREE.CylinderGeometry(0.32, 0.38, 0.55, 10), P.woodDark, { p: [ax, 0.52, az], surf: 'bark', jitter: 0 });
  b.add(new THREE.CircleGeometry(0.32, 10).rotateX(-Math.PI / 2), 0x9a7a52, { p: [ax, 0.8, az], surf: 'wood', jitter: 0 });
  iron(b, cbox(0.3, 0.14, 0.22, 0.02), { p: [ax, 0.87, az] }, 0x4a4846);
  iron(b, taperBox(0.18, 0.14, 0.1, 0.1, 0.12), { p: [ax, 0.94, az] }, 0x4a4846);
  iron(b, cbox(0.56, 0.15, 0.24, 0.02), { p: [ax, 1.13, az] }, 0x5a5856);
  iron(b, new THREE.ConeGeometry(0.1, 0.34, 8), { p: [ax + 0.42, 1.14, az], r: [0, 0, -Math.PI / 2], s: [1, 1, 0.8] }, 0x5a5856);
  wood(b, cbox(0.04, 0.04, 0.35, 0.008), P.wood, { p: [ax - 0.1, 1.23, az + 0.1], r: [0, 0.4, 0] });
  iron(b, cbox(0.12, 0.07, 0.07, 0.01), { p: [ax - 0.16, 1.24, az - 0.05] });
  // quench trough: planked box with dark water
  wood(b, cbox(1.4, 0.55, 0.6, 0.02), P.wood, { p: [2.2, 0.52, -1.0], faceColor: (c, n, _f, out) => { if (Math.abs(n.y) < 0.5) out.multiplyScalar(Math.floor(c.y / 0.14) % 2 ? 0.88 : 1); } });
  b.add(box(1.28, 0.02, 0.48), 0x24343c, { p: [2.2, 0.79, -1.0], jitter: 0 });
  for (const s of [-1, 1]) iron(b, box(1.42, 0.04, 0.62), { p: [2.2, 0.52 + s * 0.18, -1.0] });
  // tool rack on back wall
  wood(b, cbox(2.2, 0.12, 0.08, 0.015), P.timber, { p: [1.6, 2.2, -D / 2 + 0.55] });
  for (let i = 0; i < 5; i++) {
    const x = 0.8 + i * 0.42;
    wood(b, cbox(0.04, 0.6, 0.04, 0.008), P.wood, { p: [x, 1.9, -D / 2 + 0.6] });
    iron(b, cbox(i % 2 ? 0.16 : 0.08, i % 2 ? 0.1 : 0.22, 0.04, 0.008), { p: [x, 1.6, -D / 2 + 0.6] });
  }
  // grindstone on a frame
  stoneP(b, new THREE.CylinderGeometry(0.38, 0.38, 0.12, 14), P.stonePale, { p: [2.6, 0.75, 1.4], r: [0, 0, Math.PI / 2] });
  for (const s of [-1, 1]) wood(b, cbox(0.08, 0.7, 0.08, 0.012), P.wood, { p: [2.6 + s * 0.12, 0.4, 1.4] });
  iron(b, new THREE.CylinderGeometry(0.02, 0.02, 0.4, 6), { p: [2.6, 0.75, 1.4], r: [0, 0, Math.PI / 2] });
  // barrel of blades
  addBarrel(b, 3.0, 0.25, 2.2, 0.85, 0.4);
  for (let i = 0; i < 4; i++) iron(b, cbox(0.03, 0.8, 0.07, 0.006), { p: [2.92 + (i % 2) * 0.15, 1.2, 2.12 + Math.floor(i / 2) * 0.15], r: [range(r, -0.15, 0.15), 0, range(r, -0.15, 0.15)] }, 0xb8bcc0);
  // stacked firewood with pale cut ends
  for (let i = 0; i < 6; i++) {
    b.add(new THREE.CylinderGeometry(0.09, 0.09, 1.0, 7), i % 2 ? P.wood : 0x6a4a30, {
      p: [-W / 2 + 0.75, 0.35 + Math.floor(i / 3) * 0.17, 1.1 + (i % 3) * 0.19], r: [Math.PI / 2, 0, 0], surf: 'bark', jitter: 0.04,
      faceColor: (_c, n, _f, out) => { if (Math.abs(n.z) > 0.9) out.set(0xc09a6a); },
    });
  }
  const out = finish(b, 'blacksmith', W + 0.4, D + 0.4);
  const fireAnchor = new THREE.Object3D();
  fireAnchor.position.set(fx, 1.35, fz);
  out.object.add(fireAnchor);
  return { ...out, fireAnchor };
}

export function createWindmill(): Built & { blades: THREE.Object3D } {
  setColorSeed(401);
  const r = rng(401);
  const b = new ModelBuilder();
  const H = 7.4;
  addGrad(b, cbox(5.2, 0.6, 5.2, 0.06), P.stoneDark, { p: [0, 0.2, 0], surf: 'masonry' }, grime(-0.1, 0.5, 0.2));
  // tapered tower: stone base course, whitewashed body
  const prof: [number, number][] = [];
  for (let i = 0; i <= 6; i++) { const t = i / 6; prof.push([2.4 - 0.5 * t, 0.5 + t * H]); }
  addGrad(b, lathe(prof.slice(0, 2).map(([rr, yy], i) => [rr + 0.03, i === 0 ? 0.5 : 1.7] as [number, number]), 16), P.stone, { surf: 'masonry' }, grime(0.5, 1.0, 0.25));
  addGrad(b, lathe(prof.map(([rr, yy]) => [rr, Math.max(yy, 1.68)] as [number, number]), 16), P.plaster, { surf: 'plaster' }, (yy) => 0.9 + 0.1 * smoothstep(1.7, 3, yy), 0x8a7a5a);
  // timber bands
  for (const y of [2.4, 4.6, 6.9]) {
    const rr = 2.4 - (0.5 * (y - 0.5)) / H;
    wood(b, lathe([[rr + 0.01, y - 0.09], [rr + 0.06, y - 0.08], [rr + 0.07, y + 0.08], [rr + 0.01, y + 0.09]], 16), P.timber, { jitter: 0 });
  }
  // door & windows
  b.within(placeY(0, 0.5, 2.36, 0), () => door_(b, 0, 0.95, 1.9, true, r));
  b.within(placeY(0, 3.8, 2.14, -0.03), () => window_(b, 0, 0, 0.5, 0.6, 0x3f5a72, false, r));
  b.within(placeY(-1.99, 5.3, 0, -Math.PI / 2), () => window_(b, 0, 0, 0.45, 0.55, 0x3f5a72, false, r));
  // cap (thatched dome-cone) on a timber curb
  wood(b, new THREE.CylinderGeometry(2.1, 2.1, 0.3, 16), P.timber, { p: [0, 0.5 + H + 0.1, 0], jitter: 0 });
  b.add(lathe([[1.9, 0.5 + H + 0.15], [2.4, 0.5 + H + 0.1], [2.3, 0.5 + H + 0.45], [1.75, 0.5 + H + 1.5], [0.8, 0.5 + H + 2.4], [0.0, 0.5 + H + 2.75]], 16), P.thatch, { surf: 'thatch', jitter: 0.02, bumpy: 0.03, seed: 4 });
  iron(b, new THREE.CylinderGeometry(0.04, 0.04, 0.9, 6), { p: [0, 0.5 + H + 3.1, 0] });
  iron(b, new THREE.SphereGeometry(0.08, 8, 6), { p: [0, 0.5 + H + 3.55, 0] }, P.gold);
  // axle housing
  wood(b, cbox(0.6, 0.6, 1.2, 0.05), P.timber, { p: [0, 0.5 + H + 0.6, 1.9] });
  const out = finish(b, 'windmill', 5.2, 5.2);
  // blades rotate around their local Z axis
  const bb = new ModelBuilder();
  bb.aoHeight = 0;
  bb.add(new THREE.CylinderGeometry(0.3, 0.3, 0.5, 10), P.timberLight, { r: [Math.PI / 2, 0, 0], surf: 'wood', jitter: 0 });
  bb.add(new THREE.CylinderGeometry(0.12, 0.12, 0.6, 8), P.iron, { r: [Math.PI / 2, 0, 0], p: [0, 0, 0.1], surf: 'metal', jitter: 0 });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const m = new THREE.Matrix4().makeRotationZ(a);
    bb.within(m, () => {
      wood(bb, bar(0.22, 5.2, 0.18, 0.03), P.timber, { p: [0, 2.7, 0.15] });
      // lattice + canvas sail on one side
      for (let k = 0; k < 6; k++) wood(bb, box(1.25, 0.06, 0.06), P.timberLight, { p: [0.62, 1.2 + k * 0.78, 0.15] });
      wood(bb, box(0.06, 4.0, 0.06), P.timberLight, { p: [1.22, 3.15, 0.15] });
      bb.add(new THREE.BoxGeometry(1.1, 3.9, 0.02, 1, 4, 1), P.canvas, { p: [0.65, 3.15, 0.2], jitter: 0.03, surf: 'cloth' });
    });
  }
  const blades = bb.build('windmill-blades');
  blades.position.set(0, 0.5 + H + 0.6, 2.6);
  out.object.add(blades);
  return { ...out, blades };
}

export function createWell(): Built {
  setColorSeed(501);
  const b = new ModelBuilder();
  // stone ring: outer wall, rounded coping, inner wall
  addGrad(b, lathe([[1.02, 0], [1.02, 0.78], [1.06, 0.82], [1.06, 0.9], [1.0, 0.95], [0.74, 0.95], [0.7, 0.9], [0.7, 0.1]], 18), P.stone, { surf: 'masonry' }, grime(0, 0.5, 0.3), P.moss);
  b.add(new THREE.CircleGeometry(0.71, 18).rotateX(-Math.PI / 2), 0x1a2830, { p: [0, 0.3, 0], jitter: 0 });
  for (const s of [-1, 1]) {
    wood(b, cbox(0.17, 2.25, 0.17, 0.025), P.timber, { p: [s * 0.95, 1.1, 0] });
    beamXY(b, s * 0.95, 1.65, s * 0.55, 2.1, 0, 0.1, 0.1, P.timber);
  }
  wood(b, cbox(2.3, 0.15, 0.15, 0.025), P.timber, { p: [0, 2.15, 0] });
  // little tiled roof with thickness + verge boards
  const pitch = 0.6;
  for (const s of [-1, 1]) {
    b.add(cbox(2.6, 0.1, 1.15, 0.02), P.shingle, { p: [0, 2.5, s * 0.44], r: [s * pitch, 0, 0], surf: 'tile', jitter: 0, faceColor: (_c, n, _f, out) => { if (n.y < -0.3) out.multiplyScalar(0.45); } });
    for (const sx of [-1, 1]) wood(b, cbox(0.06, 0.16, 1.18, 0.012), P.timber, { p: [sx * 1.33, 2.46, s * 0.44], r: [s * pitch, 0, 0] });
  }
  b.add(new THREE.CylinderGeometry(0.08, 0.08, 2.7, 8), shade(P.shingle, 0.8), { p: [0, 2.84, 0], r: [0, 0, Math.PI / 2], surf: 'stone', jitter: 0 });
  // windlass + crank + rope + bucket
  wood(b, new THREE.CylinderGeometry(0.1, 0.1, 1.7, 10), P.wood, { p: [0, 1.6, 0], r: [0, 0, Math.PI / 2], jitter: 0 });
  b.add(new THREE.CylinderGeometry(0.125, 0.125, 0.5, 10), 0xa08a62, { p: [0, 1.6, 0], r: [0, 0, Math.PI / 2], surf: 'cloth', jitter: 0 });
  iron(b, cbox(0.05, 0.4, 0.05, 0.008), { p: [1.05, 1.45, 0] });
  iron(b, cbox(0.25, 0.05, 0.05, 0.008), { p: [1.15, 1.27, 0] });
  b.add(sweep([[0, 1.48, 0.1], [0, 1.1, 0.1], [0, 0.98, 0]], 0.014, 4), 0x9a8a6a, { surf: 'cloth', jitter: 0 });
  b.add(lathe([[0.12, 0.66], [0.15, 0.92], [0.155, 0.93]], 10), P.wood, { surf: 'wood', jitter: 0 });
  b.add(new THREE.CircleGeometry(0.12, 10).rotateX(-Math.PI / 2), shade(P.wood, 0.7), { p: [0, 0.665, 0], jitter: 0 });
  b.add(new THREE.CircleGeometry(0.13, 10).rotateX(-Math.PI / 2), 0x24343c, { p: [0, 0.88, 0], jitter: 0 });
  for (const yy of [0.7, 0.88]) iron(b, new THREE.CylinderGeometry(0.12 + (yy - 0.66) * 0.12 + 0.006, 0.12 + (yy - 0.66) * 0.12 + 0.006, 0.025, 10, 1, true), { p: [0, yy, 0] });
  iron(b, new THREE.TorusGeometry(0.14, 0.008, 4, 10, Math.PI), { p: [0, 0.93, 0] });
  return finish(b, 'well', 2.1, 2.1);
}

/** Cloth sheet (local xz plane) sagging between its edges; vertex stripes along x. */
function awning(w: number, d: number, sag: number, stripes: number, a: number, c: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, d, stripes * 2, 6).rotateX(-Math.PI / 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i);
    const u = x / w + 0.5, v = z / d + 0.5;
    pos.setY(i, -sag * Math.sin(u * Math.PI) * (0.4 + 0.6 * Math.sin(v * Math.PI)) - Math.sin(u * Math.PI * stripes) ** 2 * 0.015);
  }
  const cg = colored(g, 0xffffff, 0, 1, 'cloth');
  const p2 = cg.attributes.position as THREE.BufferAttribute;
  const col = cg.attributes.color as THREE.BufferAttribute;
  const ca = new THREE.Color(a), cc = new THREE.Color(c);
  for (let t = 0; t < p2.count; t += 3) {
    const cx = (p2.getX(t) + p2.getX(t + 1) + p2.getX(t + 2)) / 3;
    const k = Math.floor((cx / w + 0.5) * stripes);
    const cl = k % 2 ? cc : ca;
    for (let j = 0; j < 3; j++) col.setXYZ(t + j, cl.r, cl.g, cl.b);
  }
  cg.computeVertexNormals();
  return cg;
}

export function createMarketStall(seed: number): Built {
  const r = rng(seed * 13 + 1);
  setColorSeed(seed + 600);
  const b = new ModelBuilder();
  const cloth = pick(r, [0x9a302a, 0x2f557a, 0x5a6a2e, 0x8a6228, 0x5a3a6a]);
  const W = 3.0, D = 1.8;
  for (const [x, z, h] of [[-W / 2, D / 2, 2.2], [W / 2, D / 2, 2.2], [-W / 2, -D / 2, 2.6], [W / 2, -D / 2, 2.6]] as const) {
    wood(b, cbox(0.13, h, 0.13, 0.02), P.timber, { p: [x, h / 2, z] });
  }
  for (const z of [D / 2, -D / 2]) wood(b, cbox(W + 0.1, 0.1, 0.1, 0.015), P.timber, { p: [0, z > 0 ? 2.17 : 2.57, z] });
  // counter: thick top on a planked front
  wood(b, cbox(W, 0.08, 1.0, 0.015), P.wood, { p: [0, 0.92, 0.3] });
  wood(b, box(W - 0.04, 0.78, 0.06), P.woodDark, { p: [0, 0.5, 0.78], faceColor: (c, n, _f, out) => { if (Math.abs(n.z) > 0.5) out.multiplyScalar(Math.floor((c.x + 5) / 0.25) % 2 ? 0.85 : 1); } });
  // striped awning with sag (double-sided cloth) + scalloped valance
  const pitch = Math.atan2(0.4, D);
  const L = Math.hypot(0.4, D) + 0.6;
  const aw = awning(W + 0.3, L, 0.12, 7, cloth, P.canvas);
  xform(aw, { p: [0, 2.45, 0.05], r: [pitch, 0, 0] });
  b.addColored(aw, matCloth);
  const stripes = 7;
  for (let i = 0; i < stripes; i++) {
    const x = -W / 2 - 0.15 + (i + 0.5) * ((W + 0.3) / stripes);
    const g = new THREE.CircleGeometry((W + 0.3) / stripes / 2, 8, Math.PI, Math.PI);
    b.add(g, i % 2 ? P.canvas : cloth, { p: [x, 2.21 - 0.03, D / 2 + 0.33], mat: matCloth, jitter: 0, surf: 'cloth' });
  }
  // goods
  const kind = Math.floor(r() * 3);
  for (let i = 0; i < 8; i++) {
    const x = -1.2 + (i % 5) * 0.6 + range(r, -0.08, 0.08) + (i >= 5 ? 0.3 : 0);
    const z = 0.1 + Math.floor(i / 5) * 0.4;
    if (kind === 0) {
      wood(b, box(0.45, 0.16, 0.32), P.woodDark, { p: [x, 1.04, z] });
      for (let k = 0; k < 3; k++) b.add(new THREE.IcosahedronGeometry(0.065, 0), pick(r, [0xb8322a, 0xd2702a, 0x8aaa3a]), { p: [x - 0.12 + (k % 2) * 0.24, 1.15, z - 0.07 + Math.floor(k / 2) * 0.14], jitter: 0.05 });
    } else if (kind === 1) {
      b.add(lathe([[0.0, 0], [0.11, 0.02], [0.13, 0.12], [0.08, 0.24], [0.05, 0.28], [0.06, 0.32]], 8), pick(r, [0x8a5a3a, 0x6a4a3a, 0x9a7a5a]), { p: [x, 0.96, z], surf: 'stone', jitter: 0 });
    } else {
      b.add(box(0.4, 0.08, 0.3), pick(r, [0x7a3a5a, 0x3a5a7a, 0xb59a58, 0x5a6a3a]), { p: [x, 1.0, z], r: [0, range(r, -0.2, 0.2), 0], surf: 'cloth', jitter: 0 });
      b.add(box(0.36, 0.06, 0.28), pick(r, [0x8a4a3a, 0x4a6a8a, 0xcfc1a0]), { p: [x, 1.07, z], r: [0, range(r, -0.2, 0.2), 0], surf: 'cloth', jitter: 0 });
    }
  }
  // crate & sack on the ground
  addCrate(b, -W / 2 + 0.2, 0, -D / 2 - 0.2, 0.6, 0.3);
  b.add(blob(0.3, { detail: 1, amp: 0.12, seed: 3, scale: [1, 0.9, 0.8], flatBottom: -0.2 }), 0xa89068, { p: [W / 2 + 0.2, 0.25, -0.4], surf: 'cloth', jitter: 0 });
  b.add(new THREE.CylinderGeometry(0.06, 0.1, 0.12, 8), 0x8a7050, { p: [W / 2 + 0.2, 0.55, -0.4], surf: 'cloth', jitter: 0 });
  return finish(b, 'stall', W + 0.4, D + 0.6);
}

export function createFence(length: number): Built {
  setColorSeed(Math.round(length * 10) + 700);
  const r = rng(Math.round(length * 100));
  const b = new ModelBuilder();
  const n = Math.max(2, Math.round(length / 1.9) + 1);
  const xs: number[] = [];
  for (let i = 0; i < n; i++) xs.push(-length / 2 + (i * length) / (n - 1));
  for (const x of xs) {
    const tilt: V3 = [range(r, -0.05, 0.05), range(r, -0.3, 0.3), range(r, -0.05, 0.05)];
    wood(b, cbox(0.14, 1.1, 0.14, 0.03), pick(r, [P.wood, P.woodDark, 0x5e4a36]), { p: [x, 0.53, 0], r: tilt });
    wood(b, new THREE.ConeGeometry(0.1, 0.14, 4), P.woodDark, { p: [x, 1.15, 0], r: [tilt[0], Math.PI / 4 + tilt[1], tilt[2]] });
  }
  for (let i = 0; i < n - 1; i++) {
    const x = (xs[i] + xs[i + 1]) / 2;
    const L = xs[i + 1] - xs[i] + 0.24;
    for (const y of [0.45, 0.88]) {
      // split rail: half-round section
      const g = new THREE.CylinderGeometry(0.06, 0.06, L, 6, 1, false, 0, Math.PI);
      wood(b, g, pick(r, [P.wood, 0x7a5a3c, 0x5e4a36]), { p: [x, y + range(r, -0.04, 0.04), 0.085], r: [range(r, -0.15, 0.15), 0, Math.PI / 2 + range(r, -0.04, 0.04)], s: [1, 1, 0.9] });
    }
  }
  return finish(b, 'fence', length, 0.3);
}

// -------------------------------------------------------------------- castle

/** Parapet with merlons (chamfered, or cheap boxes for long walls). Local x along len, z out. */
function merlonRow(b: ModelBuilder, len: number, y: number, z: number, h = 1.1, d = 0.55, step = 1.8, cheap = false, slits = true): void {
  addGrad(b, cbox(len, 0.7, d, 0.04), P.stone, { p: [0, y + 0.35, z], surf: 'masonry' }, () => 1);
  const n = Math.max(1, Math.floor(len / step));
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + (i + 0.5) * (len / n);
    const mw = step * 0.56;
    b.add(cheap ? box(mw, h, d) : cbox(mw, h, d, 0.05), P.stone, { p: [x, y + 0.7 + h / 2, z], surf: 'masonry', jitter: 0.04 });
    stoneP(b, cheap ? box(mw + 0.08, 0.12, d + 0.08) : cbox(mw + 0.08, 0.12, d + 0.08, 0.03), P.stonePale, { p: [x, y + 0.7 + h + 0.06, z] });
    if (slits && i % 2 === 0) b.add(box(0.1, h * 0.6, 0.04), 0x15110d, { p: [x, y + 0.7 + h * 0.5, z + d / 2 + 0.012], jitter: 0 });
  }
}

/** Cone/bell roof (lathe) with flared eave, soffit underneath, tiled. */
function coneRoof(b: ModelBuilder, R: number, h: number, y: number, col: number, seg: number): void {
  b.add(lathe([[R * 0.82, y + 0.05], [R + 0.35, y - 0.25], [R + 0.2, y + 0.05], [R * 0.62, y + h * 0.42], [R * 0.22, y + h * 0.82], [0.04, y + h]], seg), col, {
    surf: 'tile', jitter: 0, faceColor: (_c, n, _f, out) => { if (n.y < -0.2) out.multiplyScalar(0.5); },
  });
}

/** Flag on a pole (double-sided cloth with folds). */
function flag(b: ModelBuilder, x: number, y: number, z: number, color: number, w = 1.0, h = 0.6): void {
  iron(b, new THREE.CylinderGeometry(0.035, 0.035, 1.6, 6), { p: [x, y + 0.8, z] });
  iron(b, new THREE.SphereGeometry(0.06, 6, 4), { p: [x, y + 1.62, z] }, P.gold);
  const g = new THREE.PlaneGeometry(w, h, 6, 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const u = pos.getX(i) / w + 0.5;
    pos.setZ(i, Math.sin(u * 7.5) * 0.08 * u);
    pos.setY(i, pos.getY(i) - u * u * 0.12 + (pos.getY(i) < 0 && u > 0.95 ? h * 0.25 : 0));
  }
  b.add(g, color, { p: [x + w / 2 + 0.03, y + 1.3, z], mat: matCloth, jitter: 0, surf: 'cloth' });
}

/** Arrow slit: a dark slot in a pale dressed-stone surround. Local z out of the wall. */
function arrowSlit(b: ModelBuilder, h = 1.0): void {
  stoneP(b, cbox(0.52, h + 0.32, 0.12, 0.03), P.stonePale, { p: [0, 0, 0.02] });
  b.add(box(0.12, h, 0.06), 0x120e0a, { p: [0, 0, 0.07], jitter: 0 });
  b.add(box(0.36, 0.1, 0.06), 0x120e0a, { p: [0, h * 0.15, 0.069], jitter: 0 });
}

/** Round masonry tower body (shaft + plinth + string course) used by towers and keep turrets. */
function roundShaft(b: ModelBuilder, R: number, H: number, seg: number, x = 0, z = 0): void {
  addGrad(b, lathe([[R + 0.7, 0], [R + 0.55, 0.5], [R + 0.08, 1.9], [R, 1.95]], seg), P.stoneDark, { p: [x, 0, z], surf: 'masonry' }, grime(0, 1.0, 0.3), P.moss);
  addGrad(b, new THREE.CylinderGeometry(R, R, H - 1.9, seg, 3, true), P.stone, { p: [x, 1.9 + (H - 1.9) / 2, z], surf: 'masonry' }, (yy) => 0.86 + 0.14 * smoothstep(1.5, 5, yy), P.moss);
}

export function createWallSegment(length: number, height: number): Built {
  setColorSeed(Math.round(length * 7 + height * 13));
  const b = new ModelBuilder();
  b.aoStrength = 0.1;
  const T = 2.6;
  const cheap = length > 24;
  addGrad(b, new THREE.BoxGeometry(length, height, T, 1, 4, 1), P.stone, { p: [0, height / 2, 0], surf: 'masonry' }, (y) => 0.82 + 0.18 * smoothstep(0.5, 4, y), P.moss);
  // battered plinth
  addGrad(b, taperBox(length, T + 1.1, length, T + 0.02, 1.7), P.stoneDark, { surf: 'masonry' }, grime(0, 1.2, 0.3), P.moss);
  stoneP(b, box(length, 0.16, T + 0.18), P.stonePale, { p: [0, 1.74, 0] });
  // string course both sides
  for (const s of [-1, 1]) stoneP(b, cbox(length, 0.22, 0.3, 0.05), P.stonePale, { p: [0, height - 1.1, s * (T / 2)] });
  // outer: machicolation corbels carrying a projecting parapet with merlons
  const nc = Math.max(2, Math.round(length / 1.1));
  for (let i = 0; i < nc; i++) {
    const x = -length / 2 + (i + 0.5) * (length / nc);
    stoneP(b, cheap ? box(0.34, 0.55, 0.42) : cbox(0.34, 0.55, 0.42, 0.04), P.stoneDark, { p: [x, height - 0.28, T / 2 + 0.1] });
  }
  merlonRow(b, length, height, T / 2 - 0.0, 1.1, 0.6, 1.8, cheap);
  // inner: lower parapet with coping
  addGrad(b, cbox(length, 0.9, 0.45, 0.04), P.stone, { p: [0, height + 0.45, -(T / 2 - 0.22)], surf: 'masonry' }, () => 1);
  stoneP(b, cbox(length + 0.02, 0.12, 0.55, 0.03), P.stonePale, { p: [0, height + 0.96, -(T / 2 - 0.22)] });
  // buttresses on the outer face
  const nb = Math.floor(length / 7);
  for (let i = 0; i < nb; i++) {
    const x = -length / 2 + (i + 0.5) * (length / nb);
    addGrad(b, taperBox(1.2, 1.6, 0.9, 0.4, height * 0.7), P.stoneDark, { p: [x, 0, T / 2 + 0.6], surf: 'masonry' }, grime(0, 1.2, 0.3), P.moss);
    stoneP(b, cbox(1.0, 0.18, 0.6, 0.03), P.stonePale, { p: [x, height * 0.7, T / 2 + 0.55], r: [0.35, 0, 0] });
  }
  // a few arrow slits low in the curtain
  const ns = Math.max(1, Math.floor(length / 9));
  for (let i = 0; i < ns; i++) {
    const x = -length / 2 + (i + 0.5) * (length / ns) + 1.6;
    b.within(placeY(x, height * 0.55, T / 2, 0), () => arrowSlit(b, 1.0));
  }
  return finish(b, 'wall', length, T);
}

export function createTower(height: number): Built {
  setColorSeed(Math.round(height * 11) + 800);
  const r = rng(Math.round(height * 3) + 1);
  const b = new ModelBuilder();
  b.aoStrength = 0.1;
  const R = 3.2, seg = 20;
  roundShaft(b, R, height, seg);
  // string courses
  for (const y of [height * 0.45, height - 1.3]) stoneP(b, lathe([[R - 0.01, y - 0.12], [R + 0.14, y - 0.1], [R + 0.16, y + 0.06], [R + 0.1, y + 0.12], [R - 0.01, y + 0.12]], seg), P.stonePale, { jitter: 0 });
  // corbel ring (machicolations) + parapet ring with merlons
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    b.within(placeY(Math.sin(a) * (R + 0.18), height - 0.3, Math.cos(a) * (R + 0.18), a), () => {
      stoneP(b, box(0.38, 0.32, 0.46), P.stoneDark, { p: [0, 0.1, 0] });
      stoneP(b, box(0.32, 0.28, 0.3), P.stoneDark, { p: [0, -0.2, -0.06] });
    });
  }
  addGrad(b, lathe([[R - 0.1, height], [R + 0.55, height], [R + 0.55, height + 0.8], [R + 0.08, height + 0.8], [R + 0.08, height + 0.1]], seg), P.stone, { surf: 'masonry' }, () => 1);
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    b.within(placeY(Math.sin(a) * (R + 0.32), height + 0.8, Math.cos(a) * (R + 0.32), a), () => {
      b.add(cbox(1.0, 0.95, 0.46, 0.05), P.stone, { p: [0, 0.475, 0], surf: 'masonry', jitter: 0.04 });
      stoneP(b, cbox(1.08, 0.12, 0.54, 0.03), P.stonePale, { p: [0, 1.0, 0] });
    });
  }
  // conical roof on an inner drum
  addGrad(b, new THREE.CylinderGeometry(R - 0.1, R - 0.1, 0.9, seg, 1, true), P.stone, { p: [0, height + 1.35, 0], surf: 'masonry' }, () => 1);
  const rh = height * 0.32 + 2.5;
  coneRoof(b, R - 0.1, rh, height + 1.8, P.slate, seg);
  const top = height + 1.8 + rh;
  iron(b, new THREE.SphereGeometry(0.12, 8, 6), { p: [0, top + 0.02, 0] }, P.gold);
  flag(b, 0, top, 0, 0x8a1e1e);
  // arrow slits
  for (let i = 0; i < 6; i++) {
    const a = r() * Math.PI * 2;
    const y = range(r, 3, height - 2.2);
    b.within(placeY(Math.sin(a) * R, y, Math.cos(a) * R, a), () => arrowSlit(b, 0.9));
  }
  // door with an arched stone surround
  b.within(placeY(0, 0, R + 0.1, 0), () => {
    door_(b, 0, 1.3, 2.4, true, r);
    for (let i = 0; i < 7; i++) {
      const a = Math.PI * (i / 6);
      stoneP(b, cbox(0.34, 0.42, 0.24, 0.04), i === 3 ? P.stoneWarm : P.stonePale, { p: [Math.cos(a) * 0.92, 2.55 + Math.sin(a) * 0.62, 0.08], r: [0, 0, a - Math.PI / 2] });
    }
    b.add(new THREE.CircleGeometry(0.72, 8, 0, Math.PI), 0x2a1d14, { p: [0, 2.5, 0.02], s: [1, 0.7, 1], jitter: 0 });
  });
  return finish(b, 'tower', R * 2 + 1.2, R * 2 + 1.2);
}

/** Quoins: alternating long/short dressed stones up a vertical corner (sx, sz = outward signs). */
function quoins(b: ModelBuilder, x: number, z: number, sx: number, sz: number, y0: number, y1: number): void {
  let k = 0;
  for (let y = y0; y + 0.55 < y1; y += 0.6, k++) {
    const long = k % 2 === 0;
    const lx = long ? 0.7 : 0.42, lz = long ? 0.42 : 0.7;
    b.add(box(lx, 0.56, lz), k % 3 === 0 ? P.stonePale : shade(P.stonePale, 0.94), { p: [x - sx * (lx / 2 - 0.035), y + 0.28, z - sz * (lz / 2 - 0.035)], surf: 'stone', jitter: 0.03 });
  }
}

export function createGate(): Built & { portcullis: THREE.Object3D } {
  setColorSeed(901);
  const r = rng(901);
  const b = new ModelBuilder();
  b.aoStrength = 0.1;
  const W = 12, D = 7, TH = 12, PW = 6, PH = 5.5;
  // flanking towers
  for (const s of [-1, 1]) {
    const x = s * (PW / 2 + 1.5);
    addGrad(b, new THREE.BoxGeometry(3, TH, D, 1, 4, 1), P.stone, { p: [x, TH / 2, 0], surf: 'masonry' }, (y) => 0.82 + 0.18 * smoothstep(0.5, 4, y), P.moss);
    addGrad(b, taperBox(3.5, D + 0.6, 3.02, D + 0.02, 1.4), P.stoneDark, { p: [x, 0, 0], surf: 'masonry' }, grime(0, 1.0, 0.3), P.moss);
    for (const sz of [-1, 1]) quoins(b, x + s * 1.5, sz * D / 2, s, sz, 1.4, TH - 0.6);
    // corbelled parapet + merlons
    for (let i = 0; i < 4; i++) for (const sz of [-1, 1]) stoneP(b, box(0.4, 0.5, 0.45), P.stoneDark, { p: [x - 1.1 + i * 0.73, TH - 0.25, sz * (D / 2 + 0.12)] });
    addGrad(b, cbox(3.5, 0.5, D + 0.5, 0.05), P.stone, { p: [x, TH + 0.25, 0], surf: 'masonry' }, () => 1);
    for (const z of [-1, 1]) for (const xx of [-1, 1]) {
      b.add(cbox(0.9, 1.1, 0.6, 0.05), P.stone, { p: [x + xx * 1.15, TH + 1.05, z * (D / 2 - 0.05)], surf: 'masonry', jitter: 0.04 });
      stoneP(b, cbox(0.98, 0.12, 0.68, 0.03), P.stonePale, { p: [x + xx * 1.15, TH + 1.66, z * (D / 2 - 0.05)] });
    }
    for (const xx of [-1, 1]) b.add(cbox(0.6, 1.1, 0.9, 0.05), P.stone, { p: [x + xx * 1.45, TH + 1.05, 0], surf: 'masonry', jitter: 0.04 });
    // slits
    for (const y of [4, 8]) b.within(placeY(x, y, D / 2, 0), () => arrowSlit(b, 1.0));
    // banners hanging from the tower front (flat heraldic cloth)
    iron(b, cbox(1.5, 0.06, 0.06, 0.01), { p: [x, 9.95, D / 2 + 0.12] });
    const ban = new THREE.PlaneGeometry(1.2, 3.4, 3, 6);
    const bp = ban.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < bp.count; i++) {
      const bx = bp.getX(i), by = bp.getY(i);
      bp.setZ(i, Math.sin(bx * 5 + 1) * 0.03 * (0.5 - by / 3.4));
      if (by < -1.65 && Math.abs(bx) < 0.05) bp.setY(i, by + 0.45);
    }
    b.add(ban, 0x7a1c1c, { p: [x, 8.25, D / 2 + 0.1], jitter: 0, surf: 'cloth' });
    for (const yy of [9.75, 6.75]) b.add(box(1.2, 0.07, 0.01), P.gold, { p: [x, yy, D / 2 + 0.13], jitter: 0, surf: 'cloth' });
    b.add(new THREE.OctahedronGeometry(0.35, 0), P.gold, { p: [x, 8.5, D / 2 + 0.14], s: [1, 1.3, 0.08], jitter: 0, surf: 'metal' });
  }
  // gatehouse above the passage
  addGrad(b, new THREE.BoxGeometry(PW, TH - PH - 1, D), P.stone, { p: [0, PH + (TH - PH - 1) / 2, 0], surf: 'masonry' }, () => 1);
  for (const z of [-1, 1]) {
    // arch voussoirs + keystone
    const n = 11;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (i / (n - 1));
      const ar = PW / 2 + 0.12;
      stoneP(b, cbox(0.62, 0.62, 0.34, 0.05), i === (n - 1) / 2 ? P.stonePale : i % 2 ? P.stoneWarm : shade(P.stoneWarm, 0.92), {
        p: [Math.cos(a) * ar, PH - ar * 0.35 + Math.sin(a) * ar * 0.38 + 0.12, z * (D / 2 + 0.06)], r: [0, 0, a - Math.PI / 2], s: [1, i === (n - 1) / 2 ? 1.25 : 1, 1],
      });
    }
    // machicolation corbels + projecting parapet + merlons
    for (let i = 0; i < 7; i++) {
      stoneP(b, box(0.38, 0.5, 0.6), P.stoneDark, { p: [-PW / 2 + 0.45 + i * 0.85, TH - 1.25, z * (D / 2 + 0.2)] });
      stoneP(b, box(0.3, 0.3, 0.4), P.stoneDark, { p: [-PW / 2 + 0.45 + i * 0.85, TH - 1.6, z * (D / 2 + 0.1)] });
    }
    addGrad(b, cbox(PW, 0.8, 0.5, 0.04), P.stone, { p: [0, TH - 0.6, z * (D / 2 + 0.25)], surf: 'masonry' }, () => 1);
    stoneP(b, cbox(PW + 0.04, 0.14, 0.6, 0.03), P.stonePale, { p: [0, TH - 0.95, z * (D / 2 + 0.27)] });
    for (let i = 0; i < 3; i++) {
      b.add(cbox(1.0, 1.0, 0.5, 0.05), P.stone, { p: [-PW / 2 + 1.0 + i * 2.0, TH + 0.3, z * (D / 2 + 0.25)], surf: 'masonry', jitter: 0.04 });
      stoneP(b, cbox(1.08, 0.12, 0.58, 0.03), P.stonePale, { p: [-PW / 2 + 1.0 + i * 2.0, TH + 0.86, z * (D / 2 + 0.25)] });
    }
    // torches in iron sconces
    for (const s of [-1, 1]) {
      const tx = s * (PW / 2 + 0.6), tz = z * (D / 2 + 0.25);
      iron(b, cbox(0.08, 0.08, 0.5, 0.01), { p: [tx, 3.6, tz] });
      iron(b, new THREE.CylinderGeometry(0.12, 0.06, 0.22, 6, 1, true), { p: [tx, 3.78, tz + z * 0.22] });
      b.add(new THREE.IcosahedronGeometry(0.14, 0), 0xffffff, { p: [tx, 3.95, tz + z * 0.22], s: [1, 1.4, 1], mat: structureMaterials.windowGlow, jitter: 0 });
    }
  }
  // passage floor flagstones
  addGrad(b, box(PW, 0.2, D), 0x6a675f, { p: [0, 0.05, 0], surf: 'masonry' }, () => 1);
  // wooden gate leaves (open, against inner walls), iron-banded and studded
  for (const s of [-1, 1]) {
    const gx = s * (PW / 2 - 0.15);
    wood(b, cbox(0.15, PH - 0.6, 2.8, 0.02), P.door, { p: [gx, (PH - 0.6) / 2, -1.8], faceColor: (c, n, _f, out) => { if (Math.abs(n.x) > 0.5) out.multiplyScalar(Math.floor((c.z + 5) / 0.35) % 2 ? 0.86 : 1); } });
    for (const yy of [0.8, 2.4, 4.0]) {
      iron(b, box(0.03, 0.14, 2.82), { p: [gx - s * 0.085, yy, -1.8] });
      for (let k = 0; k < 4; k++) iron(b, new THREE.OctahedronGeometry(0.03, 0), { p: [gx - s * 0.1, yy, -2.9 + k * 0.7] });
    }
  }
  void r;
  const out = finish(b, 'gate', W, D);
  // portcullis (raise via .position.y)
  const pb = new ModelBuilder();
  pb.aoHeight = 0;
  const bars = 7;
  for (let i = 0; i < bars; i++) {
    const x = -PW / 2 + 0.35 + (i * (PW - 0.7)) / (bars - 1);
    pb.add(cbox(0.13, PH, 0.13, 0.02), 0x34322f, { p: [x, PH / 2 + 0.3, 0], mat: matMetal, surf: 'metal', jitter: 0.03 });
    pb.add(new THREE.ConeGeometry(0.1, 0.35, 4), 0x34322f, { p: [x, 0.17, 0], r: [Math.PI, Math.PI / 4, 0], mat: matMetal, surf: 'metal' });
  }
  for (let k = 0; k < 5; k++) pb.add(cbox(PW - 0.4, 0.11, 0.1, 0.015), 0x2c2a28, { p: [0, 0.9 + k * 1.1, 0.07], mat: matMetal, surf: 'metal', jitter: 0.03 });
  const portcullis = pb.build('portcullis');
  portcullis.position.set(0, 0, 1.6);
  out.object.add(portcullis);
  return { ...out, portcullis };
}

export function createKeep(): Built {
  setColorSeed(1001);
  const r = rng(1001);
  const b = new ModelBuilder();
  b.aoStrength = 0.1;
  const S = 14, H = 17;
  addGrad(b, taperBox(S + 1.6, S + 1.6, S + 0.4, S + 0.4, 2.0), P.stoneDark, { surf: 'masonry' }, grime(0, 1.5, 0.3), P.moss);
  stoneP(b, box(S + 0.5, 0.18, S + 0.5), P.stonePale, { p: [0, 2.05, 0] });
  addGrad(b, new THREE.BoxGeometry(S, H, S, 1, 4, 1), P.stone, { p: [0, H / 2, 0], surf: 'masonry' }, (y) => 0.84 + 0.16 * smoothstep(2, 6, y), P.moss);
  // string courses
  for (const y of [6, 11.5]) stoneP(b, cbox(S + 0.3, 0.26, S + 0.3, 0.06), P.stonePale, { p: [0, y, 0] });
  for (let s = 0; s < 4; s++) {
    b.within(placeY(0, 0, 0, (s * Math.PI) / 2), () => {
      // corbels under the parapet
      for (let i = 0; i < 9; i++) stoneP(b, box(0.4, 0.5, 0.5), P.stoneDark, { p: [-4.6 + i * 1.15, H - 0.3, S / 2 + 0.1] });
      merlonRow(b, S - 3.6, H, S / 2 - 0.0, 1.1, 0.6, 1.8);
      // arched windows with dressed surrounds
      for (const y of [8.5, 13.5]) for (const x of [-3.5, 0, 3.5]) {
        const lit = r() < 0.4;
        const mat = lit ? structureMaterials.windowGlow : undefined;
        const dark = lit ? undefined : (_c: THREE.Vector3, _n: THREE.Vector3, _f: number, o: THREE.Color) => { o.set(0x16120e); };
        b.add(box(0.7, 1.5, 0.04), 0xffffff, { p: [x, y, S / 2 + 0.02], mat, jitter: 0, faceColor: dark });
        b.add(new THREE.CircleGeometry(0.35, 8, 0, Math.PI), 0xffffff, { p: [x, y + 0.75, S / 2 + 0.041], mat, jitter: 0, faceColor: dark });
        for (const k of [-1, 1]) stoneP(b, cbox(0.22, 1.6, 0.16, 0.03), P.stonePale, { p: [x + k * 0.46, y - 0.02, S / 2 + 0.06] });
        for (let i = 0; i < 5; i++) {
          const a = Math.PI * (i / 4);
          stoneP(b, cbox(0.24, 0.26, 0.16, 0.03), i === 2 ? P.stoneWarm : P.stonePale, { p: [x + Math.cos(a) * 0.46, y + 0.75 + Math.sin(a) * 0.46, S / 2 + 0.06], r: [0, 0, a - Math.PI / 2] });
        }
        stoneP(b, cbox(1.1, 0.15, 0.28, 0.03), P.stonePale, { p: [x, y - 0.82, S / 2 + 0.1] });
        wood(b, box(0.04, 1.5, 0.03), 0x2a1d14, { p: [x, y, S / 2 + 0.045] });
      }
      // buttresses
      for (const x of [-4.8, 4.8]) {
        addGrad(b, taperBox(1.0, 1.6, 0.8, 0.5, 9), P.stoneDark, { p: [x, 0, S / 2 + 0.7], surf: 'masonry' }, grime(0, 1.5, 0.3), P.moss);
        stoneP(b, cbox(0.9, 0.16, 0.6, 0.03), P.stonePale, { p: [x, 9.0, S / 2 + 0.58], r: [0.4, 0, 0] });
      }
    });
  }
  // corner turrets
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    const tx = x * S / 2, tz = z * S / 2;
    const TR = 2.1, TH = H + 4;
    roundShaft(b, TR, TH, 14, tx, tz);
    stoneP(b, lathe([[TR - 0.01, -0.1], [TR + 0.15, -0.08], [TR + 0.15, 0.08], [TR - 0.01, 0.1]], 14), P.stonePale, { p: [tx, 11.5, tz], jitter: 0 });
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      stoneP(b, box(0.36, 0.45, 0.42), P.stoneDark, { p: [tx + Math.sin(a) * (TR + 0.12), TH - 0.2, tz + Math.cos(a) * (TR + 0.12)], r: [0, a, 0] });
    }
    addGrad(b, lathe([[TR - 0.2, TH], [TR + 0.4, TH], [TR + 0.4, TH + 0.6], [TR - 0.2, TH + 0.6]], 14), P.stone, { p: [tx, 0, tz], surf: 'masonry' }, () => 1);
    coneRoof(b, TR + 0.05, 6, TH + 0.6, P.slate, 14);
    iron(b, new THREE.SphereGeometry(0.1, 8, 6), { p: [tx, TH + 6.62, tz] }, P.gold);
    flag(b, tx, TH + 6.6, tz, 0x7a1c1c);
    for (const a of [0.6, 2.4, 4.1]) {
      b.within(placeY(tx + Math.sin(a) * TR, 14.5, tz + Math.cos(a) * TR, a), () => arrowSlit(b, 0.8));
    }
  }
  // central hipped roof (tiled) with ridge caps
  b.add(new THREE.ConeGeometry(6.4, 6.5, 4, 1), P.slate, { p: [0, H + 3.25, 0], r: [0, Math.PI / 4, 0], surf: 'tile', jitter: 0 });
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + (i * Math.PI) / 2;
    const L = Math.hypot(6.4, 6.5);
    b.add(new THREE.CylinderGeometry(0.12, 0.12, L, 6), shade(P.slate, 0.8), { p: [Math.sin(a) * 3.2 * 0.0 + Math.cos(i * Math.PI / 2 + Math.PI / 4) * 3.2, H + 3.25, Math.sin(i * Math.PI / 2 + Math.PI / 4) * 3.2], r: [0, -(i * Math.PI / 2 + Math.PI / 4), Math.atan2(6.4, 6.5)], surf: 'stone', jitter: 0 });
    void a;
  }
  iron(b, new THREE.SphereGeometry(0.18, 8, 6), { p: [0, H + 6.55, 0] }, P.gold);
  // grand door + arched surround + stairs
  b.within(placeY(0, 2.0, S / 2, 0), () => {
    door_(b, 0, 2.2, 3.4, true, r);
    for (let i = 0; i < 9; i++) {
      const a = Math.PI * (i / 8);
      stoneP(b, cbox(0.42, 0.5, 0.3, 0.04), i === 4 ? P.stoneWarm : P.stonePale, { p: [Math.cos(a) * 1.45, 3.62 + Math.sin(a) * 0.95, 0.12], r: [0, 0, a - Math.PI / 2] });
    }
    b.add(new THREE.CircleGeometry(1.22, 10, 0, Math.PI), 0x2a1d14, { p: [0, 3.55, 0.02], s: [1, 0.72, 1], jitter: 0 });
  });
  for (let i = 0; i < 5; i++) addGrad(b, cbox(4.4 - i * 0.2, 0.42, 0.62, 0.04), i % 2 ? P.stone : P.stoneWarm, { p: [0, 0.2 + i * 0.4, S / 2 + 3.2 - i * 0.6], surf: 'masonry' }, () => 1);
  for (const s of [-1, 1]) addGrad(b, cbox(0.5, 2.2, 3.2, 0.05), P.stoneDark, { p: [s * 2.45, 1.1, S / 2 + 1.9], surf: 'masonry' }, grime(0, 1, 0.25));
  return finish(b, 'keep', S + 4.4, S + 4.4);
}

// -------------------------------------------------------------------- ruins & graves

/** Weathered stone colour: patchy moss on top faces and a damp foot. */
function weather(seed: number, amount = 0.5): PartOpts['faceColor'] {
  const r = rng(seed);
  const moss = new THREE.Color(P.moss), damp = new THREE.Color(0x4a4a3e);
  return (c, n, _f, out) => {
    if (n.y > 0.55 && r() < amount) out.lerp(moss, 0.65 + r() * 0.3);
    else if (c.y < 0.6) out.lerp(damp, (0.6 - c.y) * 0.6 + (r() < amount * 0.4 ? 0.35 : 0));
  };
}

export function createRuinPillar(seed: number): Built {
  setColorSeed(seed + 1100);
  const r = rng(seed * 7 + 5);
  const b = new ModelBuilder();
  const h = range(r, 1.6, 4.2);
  stoneP(b, cbox(1.3, 0.45, 1.3, 0.06), P.stonePale, { p: [0, 0.22, 0], bumpy: 0.02, seed, faceColor: weather(seed, 0.6) });
  stoneP(b, lathe([[0.56, 0.45], [0.56, 0.52], [0.5, 0.6], [0.48, 0.68]], 12), P.stonePale, { faceColor: weather(seed + 1, 0.5) });
  // fluted drum with a jagged break at the top
  const col = new THREE.CylinderGeometry(0.42, 0.46, h, 16, 4);
  const pos = col.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), z = pos.getZ(i), y = pos.getY(i);
    const a = Math.atan2(z, x);
    const fl = 1 - 0.05 * Math.max(0, Math.cos(a * 8));
    pos.setX(i, x * fl); pos.setZ(i, z * fl);
    if (y > h / 2 - 0.01) pos.setY(i, y - r() * 0.55);
  }
  b.add(creased(col, 0.6), P.stonePale, { p: [0, 0.68 + h / 2, 0], r: [range(r, -0.05, 0.05), r() * 3, range(r, -0.05, 0.05)], surf: 'stone', jitter: 0.03, faceColor: weather(seed + 2, 0.45) });
  // fallen drum
  const fa = r() * Math.PI * 2;
  b.add(new THREE.CylinderGeometry(0.42, 0.42, range(r, 0.6, 1.2), 14), P.stonePale, { p: [Math.cos(fa) * 1.4, 0.36, Math.sin(fa) * 1.4], r: [Math.PI / 2, fa, 0.2], surf: 'stone', jitter: 0.03, faceColor: weather(seed + 3, 0.6) });
  for (let i = 0; i < 4; i++) {
    const a = r() * Math.PI * 2;
    b.add(blob(range(r, 0.12, 0.26), { detail: 0, amp: 0.2, seed: seed + i, flatBottom: -0.05 }), P.stonePale, { p: [Math.cos(a) * range(r, 0.9, 1.6), 0.05, Math.sin(a) * range(r, 0.9, 1.6)], surf: 'rock', jitter: 0.05 });
  }
  for (let i = 0; i < 3; i++) addTuft(b, range(r, -0.7, 0.7), 0.1, range(r, -0.7, 0.7) + 0.75, 0.16, seed + i, 0x46602c);
  return finish(b, 'ruin-pillar', 1.3, 1.3);
}

export function createRuinArch(): Built {
  setColorSeed(1201);
  const b = new ModelBuilder();
  const span = 4.4, ph = 3.6;
  for (const s of [-1, 1]) {
    addGrad(b, cbox(1.0, ph, 1.0, 0.05), P.stonePale, { p: [s * (span / 2 + 0.5), ph / 2, 0], surf: 'masonry' }, grime(0, 1.2, 0.3), P.moss);
    stoneP(b, cbox(1.3, 0.35, 1.3, 0.05), P.stonePale, { p: [s * (span / 2 + 0.5), 0.17, 0], faceColor: weather(14 + s, 0.6) });
    stoneP(b, cbox(1.16, 0.2, 1.16, 0.04), P.stonePale, { p: [s * (span / 2 + 0.5), ph - 0.1, 0], faceColor: weather(16 + s, 0.6) });
  }
  const n = 11;
  const R = span / 2 + 0.5;
  for (let i = 0; i < n; i++) {
    if (i === 7) continue; // a fallen voussoir (lies on the ground below)
    const a = Math.PI * (i / (n - 1));
    stoneP(b, cbox(0.8, 0.95, 0.95, 0.06), i === (n - 1) / 2 ? P.stoneWarm : P.stonePale, {
      p: [Math.cos(a) * R, ph + Math.sin(a) * R, 0], r: [0, 0, a - Math.PI / 2], bumpy: 0.02, seed: i,
      faceColor: weather(20 + i, 0.45),
    });
  }
  // fallen stone + ivy climbing one pier
  stoneP(b, cbox(0.72, 0.95, 0.95, 0.06), P.stonePale, { p: [-0.8, 0.45, 1.3], r: [0.3, 0.7, 1.4], faceColor: weather(30, 0.6) });
  for (let i = 0; i < 8; i++) addTuft(b, span / 2 + 0.5 + (i % 2 ? 0.48 : -0.48) * 1.02, 0.4 + i * 0.5, 0.5 * (i % 3 === 0 ? -1 : 1), 0.3, 40 + i, i % 2 ? 0x46602c : 0x3a5426);
  return finish(b, 'ruin-arch', span + 2.4, 1.3);
}

export function createRuinWall(seed: number): Built {
  setColorSeed(seed + 1300);
  const r = rng(seed * 11 + 9);
  const b = new ModelBuilder();
  const cols = 7 + Math.floor(r() * 3);
  const bw = 0.9, bh = 0.55;
  const len = cols * bw;
  let hgt = range(r, 3, 5);
  for (let c = 0; c < cols; c++) {
    hgt = Math.max(1, Math.min(6, hgt + range(r, -1.6, 1.4)));
    const x = -len / 2 + (c + 0.5) * bw;
    const full = Math.floor(hgt) * bh;
    // solid masonry column up to the last full course, loose blocks on top
    addGrad(b, box(bw + 0.004, full, 1.0), pick(r, [P.stonePale, P.stone, P.stoneWarm]), { p: [x, full / 2, range(r, -0.03, 0.03)], surf: 'masonry' }, grime(0, 1.0, 0.3), P.moss);
    if (r() < 0.75) stoneP(b, cbox(bw * range(r, 0.5, 0.9), bh * 0.92, range(r, 0.6, 0.95), 0.05), pick(r, [P.stonePale, P.stone]), { p: [x + range(r, -0.15, 0.15), full + bh * 0.46, range(r, -0.1, 0.1)], r: [range(r, -0.08, 0.08), range(r, -0.2, 0.2), range(r, -0.1, 0.1)], faceColor: weather(c * 31, 0.7) });
  }
  for (let i = 0; i < 6; i++) {
    b.add(blob(range(r, 0.25, 0.45), { detail: 0, amp: 0.2, seed: i + seed, flatBottom: -0.1 }), P.stonePale, {
      p: [range(r, -len / 2, len / 2), 0.1, range(r, 0.8, 1.6) * (r() < 0.5 ? -1 : 1)], r: [0, r() * 3, 0], surf: 'rock', jitter: 0.05,
    });
  }
  for (let i = 0; i < 4; i++) addTuft(b, range(r, -len / 2, len / 2), 0.1, range(r, -0.6, 0.6) + (r() < 0.5 ? 0.7 : -0.7), 0.22, seed * 3 + i, 0x46602c);
  return finish(b, 'ruin-wall', len, 1.1);
}

export function createTombstone(seed: number): Built {
  setColorSeed(seed + 1400);
  const r = rng(seed * 5 + 3);
  const b = new ModelBuilder();
  const kind = seed % 3;
  const tilt: [number, number, number] = [range(r, -0.12, 0.12), range(r, -0.2, 0.2), range(r, -0.1, 0.1)];
  const stone = pick(r, [P.stonePale, P.stone, 0x8a8a84]);
  b.within(new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...tilt)), () => {
    if (kind === 0) {
      stoneP(b, cbox(0.7, 0.85, 0.16, 0.025), stone, { p: [0, 0.42, 0], faceColor: weather(seed, 0.4) });
      stoneP(b, new THREE.CylinderGeometry(0.35, 0.35, 0.16, 12, 1, false, -Math.PI / 2, Math.PI), stone, { p: [0, 0.85, 0], r: [Math.PI / 2, 0, 0], faceColor: weather(seed + 1, 0.5) });
      for (const [yy, w] of [[0.72, 0.4], [0.62, 0.3], [0.52, 0.34]] as const) b.add(box(w, 0.035, 0.012), shade(stone, 0.55), { p: [0, yy, 0.083], jitter: 0 });
      b.add(new THREE.TorusGeometry(0.09, 0.014, 4, 12), shade(stone, 0.6), { p: [0, 0.92, 0.083], jitter: 0 });
    } else if (kind === 1) {
      stoneP(b, cbox(0.16, 1.15, 0.14, 0.025), stone, { p: [0, 0.57, 0], faceColor: weather(seed, 0.4) });
      stoneP(b, cbox(0.62, 0.15, 0.14, 0.025), stone, { p: [0, 0.85, 0], faceColor: weather(seed + 2, 0.4) });
      stoneP(b, cbox(0.3, 0.12, 0.24, 0.025), shade(stone, 0.9), { p: [0, 0.04, 0] });
    } else {
      stoneP(b, taperBox(0.42, 0.42, 0.24, 0.24, 1.2), stone, { faceColor: weather(seed, 0.4) });
      stoneP(b, cbox(0.52, 0.1, 0.52, 0.02), shade(stone, 0.9), { p: [0, 0.05, 0] });
      stoneP(b, new THREE.ConeGeometry(0.17, 0.26, 4), stone, { p: [0, 1.33, 0], r: [0, Math.PI / 4, 0] });
    }
  });
  b.add(blob(0.6, { detail: 1, amp: 0.06, seed, flatBottom: 0 }), 0x4a3c2c, {
    p: [0, -0.02, 0.78], s: [0.62, 0.14, 1.05], surf: 'dirt', jitter: 0.03,
    faceColor: (c, _n, _f, out) => { out.lerp(new THREE.Color(0x4e6a2e), smoothstep(0.03, -0.0, c.y + 0.02) * 0.6); },
  });
  addTuft(b, 0.25, 0.05, 0.12, 0.1, seed, 0x46602c);
  return finish(b, 'tombstone', 0.8, 0.5);
}

// -------------------------------------------------------------------- camp & props

export function createCampfire(): Built & { fireAnchor: THREE.Object3D } {
  setColorSeed(1501);
  const r = rng(1501);
  const b = new ModelBuilder();
  b.aoHeight = 0.2;
  const ember = matEmissive(0xff6a22, 2.0);
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    b.add(blob(range(r, 0.15, 0.2), { detail: 0, amp: 0.25, seed: i + 3, flatBottom: -0.05 }), pick(r, [P.stone, P.stoneDark, P.stonePale]), { p: [Math.cos(a) * 0.64, 0.06, Math.sin(a) * 0.64], s: [1.2, 0.8, 1], surf: 'rock', jitter: 0.05, faceColor: (c, _n, _f, out) => { if (c.y > 0.1 && Math.hypot(c.x, c.z) < 0.62) out.multiplyScalar(0.55); } });
  }
  b.add(new THREE.CircleGeometry(0.56, 12).rotateX(-Math.PI / 2), 0x2a2622, { p: [0, 0.02, 0], surf: 'dirt', jitter: 0 });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    b.add(new THREE.CylinderGeometry(0.05, 0.068, 0.8, 7), P.wood, {
      p: [Math.cos(a) * 0.17, 0.27, Math.sin(a) * 0.17], r: [Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6], surf: 'bark', jitter: 0.04,
      faceColor: (c, _n, _f, out) => { out.lerp(new THREE.Color(0x1a1612), smoothstep(0.25, 0.5, c.y)); },
    });
  }
  for (let i = 0; i < 8; i++) {
    b.add(new THREE.IcosahedronGeometry(range(r, 0.05, 0.09), 0), 0xffffff, { p: [range(r, -0.25, 0.25), 0.06, range(r, -0.25, 0.25)], s: [1, 0.6, 1], mat: ember, jitter: 0 });
  }
  // cooking spit on forked sticks
  for (const s of [-1, 1]) {
    wood(b, cbox(0.045, 0.9, 0.045, 0.01), P.woodDark, { p: [s * 0.85, 0.45, 0], surf: 'bark' });
    wood(b, cbox(0.035, 0.2, 0.035, 0.008), P.woodDark, { p: [s * 0.85 + s * -0.05, 0.92, 0], r: [0, 0, s * 0.5], surf: 'bark' });
    wood(b, cbox(0.035, 0.2, 0.035, 0.008), P.woodDark, { p: [s * 0.85 + s * 0.05, 0.92, 0], r: [0, 0, -s * 0.5], surf: 'bark' });
  }
  iron(b, new THREE.CylinderGeometry(0.016, 0.016, 1.85, 6), { p: [0, 0.89, 0], r: [0, 0, Math.PI / 2] });
  iron(b, lathe([[0.0, -0.18], [0.14, -0.15], [0.18, -0.02], [0.16, 0.04]], 10), { p: [0, 0.82, 0] }, 0x2a2826);
  // sitting log with pale cut ends
  b.add(new THREE.CylinderGeometry(0.2, 0.21, 1.3, 10), P.wood, { p: [0.2, 0.2, 1.5], r: [0, 0, Math.PI / 2], surf: 'bark', jitter: 0, faceColor: (_c, n, _f, out) => { if (Math.abs(n.x) > 0.9) out.set(0xb08a5a); } });
  const out = finish(b, 'campfire', 1.6, 1.6);
  const fireAnchor = new THREE.Object3D();
  fireAnchor.position.set(0, 0.22, 0);
  out.object.add(fireAnchor);
  return { ...out, fireAnchor };
}

export function createTent(color: number): Built {
  setColorSeed(color % 9973);
  return tentBody(color, 2.6, 1.9, 3.0);
}

/** A-frame tent: two sagging canvas slopes meeting the ridge pole, back gable, open front. */
function tentBody(color: number, W: number, H: number, D: number): Built {
  const b = new ModelBuilder();
  for (const s of [-1, 1]) {
    const nx = 8, ny = 4;
    const pos: number[] = [];
    const idx: number[] = [];
    for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) {
      const u = i / nx, v = j / ny;
      const z = (u - 0.5) * (D + 0.1);
      const x = s * (W / 2) * (1 - v), y = H * v;
      const sag = Math.sin(v * Math.PI) * 0.07 + Math.sin(u * Math.PI * 4) ** 2 * 0.02 * (1 - v);
      pos.push(x - s * sag * Math.cos(Math.atan2(W / 2, H)), y - sag * Math.sin(Math.atan2(W / 2, H)), z);
    }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
      const a = j * (nx + 1) + i, c = a + nx + 1;
      if (s > 0) idx.push(a, a + 1, c, a + 1, c + 1, c); else idx.push(a, c, a + 1, a + 1, c, c + 1);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    b.add(g, color, { mat: matCloth, jitter: 0, surf: 'cloth', faceColor: (c, _n, _f, out) => out.multiplyScalar(0.8 + 0.2 * smoothstep(0, 0.6, c.y)) });
  }
  b.add(prism(W, H, 0.02), shade(color, 0.92), { p: [0, 0, -D / 2 - 0.04], mat: matCloth, jitter: 0, surf: 'cloth' });
  // dark interior + open flaps at the front
  b.add(prism(W * 0.55, H * 0.75, 0.02), 0x1a1612, { p: [0, 0.01, D / 2 - 0.1], jitter: 0 });
  b.add(prism(W * 0.98, H * 0.98, 0.02), 0x2a241c, { p: [0, 0.01, -D / 2 + 0.04], jitter: 0 });
  for (const s of [-1, 1]) b.add(prism(W * 0.3, H * 0.7, 0.03), shade(color, 0.85), { p: [s * W * 0.33, 0.01, D / 2 + 0.15], r: [0, s * 0.6, 0], mat: matCloth, jitter: 0, surf: 'cloth' });
  for (const z of [-1, 1]) wood(b, cbox(0.07, H + 0.25, 0.07, 0.012), P.woodDark, { p: [0, (H + 0.25) / 2, z * (D / 2 + 0.06)] });
  wood(b, new THREE.CylinderGeometry(0.035, 0.035, D + 0.4, 6), P.woodDark, { p: [0, H + 0.03, 0], r: [Math.PI / 2, 0, 0] });
  // guy ropes + pegs
  for (const z of [-1, 1]) for (const s of [-1, 1]) {
    const top: V3 = [s * 0.25, H * 0.95, z * (D / 2 + 0.05)];
    const peg: V3 = [s * 0.9, 0.08, z * (D / 2 + 1.1)];
    b.add(sweep([top, [(top[0] + peg[0]) / 2, (top[1] + peg[1]) / 2 - 0.05, (top[2] + peg[2]) / 2], peg], 0.008, 3), 0xa89a7a, { jitter: 0, surf: 'cloth' });
    wood(b, cbox(0.04, 0.22, 0.04, 0.008), P.woodDark, { p: [peg[0], 0.05, peg[2]], r: [z * 0.3, 0, 0] });
  }
  b.add(cbox(W * 0.7, 0.06, 0.9, 0.02), 0x5a4a32, { p: [0, 0.03, D / 2 + 0.6], surf: 'cloth', jitter: 0 }); // bedroll
  b.add(new THREE.CylinderGeometry(0.12, 0.12, W * 0.7, 10), 0x6a5a3e, { p: [0, 0.12, D / 2 + 0.2], r: [0, 0, Math.PI / 2], surf: 'cloth', jitter: 0 });
  return finish(b, 'tent', W + 0.3, D + 0.3);
}

export function createChest(): Built & { lid: THREE.Object3D } {
  setColorSeed(1601);
  const b = new ModelBuilder();
  b.aoHeight = 0.15;
  const W = 0.9, H = 0.48, D = 0.56;
  wood(b, cbox(W, H, D, 0.02), 0x6a4528, { p: [0, H / 2, 0], faceColor: (c, n, _f, out) => { if (Math.abs(n.y) < 0.5) out.multiplyScalar(Math.floor(c.y / 0.12) % 2 ? 0.86 : 1); } });
  for (const x of [-0.3, 0.3]) iron(b, box(0.07, H + 0.01, D + 0.02), { p: [x, H / 2, 0] }, 0x4a4440);
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) iron(b, cbox(0.1, 0.1, 0.1, 0.012), { p: [x * (W / 2 - 0.03), 0.05, z * (D / 2 - 0.03)] }, 0x8a7a50);
  iron(b, cbox(0.15, 0.17, 0.03, 0.008), { p: [0, H - 0.08, D / 2 + 0.01] }, P.gold);
  b.add(box(0.03, 0.06, 0.01), 0x111111, { p: [0, H - 0.1, D / 2 + 0.027], jitter: 0 });
  const out = finish(b, 'chest', W, D);
  const lb = new ModelBuilder();
  lb.aoHeight = 0;
  // lid authored relative to the hinge (back top edge)
  lb.add(new THREE.CylinderGeometry(D / 2, D / 2, W, 12, 1, false, 0, Math.PI), 0x74502e, { p: [0, 0, D / 2], r: [0, 0, Math.PI / 2], s: [1, 1, 0.55], surf: 'wood', jitter: 0.03 });
  for (const x of [-0.3, 0.3]) lb.add(new THREE.CylinderGeometry(D / 2 + 0.01, D / 2 + 0.01, 0.07, 12, 1, false, 0, Math.PI), 0x4a4440, { p: [x, 0, D / 2], r: [0, 0, Math.PI / 2], s: [1, 1, 0.56], mat: matMetal, surf: 'metal' });
  lb.add(cbox(0.1, 0.12, 0.03, 0.008), P.gold, { p: [0, 0.0, D + 0.01], mat: matMetal, surf: 'metal' });
  const lid = lb.build('chest-lid');
  lid.position.set(0, H, -D / 2);
  out.object.add(lid);
  return { ...out, lid };
}

export function createShardAltar(): Built & { shardAnchor: THREE.Object3D } {
  setColorSeed(1701);
  const b = new ModelBuilder();
  const rune = matEmissive(0xa070ff, 1.8);
  for (let i = 0; i < 3; i++) {
    stoneP(b, new THREE.CylinderGeometry(2.0 - i * 0.45, 2.1 - i * 0.45, 0.3, 8), i % 2 ? P.stonePale : P.stone, { p: [0, 0.15 + i * 0.3, 0], r: [0, Math.PI / 8, 0], surf: 'masonry', faceColor: weather(17 + i, 0.35) });
    stoneP(b, new THREE.CylinderGeometry(2.0 - i * 0.45 + 0.03, 2.0 - i * 0.45 + 0.03, 0.05, 8), P.stonePale, { p: [0, 0.28 + i * 0.3, 0], r: [0, Math.PI / 8, 0], faceColor: weather(27 + i, 0.3) });
  }
  stoneP(b, taperBox(0.75, 0.75, 0.55, 0.55, 0.9), P.stoneWarm, { p: [0, 0.9, 0] });
  stoneP(b, cbox(0.86, 0.1, 0.86, 0.02), P.stonePale, { p: [0, 0.95, 0] });
  stoneP(b, taperBox(0.6, 0.6, 0.85, 0.85, 0.18), P.stonePale, { p: [0, 1.8, 0] });
  stoneP(b, cbox(0.9, 0.04, 0.9, 0.01), shade(P.stonePale, 0.95), { p: [0, 1.96, 0] });
  for (let s = 0; s < 4; s++) {
    b.within(placeY(0, 0, 0, (s * Math.PI) / 2), () => {
      b.add(box(0.05, 0.42, 0.02), 0xffffff, { p: [0, 1.3, 0.345], mat: rune, jitter: 0 });
      for (const k of [-1, 1]) b.add(box(0.045, 0.2, 0.02), 0xffffff, { p: [k * 0.07, 1.46, 0.34], r: [0, 0, k * -0.7], mat: rune, jitter: 0 });
      b.add(new THREE.OctahedronGeometry(0.05, 0), 0xffffff, { p: [0, 1.12, 0.345], s: [1, 1, 0.3], mat: rune, jitter: 0 });
      // standing stones (rough, lichen) with a carved rune
      b.add(taperBox(0.42, 0.32, 0.26, 0.2, 1.55), P.stoneDark, { p: [1.85, 0, 1.85], r: [0, Math.PI / 4, 0.06], bumpy: 0.035, seed: s, surf: 'rock', jitter: 0.04 });
      b.add(box(0.05, 0.3, 0.02), 0xffffff, { p: [1.85 - 0.115, 0.95, 1.85 + 0.115], r: [0, Math.PI / 4, 0], mat: rune, jitter: 0 });
    });
  }
  const out = finish(b, 'shard-altar', 4.2, 4.2);
  const shardAnchor = new THREE.Object3D();
  shardAnchor.position.set(0, 1.98, 0);
  out.object.add(shardAnchor);
  return { ...out, shardAnchor };
}

export function createShard(): Built {
  setColorSeed(1801);
  const b = new ModelBuilder();
  b.aoHeight = 0;
  const glow = matEmissive(0xa266ff, 2.6);
  const cy = 0.75;
  b.add(new THREE.OctahedronGeometry(0.22, 0), 0xffffff, { p: [0, cy, 0], s: [0.85, 1.9, 0.85], r: [0, 0.3, 0], mat: glow, jitter: 0 });
  b.add(new THREE.OctahedronGeometry(0.1, 0), 0xffffff, { p: [0.14, cy - 0.22, 0.05], s: [0.7, 1.6, 0.7], r: [0.3, 0, -0.5], mat: glow, jitter: 0 });
  // broken crown fragment wrapped around the crystal
  const arcN = 5;
  for (let i = 0; i < arcN; i++) {
    const a = -1.2 + (i / (arcN - 1)) * 2.6;
    b.add(cbox(0.13, 0.08, 0.035, 0.008), P.gold, { p: [Math.sin(a) * 0.24, cy - 0.05, Math.cos(a) * 0.24], r: [0, a, 0], mat: matMetal, surf: 'metal' });
    if (i % 2 === 0) b.add(new THREE.ConeGeometry(0.035, 0.14, 4), P.gold, { p: [Math.sin(a) * 0.24, cy + 0.06, Math.cos(a) * 0.24], mat: matMetal, surf: 'metal' });
  }
  b.add(new THREE.OctahedronGeometry(0.03, 0), 0xffffff, { p: [0, cy - 0.05, 0.26], mat: glow, jitter: 0 });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    b.add(new THREE.TetrahedronGeometry(0.045, 0), 0xffffff, { p: [Math.cos(a) * 0.42, cy + Math.sin(a * 2) * 0.15, Math.sin(a) * 0.42], mat: glow, jitter: 0 });
  }
  return finish(b, 'shard', 0.8, 0.8);
}

export function createBanner(color: number): Built {
  setColorSeed(color % 7919);
  const b = new ModelBuilder();
  addGrad(b, cbox(0.6, 0.35, 0.6, 0.05), P.stone, { p: [0, 0.17, 0], surf: 'masonry' }, grime(0, 0.3, 0.25), P.moss);
  wood(b, new THREE.CylinderGeometry(0.055, 0.07, 4.6, 8), P.woodDark, { p: [0, 2.3, 0], jitter: 0 });
  iron(b, new THREE.ConeGeometry(0.07, 0.24, 6), { p: [0, 4.72, 0] }, P.gold);
  iron(b, new THREE.SphereGeometry(0.07, 8, 6), { p: [0, 4.6, 0] }, P.gold);
  wood(b, cbox(1.35, 0.07, 0.07, 0.012), P.woodDark, { p: [0, 4.25, 0.08] });
  for (const s of [-1, 1]) iron(b, new THREE.SphereGeometry(0.045, 6, 4), { p: [s * 0.7, 4.25, 0.08] }, P.gold);
  // cloth with folds + swallowtail (double-sided)
  const cw = 1.15, ch = 2.6;
  const cloth = new THREE.PlaneGeometry(cw, ch, 8, 10);
  const pos = cloth.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    const v = 0.5 - y / ch; // 0 at top, 1 at bottom
    pos.setZ(i, Math.sin(x * 6 + y * 1.5) * 0.045 * (0.3 + v));
    if (v > 0.8) pos.setY(i, y + (1 - Math.abs(x) / (cw / 2)) * (v - 0.8) * 2.2);
  }
  const accentLight = new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 }).l > 0.35;
  const accent = new THREE.Color(accentLight ? 0x2a2420 : P.gold);
  const trim = new THREE.Color(0xd8ccb0);
  const g = colored(cloth, color, 0, 1, 'cloth');
  xform(g, { p: [0, 4.22 - ch / 2, 0.12] });
  // emblem (diamond) and trim bands painted in the vertex colours
  const gp = g.attributes.position as THREE.BufferAttribute;
  const gc = g.attributes.color as THREE.BufferAttribute;
  for (let t = 0; t < gp.count; t += 3) {
    const cx = (gp.getX(t) + gp.getX(t + 1) + gp.getX(t + 2)) / 3, cy = (gp.getY(t) + gp.getY(t + 1) + gp.getY(t + 2)) / 3;
    let cc: THREE.Color | null = null;
    if (Math.abs(cx) / 0.3 + Math.abs(cy - 3.3) / 0.42 < 1) cc = accent;
    else if (Math.abs(cy - 4.0) < 0.06 || Math.abs(cy - 2.6) < 0.06) cc = trim;
    if (cc) for (let j = 0; j < 3; j++) gc.setXYZ(t + j, cc.r, cc.g, cc.b);
  }
  b.addColored(g, matCloth);
  return finish(b, 'banner', 0.6, 0.6);
}

export function createTorchPost(): Built & { fireAnchor: THREE.Object3D } {
  setColorSeed(1901);
  const b = new ModelBuilder();
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    b.add(blob(0.13, { detail: 0, amp: 0.2, seed: i, flatBottom: -0.05 }), P.stone, { p: [Math.cos(a) * 0.2, 0.05, Math.sin(a) * 0.2], surf: 'rock', jitter: 0.05 });
  }
  wood(b, cbox(0.16, 2.1, 0.16, 0.03), P.woodDark, { p: [0, 1.05, 0], r: [0, 0.3, 0] });
  iron(b, cbox(0.2, 0.05, 0.2, 0.01), { p: [0, 2.08, 0], r: [0, 0.3, 0] });
  iron(b, new THREE.CylinderGeometry(0.13, 0.08, 0.28, 8, 1, true), { p: [0, 2.22, 0] });
  iron(b, new THREE.CylinderGeometry(0.145, 0.145, 0.03, 8, 1, true), { p: [0, 2.36, 0] });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    iron(b, box(0.025, 0.3, 0.025), { p: [Math.cos(a) * 0.105, 2.22, Math.sin(a) * 0.105] });
  }
  b.add(new THREE.IcosahedronGeometry(0.11, 0), 0xffffff, { p: [0, 2.38, 0], s: [1, 0.7, 1], mat: matEmissive(0xff7a22, 2.4), jitter: 0 });
  const out = finish(b, 'torch-post', 0.4, 0.4);
  const fireAnchor = new THREE.Object3D();
  fireAnchor.position.set(0, 2.4, 0);
  out.object.add(fireAnchor);
  return { ...out, fireAnchor };
}

export function createWitchHut(): Built {
  setColorSeed(2001);
  const r = rng(2001);
  const b = new ModelBuilder();
  const deckY = 1.7;
  const glow = matEmissive(0x8cff6a, 1.5);
  const plank = (c: THREE.Vector3, n: THREE.Vector3, _f: number, out: THREE.Color) => {
    if (Math.abs(n.y) < 0.5) out.multiplyScalar(Math.floor((c.y + 3) / 0.24) % 2 ? 0.84 : 1.0);
  };
  // crooked stilts (swept, gnarled) with cross-bracing
  for (const [x, z] of [[-1.7, -1.5], [1.7, -1.5], [1.7, 1.5], [-1.7, 1.5], [0, 1.6], [0, -1.6]] as const) {
    const path: V3[] = [[x + range(r, -0.15, 0.15), -0.3, z + range(r, -0.15, 0.15)], [x + range(r, -0.1, 0.1), deckY * 0.5, z + range(r, -0.1, 0.1)], [x, deckY, z]];
    b.add(sweep(path, [0.15, 0.11, 0.1], 5), 0x3a2e22, { surf: 'bark', jitter: 0 });
  }
  for (const z of [-1.5, 1.5]) beamXY(b, -1.6, 0.3, 1.6, deckY - 0.3, 0, 0.08, 0.08, 0x3a2e22);
  // plank deck
  for (let i = 0; i < 11; i++) wood(b, box(4.2, 0.12, 0.33), i % 2 ? 0x4a3a2a : 0x54422e, { p: [range(r, -0.05, 0.05), deckY, -1.65 + i * 0.33], r: [0, range(r, -0.02, 0.02), 0] });
  // crooked hut body
  b.within(new THREE.Matrix4().makeRotationZ(0.05).setPosition(0, deckY + 0.07, -0.2), () => {
    b.add(taperBox(3.0, 2.6, 2.7, 2.4, 2.3), 0x4e3d2c, { faceColor: plank, jitter: 0.05, surf: 'wood' });
    wood(b, box(0.9, 0.6, 0.05), 0x5e4a34, { p: [-0.7, 1.5, 1.26], r: [0, 0, 0.15] }); // patch
    for (const s of [-1, 1]) wood(b, bar(0.15, 2.3, 0.15, 0.025), 0x2e241a, { p: [s * 1.45, 1.15, 1.25] });
    // door + green glowing windows
    wood(b, box(0.8, 1.6, 0.06), 0x2e241a, { p: [0.55, 0.8, 1.24], faceColor: (c, n, _f, out) => { if (Math.abs(n.z) > 0.5) out.multiplyScalar(Math.floor((c.x + 5) / 0.16) % 2 ? 0.85 : 1); } });
    iron(b, new THREE.TorusGeometry(0.05, 0.01, 4, 8), { p: [0.82, 0.85, 1.29] });
    b.add(new THREE.CylinderGeometry(0.25, 0.25, 0.05, 8), 0xffffff, { p: [-0.75, 1.45, 1.21], r: [Math.PI / 2, 0, 0], mat: glow, jitter: 0 });
    wood(b, new THREE.TorusGeometry(0.27, 0.05, 4, 8), 0x2e241a, { p: [-0.75, 1.45, 1.25], jitter: 0 });
    wood(b, box(0.04, 0.5, 0.03), 0x2e241a, { p: [-0.75, 1.45, 1.26] });
    b.add(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 8), 0xffffff, { p: [1.41, 1.4, 0], r: [0, 0, Math.PI / 2], mat: glow, jitter: 0 });
    // steep sagging thatch roof, mossy
    for (const s of [-1, 1]) {
      b.add(thatchSlab(3.7, 0.32, 2.3, 20 + s), 0x6a6438, { p: [0, 2.85, s * 0.72], r: [s * 0.95, 0, 0], surf: 'thatch', jitter: 0.03, faceColor: mossy(0x6a6438, 0.35, 22 + s) });
    }
    b.add(new THREE.CylinderGeometry(0.22, 0.22, 3.9, 8, 3), 0x4e4a2a, { p: [0, 3.72, 0], r: [0, 0, Math.PI / 2], surf: 'thatch', bumpy: 0.03, seed: 7, jitter: 0.03 });
    b.add(prism(2.4, 1.15, 0.12), 0x4e3d2c, { p: [1.32, 2.3, 0], r: [0, Math.PI / 2, 0], surf: 'wood', faceColor: plank });
    b.add(prism(2.4, 1.15, 0.12), 0x4e3d2c, { p: [-1.32, 2.3, 0], r: [0, Math.PI / 2, 0], surf: 'wood', faceColor: plank });
    // crooked chimney
    for (let i = 0; i < 4; i++) stoneP(b, box(0.5 - i * 0.04, 0.45, 0.5 - i * 0.04), pick(r, [P.stone, P.stoneDark]), { p: [-1.0 + i * 0.08, 3.0 + i * 0.42, -0.6], r: [0, i * 0.2, i * 0.08], surf: 'rock' });
  });
  // cauldron on the deck
  iron(b, new THREE.SphereGeometry(0.4, 10, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), { p: [1.4, deckY + 0.5, 1.3] }, 0x2a2826);
  iron(b, new THREE.TorusGeometry(0.4, 0.035, 3, 12), { p: [1.4, deckY + 0.5, 1.3], r: [Math.PI / 2, 0, 0] }, 0x2a2826);
  b.add(new THREE.CircleGeometry(0.37, 12).rotateX(-Math.PI / 2), 0xffffff, { p: [1.4, deckY + 0.47, 1.3], mat: glow, jitter: 0 });
  for (let i = 0; i < 3; i++) iron(b, box(0.05, 0.4, 0.05), { p: [1.4 + Math.cos(i * 2.1) * 0.3, deckY + 0.2, 1.3 + Math.sin(i * 2.1) * 0.3] }, 0x2a2826);
  // ladder
  for (const s of [-1, 1]) wood(b, box(0.07, 2.3, 0.07), 0x3a2e22, { p: [0.55 + s * 0.25, deckY / 2, 2.25], r: [0.35, 0, 0] });
  for (let i = 0; i < 5; i++) wood(b, box(0.5, 0.05, 0.05), 0x3a2e22, { p: [0.55, 0.25 + i * 0.35, 2.55 - i * 0.13] });
  // hanging charms & a skull post
  for (let i = 0; i < 4; i++) {
    b.add(box(0.01, 0.4, 0.01), 0x8a7a5a, { p: [-1.6 + i * 0.4, deckY + 2.3, 1.55], jitter: 0 });
    b.add(new THREE.TetrahedronGeometry(0.06, 0), i % 2 ? P.bone : 0x5a3a2a, { p: [-1.6 + i * 0.4, deckY + 2.05, 1.55], surf: i % 2 ? 'bone' : 'wood' });
  }
  wood(b, box(0.08, 1.3, 0.08), 0x2e241a, { p: [-1.9, deckY + 0.65, 1.7] });
  b.add(blob(0.12, { detail: 1, amp: 0.05, seed: 3, scale: [1, 1.05, 1.15] }), P.bone, { p: [-1.9, deckY + 1.42, 1.7], surf: 'bone', jitter: 0 });
  b.add(cbox(0.14, 0.06, 0.12, 0.02), P.bone, { p: [-1.9, deckY + 1.29, 1.76], surf: 'bone', jitter: 0 });
  for (const s of [-1, 1]) b.add(box(0.05, 0.05, 0.02), 0xffffff, { p: [-1.9 + s * 0.05, deckY + 1.44, 1.83], mat: glow, jitter: 0 });
  return finish(b, 'witch-hut', 4.4, 4.0);
}

/** Boulder: noise blob with a few planar cuts for crisp facets. */
function boulderGeo(seed: number, detail = 2): THREE.BufferGeometry {
  const r = rng(seed);
  const g = blob(1, { detail, amp: 0.2, freq: 1.3, seed });
  const pos = g.attributes.position as THREE.BufferAttribute;
  const planes: [THREE.Vector3, number][] = [];
  for (let k = 0; k < 6; k++) {
    const a = r() * 6.28;
    planes.push([new THREE.Vector3(Math.cos(a), k === 0 ? 1 : range(r, -0.2, 0.6), Math.sin(a)).normalize(), range(r, 0.62, 0.82)]);
  }
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    for (const [n, d] of planes) { const e = v.dot(n) - d; if (e > 0) v.addScaledVector(n, -e * 0.95); }
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  return creased(g, 0.5);
}

export function createDen(): Built {
  setColorSeed(2101);
  const r = rng(2101);
  const b = new ModelBuilder();
  b.aoHeight = 0.8;
  const rock = (x: number, y: number, z: number, sx: number, sy: number, sz: number, s: number) => {
    b.add(boulderGeo(s, sx * sy > 3 ? 2 : 1), pick(r, [P.stone, P.stoneDark, 0x7d786c]), {
      p: [x, y, z], s: [sx, sy, sz], r: [range(r, -0.3, 0.3), r() * 6, range(r, -0.3, 0.3)], surf: 'rock', jitter: 0.03,
      faceColor: (c, n, _f, out) => { if (n.y < -0.2 || c.y < 0.3) out.multiplyScalar(0.72); },
    });
  };
  // dark cave interior
  b.add(new THREE.SphereGeometry(1.6, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0x0c0a08, { p: [0, 0, -0.2], s: [1, 1.1, 1.2], jitter: 0 });
  // horseshoe of boulders forming the mouth
  rock(-2.2, 1.0, 0.2, 1.4, 1.3, 1.5, 1);
  rock(2.2, 1.0, 0.0, 1.5, 1.4, 1.4, 2);
  rock(0, 2.6, -0.3, 2.6, 1.0, 1.6, 3);
  rock(-1.2, 1.2, -1.8, 2.0, 1.6, 1.5, 4);
  rock(1.4, 1.3, -1.9, 2.0, 1.7, 1.5, 5);
  rock(0, 1.5, -2.6, 2.6, 1.8, 1.4, 6);
  rock(-3.0, 0.4, 1.2, 0.8, 0.6, 0.8, 7);
  rock(3.1, 0.35, 1.0, 0.7, 0.5, 0.6, 8);
  // scattered bones (long bones with knobbed ends, ribs, a skull)
  for (let i = 0; i < 4; i++) {
    const x = range(r, -1.8, 1.8), z = range(r, 0.8, 2.6);
    const L = range(r, 0.3, 0.55), a = r() * 3;
    b.within(placeY(x, 0.04, z, a), () => {
      b.add(new THREE.CylinderGeometry(0.025, 0.03, L, 5, 1, true), P.bone, { r: [0, 0, Math.PI / 2], surf: 'bone', jitter: 0 });
      for (const s of [-1, 1]) b.add(new THREE.SphereGeometry(0.045, 5, 3), P.bone, { p: [s * L / 2, 0, 0], s: [1, 0.8, 1.3], surf: 'bone', jitter: 0 });
    });
  }
  b.add(blob(0.13, { detail: 1, amp: 0.06, seed: 9, scale: [1, 0.9, 1.25] }), P.bone, { p: [0.8, 0.11, 1.6], r: [0.2, 0.6, 0], surf: 'bone', jitter: 0 });
  for (const s of [-1, 1]) b.add(new THREE.SphereGeometry(0.03, 6, 4), 0x1a1612, { p: [0.8 + s * 0.05, 0.14, 1.74], jitter: 0 });
  for (let i = 0; i < 3; i++) b.add(new THREE.TorusGeometry(0.22 - i * 0.02, 0.018, 3, 7, Math.PI), P.bone, { p: [-0.9, 0.02, 1.4 + i * 0.1], r: [0, 0.3, 0], surf: 'bone', jitter: 0 });
  return finish(b, 'den', 7.0, 5.5);
}

export function createBridge(length: number): Built {
  setColorSeed(Math.round(length * 10) + 2200);
  const r = rng(Math.round(length * 10) + 2200);
  const b = new ModelBuilder();
  b.aoHeight = 0;
  const Wd = 3.0;
  const arch = (x: number) => 0.35 * Math.cos((x / length) * Math.PI);
  const n = Math.round(length / 0.32);
  for (let i = 0; i < n; i++) {
    const x = -length / 2 + (i + 0.5) * (length / n);
    wood(b, box(length / n - 0.03, 0.08, Wd + range(r, -0.1, 0.1)), pick(r, [P.wood, 0x7a5a3c, 0x5e4a36, 0x6a4e34]), { p: [x, 0.6 + arch(x) + range(r, -0.015, 0.015), range(r, -0.04, 0.04)], r: [0, range(r, -0.02, 0.02), 0] });
  }
  for (const s of [-1, 1]) {
    // stringers + hand rails
    const segs = 4;
    for (let k = 0; k < segs; k++) {
      const x0 = -length / 2 + (k * length) / segs, x1 = x0 + length / segs;
      const y0 = 0.45 + arch(x0), y1 = 0.45 + arch(x1);
      const rot = Math.atan2(y1 - y0, x1 - x0);
      wood(b, barX(length / segs + 0.05, 0.22, 0.2, 0.025), P.timber, { p: [(x0 + x1) / 2, (y0 + y1) / 2, s * (Wd / 2 - 0.25)], r: [0, 0, rot] });
      wood(b, barX(length / segs + 0.05, 0.1, 0.1, 0.02), P.timberLight, { p: [(x0 + x1) / 2, (y0 + y1) / 2 + 1.0, s * (Wd / 2 + 0.05)], r: [0, 0, rot] });
      wood(b, box(length / segs + 0.05, 0.07, 0.07), P.timberLight, { p: [(x0 + x1) / 2, (y0 + y1) / 2 + 0.55, s * (Wd / 2 + 0.05)], r: [0, 0, rot] });
    }
    const posts = Math.max(2, Math.round(length / 2.5) + 1);
    for (let k = 0; k < posts; k++) {
      const x = -length / 2 + (k * length) / (posts - 1);
      wood(b, bar(0.15, 1.2, 0.15, 0.025), P.timber, { p: [x, 0.6 + arch(x) + 0.5, s * (Wd / 2 + 0.05)] });
    }
    // piles
    for (const x of [-length / 2 + 0.3, 0, length / 2 - 0.3]) {
      if (x === 0 && length < 8) continue;
      b.add(new THREE.CylinderGeometry(0.15, 0.18, 3.0, 8), P.woodDark, { p: [x, 0.5 + arch(x) - 1.5, s * (Wd / 2 - 0.25)], surf: 'bark', jitter: 0, faceColor: (c, _n, _f, out) => { if (c.y < 0) out.lerp(new THREE.Color(0x3a4a2a), 0.4); } });
    }
  }
  return finish(b, 'bridge', length, Wd + 0.3);
}

export function createSignpost(): Built {
  setColorSeed(2301);
  const b = new ModelBuilder();
  wood(b, cbox(0.15, 2.3, 0.15, 0.03), P.woodDark, { p: [0, 1.15, 0] });
  wood(b, new THREE.ConeGeometry(0.13, 0.16, 4), P.timber, { p: [0, 2.38, 0], r: [0, Math.PI / 4, 0] });
  for (let i = 0; i < 4; i++) b.add(blob(0.1, { detail: 0, amp: 0.2, seed: i, flatBottom: -0.04 }), P.stone, { p: [Math.cos(i * 1.6) * 0.16, 0.04, Math.sin(i * 1.6) * 0.16], surf: 'rock', jitter: 0.05 });
  const boards: [number, number, number][] = [[1.95, 0.3, 1], [1.62, -0.9, -1], [1.3, 1.9, 1]];
  for (const [y, rot, dir] of boards) {
    b.within(placeY(0, y, 0, rot), () => {
      wood(b, cbox(0.85, 0.22, 0.05, 0.012), P.wood, { p: [dir * 0.47, 0, 0.08] });
      wood(b, prism(0.22, 0.14, 0.05), P.wood, { p: [dir * 0.96, 0, 0.08], r: [0, 0, -dir * Math.PI / 2] });
      for (const z of [0.108, 0.052]) b.add(box(0.5, 0.03, 0.004), 0x2a2018, { p: [dir * 0.45, 0, z], jitter: 0 });
      iron(b, new THREE.OctahedronGeometry(0.014, 0), { p: [dir * 0.1, 0, 0.108] });
      iron(b, new THREE.OctahedronGeometry(0.014, 0), { p: [dir * 0.1, 0, 0.052] });
    });
  }
  return finish(b, 'signpost', 0.3, 0.3);
}

export function createHayBale(): Built {
  setColorSeed(2401);
  const b = new ModelBuilder();
  const bale = (w: number, h: number, d: number, seed: number) => {
    const g = new THREE.BoxGeometry(w, h, d, 4, 2, 3);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const k = 1 - 0.08 * ((Math.abs(x) > w / 2 - 0.01 ? 1 : 0) + (Math.abs(y) > h / 2 - 0.01 ? 1 : 0) + (Math.abs(z) > d / 2 - 0.01 ? 1 : 0) - 1) * 0.5;
      const n = (noise3(x * 4, y * 4, z * 4, seed) - 0.5) * 0.05;
      pos.setXYZ(i, x * k + n, y * k + n * 0.6, z * k + n);
    }
    g.deleteAttribute('normal');
    g.deleteAttribute('uv');
    return creased(g, 0.9);
  };
  b.add(bale(1.2, 0.6, 0.7, 3), P.straw, { p: [0, 0.3, 0], surf: 'thatch', jitter: 0.03 });
  for (const x of [-0.3, 0.3]) b.add(new THREE.TorusGeometry(0.36, 0.012, 3, 4), 0x6a5a3a, { p: [x, 0.3, 0], r: [0, Math.PI / 2, Math.PI / 4], s: [1, 0.92, 1.03], surf: 'cloth', jitter: 0 });
  b.add(bale(1.0, 0.5, 0.6, 4), 0xb29650, { p: [0.1, 0.85, 0], r: [0, 0.35, 0], surf: 'thatch', jitter: 0.03 });
  for (let i = 0; i < 6; i++) b.add(box(0.25, 0.012, 0.015), 0xd4b870, { p: [-0.55 + i * 0.22, 0.01, 0.45 + (i % 2) * 0.1], r: [0, i, 0], jitter: 0.1 });
  return finish(b, 'haybale', 1.2, 0.8);
}

export function createBarrel(): Built {
  setColorSeed(2501);
  const b = new ModelBuilder();
  b.aoHeight = 0.3;
  // bigger barrel (as before: ~0.8 m across, 0.95 m tall)
  const prof: [number, number][] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    prof.push([0.34 + Math.sin(t * Math.PI) * 0.06, t * 0.95]);
  }
  const rows = prof.length - 1;
  b.add(lathe(prof, 14), P.wood, { surf: 'wood', jitter: 0, faceColor: (_c, _n, f, out) => { const col = Math.floor(f / (rows * 2)); out.multiplyScalar(col % 2 ? 0.84 : 1.02 + (col % 3) * 0.03); } });
  b.add(new THREE.CircleGeometry(0.34, 14).rotateX(-Math.PI / 2), 0x5a3e28, { p: [0, 0.935, 0], surf: 'wood', jitter: 0 });
  b.add(lathe([[0.34, 0.9], [0.345, 0.95], [0.33, 0.955]], 14), shade(P.wood, 0.9), { surf: 'wood', jitter: 0 });
  for (const y of [0.1, 0.85]) iron(b, new THREE.CylinderGeometry(0.37, 0.37, 0.055, 14, 1, true), { p: [0, y, 0] });
  for (const y of [0.33, 0.62]) iron(b, new THREE.CylinderGeometry(0.405, 0.405, 0.055, 14, 1, true), { p: [0, y, 0] });
  iron(b, new THREE.CylinderGeometry(0.03, 0.03, 0.06, 6), { p: [0.4, 0.45, 0], r: [0, 0, Math.PI / 2] }, 0x6a4a30);
  return finish(b, 'barrel', 0.8, 0.8);
}

export function createCrate(): Built {
  setColorSeed(2601);
  const b = new ModelBuilder();
  b.aoHeight = 0.3;
  addCrate(b, 0, 0, 0, 0.85, 0);
  return finish(b, 'crate', 0.85, 0.85);
}

export function createCart(): Built {
  setColorSeed(2701);
  const b = new ModelBuilder();
  const bedY = 0.72;
  for (let i = 0; i < 5; i++) wood(b, box(0.25, 0.08, 2.1), i % 2 ? P.wood : shade(P.wood, 0.9), { p: [-0.52 + i * 0.26, bedY, 0] });
  for (const s of [-1, 1]) wood(b, cbox(0.06, 0.4, 2.1, 0.012), P.woodDark, { p: [s * 0.65, bedY + 0.22, 0], faceColor: (c, n, _f, out) => { if (Math.abs(n.x) > 0.5) out.multiplyScalar(Math.floor((c.y + 3) / 0.13) % 2 ? 0.86 : 1); } });
  wood(b, cbox(1.3, 0.4, 0.06, 0.012), P.woodDark, { p: [0, bedY + 0.22, -1.05] });
  wood(b, cbox(1.3, 0.3, 0.06, 0.012), P.woodDark, { p: [0, bedY + 0.17, 1.05] });
  for (const z of [-0.95, 0, 0.95]) for (const s of [-1, 1]) iron(b, box(0.075, 0.42, 0.04), { p: [s * 0.665, bedY + 0.2, z] });
  iron(b, new THREE.CylinderGeometry(0.05, 0.05, 1.7, 8), { p: [0, 0.55, -0.1], r: [0, 0, Math.PI / 2] });
  for (const s of [-1, 1]) {
    const x = s * 0.82;
    iron(b, new THREE.TorusGeometry(0.52, 0.03, 4, 14), { p: [x, 0.55, -0.1], r: [0, Math.PI / 2, 0], s: [1, 1, 1.6] });
    wood(b, new THREE.TorusGeometry(0.47, 0.045, 4, 14), P.woodDark, { p: [x, 0.55, -0.1], r: [0, Math.PI / 2, 0], s: [1, 1, 1.4], jitter: 0 });
    wood(b, new THREE.CylinderGeometry(0.1, 0.12, 0.2, 10), P.woodDark, { p: [x, 0.55, -0.1], r: [0, 0, Math.PI / 2], jitter: 0 });
    iron(b, new THREE.CylinderGeometry(0.06, 0.06, 0.22, 8), { p: [x + s * 0.02, 0.55, -0.1], r: [0, 0, Math.PI / 2] });
    for (let k = 0; k < 6; k++) b.within(placeY(x, 0.55, -0.1, 0), () => wood(b, box(0.04, 0.88, 0.05), P.wood, { r: [(k * Math.PI) / 6, 0, 0] }));
    // shafts resting on the ground
    wood(b, cbox(0.08, 0.08, 2.2, 0.015), P.wood, { p: [s * 0.45, 0.42, 1.95], r: [0.32, 0, 0] });
  }
  // cargo: sacks + a small barrel
  b.add(blob(0.28, { detail: 1, amp: 0.1, seed: 1, scale: [1, 0.8, 1.2], flatBottom: -0.15 }), 0xa89068, { p: [-0.25, bedY + 0.27, -0.5], surf: 'cloth', jitter: 0 });
  b.add(blob(0.26, { detail: 1, amp: 0.1, seed: 2, scale: [1, 0.8, 1.1], flatBottom: -0.15 }), 0x9a8058, { p: [0.28, bedY + 0.25, -0.6], surf: 'cloth', jitter: 0 });
  b.add(new THREE.CylinderGeometry(0.2, 0.2, 0.5, 8), P.wood, { p: [0.25, bedY + 0.3, 0.45], surf: 'wood', jitter: 0.04 });
  for (const yy of [0.12, 0.48]) iron(b, new THREE.CylinderGeometry(0.21, 0.21, 0.04, 8, 1, true), { p: [0.25, bedY + 0.05 + yy, 0.45] });
  return finish(b, 'cart', 1.8, 3.4);
}

export function createWarpBarrier(radius: number, height: number): Built {
  const mat = new THREE.MeshStandardMaterial({
    color: 0x8a5cff,
    emissive: 0x7a3cff,
    emissiveIntensity: 0.9,
    transparent: true,
    opacity: 0.35,
    depthWrite: false,
    side: THREE.DoubleSide,
    roughness: 0.3,
    metalness: 0,
    vertexColors: true,
  });
  mat.name = 'or-warp-barrier';
  const b = new ModelBuilder();
  b.aoHeight = 0;
  const seg = Math.max(16, Math.round(radius * 6));
  b.add(new THREE.CylinderGeometry(radius, radius, height, seg, 6, true), 0xffffff, {
    p: [0, height / 2, 0], mat, jitter: 0,
    faceColor: (c, _n, f, out) => {
      const band = 0.55 + 0.45 * Math.sin(c.y * 2.2) * Math.sin(f * 0.7);
      out.setScalar(0.6 + 0.4 * band * smoothstep(height, 0, c.y));
    },
  });
  b.add(new THREE.SphereGeometry(radius, seg, 6, 0, Math.PI * 2, 0, Math.PI / 2), 0xffffff, { p: [0, height, 0], s: [1, 0.35, 1], mat, jitter: 0 });
  const ring = matEmissive(0xb48cff, 2.0);
  b.add(new THREE.TorusGeometry(radius, 0.08, 4, seg), 0xffffff, { p: [0, 0.1, 0], r: [Math.PI / 2, 0, 0], mat: ring });
  b.add(new THREE.TorusGeometry(radius, 0.05, 4, seg), 0xffffff, { p: [0, height, 0], r: [Math.PI / 2, 0, 0], mat: ring });
  const out = finish(b, 'warp-barrier', radius * 2, radius * 2);
  out.object.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.isMesh && m.material === mat) {
      m.castShadow = false;
      m.receiveShadow = false;
      m.renderOrder = 10;
    }
  });
  return out;
}

// ====================================================================================
// Dark pixel-3D kit. The scene is drawn at 360 lines with one-pixel outlines, so these builders
// write bold faceted geometry straight into arrays: no bevels, no parts thinner than a few
// centimetres, two or three clear value steps per surface, and crooked silhouettes.
// ====================================================================================

type RGB = readonly [number, number, number];
const LIN = new Map<number, RGB>();
/** sRGB hex -> linear working colour (cached). */
function lin(hex: number): RGB {
  let c = LIN.get(hex);
  if (!c) { const t = new THREE.Color(hex); c = [t.r, t.g, t.b]; LIN.set(hex, c); }
  return c;
}

/** A local collision box of a structure (x, z = centre in the structure's own frame). */
export interface LocalBox { x: number; z: number; w: number; d: number; rot?: number; low?: boolean }

/** Faceted mesh writer: flat normals, per-face colour, a surface kind per face, a matrix stack. */
class Kit {
  private pos: number[] = [];
  private col: number[] = [];
  private srf: number[] = [];
  private m = new THREE.Matrix4();
  private stack: THREE.Matrix4[] = [];
  private neg = false;
  private s = 0;
  private tv = new THREE.Vector3();
  private kids: Kit[] = [];
  /** brightness applied to every colour written from now on */
  gain = 1;
  /** per-vertex brightness from the final (model space) position: grime, soot, char */
  shadeFn: ((x: number, y: number, z: number) => number) | null = null;

  get tris(): number { return this.pos.length / 9; }

  surf(kind: SurfaceKind): this { this.s = SURF[kind]; return this; }
  /** A second kit (another material) that follows this kit's frames. */
  link(child: Kit): this { this.kids.push(child); return this; }
  push(m: THREE.Matrix4): this {
    this.stack.push(this.m.clone());
    this.m.multiply(m);
    this.neg = this.m.determinant() < 0;
    for (const c of this.kids) c.push(m);
    return this;
  }
  pop(): this {
    const m = this.stack.pop();
    if (m) this.m.copy(m);
    this.neg = this.m.determinant() < 0;
    for (const c of this.kids) c.pop();
    return this;
  }
  /** Runs fn in a frame moved to (x, y, z) and turned by ry (then rx, rz) */
  at(x: number, y: number, z: number, ry: number, fn: () => void, rx = 0, rz = 0): this {
    const m = new THREE.Matrix4().makeRotationY(ry);
    if (rx) m.multiply(new THREE.Matrix4().makeRotationX(rx));
    if (rz) m.multiply(new THREE.Matrix4().makeRotationZ(rz));
    m.setPosition(x, y, z);
    this.push(m); fn(); this.pop();
    return this;
  }
  /** Runs fn mirrored in x (for left/right pairs). */
  mirrorX(fn: () => void): this {
    this.push(new THREE.Matrix4().makeScale(-1, 1, 1)); fn(); this.pop();
    return this;
  }

  private vert(p: V3, c: RGB, f: number): void {
    const v = this.tv.set(p[0], p[1], p[2]).applyMatrix4(this.m);
    const k = f * this.gain * (this.shadeFn ? this.shadeFn(v.x, v.y, v.z) : 1);
    this.pos.push(v.x, v.y, v.z);
    this.col.push(c[0] * k, c[1] * k, c[2] * k);
    this.srf.push(this.s);
  }
  /** Triangle, counter-clockwise seen from outside. */
  tri(a: V3, b: V3, c: V3, hex: number, f = 1): this {
    const k = lin(hex);
    if (this.neg) { this.vert(a, k, f); this.vert(c, k, f); this.vert(b, k, f); }
    else { this.vert(a, k, f); this.vert(b, k, f); this.vert(c, k, f); }
    return this;
  }
  /** Quad a-b-c-d, counter-clockwise seen from outside. */
  quad(a: V3, b: V3, c: V3, d: V3, hex: number, f = 1): this {
    return this.tri(a, b, c, hex, f).tri(a, c, d, hex, f);
  }
  /** Quad whose front is turned toward the direction `to` (no need to mind the vertex order). */
  quadTo(a: V3, b: V3, c: V3, d: V3, to: V3, hex: number, f = 1): this {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = d[0] - a[0], vy = d[1] - a[1], vz = d[2] - a[2];
    const dot = (uy * vz - uz * vy) * to[0] + (uz * vx - ux * vz) * to[1] + (ux * vy - uy * vx) * to[2];
    return dot >= 0 ? this.quad(a, b, c, d, hex, f) : this.quad(d, c, b, a, hex, f);
  }
  triTo(a: V3, b: V3, c: V3, to: V3, hex: number, f = 1): this {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    const dot = (uy * vz - uz * vy) * to[0] + (uz * vx - ux * vz) * to[1] + (ux * vy - uy * vx) * to[2];
    return dot >= 0 ? this.tri(a, b, c, hex, f) : this.tri(a, c, b, hex, f);
  }
  /**
   * Six-sided solid from a bottom ring b0..b3 and a top ring t0..t3 (same order around).
   * Faces are turned outward automatically. skip: letters of faces to leave out — 'b' bottom,
   * 't' top, '0'..'3' the side that runs from ring corner i to i+1.
   */
  hexa(b: V3[], t: V3[], hex: number, f = 1, skip = ''): this {
    let cx = 0, cy = 0, cz = 0;
    for (let i = 0; i < 4; i++) { cx += b[i][0] + t[i][0]; cy += b[i][1] + t[i][1]; cz += b[i][2] + t[i][2]; }
    cx /= 8; cy /= 8; cz /= 8;
    const face = (p: V3, q: V3, r: V3, s: V3) => {
      const mx = (p[0] + q[0] + r[0] + s[0]) / 4 - cx, my = (p[1] + q[1] + r[1] + s[1]) / 4 - cy, mz = (p[2] + q[2] + r[2] + s[2]) / 4 - cz;
      this.quadTo(p, q, r, s, [mx, my, mz], hex, f);
    };
    if (!skip.includes('b')) face(b[0], b[1], b[2], b[3]);
    if (!skip.includes('t')) face(t[0], t[1], t[2], t[3]);
    for (let i = 0; i < 4; i++) {
      if (skip.includes(String(i))) continue;
      const j = (i + 1) % 4;
      face(b[i], b[j], t[j], t[i]);
    }
    return this;
  }
  /** Axis-aligned box from min to max corner. skip: 'x' 'X' 'y' 'Y' 'z' 'Z' (lower case = min side). */
  box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number, hex: number, f = 1, skip = ''): this {
    let sk = '';
    if (skip.includes('y')) sk += 'b';
    if (skip.includes('Y')) sk += 't';
    if (skip.includes('z')) sk += '0';
    if (skip.includes('X')) sk += '1';
    if (skip.includes('Z')) sk += '2';
    if (skip.includes('x')) sk += '3';
    return this.hexa(
      [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]],
      [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], hex, f, sk);
  }
  /** Box given by centre and size. */
  cube(cx: number, cy: number, cz: number, w: number, h: number, d: number, hex: number, f = 1, skip = ''): this {
    return this.box(cx - w / 2, cy - h / 2, cz - d / 2, cx + w / 2, cy + h / 2, cz + d / 2, hex, f, skip);
  }
  /** Tapered box standing on y0: base w0×d0, top w1×d1 shifted by (ox, oz). */
  taper(cx: number, y0: number, cz: number, w0: number, d0: number, w1: number, d1: number, h: number, hex: number, f = 1, ox = 0, oz = 0, skip = ''): this {
    const a = w0 / 2, b = d0 / 2, c = w1 / 2, d = d1 / 2;
    return this.hexa(
      [[cx - a, y0, cz - b], [cx + a, y0, cz - b], [cx + a, y0, cz + b], [cx - a, y0, cz + b]],
      [[cx + ox - c, y0 + h, cz + oz - d], [cx + ox + c, y0 + h, cz + oz - d], [cx + ox + c, y0 + h, cz + oz + d], [cx + ox - c, y0 + h, cz + oz + d]], hex, f, skip);
  }
  /**
   * Straight member from a to b with a w × d section. `up` picks where the d side points
   * (default +z: for members lying on a wall, w is what you see and d how far they stand proud).
   */
  beam(a: V3, b: V3, w: number, d: number, hex: number, f = 1, up: V3 = [0, 0, 1], skip = ''): this {
    const ax = b[0] - a[0], ay = b[1] - a[1], az = b[2] - a[2];
    const L = Math.hypot(ax, ay, az) || 1;
    const tx = ax / L, ty = ay / L, tz = az / L;
    // side = t × up, then up' = side × t
    let sx = ty * up[2] - tz * up[1], sy = tz * up[0] - tx * up[2], sz = tx * up[1] - ty * up[0];
    let sl = Math.hypot(sx, sy, sz);
    if (sl < 1e-5) { sx = 1; sy = 0; sz = 0; sl = 1; }
    sx /= sl; sy /= sl; sz /= sl;
    const ux = sy * tz - sz * ty, uy = sz * tx - sx * tz, uz = sx * ty - sy * tx;
    const hw = w / 2, hd = d / 2;
    const ring = (p: V3): V3[] => [
      [p[0] - sx * hw - ux * hd, p[1] - sy * hw - uy * hd, p[2] - sz * hw - uz * hd],
      [p[0] + sx * hw - ux * hd, p[1] + sy * hw - uy * hd, p[2] + sz * hw - uz * hd],
      [p[0] + sx * hw + ux * hd, p[1] + sy * hw + uy * hd, p[2] + sz * hw + uz * hd],
      [p[0] - sx * hw + ux * hd, p[1] - sy * hw + uy * hd, p[2] - sz * hw + uz * hd],
    ];
    return this.hexa(ring(a), ring(b), hex, f, skip);
  }
  /** Upright faceted frustum on y0. caps: 1 = bottom, 2 = top, 3 = both. */
  cyl(cx: number, y0: number, cz: number, r0: number, r1: number, h: number, seg: number, hex: number, f = 1, caps = 2, a0 = 0, tone?: (i: number) => number): this {
    const P0: V3[] = [], P1: V3[] = [];
    for (let i = 0; i < seg; i++) {
      const a = a0 + (i / seg) * Math.PI * 2;
      P0.push([cx + Math.sin(a) * r0, y0, cz + Math.cos(a) * r0]);
      P1.push([cx + Math.sin(a) * r1, y0 + h, cz + Math.cos(a) * r1]);
    }
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      this.quad(P0[i], P0[j], P1[j], P1[i], hex, f * (tone ? tone(i) : 1));
    }
    if (caps & 2) for (let i = 1; i < seg - 1; i++) this.tri(P1[0], P1[i], P1[i + 1], hex, f);
    if (caps & 1) for (let i = 1; i < seg - 1; i++) this.tri(P0[0], P0[i + 1], P0[i], hex, f);
    return this;
  }
  /** Low faceted mound / stone: a squashed, jittered octahedron-like lump on y0. */
  lump(cx: number, y0: number, cz: number, rx: number, h: number, rz: number, hex: number, r: () => number, f = 1, seg = 6): this {
    const ring: V3[] = [], top: V3[] = [];
    for (let i = 0; i < seg; i++) {
      const a = (i / seg) * Math.PI * 2 + r() * 0.5;
      const k = 0.8 + r() * 0.4;
      ring.push([cx + Math.sin(a) * rx * k, y0, cz + Math.cos(a) * rz * k]);
      const k2 = 0.45 + r() * 0.25;
      top.push([cx + Math.sin(a) * rx * k2, y0 + h * (0.75 + r() * 0.25), cz + Math.cos(a) * rz * k2]);
    }
    for (let i = 0; i < seg; i++) {
      const j = (i + 1) % seg;
      this.quad(ring[i], ring[j], top[j], top[i], hex, f * (0.86 + r() * 0.28));
    }
    for (let i = 1; i < seg - 1; i++) this.tri(top[0], top[i], top[i + 1], hex, f * 1.08);
    return this;
  }

  /** Builds the geometry. `warp` moves every vertex (lean, sag, wobble) before the normals are made. */
  geo(warp?: (v: THREE.Vector3) => void): THREE.BufferGeometry {
    const n = this.pos.length / 3;
    const P = new Float32Array(this.pos);
    if (warp) {
      const v = this.tv;
      for (let i = 0; i < n; i++) {
        v.set(P[i * 3], P[i * 3 + 1], P[i * 3 + 2]);
        warp(v);
        P[i * 3] = v.x; P[i * 3 + 1] = v.y; P[i * 3 + 2] = v.z;
      }
    }
    const N = new Float32Array(n * 3);
    for (let i = 0; i < n; i += 3) {
      const o = i * 3;
      const ux = P[o + 3] - P[o], uy = P[o + 4] - P[o + 1], uz = P[o + 5] - P[o + 2];
      const vx = P[o + 6] - P[o], vy = P[o + 7] - P[o + 1], vz = P[o + 8] - P[o + 2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const l = Math.hypot(nx, ny, nz) || 1;
      nx /= l; ny /= l; nz /= l;
      for (let k = 0; k < 3; k++) { N[o + k * 3] = nx; N[o + k * 3 + 1] = ny; N[o + k * 3 + 2] = nz; }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(P, 3));
    g.setAttribute('normal', new THREE.BufferAttribute(N, 3));
    g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(this.col), 3));
    g.setAttribute('surf', new THREE.BufferAttribute(new Float32Array(this.srf), 1));
    return g;
  }
  isEmpty(): boolean { return this.pos.length === 0; }
}

/** Kit parts -> a Group with one mesh per material (standard first, then glow / emissive). */
function kitGroup(name: string, parts: [Kit, THREE.Material][], warp?: (v: THREE.Vector3) => void, extra?: THREE.Object3D[]): THREE.Group {
  const group = new THREE.Group();
  group.name = name;
  for (const [k, mat] of parts) {
    if (k.isEmpty()) continue;
    const g = k.geo(warp);
    g.computeBoundingBox();
    g.computeBoundingSphere();
    const mesh = new THREE.Mesh(g, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.name = name + ':' + (mat.name || 'mat');
    group.add(mesh);
  }
  if (extra) for (const e of extra) group.add(e);
  return group;
}

/** Three clear value steps (dark / base / light), weighted toward the base. */
function step3(r: () => number, lo = 0.82, hi = 1.16): number {
  const t = r();
  return t < 0.28 ? lo : t < 0.8 ? 1 : hi;
}
/** Patchy value steps from smooth noise: neighbours share a tone, so walls and roofs read as worn areas. */
function patch3(x: number, y: number, z: number, seed: number, lo = 0.8, hi = 1.16, scale = 0.42): number {
  const n = noise3(x * scale, y * scale, z * scale, seed);
  return n < 0.38 ? lo : n < 0.68 ? 1 : hi;
}

// ------------------------------------------------------------------ dark palette
const D = {
  plaster: [0x988f7b, 0x8b826d, 0x948468, 0x848177],
  wattle: 0x4b3b2a,
  timber: [0x2b2019, 0x30241b, 0x251c16],
  stone: 0x646059,
  stoneDark: 0x4e4b46,
  stoneLight: 0x7b766c,
  stoneWarm: 0x696055,
  thatch: 0x5d5338,
  thatchDark: 0x463e2a,
  thatchLight: 0x716548,
  thatchEdge: 0x84764f,
  shingle: 0x52453b,
  shingleDark: 0x3d332c,
  shingleLight: 0x68594a,
  slate: 0x40464f,
  slateDark: 0x30353d,
  slateLight: 0x525964,
  moss: 0x454a2d,
  mossDark: 0x353b27,
  soot: 0x1b1815,
  char: 0x161312,
  ash: 0x5b5853,
  door: 0x3b2b1e,
  iron: 0x26241f,
  wood: 0x5b4531,
  woodDark: 0x3b2d21,
  woodPale: 0x78634b,
  glassDark: 0x0e0d0c,
  crimson: 0x6e2420,
  straw: 0x8c7c4a,
  strawDark: 0x6d5f3a,
  rope: 0x6b5b41,
  canvas: 0x8b816a,
  earth: 0x3f3324,
  earthDark: 0x2f271c,
  bone: 0xa9a08a,
  violet: 0x9a6cff,
};
const SHUT = [0x3e4a3a, 0x34424d, 0x5a2a24, 0x6a5a34, 0x4a3f55, 0x3a3a34];

type RoofKind = 'thatch' | 'shingle' | 'slate';
const ROOF: Record<RoofKind, { base: number; dark: number; light: number; edge: number; surf: SurfaceKind; th: number; lift: number }> = {
  thatch: { base: D.thatch, dark: D.thatchDark, light: D.thatchLight, edge: D.thatchEdge, surf: 'thatch', th: 0.3, lift: 0.1 },
  shingle: { base: D.shingle, dark: D.shingleDark, light: D.shingleLight, edge: D.shingleDark, surf: 'tile', th: 0.1, lift: 0.06 },
  slate: { base: D.slate, dark: D.slateDark, light: D.slateLight, edge: D.slateDark, surf: 'tile', th: 0.08, lift: 0.05 },
};

// ------------------------------------------------------------------ small kit props
/** Barrel: eight staves in two tones, two dark hoops, a lid. ~70 tris. */
function kBarrel(k: Kit, x: number, y: number, z: number, s = 1, r?: () => number): void {
  k.surf('wood');
  const a0 = r ? r() * 3 : 0;
  const tone = (i: number) => (i % 2 ? 0.84 : 1.04);
  k.cyl(x, y, z, 0.27 * s, 0.33 * s, 0.42 * s, 8, D.wood, 1, 0, a0, tone);
  k.cyl(x, y + 0.42 * s, z, 0.33 * s, 0.27 * s, 0.46 * s, 8, D.wood, 1, 2, a0, tone);
  k.surf('metal');
  k.cyl(x, y + 0.16 * s, z, 0.315 * s, 0.335 * s, 0.07 * s, 8, D.iron, 1, 0, a0);
  k.cyl(x, y + 0.64 * s, z, 0.335 * s, 0.315 * s, 0.07 * s, 8, D.iron, 1, 0, a0);
}
/** Crate with a darker frame. ~60 tris. */
function kCrate(k: Kit, x: number, y: number, z: number, S = 0.8, ry = 0): void {
  k.surf('wood');
  k.at(x, y, z, ry, () => {
    k.box(-S / 2, 0, -S / 2, S / 2, S, S / 2, D.woodPale, 0.9, 'y');
    const e = 0.09, h = S / 2 + 0.015;
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) k.box(sx * h - e / 2, 0, sz * h - e / 2, sx * h + e / 2, S + 0.01, sz * h + e / 2, D.woodDark, 1, 'y');
    for (const sz of [-1, 1]) k.box(-h, S - e, sz * h - e / 2, h, S + 0.012, sz * h + e / 2, D.woodDark, 1.05, 'y');
    for (const sx of [-1, 1]) k.box(sx * h - e / 2, S - e, -h, sx * h + e / 2, S + 0.012, h, D.woodDark, 1.05, 'y');
  });
}
/** Stacked firewood: rows of split logs seen end-on (pale ends, dark bark). */
function kLogPile(k: Kit, x: number, y: number, z: number, len: number, rows: number, ry: number, r: () => number, depth = 0.55): void {
  k.at(x, y, z, ry, () => {
    const s = 0.24;
    for (let j = 0; j < rows; j++) {
      const n = Math.max(1, Math.floor(len / s) - j);
      const x0 = -(n * s) / 2;
      for (let i = 0; i < n; i++) {
        const cx = x0 + (i + 0.5) * s + (r() - 0.5) * 0.03, cy = j * s * 0.92 + s / 2;
        const dz = (r() - 0.5) * 0.1;
        const hs = s * (0.42 + r() * 0.07);
        k.surf('bark');
        k.box(cx - hs, cy - hs, -depth / 2 + dz, cx + hs, cy + hs, depth / 2 + dz, D.woodDark, 0.85 + r() * 0.3, 'zZ');
        k.surf('wood');
        const f = 0.85 + r() * 0.4;
        k.quad([cx - hs, cy - hs, depth / 2 + dz], [cx + hs, cy - hs, depth / 2 + dz], [cx + hs, cy + hs, depth / 2 + dz], [cx - hs, cy + hs, depth / 2 + dz], D.woodPale, f);
        k.quad([cx + hs, cy - hs, -depth / 2 + dz], [cx - hs, cy - hs, -depth / 2 + dz], [cx - hs, cy + hs, -depth / 2 + dz], [cx + hs, cy + hs, -depth / 2 + dz], D.woodPale, f * 0.9);
      }
    }
  });
}
/** Grain sack slumped against something. */
function kSack(k: Kit, x: number, y: number, z: number, s: number, r: () => number): void {
  k.surf('cloth');
  k.taper(x, y, z, 0.5 * s, 0.42 * s, 0.34 * s, 0.3 * s, 0.55 * s, D.canvas, 0.85 + r() * 0.2, (r() - 0.5) * 0.1, (r() - 0.5) * 0.1);
  k.taper(x, y + 0.55 * s, z, 0.16 * s, 0.16 * s, 0.22 * s, 0.2 * s, 0.12 * s, D.rope, 1);
}
/** Plank bench. */
function kBench(k: Kit, x: number, y: number, z: number, len: number, ry: number): void {
  k.surf('wood');
  k.at(x, y, z, ry, () => {
    k.box(-len / 2, 0.4, -0.17, len / 2, 0.47, 0.17, D.wood, 1.05);
    for (const s of [-1, 1]) k.box(s * (len / 2 - 0.2) - 0.05, 0, -0.14, s * (len / 2 - 0.2) + 0.05, 0.4, 0.14, D.woodDark, 1, 'yY');
  });
}

// ------------------------------------------------------------------ wall parts (drawn in a wall frame:
// x along the wall, y up, z out of the wall; the wall surface is z = 0)

type WinMode = 'lit' | 'dark' | 'shut' | 'board' | 'open';
interface WallOpening { u: number; w: number; v: number; h: number; kind: 'door' | 'win'; mode: WinMode }

/** Window: glass (glowing or dead), a bold frame, a cross of glazing bars, sill, shutters. */
function kWindow(k: Kit, glow: Kit, u: number, v: number, w: number, h: number, mode: WinMode, shutter: number, timber: number, stone: boolean, r: () => number): void {
  const x0 = u - w / 2, x1 = u + w / 2, y0 = v, y1 = v + h;
  const fr = 0.11, pz = 0.1;
  // glass
  if (mode === 'lit' || mode === 'open') {
    glow.quad([x0, y0, 0.03], [x1, y0, 0.03], [x1, y1, 0.03], [x0, y1, 0.03], 0xffffff);
  } else {
    k.surf('plain');
    k.quad([x0, y0, 0.03], [x1, y0, 0.03], [x1, y1, 0.03], [x0, y1, 0.03], D.glassDark);
  }
  // frame
  const fc = stone ? D.stoneLight : timber;
  k.surf(stone ? 'stone' : 'wood');
  k.box(x0 - fr, y1, 0, x1 + fr, y1 + fr * (stone ? 1.7 : 1), pz + (stone ? 0.03 : 0), fc, stone ? 0.95 : 1.1, 'z');
  k.box(x0 - fr, y0, 0, x0, y1, pz, fc, 1, 'zyY');
  k.box(x1, y0, 0, x1 + fr, y1, pz, fc, 1, 'zyY');
  k.box(x0 - fr - 0.06, y0 - 0.12, 0, x1 + fr + 0.06, y0, pz + 0.08, fc, stone ? 0.95 : 1.15, 'z');
  if (mode === 'lit' || mode === 'dark' || mode === 'open') {
    // glazing bars
    k.surf('wood');
    k.box(u - 0.035, y0, 0.03, u + 0.035, y1, 0.07, timber, 1, 'zyY');
    k.box(x0, v + h * 0.56 - 0.035, 0.03, x1, v + h * 0.56 + 0.035, 0.07, timber, 1, 'zxX');
  }
  k.surf('wood');
  const sw = w / 2 + 0.02;
  if (mode === 'shut') {
    // closed shutters: two leaves with battens, a dark gap between
    for (const s of [-1, 1]) {
      const a = s < 0 ? x0 : u + 0.015, b = s < 0 ? u - 0.015 : x1;
      k.box(a, y0, 0.03, b, y1, 0.085, shutter, 0.9 + r() * 0.2, 'z');
      for (const t of [0.2, 0.78]) k.box(a, y0 + h * t - 0.045, 0.085, b, y0 + h * t + 0.045, 0.115, shutter, 0.7, 'z');
    }
  } else if (mode === 'board') {
    // boarded up: rough planks nailed across
    const n = 2 + (r() < 0.5 ? 1 : 0);
    for (let i = 0; i < n; i++) {
      const yy = y0 + h * ((i + 0.5) / n) + (r() - 0.5) * 0.08, tilt = (r() - 0.5) * 0.22;
      k.beam([x0 - 0.2, yy - tilt, 0.1], [x1 + 0.2, yy + tilt, 0.1], 0.17, 0.05, D.woodPale, 0.75 + r() * 0.3);
    }
  } else if (mode === 'lit' || mode === 'dark') {
    // open shutters folded back against the wall (sometimes one is missing or hangs)
    for (const s of [-1, 1]) {
      if (mode === 'dark' && r() < 0.35) continue;
      const a = s < 0 ? x0 - fr - sw : x1 + fr, b = a + sw;
      const hang = mode === 'dark' && r() < 0.4 ? s * 0.09 : 0;
      k.beam([(a + b) / 2 + hang, y0 - 0.02, 0.06], [(a + b) / 2, y1 + 0.02, 0.06], sw, 0.055, shutter, 0.9 + r() * 0.2);
      for (const t of [0.2, 0.78]) k.box(a, y0 + h * t - 0.045, 0.085, b, y0 + h * t + 0.045, 0.115, shutter, 0.7, 'z');
    }
  }
}

/** Plank door with frame, lintel, strap hinges and a ring. */
function kDoor(k: Kit, u: number, v: number, w: number, h: number, timber: number, stone: boolean, mode: 'shut' | 'board' | 'ajar', r: () => number): void {
  const x0 = u - w / 2, x1 = u + w / 2, y1 = v + h;
  k.surf('wood');
  const n = 4;
  if (mode === 'ajar') {
    k.surf('plain');
    k.quad([x0, v, 0.02], [x1, v, 0.02], [x1, y1, 0.02], [x0, y1, 0.02], D.glassDark);
    k.surf('wood');
    k.at(x0, v, 0.03, -0.9, () => k.box(0, 0, 0, w * 0.92, h, 0.06, D.door, 0.9));
  } else {
    for (let i = 0; i < n; i++) {
      const a = x0 + (w * i) / n, b = x0 + (w * (i + 1)) / n;
      k.quad([a, v, 0.03], [b, v, 0.03], [b, y1, 0.03], [a, y1, 0.03], D.door, 0.82 + ((i * 7 + 3) % 4) * 0.1);
    }
    k.surf('metal');
    for (const t of [0.2, 0.78]) k.box(x0, v + h * t - 0.05, 0.03, x0 + w * 0.72, v + h * t + 0.05, 0.06, D.iron, 1, 'z');
    k.box(x1 - 0.2, v + h * 0.47, 0.03, x1 - 0.1, v + h * 0.57, 0.08, D.iron, 1.3, 'z');
  }
  const fc = stone ? D.stoneLight : timber;
  k.surf(stone ? 'stone' : 'wood');
  const fw = stone ? 0.24 : 0.19, pz = stone ? 0.14 : 0.11;
  k.box(x0 - fw, v, 0, x0, y1, pz, fc, 1, 'zy');
  k.box(x1, v, 0, x1 + fw, y1, pz, fc, 0.95, 'zy');
  k.box(x0 - fw - 0.14, y1, 0, x1 + fw + 0.14, y1 + (stone ? 0.34 : 0.24), pz + 0.04, fc, stone ? 1.1 : 1.12, 'z');
  if (mode === 'board') {
    k.surf('wood');
    k.beam([x0 - 0.25, v + h * 0.28, 0.16], [x1 + 0.25, v + h * 0.5, 0.16], 0.19, 0.05, D.woodPale, 0.8);
    k.beam([x0 - 0.25, v + h * 0.8, 0.16], [x1 + 0.25, v + h * 0.62, 0.16], 0.19, 0.05, D.woodPale, 0.95);
  }
}

/** Posts needed along a wall: the jambs of every opening plus fill posts so no bay is wider than maxBay. */
function postPositions(L: number, ops: WallOpening[], maxBay: number): number[] {
  const xs: number[] = [-L / 2, L / 2];
  for (const o of ops) { xs.push(o.u - o.w / 2 - 0.1, o.u + o.w / 2 + 0.1); }
  xs.sort((a, b) => a - b);
  const out: number[] = [];
  for (let i = 0; i < xs.length - 1; i++) {
    const a = xs[i], b = xs[i + 1];
    out.push(a);
    const inside = ops.some((o) => a >= o.u - o.w / 2 - 0.11 && b <= o.u + o.w / 2 + 0.11);
    if (inside) continue;
    const n = Math.ceil((b - a) / maxBay);
    for (let j = 1; j < n; j++) out.push(a + ((b - a) * j) / n);
  }
  out.push(L / 2);
  return out;
}

/**
 * Half-timbered wall: plaster bays in three value steps (some bare wattle where it fell off),
 * a dark frame standing 7 cm proud, braces by seed. The frame's width reads at 360 lines.
 */
function kTimberWall(k: Kit, glow: Kit, L: number, y0: number, y1: number, ops: WallOpening[], st: { timber: number; plaster: number; shutter: number; decay: number; brace: number; seed: number }, r: () => number): void {
  const T = 0.2, pz = 0.07;
  const xs = postPositions(L, ops, 1.55);
  const sillT = y0 + T, plateB = y1 - T;
  const railY = y0 + 1.02;
  for (let i = 0; i < xs.length - 1; i++) {
    const a = xs[i], b = xs[i + 1];
    if (b - a < 0.02) continue;
    const op = ops.find((o) => a >= o.u - o.w / 2 - 0.11 && b <= o.u + o.w / 2 + 0.11);
    // plaster (or bare wattle where the daub fell off)
    const bare = r() < st.decay;
    k.surf(bare ? 'wood' : 'plaster');
    const f = bare ? 0.8 + r() * 0.25 : step3(r, 0.84, 1.1);
    const col = bare ? D.wattle : st.plaster;
    const mid = op && op.kind === 'door' ? plateB : railY;
    k.quad([a, sillT, 0], [b, sillT, 0], [b, mid, 0], [a, mid, 0], col, f * (bare ? 1 : 0.9));
    if (mid < plateB) {
      const bare2 = bare && r() < 0.5;
      k.surf(bare2 ? 'wood' : 'plaster');
      k.quad([a, mid, 0], [b, mid, 0], [b, plateB, 0], [a, plateB, 0], bare2 ? D.wattle : st.plaster, bare2 ? f : step3(r, 0.9, 1.1));
    }
    k.surf('wood');
    if (!op) {
      // mid rail and braces
      k.box(a, railY - 0.08, 0, b, railY + 0.08, pz, st.timber, 0.92 + r() * 0.2, 'zxX');
      const w = b - a;
      if (st.brace === 1 && (i === 0 || i === xs.length - 2) && w > 0.7) {
        const up = i === 0 ? 1 : -1;
        k.beam([up > 0 ? a + 0.06 : b - 0.06, sillT, pz / 2], [up > 0 ? b - 0.04 : a + 0.04, railY - 0.06, pz / 2], 0.16, pz, st.timber, 1.05);
        k.beam([up > 0 ? a + 0.06 : b - 0.06, plateB, pz / 2], [up > 0 ? b - 0.04 : a + 0.04, railY + 0.06, pz / 2], 0.16, pz, st.timber, 0.95);
      } else if (st.brace === 2 && w > 0.8 && r() < 0.7) {
        k.beam([a + 0.05, sillT, pz / 2], [b - 0.05, railY - 0.06, pz / 2], 0.14, pz, st.timber, 1.05);
        k.beam([b - 0.05, sillT, pz / 2 + 0.004], [a + 0.05, railY - 0.06, pz / 2 + 0.004], 0.14, pz, st.timber, 0.95);
      } else if (st.brace === 3 && w > 0.7) {
        const dir = (i % 2 ? 1 : -1);
        k.beam([dir > 0 ? a + 0.05 : b - 0.05, railY + 0.07, pz / 2], [dir > 0 ? b - 0.05 : a + 0.05, plateB, pz / 2], 0.15, pz, st.timber, 1);
      }
    }
  }
  // posts (the corner ones are drawn by the caller as square corner posts)
  k.surf('wood');
  for (let i = 1; i < xs.length - 1; i++) {
    const x = xs[i];
    k.box(x - T / 2, sillT, 0, x + T / 2, plateB, pz, st.timber, 0.9 + r() * 0.22, 'zyY');
  }
  k.box(-L / 2, y0, 0, L / 2, sillT, pz + 0.02, st.timber, 1.05, 'z');
  k.box(-L / 2, plateB, 0, L / 2, y1, pz + 0.02, st.timber, 0.95, 'z');
  for (const o of ops) {
    if (o.kind === 'win') kWindow(k, glow, o.u, y0 + o.v, o.w, o.h, o.mode, st.shutter, st.timber, false, r);
    else kDoor(k, o.u, y0 + o.v, o.w, o.h, st.timber, false, o.mode === 'board' ? 'board' : o.mode === 'open' ? 'ajar' : 'shut', r);
  }
}

/** Rubble stone wall: metre-sized worn patches in three steps, a few strong single stones standing proud. */
function kStoneWall(k: Kit, glow: Kit, L: number, y0: number, y1: number, ops: WallOpening[], st: { timber: number; shutter: number; seed: number; base?: number }, r: () => number, accents = true): void {
  const base = st.base ?? D.stone;
  const nx = Math.max(1, Math.round(L / 1.15)), ny = Math.max(1, Math.round((y1 - y0) / 0.85));
  k.surf('masonry');
  for (let j = 0; j < ny; j++) {
    const ya = y0 + ((y1 - y0) * j) / ny, yb = y0 + ((y1 - y0) * (j + 1)) / ny;
    for (let i = 0; i < nx; i++) {
      const a = -L / 2 + (L * i) / nx, b = -L / 2 + (L * (i + 1)) / nx;
      const f = patch3(a + st.seed * 3.7, ya, st.seed * 1.3 + L, st.seed, 0.8, 1.15, 0.6);
      k.quad([a, ya, 0], [b, ya, 0], [b, yb, 0], [a, yb, 0], base, f);
    }
  }
  if (accents) {
    k.surf('stone');
    const n = Math.round((L * (y1 - y0)) / 2.6);
    for (let i = 0; i < n; i++) {
      const w = 0.42 + r() * 0.4, h = 0.24 + r() * 0.14;
      const x = -L / 2 + 0.3 + r() * (L - 0.6 - w), y = y0 + 0.1 + r() * (y1 - y0 - h - 0.2);
      if (ops.some((o) => x + w > o.u - o.w / 2 - 0.3 && x < o.u + o.w / 2 + 0.3 && y + h > y0 + o.v - 0.25 && y < y0 + o.v + o.h + 0.45)) continue;
      k.box(x, y, 0, x + w, y + h, 0.045, r() < 0.55 ? D.stoneDark : D.stoneLight, r() < 0.5 ? 0.8 : 1.1, 'z');
    }
  }
  for (const o of ops) {
    if (o.kind === 'win') kWindow(k, glow, o.u, y0 + o.v, o.w, o.h, o.mode, st.shutter, st.timber, true, r);
    else kDoor(k, o.u, y0 + o.v, o.w, o.h, st.timber, true, o.mode === 'board' ? 'board' : o.mode === 'open' ? 'ajar' : 'shut', r);
  }
}

/** Matrix of wall `face` of a W × D box centred on (cx, cz): 0 front (+z), 1 right (+x), 2 back, 3 left. */
function wallM(face: number, W: number, Dp: number, cx = 0, cz = 0): THREE.Matrix4 {
  const m = new THREE.Matrix4();
  if (face === 0) return m.setPosition(cx, 0, cz + Dp / 2);
  if (face === 1) return m.makeRotationY(Math.PI / 2).setPosition(cx + W / 2, 0, cz);
  if (face === 2) return m.makeRotationY(Math.PI).setPosition(cx, 0, cz - Dp / 2);
  return m.makeRotationY(-Math.PI / 2).setPosition(cx - W / 2, 0, cz);
}

interface RoofOpts {
  kind: RoofKind;
  pitch: number;
  ov: number;
  rake: number;
  seed: number;
  moss: number;
  holes: number;
  finial: boolean;
  timber: number;
  /** skip the roof skin between these fractions of the length (burnt / collapsed part) */
  gap?: [number, number];
}

/**
 * Gable roof in a frame whose x runs along the ridge: stepped courses with per-cell value steps,
 * a thick eave edge, dark soffit with rafter tails, bargeboards (crossed into horns by `finial`).
 * Returns the ridge height.
 */
function kGableRoof(k: Kit, La: number, S: number, yT: number, o: RoofOpts, r: () => number): number {
  const R = ROOF[o.kind];
  const tan = Math.tan(o.pitch);
  const hR = yT + (S / 2) * tan;
  const half = S / 2 + o.ov;
  const X0 = -La / 2 - o.rake, X1 = La / 2 + o.rake;
  const nu = Math.max(3, Math.round((X1 - X0) / 1.0));
  const sl = half / Math.cos(o.pitch);
  const nv = Math.max(3, Math.round(sl / (o.kind === 'thatch' ? 0.62 : 0.5)));
  const th = R.th, lift = R.lift;
  const plane = (dz: number) => hR - dz * tan;
  // eave line: droops a little differently along its length, so the edge is never ruler-straight
  const eaveAmp = o.kind === 'thatch' ? 0.24 : 0.1;
  const eaveAt = (x: number) => (noise3(x * 0.8 + o.seed * 1.9, o.seed * 0.7, 2.2, o.seed + 3) - 0.5) * eaveAmp;
  const cw = (X1 - X0) / nu;
  for (const sg of [1, -1]) {
    for (let j = 0; j < nv; j++) {
      const d0 = (half * j) / nv, d1 = (half * (j + 1)) / nv;
      const stag = j % 2 ? 0.5 : 0;
      for (let i = 0; i <= nu; i++) {
        const xa = Math.max(X0, X0 + cw * (i - stag)), xb = Math.min(X1, X0 + cw * (i + 1 - stag));
        if (xb - xa < 0.04) continue;
        const fr = ((xa + xb) / 2 - X0) / (X1 - X0);
        if (o.gap && fr > o.gap[0] && fr < o.gap[1]) continue;
        const last = j === nv - 1;
        const ea = last ? eaveAt(xa) : 0, eb = last ? eaveAt(xb) : 0;
        const ya0 = plane(d0) + th, yb1a = plane(d1 + ea) + th + lift, yb1b = plane(d1 + eb) + th + lift;
        // tone: weathered pale at the ridge, damp and dark at the eaves; small clusters of odd
        // shingles; moss creeping up from the eaves, more on the shaded side; holes
        const low = nv > 1 ? j / (nv - 1) : 0;
        const n = noise3(xa * 1.3 + o.seed, j * 1.7 + sg * 5.3, o.seed * 0.37, o.seed);
        const m = noise3(xa * 0.7 + 9, j * 0.9, sg * 3.1 + o.seed, o.seed + 5);
        let hex = R.base, f = 1.1 - 0.24 * low;
        if (n < 0.3) hex = R.dark; else if (n > 0.72) hex = R.light;
        if (low > 0.5 && m > 0.76 - o.moss - (sg < 0 ? 0.06 : 0) - low * 0.06) { hex = m > 0.82 ? D.mossDark : D.moss; f = 1; }
        const hole = o.holes > 0 && noise3(xa * 0.9 + 3, j * 0.9 + sg, o.seed * 1.7, o.seed + 9) < o.holes;
        k.surf(R.surf);
        if (hole) { k.surf('plain'); hex = D.soot; f = 0.6; }
        f *= 0.95 + r() * 0.1;
        const A: V3 = [xa, ya0, sg * d0], B: V3 = [xb, ya0, sg * d0];
        const C: V3 = [xb, yb1b, sg * (d1 + eb)], E: V3 = [xa, yb1a, sg * (d1 + ea)];
        k.quadTo(A, B, C, E, [0, 1, sg * 0.5], hex, f);
        // the step down to the next course (or the thick eave edge)
        const drop = last ? th + lift : lift;
        const C2: V3 = [xb, yb1b - drop, sg * (d1 + eb)], E2: V3 = [xa, yb1a - drop, sg * (d1 + ea)];
        if (last) k.quadTo(E, C, C2, E2, [0, 0, sg], R.edge, 0.9 + r() * 0.2);
        else k.quadTo(E, C, C2, E2, [0, 0, sg], hex, 0.55);
      }
    }
    // soffit + rafter tails
    k.surf('wood');
    const yE = plane(half), yW = plane(S / 2 - 0.06);
    k.quadTo([X0, yE, sg * half], [X1, yE, sg * half], [X1, yW, sg * (S / 2 - 0.06)], [X0, yW, sg * (S / 2 - 0.06)], [0, -1, 0], o.timber, 0.75);
    const nr = Math.max(2, Math.round(La / 1.25));
    for (let i = 0; i <= nr; i++) {
      const x = -La / 2 + 0.12 + ((La - 0.24) * i) / nr;
      k.beam([x, plane(S / 2 - 0.2) - 0.09, sg * (S / 2 - 0.2)], [x, plane(half - 0.04) - 0.09, sg * (half - 0.04)], 0.13, 0.16, o.timber, 1.1, [0, 1, 0]);
    }
  }
  // gable ends: the roof's cut edge, the underside of the rake, bargeboards
  for (const sx of [-1, 1]) {
    const x = sx < 0 ? X0 : X1, xw = sx * (La / 2);
    for (const sg of [1, -1]) {
      k.surf(R.surf);
      k.quadTo([x, hR + th + lift, 0], [x, plane(half) + th + lift, sg * half], [x, plane(half), sg * half], [x, hR, 0], [sx, 0, 0], R.edge, o.kind === 'thatch' ? 0.95 : 0.8);
      k.surf('wood');
      k.quadTo([xw, hR, 0], [x, hR, 0], [x, plane(half), sg * half], [xw, plane(half), sg * half], [0, -1, 0], o.timber, 0.7);
      // bargeboard hangs just under the edge; with `finial` it runs past the ridge and crosses its twin
      const ext = o.finial ? 0.75 : 0.0;
      const top: V3 = [x + sx * 0.03, hR + ext * tan - 0.1, -sg * ext];
      const bot: V3 = [x + sx * 0.03, plane(half + 0.08) - 0.1, sg * (half + 0.08)];
      k.beam(top, bot, 0.07, 0.24, o.timber, sg > 0 ? 1.1 : 0.95, [0, 1, 0]);
    }
  }
  // ridge cap
  const capW = o.kind === 'thatch' ? 0.48 : 0.26, capL = o.kind === 'thatch' ? 0.13 : 0.08;
  k.surf(R.surf);
  for (let i = 0; i < nu; i++) {
    const fr = (i + 0.5) / nu;
    if (o.gap && fr > o.gap[0] && fr < o.gap[1]) continue;
    const xa = X0 + ((X1 - X0) * i) / nu, xb = X0 + ((X1 - X0) * (i + 1)) / nu;
    const f = 0.9 + r() * 0.2;
    const hex = o.kind === 'thatch' ? (r() < 0.4 ? D.mossDark : R.dark) : o.kind === 'slate' ? D.stoneDark : R.dark;
    for (const sg of [1, -1]) {
      k.quadTo([xa, hR + th + capL, 0], [xb, hR + th + capL, 0], [xb, plane(capW) + th + capL + 0.03, sg * capW], [xa, plane(capW) + th + capL + 0.03, sg * capW], [0, 1, sg * 0.5], hex, f);
      k.quadTo([xa, plane(capW) + th + capL + 0.03, sg * capW], [xb, plane(capW) + th + capL + 0.03, sg * capW], [xb, plane(capW) + th, sg * capW], [xa, plane(capW) + th, sg * capW], [0, 0, sg], hex, 0.6);
    }
  }
  for (const sx of [-1, 1]) {
    const x = sx < 0 ? X0 : X1;
    k.triTo([x, hR + th + capL, 0], [x, plane(capW) + th, capW], [x, plane(capW) + th, -capW], [sx, 0, 0], R.dark, 0.8);
  }
  return hR;
}

/** Gable wall (triangle above the wall plate), drawn in a wall frame: half-timbered or planked. */
function kGable(k: Kit, glow: Kit, S: number, yT: number, hR: number, st: { timber: number; plaster: number; shutter: number; planked: boolean; loft: WinMode | null; decay: number }, r: () => number): void {
  const hh = hR - yT;
  const top = (u: number) => hR - (Math.abs(u) / (S / 2)) * hh;
  if (st.planked) {
    k.surf('wood');
    const n = Math.max(4, Math.round(S / 0.42));
    for (let i = 0; i < n; i++) {
      const a = -S / 2 + (S * i) / n, b = -S / 2 + (S * (i + 1)) / n;
      const f = 0.8 + ((i * 5 + 2) % 4) * 0.11;
      if (a < 0 && b > 0) {
        k.quad([a, yT, 0], [0, yT, 0], [0, top(0), 0], [a, top(a), 0], D.woodDark, f);
        k.quad([0, yT, 0], [b, yT, 0], [b, top(b), 0], [0, top(0), 0], D.woodDark, f);
      } else k.quad([a, yT, 0], [b, yT, 0], [b, top(b), 0], [a, top(a), 0], D.woodDark, f);
    }
  } else {
    k.surf('plaster');
    const f1 = step3(r, 0.86, 1.08), f2 = step3(r, 0.86, 1.08);
    k.tri([-S / 2, yT, 0], [0, yT, 0], [0, hR, 0], st.plaster, f1);
    k.tri([0, yT, 0], [S / 2, yT, 0], [0, hR, 0], st.plaster, f2);
    k.surf('wood');
    const pz = 0.07;
    k.box(-0.1, yT, 0, 0.1, hR - 0.25, pz, st.timber, 1, 'zyY');
    const cy = yT + hh * 0.45, cu = (S / 2) * (1 - 0.45) - 0.1;
    k.box(-cu, cy - 0.08, 0, cu, cy + 0.08, pz, st.timber, 1.08, 'z');
    for (const s of [-1, 1]) {
      k.beam([s * (S / 4 + 0.1), yT + 0.1, pz / 2], [s * 0.14, cy - 0.1, pz / 2], 0.15, pz, st.timber, 0.95);
    }
  }
  // principal rafters along the roof line and the tie beam under the triangle
  k.surf('wood');
  for (const s of [-1, 1]) k.beam([s * (S / 2), yT + 0.02, 0.045], [0, hR - 0.04, 0.045], 0.22, 0.09, st.timber, s > 0 ? 1.08 : 0.94);
  k.box(-S / 2, yT - 0.12, 0, S / 2, yT + 0.12, 0.1, st.timber, 1, 'z');
  if (st.loft && hh > 1.9) kWindow(k, glow, 0, yT + 0.42, 0.62, 0.72, st.loft, st.shutter, st.timber, false, r);
}

/** Stone chimney stack: wide base, a shoulder, a leaning stack, a corbelled cap and two pots. */
function kChimney(k: Kit, x: number, z: number, yBase: number, yShoulder: number, yTop: number, w: number, d: number, r: () => number, external: boolean): V3 {
  const lx = (r() - 0.5) * 0.16, lz = (r() - 0.5) * 0.12;
  k.surf('masonry');
  const sw = w * 0.62, sd = d * (external ? 0.8 : 1);
  if (external) {
    const nb = Math.max(1, Math.round((yShoulder - Math.max(0, yBase)) / 1.2));
    k.box(x - w / 2, yBase, z - d / 2, x + w / 2, 0.02, z + d / 2, D.stoneDark, 1, 'yY');
    for (let i = 0; i < nb; i++) {
      const a = 0.02 + ((yShoulder - 0.02) * i) / nb, b = 0.02 + ((yShoulder - 0.02) * (i + 1)) / nb;
      k.box(x - w / 2, a, z - d / 2, x + w / 2, b, z + d / 2, D.stone, step3(r, 0.72, 1.05), 'yY');
    }
    k.taper(x, yShoulder, z, w, d, sw, sd, 0.55, D.stoneDark, 1.05, 0, 0, 'b');
    yShoulder += 0.55;
  }
  const n = Math.max(2, Math.round((yTop - yShoulder) / 1.0));
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    const y0 = yShoulder + (yTop - yShoulder) * t0, y1 = yShoulder + (yTop - yShoulder) * t1;
    const soot = t1 > 0.75 ? 0.6 : 1;
    k.hexa(
      [[x - sw / 2 + lx * t0, y0, z - sd / 2 + lz * t0], [x + sw / 2 + lx * t0, y0, z - sd / 2 + lz * t0], [x + sw / 2 + lx * t0, y0, z + sd / 2 + lz * t0], [x - sw / 2 + lx * t0, y0, z + sd / 2 + lz * t0]],
      [[x - sw / 2 + lx * t1, y1, z - sd / 2 + lz * t1], [x + sw / 2 + lx * t1, y1, z - sd / 2 + lz * t1], [x + sw / 2 + lx * t1, y1, z + sd / 2 + lz * t1], [x - sw / 2 + lx * t1, y1, z + sd / 2 + lz * t1]],
      D.stone, step3(r, 0.72, 1.05) * soot, 'bt');
  }
  const cx = x + lx, cz = z + lz;
  k.surf('stone');
  k.box(cx - sw / 2 - 0.09, yTop, cz - sd / 2 - 0.09, cx + sw / 2 + 0.09, yTop + 0.18, cz + sd / 2 + 0.09, D.stoneDark, 0.8);
  k.surf('plain');
  for (const s of [-1, 1]) k.taper(cx + s * sw * 0.22, yTop + 0.18, cz, 0.2, 0.2, 0.16, 0.16, 0.3, D.soot, 1.5, 0, 0, 'b');
  return [cx, yTop + 0.5, cz];
}

// ------------------------------------------------------------------ houses

interface HouseOpts {
  seed: number;
  w: number;
  d: number;
  storeys: 1 | 2;
  ground: 'stone' | 'timber';
  roof: RoofKind;
  /** the ridge runs front to back, so a gable stands over the door */
  gableFront: boolean;
  /** how far the upper floor hangs over the front */
  jetty: number;
  chimney: 'gable' | 'ridge' | 'none';
  /** open woodshed against a gable end */
  leanTo: boolean;
  dormer: boolean;
  /** bargeboards crossed into horns over the gables */
  finial: boolean;
  sign: '' | SignKind;
  state: 'lived' | 'abandoned';
  /** share of windows with light behind them */
  lit: number;
  shutter: number;
  plaster: number;
  clutter: number;
  doorW?: number;
}

/** Evenly spread centres of n slots along a wall of length L. */
function slots(L: number, n: number): number[] {
  const out: number[] = [];
  for (let i = 0; i < n; i++) out.push(-L / 2 + (L * (i + 0.5)) / n);
  return out;
}

/** Ivy: a ragged cluster of leaf facets creeping up a wall (wall frame). */
function kIvy(k: Kit, u: number, v: number, w: number, h: number, r: () => number): void {
  k.surf('foliage');
  const n = Math.round(w * h * 5);
  for (let i = 0; i < n; i++) {
    const t = r();
    const x = u + (r() - 0.5) * w * (1 - t * 0.6), y = v + t * h;
    const s = 0.16 + r() * 0.2, z = 0.09 + r() * 0.06;
    k.quad([x - s, y, z], [x, y - s * 0.8, z + 0.03], [x + s, y, z], [x, y + s * 0.8, z - 0.02], r() < 0.5 ? D.moss : D.mossDark, 0.85 + r() * 0.4);
  }
}

function buildHouse(o: HouseOpts): Built {
  const r = rng(o.seed * 101 + 13);
  const k = new Kit(), glow = new Kit();
  k.link(glow);
  const W = o.w, Dp = o.d;
  const stone = o.ground === 'stone';
  const PL = 0.25, H1 = stone ? 2.6 : 2.45, H2 = o.storeys > 1 ? 2.3 : 0;
  const y1 = PL + H1, yT = y1 + H2;
  const timber = pick(r, D.timber);
  const dead = o.state === 'abandoned';
  const st = { timber, plaster: o.plaster, shutter: o.shutter, decay: dead ? 0.28 : 0.02, brace: 1 + Math.floor(r() * 3), seed: o.seed };
  const boxes: LocalBox[] = [{ x: 0, z: 0, w: W + 0.3, d: Dp + 0.3 }];
  const mode = (): WinMode => (dead ? (r() < 0.55 ? 'board' : 'dark') : r() < o.lit ? 'lit' : 'shut');
  const gs = o.seed;
  const grime = (x: number, y: number, z: number) => (1 - 0.36 * (1 - smoothstep(0.1, 1.9, y))) * (1 - 0.2 * smoothstep(0.5, 0.72, noise3(x * 0.9 + 4, y * 0.55, z * 0.9, gs)));
  k.shadeFn = grime;

  // roof frame decides where chimney and lean-to go, so settle it first
  const jet = o.storeys > 1 ? o.jetty : 0;
  const js = o.storeys > 1 && jet > 0 && r() < 0.45 ? 0.16 : 0;
  const W2 = W + js * 2, D2 = Dp + jet, zc = jet / 2;
  const ridgeX = !o.gableFront;
  const La = ridgeX ? W2 : D2, S = ridgeX ? D2 : W2;
  const chimEnd = r() < 0.5 ? 1 : -1; // roof-frame x end that carries the gable chimney
  const chimGable = o.chimney === 'gable' && ridgeX;
  const leanEnd = ridgeX ? -chimEnd : 1;
  // which world faces are taken by chimney / lean-to (no windows there)
  const faceOfEnd = (sx: number) => (ridgeX ? (sx > 0 ? 1 : 3) : sx > 0 ? 2 : 0);
  const blocked = new Set<number>();
  if (chimGable) blocked.add(faceOfEnd(chimEnd));
  if (o.leanTo) blocked.add(faceOfEnd(leanEnd));

  // ---- plinth: deep enough to meet sloping ground
  k.surf('masonry');
  k.box(-W / 2 - 0.1, -1.7, -Dp / 2 - 0.1, W / 2 + 0.1, PL, Dp / 2 + 0.1, D.stoneDark, 1, 'y');
  k.surf('stone');
  for (let f = 0; f < 4; f++) {
    const L = (f % 2 ? Dp : W) + 0.2;
    k.push(wallM(f, W + 0.2, Dp + 0.2));
    for (let i = 0; i < L / 2.2; i++) {
      const x = -L / 2 + 0.2 + r() * (L - 1.1);
      k.box(x, -0.25 - r() * 0.3, 0, x + 0.45 + r() * 0.35, PL - 0.03, 0.04, r() < 0.5 ? D.stone : D.stoneLight, 0.9 + r() * 0.3, 'z');
    }
    k.pop();
  }

  // ---- ground floor
  const frontSlots = slots(W - 0.7, W >= 6.5 ? 3 : 2);
  const doorSlot = o.gableFront ? (r() < 0.5 ? 0 : frontSlots.length - 1) : Math.floor(r() * frontSlots.length);
  const doorU = frontSlots[doorSlot] + (r() - 0.5) * 0.3;
  const doorW = o.doorW ?? 1.0;
  const winW = stone ? 0.66 : 0.82, winH = stone ? 0.85 : 0.98, winV = stone ? 1.08 : 1.0;
  const groundOps = (f: number): WallOpening[] => {
    const ops: WallOpening[] = [];
    if (f === 0) {
      ops.push({ u: doorU, w: doorW, v: 0, h: 2.02, kind: 'door', mode: dead ? (r() < 0.6 ? 'board' : 'open') : 'shut' });
      frontSlots.forEach((u, i) => { if (i !== doorSlot) ops.push({ u, w: winW, v: winV, h: winH, kind: 'win', mode: mode() }); });
    } else if (!blocked.has(f)) {
      const L = f % 2 ? Dp : W;
      const n = f === 2 ? (W >= 6.5 ? 2 : 1) : 1;
      for (const u of slots(L - 0.8, n)) if (r() < 0.85) ops.push({ u, w: winW, v: winV, h: winH, kind: 'win', mode: f === 2 && !dead && r() < 0.5 ? 'shut' : mode() });
    }
    return ops;
  };
  for (let f = 0; f < 4; f++) {
    const L = f % 2 ? Dp : W;
    k.push(wallM(f, W, Dp));
    if (stone) kStoneWall(k, glow, L, PL, y1, groundOps(f), st, r);
    else kTimberWall(k, glow, L, PL, y1, groundOps(f), st, r);
    k.pop();
  }
  // corners: square posts on timber floors, long-and-short quoins on stone
  const corners = (Wc: number, Dc: number, cz: number, ya: number, yb: number, isStone: boolean) => {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      const x = sx * Wc / 2, z = cz + sz * Dc / 2;
      if (isStone) {
        k.surf('stone');
        const n = Math.round((yb - ya) / 0.43);
        for (let i = 0; i < n; i++) {
          const a = ya + ((yb - ya) * i) / n, b = ya + ((yb - ya) * (i + 1)) / n;
          const lx = i % 2 ? 0.5 : 0.28, lz = i % 2 ? 0.28 : 0.5;
          k.box(Math.min(x + sx * 0.05, x - sx * lx), a, Math.min(z + sz * 0.05, z - sz * lz), Math.max(x + sx * 0.05, x - sx * lx), b - 0.03, Math.max(z + sz * 0.05, z - sz * lz), i % 3 === 1 ? D.stoneDark : D.stoneLight, 0.85 + r() * 0.2, 'y');
        }
      } else {
        k.surf('wood');
        k.box(Math.min(x + sx * 0.075, x - sx * 0.17), ya, Math.min(z + sz * 0.075, z - sz * 0.17), Math.max(x + sx * 0.075, x - sx * 0.17), yb, Math.max(z + sz * 0.075, z - sz * 0.17), timber, 1.02, 'yY');
      }
    }
  };
  corners(W, Dp, 0, PL, y1, stone);
  // threshold slab and two steps that only show where the ground falls away from the door
  k.surf('stone');
  k.box(doorU - doorW / 2 - 0.35, -0.3, Dp / 2, doorU + doorW / 2 + 0.35, PL - 0.02, Dp / 2 + 0.55, D.stoneLight, 0.9, 'z');
  k.box(doorU - doorW / 2 - 0.5, -0.9, Dp / 2 + 0.55, doorU + doorW / 2 + 0.5, 0.02, Dp / 2 + 0.95, D.stone, 0.95, 'z');
  k.box(doorU - doorW / 2 - 0.6, -1.7, Dp / 2 + 0.95, doorU + doorW / 2 + 0.6, -0.2, Dp / 2 + 1.35, D.stoneDark, 1, 'z');

  // ---- upper floor on a bressummer, jettied over the front (and sometimes the sides)
  if (o.storeys > 1) {
    k.surf('wood');
    k.box(-W2 / 2 - 0.07, y1 - 0.16, -Dp / 2 - 0.07, W2 / 2 + 0.07, y1 + 0.1, Dp / 2 + jet + 0.07, timber, 1.0, 'Y');
    if (jet > 0.05) {
      const nj = Math.max(2, Math.round(W / 0.95));
      for (let i = 0; i <= nj; i++) {
        const x = -W / 2 + 0.12 + ((W - 0.24) * i) / nj;
        k.box(x - 0.08, y1 - 0.33, Dp / 2 - 0.02, x + 0.08, y1 - 0.16, Dp / 2 + jet + 0.12, timber, 1.15, 'zY');
      }
      const bx = [-W / 2 + 0.14, W / 2 - 0.14, doorU - doorW / 2 - 0.42, doorU + doorW / 2 + 0.42];
      for (const x of bx) {
        if (Math.abs(x) > W / 2 - 0.1) continue;
        k.beam([x, y1 - 1.0, Dp / 2 + 0.07], [x, y1 - 0.3, Dp / 2 + jet - 0.02], 0.13, 0.14, timber, 0.95, [1, 0, 0]);
      }
    }
    const upOps = (f: number): WallOpening[] => {
      const ops: WallOpening[] = [];
      const L = f % 2 ? D2 : W2;
      if (blocked.has(f) && chimGable && f === faceOfEnd(chimEnd)) return ops;
      const n = f === 0 ? (W2 >= 6.5 ? 3 : 2) : f === 2 ? (W2 >= 6.5 ? 2 : 1) : 1;
      for (const u of slots(L - 0.8, n)) if (f === 0 || r() < 0.8) ops.push({ u, w: 0.8, v: 0.92, h: 0.95, kind: 'win', mode: mode() });
      return ops;
    };
    for (let f = 0; f < 4; f++) {
      k.push(wallM(f, W2, D2, 0, zc));
      kTimberWall(k, glow, f % 2 ? D2 : W2, y1 + 0.1, yT, upOps(f), st, r);
      k.pop();
    }
    corners(W2, D2, zc, y1 + 0.1, yT, false);
  }

  // ---- roof, gables, chimney, lean-to (in the roof frame: x along the ridge)
  const pitch = o.roof === 'thatch' ? range(r, 0.88, 0.98) : range(r, 0.78, 0.88);
  const ro: RoofOpts = {
    kind: o.roof, pitch, ov: o.roof === 'thatch' ? 0.55 : 0.45, rake: 0.42, seed: o.seed,
    moss: dead ? 0.35 : 0.05 + r() * 0.15, holes: dead ? 0.24 : 0, finial: o.finial, timber,
  };
  let hR = yT;
  const smoke: { p: V3 | null } = { p: null };
  const roofRot = ridgeX ? 0 : Math.PI / 2;
  const toWorld = (lx: number, lz: number): [number, number] => (ridgeX ? [lx, zc + lz] : [lz, zc - lx]);
  k.at(0, 0, zc, roofRot, () => {
    k.shadeFn = null;
    hR = kGableRoof(k, La, S, yT, ro, r);
    k.shadeFn = grime;
    const planked = r() < 0.4;
    for (const sx of [-1, 1]) {
      const isFront = !ridgeX && sx < 0;
      const loft: WinMode | null = (chimGable && sx === chimEnd) ? null : (dead ? 'dark' : r() < (isFront ? 0.8 : 0.45) ? (r() < o.lit ? 'lit' : 'shut') : null);
      k.at(sx * La / 2, 0, 0, sx * Math.PI / 2, () => kGable(k, glow, S, yT, hR, { timber, plaster: o.plaster, shutter: o.shutter, planked, loft, decay: st.decay }, r));
    }
    // chimney
    if (o.chimney !== 'none') {
      if (chimGable) {
        const cz = (r() < 0.5 ? -1 : 1) * S * 0.17;
        const cw = 1.25, cd = 0.75;
        // drawn in a frame turned so its width runs along the gable wall
        const cx = chimEnd * (La / 2 + cd / 2 - 0.04);
        k.at(cx, 0, cz, Math.PI / 2, () => { smoke.p = kChimney(k, 0, 0, -1.7, yT - 0.5, hR + 0.85, cw, cd, r, true); });
        if (smoke.p) { const s: V3 = smoke.p; const [wx2, wz2] = toWorld(cx + s[2], cz - s[0]); smoke.p = [wx2, s[1], wz2]; }
        const [wx, wz] = toWorld(cx, cz);
        boxes.push(ridgeX ? { x: wx, z: wz, w: cd + 0.1, d: cw + 0.1 } : { x: wx, z: wz, w: cw + 0.1, d: cd + 0.1 });
      } else {
        const cx = (r() < 0.5 ? -1 : 1) * La * range(r, 0.12, 0.28), cz = (r() - 0.5) * 0.5;
        const s = kChimney(k, cx, cz, yT - 0.4, yT - 0.4, hR + 0.95, 1.25, 0.8, r, false);
        const [wx, wz] = toWorld(s[0], s[2]);
        smoke.p = [wx, s[1], wz];
      }
    }
    // open woodshed against the other gable end
    if (o.leanTo) {
      const sx = leanEnd;
      const LD = 1.9, Ll = Math.min(S - 0.9, 3.8), lz0 = (r() - 0.5) * (S - 0.9 - Ll);
      const yIn = PL + 2.3, yOut = PL + 1.62;
      k.at(sx * La / 2, 0, lz0, sx * Math.PI / 2, () => {
        // frame here: x along the house wall, z outward
        k.surf('wood');
        for (const s of [-1, 1]) {
          k.box(s * (Ll / 2) - 0.09, -0.6, LD - 0.2, s * (Ll / 2) + 0.09, yOut, LD - 0.02, timber, 1.05, 'y');
          // side wall: planks with gaps, taller toward the house
          const np = 5;
          for (let i = 0; i < np; i++) {
            const z0 = 0.05 + ((LD - 0.3) * i) / np, z1 = 0.05 + ((LD - 0.3) * (i + 0.86)) / np;
            const top = yIn - 0.25 - ((yIn - yOut) * (i + 0.5)) / np - (r() < 0.25 ? 0.5 : 0);
            k.box(s * (Ll / 2) - 0.03, -0.3, z0, s * (Ll / 2) + 0.03, top, z1, D.woodDark, 0.8 + ((i * 3 + 1) % 4) * 0.12, 'y');
          }
        }
        k.box(-Ll / 2 - 0.12, yOut - 0.02, LD - 0.22, Ll / 2 + 0.12, yOut + 0.14, LD - 0.02, timber, 0.95);
        // roof: three courses of planks/thatch
        const R = ROOF[o.roof === 'slate' ? 'shingle' : o.roof];
        k.shadeFn = null;
        k.surf(R.surf);
        const nc = 3, nx = Math.max(2, Math.round(Ll / 1.0));
        for (let j = 0; j < nc; j++) for (let i = 0; i < nx; i++) {
          const xa = -Ll / 2 - 0.25 + ((Ll + 0.5) * i) / nx, xb = -Ll / 2 - 0.25 + ((Ll + 0.5) * (i + 1)) / nx;
          const z0 = ((LD + 0.35) * j) / nc, z1 = ((LD + 0.35) * (j + 1)) / nc;
          const ya = yIn + 0.16 - ((yIn - yOut) * z0) / LD, yb = yIn + 0.16 - ((yIn - yOut) * z1) / LD + 0.07;
          const n = noise3(xa * 0.6 + o.seed, j * 0.8, 3.3, o.seed + 2);
          const hex = n < 0.38 ? R.dark : n > 0.66 ? R.light : R.base;
          k.quad([xa, ya, z0], [xa, yb, z1], [xb, yb, z1], [xb, ya, z0], hex, 0.92 + r() * 0.16);
          k.quad([xa, yb, z1], [xa, yb - (j === nc - 1 ? 0.2 : 0.07), z1], [xb, yb - (j === nc - 1 ? 0.2 : 0.07), z1], [xb, yb, z1], j === nc - 1 ? R.edge : hex, j === nc - 1 ? 0.9 : 0.55);
        }
        k.surf('wood');
        k.quadTo([-Ll / 2 - 0.25, yIn + 0.14, 0], [Ll / 2 + 0.25, yIn + 0.14, 0], [Ll / 2 + 0.25, yOut - 0.1, LD + 0.35], [-Ll / 2 - 0.25, yOut - 0.1, LD + 0.35], [0, -1, 0], timber, 0.7);
        k.shadeFn = grime;
        // what is kept dry in there
        if (!dead) kLogPile(k, 0, 0, 0.5, Ll - 0.5, 4, 0, r, 0.6);
        else { kCrate(k, -Ll / 4, 0, 0.7, 0.7, 0.3); }
      });
      const [wx, wz] = toWorld(sx * (La / 2 + LD / 2), lz0);
      boxes.push(ridgeX ? { x: wx, z: wz, w: LD, d: Ll + 0.2 } : { x: wx, z: wz, w: Ll + 0.2, d: LD });
    }
    // dormer on the front slope
    if (o.dormer && ridgeX) {
      const tan = Math.tan(pitch);
      const plane = (dz: number) => hR - dz * tan;
      const xd = (r() < 0.5 ? -1 : 1) * La * 0.2, dw = 1.25, zf = S / 2 - 0.2;
      const yb = plane(zf), yt = yb + 1.0, yr = yt + 0.62;
      const zr = (hR - yr) / tan, ze = (hR - yt) / tan;
      k.surf('plaster');
      k.quad([xd - dw / 2, yb, zf], [xd + dw / 2, yb, zf], [xd + dw / 2, yt, zf], [xd - dw / 2, yt, zf], o.plaster, 0.95);
      k.tri([xd - dw / 2, yt, zf], [xd + dw / 2, yt, zf], [xd, yr, zf], o.plaster, 0.9);
      for (const s of [-1, 1]) k.triTo([xd + s * dw / 2, yb, zf], [xd + s * dw / 2, yt, zf], [xd + s * dw / 2, yt, ze], [s, 0, 0], o.plaster, 0.85);
      k.surf('wood');
      for (const s of [-1, 1]) {
        k.box(xd + s * dw / 2 - 0.09, yb, zf, xd + s * dw / 2 + 0.09, yt, zf + 0.07, timber, 1, 'z');
        k.beam([xd + s * (dw / 2 + 0.14), yt - 0.14, zf + 0.2], [xd, yr + 0.02, zf + 0.2], 0.07, 0.2, timber, 1.05, [0, 1, 0]);
      }
      const R = ROOF[o.roof];
      k.surf(R.surf);
      k.shadeFn = null;
      for (const s of [-1, 1]) {
        const ex = xd + s * (dw / 2 + 0.2), ey = yt - 0.2 + 0.08, ezb = (hR - (yt - 0.2)) / tan;
        k.quadTo([xd, yr + 0.08, zf + 0.26], [xd, yr + 0.08, zr], [ex, ey, ezb], [ex, ey, zf + 0.26], [s, 1, 0], s > 0 ? R.base : R.dark, 1);
        k.quadTo([xd, yr + 0.08, zf + 0.26], [ex, ey, zf + 0.26], [ex, ey - R.th - 0.05, zf + 0.26], [xd, yr - R.th + 0.03, zf + 0.26], [0, 0, 1], R.edge, 0.9);
      }
      k.shadeFn = grime;
      k.at(xd, 0, zf, 0, () => kWindow(k, glow, 0, yb + 0.14, 0.6, 0.66, dead ? 'dark' : r() < 0.75 ? 'lit' : 'shut', o.shutter, timber, false, r));
    }
  });

  // ---- sign over the door
  if (o.sign) {
    const sy = o.storeys > 1 ? y1 + 0.75 : y1 - 0.15;
    const sx = doorU + (doorU > 0 ? -1 : 1) * (doorW / 2 + 0.75);
    k.at(sx, sy, Dp / 2 + jet + 0.02, 0, () => kHangSign(k, o.sign as SignKind, r));
  }

  // ---- things people leave against the wall
  if (!dead && o.clutter > 0) {
    const zf = Dp / 2 + 0.42;
    const free = frontSlots.filter((_u, i) => i !== doorSlot);
    if (r() < o.clutter && free.length) {
      const u = free[Math.floor(r() * free.length)];
      kBench(k, u, 0, zf + 0.05, 1.3, 0);
      boxes.push({ x: u, z: zf + 0.05, w: 1.3, d: 0.4, low: true });
    }
    if (r() < o.clutter) {
      const sx = doorU > 0 ? -1 : 1;
      const x = sx * (W / 2 - 0.45);
      kBarrel(k, x, 0, zf, 1, r);
      if (r() < 0.6) kBarrel(k, x - sx * 0.68, 0, zf + 0.08, 0.86, r);
      boxes.push({ x: x - sx * 0.3, z: zf, w: 1.3, d: 0.7, low: true });
    }
    if (r() < o.clutter * 0.8) {
      const x = (r() < 0.5 ? -1 : 1) * (W / 2 - 0.6), z = -Dp / 2 - 0.5;
      kCrate(k, x, 0, z, 0.8, 0.2);
      if (r() < 0.5) kCrate(k, x + 0.1, 0.8, z, 0.62, 0.7);
      kSack(k, x + (x > 0 ? -0.8 : 0.8), 0, z + 0.05, 1, r);
      boxes.push({ x: x + (x > 0 ? -0.35 : 0.35), z, w: 1.7, d: 0.85, low: true });
    }
    if (!o.leanTo && r() < o.clutter) {
      const f = ridgeX ? (chimGable ? faceOfEnd(-chimEnd) : 3) : 3;
      const sx = f === 1 ? 1 : -1;
      const len = Math.min(2.4, Dp - 1.4);
      kLogPile(k, sx * (W / 2 + 0.36), 0, -0.3, len, 3, Math.PI / 2, r, 0.5);
      boxes.push({ x: sx * (W / 2 + 0.36), z: -0.3, w: 0.6, d: len, low: true });
    }
  }
  if (dead) {
    for (let f = 0; f < 4; f++) {
      if (r() < 0.75) {
        const L = f % 2 ? Dp : W;
        k.push(wallM(f, W, Dp));
        kIvy(k, (r() - 0.5) * (L - 1.2), 0, 1.2 + r() * 1.2, 1.6 + r() * (yT - 2), r);
        k.pop();
      }
    }
  }

  // ---- crooked: lean, sagging ridge, slow wobble of every line
  const Ht = hR;
  const leanX = (r() - 0.5) * (dead ? 0.7 : 0.4), leanZ = (r() - 0.5) * (dead ? 0.5 : 0.3);
  const sag = (o.roof === 'thatch' ? 0.3 : 0.2) * (0.6 + r() * 0.8) * (dead ? 1.7 : 1);
  const halfRidge = La / 2 + 0.42;
  const seed = o.seed;
  const warp = (v: THREE.Vector3) => {
    if (v.y <= 0) return;
    const t = Math.min(1.2, v.y / Ht);
    const tt = t * Math.sqrt(t);
    const amp = 0.1 * Math.min(1, v.y / 2.5);
    const wx = (noise3(v.x * 0.33 + 3.1, v.y * 0.4, v.z * 0.33, seed) - 0.5) * amp;
    const wz = (noise3(v.x * 0.33, v.y * 0.4 + 7.7, v.z * 0.33 + 1.3, seed + 11) - 0.5) * amp;
    const a = (ridgeX ? v.x : v.z - zc) / halfRidge;
    const up = smoothstep(yT - 0.3, Ht, v.y);
    v.y -= sag * up * Math.max(0, 1 - a * a);
    v.x += leanX * tt + wx;
    v.z += leanZ * tt + wz;
  };
  const object = kitGroup(dead ? 'house-abandoned' : 'house', [[k, matStandard], [glow, structureMaterials.windowGlow]], warp);
  const out: Built = { object, footprint: { w: W + 0.3, d: Dp + 0.3 }, boxes };
  if (smoke.p && !dead) {
    const a = new THREE.Object3D();
    a.name = 'smokeAnchor';
    const s: V3 = smoke.p;
    a.position.set(s[0], s[1], s[2]);
    object.add(a);
    out.smokeAnchor = a;
  }
  return out;
}

type SignKind = 'inn' | 'smith' | 'herb' | 'shop';
/** Hanging sign on an iron bracket; drawn in a wall frame at the bracket's root (z out of the wall). */
function kHangSign(k: Kit, kind: SignKind, r: () => number): void {
  k.surf('metal');
  k.box(-0.035, 0.52, 0, 0.035, 0.59, 1.25, D.iron, 1.1);
  k.beam([0, 0.0, 0.03], [0, 0.52, 0.7], 0.05, 0.05, D.iron, 1, [1, 0, 0]);
  for (const z of [0.5, 1.1]) k.box(-0.02, 0.3, z - 0.02, 0.02, 0.52, z + 0.02, D.iron, 1);
  k.surf('wood');
  const tilt = (r() - 0.5) * 0.12;
  k.at(0, 0.3, 0.8, 0, () => {
    k.box(-0.045, -0.78, -0.44, 0.045, 0, 0.44, D.woodDark, 1);
    k.surf('plain');
    for (const s of [-1, 1]) {
      const x = s * 0.05;
      const q = (z0: number, y0: number, z1: number, y1: number, hex: number, f = 1, off = 0.012) => k.quadTo([x + s * off, y0, z0], [x + s * off, y0, z1], [x + s * off, y1, z1], [x + s * off, y1, z0], [s, 0, 0], hex, f);
      q(-0.38, -0.72, 0.38, -0.06, D.wood, 0.9, 0);
      if (kind === 'inn') {
        // a curved horn: three fat steps of pale bone, a dark band at the mouth
        q(-0.3, -0.56, -0.12, -0.36, D.bone, 1.15); q(-0.14, -0.5, 0.08, -0.26, D.bone, 1.05); q(0.06, -0.42, 0.24, -0.18, D.bone, 0.95); q(0.2, -0.3, 0.3, -0.12, D.bone, 0.85);
        q(-0.34, -0.6, -0.27, -0.32, D.crimson, 1.2);
      } else if (kind === 'smith') {
        // anvil
        q(-0.22, -0.4, 0.26, -0.26, D.iron, 2.4); q(-0.08, -0.56, 0.1, -0.4, D.iron, 2.0); q(-0.2, -0.66, 0.22, -0.56, D.iron, 2.2); q(0.26, -0.36, 0.34, -0.28, D.iron, 2.4);
      } else if (kind === 'herb') {
        // sprig: stem and three leaves
        q(-0.03, -0.66, 0.03, -0.14, D.mossDark, 1.5); q(-0.26, -0.44, -0.03, -0.3, D.moss, 1.5); q(0.03, -0.36, 0.26, -0.22, D.moss, 1.7); q(-0.2, -0.24, -0.03, -0.12, D.moss, 1.6);
      } else {
        q(-0.2, -0.56, 0.2, -0.22, D.crimson, 1.2); q(-0.08, -0.46, 0.08, -0.32, D.bone, 1);
      }
    }
  }, 0, tilt);
}
