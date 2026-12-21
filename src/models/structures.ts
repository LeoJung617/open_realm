// Procedural buildings, props and landmarks. Every builder returns { object, footprint }
// where footprint is the local XZ collision box size centered at the origin.
//
// Look: stylized hi-fi medieval. Chamfered (beveled) members catch a highlight on every edge;
// surfaces carry procedural detail from the shared surface shader (masonry, plaster, wood grain,
// roof tiles, thatch, metal); colour is weathered per vertex (grime at the foot of walls, moss).
// At most four materials (draw calls) per structure.
import * as THREE from 'three';
import { colored, matCloth, matEmissive, matMetal, matStandard, setColorSeed } from './materials';
import {
  ModelBuilder, blob, creased, fixWinding, lathe, noise3, pick, placeY, prism, range, rng, smoothstep, sweep,
  taperBox, xform, type PartOpts, type V3,
} from './util';

export interface Built {
  object: THREE.Group;
  footprint: { w: number; d: number };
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

export function createHouse(seed: number): Built {
  const r = rng(seed * 31 + 7);
  const storeys = r() < 0.4 ? 2 : 1;
  const W = range(r, 6, 8), D = range(r, 4.6, 5.6);
  const spec: HouseSpec = {
    w: W, d: D, storeys,
    groundStone: storeys === 2 && r() < 0.5,
    roof: r() < 0.55 ? 'thatch' : r() < 0.6 ? 'shingle' : 'slate',
    chimneys: 1,
    shutter: pick(r, SHUTTERS),
    porch: false,
    sign: false,
    seed,
  };
  const obj = timberHouse(spec);
  return { object: obj, footprint: { w: W + 0.4, d: D + 0.4 + (storeys > 1 ? 0.6 : 0) } };
}

export function createLonghouse(seed: number): Built {
  const r = rng(seed * 17 + 3);
  const W = range(r, 11, 13), D = 7;
  const spec: HouseSpec = {
    w: W, d: D, storeys: 2, groundStone: true, roof: r() < 0.5 ? 'shingle' : 'slate', chimneys: 2,
    shutter: pick(r, SHUTTERS), porch: true, sign: true, seed,
  };
  const obj = timberHouse(spec);
  return { object: obj, footprint: { w: W + 0.4, d: D + 1.0 } };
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
