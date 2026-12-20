// Procedural buildings, props and landmarks. Every builder returns { object, footprint }
// where footprint is the local XZ collision box size centered at the origin.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { matEmissive, matMetal, setColorSeed } from './materials';
import { ModelBuilder, flipWinding, pick, placeY, prism, range, rng, smoothstep, taperBox, type PartOpts } from './util';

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
  plaster: 0xcfc3a6,
  plasterDark: 0xbfb193,
  timber: 0x3d2b1f,
  timberLight: 0x5b4130,
  stone: 0x817d74,
  stoneDark: 0x63615b,
  stoneWarm: 0x877b6c,
  stonePale: 0x948f82,
  thatch: 0x8c7546,
  thatchDark: 0x6a5a36,
  shingle: 0x5e4239,
  slate: 0x4d545e,
  door: 0x4b3222,
  iron: 0x3c3a38,
  moss: 0x5a6e34,
  wood: 0x6b4c33,
  woodDark: 0x4a3526,
  straw: 0xb59a58,
  canvas: 0xcfc1a0,
  gold: 0xc9a03e,
};
const SHUTTERS = [0x4d6a4a, 0x3f5a72, 0x7a3b2e, 0x6b5a3a, 0x5a4a62];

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

/**
 * Masonry box: only the four side faces are subdivided into blocks (per-block brightness jitter
 * via group=2); top is a single quad and the bottom is omitted (sits on the ground).
 */
function masonry(w: number, h: number, d: number, block = 0.9, bottom = false): THREE.BufferGeometry {
  const nx = Math.max(1, Math.round(w / block)), nz = Math.max(1, Math.round(d / block));
  const ny = Math.max(1, Math.round(h / (block * 0.55)));
  const parts: THREE.BufferGeometry[] = [];
  const side = (len: number, n: number, rotY: number, off: number) => {
    const g = new THREE.PlaneGeometry(len, h, n, ny);
    g.rotateY(rotY);
    const dir = new THREE.Vector3(Math.sin(rotY), 0, Math.cos(rotY));
    g.translate(dir.x * off, 0, dir.z * off);
    parts.push(g.toNonIndexed());
  };
  side(w, nx, 0, d / 2);
  side(w, nx, Math.PI, d / 2);
  side(d, nz, Math.PI / 2, w / 2);
  side(d, nz, -Math.PI / 2, w / 2);
  const top = new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2).translate(0, h / 2, 0);
  parts.push(top.toNonIndexed());
  if (bottom) parts.push(new THREE.PlaneGeometry(w, d).rotateX(Math.PI / 2).translate(0, -h / 2, 0).toNonIndexed());
  for (const g of parts) g.deleteAttribute('uv');
  const merged = mergeGeometries(parts, false)!;
  return merged;
}

// -------------------------------------------------------------------- timber houses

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

function window_(b: ModelBuilder, u: number, v: number, w: number, h: number, shutter: number, stone: boolean): void {
  // in wall-local coords: x along wall, y up, z out of wall (wall surface at z=0)
  const fr = stone ? P.stoneDark : P.timber;
  b.add(new THREE.PlaneGeometry(w, h), 0xffffff, { p: [u, v, 0.025], mat: structureMaterials.windowGlow, jitter: 0 });
  b.box(w + 0.2, 0.12, 0.14, fr, { p: [u, v - h / 2 - 0.06, 0.06] }); // sill
  b.box(w + 0.16, 0.1, 0.1, fr, { p: [u, v + h / 2 + 0.05, 0.05] });
  b.box(0.04, h, 0.05, P.timber, { p: [u, v, 0.05] });
  b.box(w, 0.04, 0.05, P.timber, { p: [u, v + h * 0.1, 0.05] });
  // open shutters with plank shading
  for (const s of [-1, 1]) {
    b.box(w / 2, h, 0.04, shutter, {
      p: [u + s * (w * 0.75 + 0.1), v, 0.08], r: [0, s * 0.25, 0],
      faceColor: (c, _n, f, out) => { if (Math.abs(_n.z) > 0.5 && f % 4 < 2) out.multiplyScalar(0.88); },
    });
  }
}

function door_(b: ModelBuilder, u: number, w: number, h: number, stone: boolean): void {
  const planks = 5;
  for (let i = 0; i < planks; i++) {
    b.box(w / planks - 0.01, h, 0.07, i % 2 ? P.door : 0x553a28, { p: [u - w / 2 + (i + 0.5) * (w / planks), h / 2, 0.035] });
  }
  for (const y of [0.35, h - 0.35]) b.box(w * 0.8, 0.06, 0.03, P.iron, { p: [u - w * 0.05, y, 0.085], mat: matMetal });
  b.box(0.05, 0.1, 0.04, P.iron, { p: [u + w * 0.3, h * 0.5, 0.09], mat: matMetal });
  const fr = stone ? P.stoneDark : P.timber;
  for (const s of [-1, 1]) b.box(0.16, h + 0.12, 0.16, fr, { p: [u + s * (w / 2 + 0.08), h / 2, 0.06] });
  b.box(w + 0.5, 0.2, 0.2, fr, { p: [u, h + 0.12, 0.08] });
}

/** Timber framing (posts, plates, studs, braces) on one wall face of length len. */
function timberFrame(b: ModelBuilder, len: number, h: number, openings: [number, number][], r: () => number): void {
  const T = 0.16, out = 0.03;
  b.box(len + 0.1, T, T, P.timber, { p: [0, T / 2, out] });
  b.box(len + 0.1, T, T, P.timber, { p: [0, h - T / 2, out] });
  for (const s of [-1, 1]) b.box(T, h, T, P.timber, { p: [s * (len / 2 - T / 2 + 0.03), h / 2, out] });
  const free = (x: number, pad: number) => openings.every(([a, c]) => x < a - pad || x > c + pad);
  // mid rail only where it runs from a corner post to the first opening
  const midY = h * 0.48;
  const cuts = [...openings].sort((a, c) => a[0] - c[0]);
  const firstCut = cuts.length ? cuts[0][0] - 0.1 : len / 2;
  const lastCut = cuts.length ? cuts[cuts.length - 1][1] + 0.1 : len / 2;
  if (firstCut + len / 2 > 0.7) b.box(firstCut + len / 2, 0.12, 0.12, P.timber, { p: [(-len / 2 + firstCut) / 2, midY, out] });
  if (cuts.length && len / 2 - lastCut > 0.7) b.box(len / 2 - lastCut, 0.12, 0.12, P.timber, { p: [(lastCut + len / 2) / 2, midY, out] });
  // studs
  const step = 1.45;
  for (let x = -len / 2 + step; x < len / 2 - step * 0.5; x += step) {
    if (free(x, 0.25)) b.box(0.12, h - T * 2, 0.12, P.timber, { p: [x, h / 2, out], r: [0, 0, range(r, -0.015, 0.015)] });
  }
  // corner braces
  for (const s of [-1, 1]) {
    const x0 = s * (len / 2 - 0.12);
    const bx = x0 - s * 0.55;
    if (free(bx, 0.35)) {
      const L = Math.hypot(0.9, midY - 0.1);
      b.box(0.11, L, 0.11, P.timber, { p: [x0 - s * 0.45, (midY + T) / 2, out + 0.005], r: [0, 0, s * Math.atan2(0.9, midY - 0.1)] });
    }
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

function gableRoof(b: ModelBuilder, W: number, D: number, topY: number, spec: HouseSpec, r: () => number): number {
  const ovX = 0.45, ovZ = 0.55;
  const pitch = spec.roof === 'thatch' ? 0.85 : 0.72;
  const rise = (D / 2) * Math.tan(pitch);
  const hs = D / 2 + ovZ;
  const slant = hs / Math.cos(pitch);
  const t = spec.roof === 'thatch' ? 0.34 : 0.2;
  const col = spec.roof === 'thatch' ? P.thatch : spec.roof === 'shingle' ? P.shingle : P.slate;
  for (const s of [-1, 1]) {
    const ny = Math.cos(pitch), nz = s * Math.sin(pitch);
    const dz = Math.cos(pitch);
    const cy = topY + rise - (hs / 2) * Math.tan(pitch) + ny * (t / 2);
    const zc = s * (hs / 2) + nz * (t / 2);
    if (spec.roof === 'thatch') {
      // stepped thatch: overlapping tiers, each tucked under the one above, rounded eave bundle
      const n = 3, step = 0.07;
      for (let k = 0; k < n; k++) {
        const hz = ((k + 0.5) * hs) / n;
        const off = t / 2 - k * step + (k === 0 ? 0.02 : 0);
        const len = (hs / n / Math.cos(pitch)) * (k === 0 ? 1.08 : 1.18);
        b.add(new THREE.BoxGeometry(W + ovX * 2 - k * 0.04, t, len, 4, 1, 1), k % 2 ? shade(P.thatch, 0.93) : P.thatch, {
          p: [0, topY + rise - hz * Math.tan(pitch) + ny * off, s * hz + nz * off],
          r: [s * pitch, 0, 0],
          bumpy: [0.05, 0.03, 0.05], seed: spec.seed * 7 + k * 3 + (s > 0 ? 1 : 2), jitter: 0.08,
          faceColor: (c, nn, _f, out) => {
            if (nn.y < -0.3) out.multiplyScalar(0.5);
            else out.multiplyScalar(0.92 + 0.14 * Math.sin(c.x * 2.3 + k * 1.7));
          },
        });
      }
      const off = t * 0.45 - (n - 1) * step;
      b.add(new THREE.CylinderGeometry(t * 0.6, t * 0.6, W + ovX * 2 - 0.02, 6, 3), P.thatchDark, {
        p: [0, topY + rise - hs * Math.tan(pitch) + ny * off, s * hs + nz * off], r: [0, 0, Math.PI / 2], bumpy: 0.04, seed: spec.seed + 5 + s, jitter: 0.1,
      });
    } else {
      b.add(new THREE.BoxGeometry(W + ovX * 2, t, slant), col, {
        p: [0, cy, zc],
        r: [s * pitch, 0, 0],
        jitter: 0.05,
        faceColor: (_c, nn, _f, out) => { if (nn.y < -0.3) out.multiplyScalar(0.5); },
      });
    }
    if (spec.roof !== 'thatch') {
      // shingle course lines
      const rows = Math.floor(slant / 0.4);
      for (let i = 1; i < rows; i++) {
        const along = -slant / 2 + i * (slant / rows);
        const yy = cy - along * s * Math.sin(pitch) + ny * (t / 2 + 0.015);
        const zz = zc + along * dz + nz * (t / 2 + 0.015);
        b.box(W + ovX * 2 + 0.02, 0.05, 0.07, col, { p: [0, yy, zz], r: [s * pitch, 0, 0], jitter: 0.12, faceColor: (_c, n, _f, out) => { if (n.y < 0.95) out.multiplyScalar(0.7); } });
      }
    }
  }
  // ridge
  if (spec.roof === 'thatch') {
    b.add(new THREE.CylinderGeometry(0.28, 0.28, W + ovX * 2 + 0.1, 6), P.thatchDark, { p: [0, topY + rise + 0.22, 0], r: [0, 0, Math.PI / 2], s: [1, 1, 0.9], bumpy: 0.03, seed: spec.seed });
  } else {
    b.box(W + ovX * 2 + 0.1, 0.16, 0.3, P.timber, { p: [0, topY + rise + t * 0.9, 0] });
  }
  // gable triangles (plaster with timber)
  for (const s of [-1, 1]) {
    b.add(prism(D, rise, 0.2), P.plaster, { p: [s * (W / 2 - 0.1), topY, 0], r: [0, Math.PI / 2, 0], jitter: 0.03 });
    b.within(placeY(s * (W / 2 + 0.0), topY, 0, s * Math.PI / 2), () => {
      b.box(0.14, rise * 0.92, 0.12, P.timber, { p: [0, rise * 0.46, 0.04] });
      b.box(D * 0.62, 0.12, 0.12, P.timber, { p: [0, rise * 0.38, 0.04] });
      for (const k of [-1, 1]) {
        const L = Math.hypot(D / 2, rise);
        b.box(0.14, L, 0.1, P.timber, { p: [k * D / 4, rise / 2, 0.05], r: [0, 0, k * Math.atan2(D / 2, rise)] });
      }
      if (spec.storeys === 1 && r() < 0.7) window_(b, 0, rise * 0.25 + 0.05, 0.45, 0.45, spec.shutter, false);
    });
  }
  return rise;
}

function timberHouse(spec: HouseSpec): THREE.Group {
  const r = rng(spec.seed);
  setColorSeed(spec.seed);
  const b = new ModelBuilder();
  const { w: W, d: D } = spec;
  // stone foundation with protruding stones
  b.add(masonry(W + 0.3, FOUND_H, D + 0.3, 0.55), P.stone, { p: [0, FOUND_H / 2, 0], group: 2, jitter: 0.12, faceColor: mossy(P.stone, 0.15, spec.seed) });
  for (let i = 0; i < 8; i++) {
    const side = Math.floor(r() * 4) as 0 | 1 | 2 | 3;
    const len = side < 2 ? W : D;
    b.within(faceMatrix(side, W + 0.3, D + 0.3, 0), () => {
      b.add(new THREE.BoxGeometry(range(r, 0.25, 0.5), range(r, 0.15, 0.25), 0.12), pick(r, [P.stone, P.stoneDark, P.stoneWarm]), { p: [range(r, -len / 2 + 0.3, len / 2 - 0.3), range(r, 0.1, FOUND_H - 0.1), 0.02], bumpy: 0.02, seed: i });
    });
  }
  let y = FOUND_H;
  const doorU = range(r, -W * 0.2, W * 0.2);
  const doorW = 1.05, doorH = 2.05;
  for (let st = 0; st < spec.storeys; st++) {
    const jet = st > 0 ? 0.3 : 0;
    const Ws = W, Ds = D + jet * 2;
    const stone = st === 0 && spec.groundStone;
    const wallCol = stone ? P.stoneWarm : r() < 0.3 ? P.plasterDark : P.plaster;
    if (stone) b.add(masonry(Ws, STOREY_H, Ds, 0.95), wallCol, { p: [0, y + STOREY_H / 2, 0], group: 2, jitter: 0.1 });
    else b.add(new THREE.BoxGeometry(Ws, STOREY_H, Ds), wallCol, { p: [0, y + STOREY_H / 2, 0], jitter: 0.025 });
    if (jet > 0) {
      // floor beam ends + brackets under the jetty
      b.box(Ws + 0.1, 0.2, Ds + 0.1, P.timber, { p: [0, y + 0.1, 0] });
      for (const s of [-1, 1]) for (let x = -Ws / 2 + 0.5; x <= Ws / 2 - 0.4; x += 1.5) {
        b.box(0.1, 0.5, 0.1, P.timber, { p: [x, y - 0.22, s * (D / 2 + 0.12)], r: [s * 0.55, 0, 0] });
      }
    }
    for (const face of [0, 1, 2, 3] as const) {
      const len = face < 2 ? Ws : Ds;
      const openings: [number, number][] = [];
      const wins: number[] = [];
      if (face < 2) {
        const n = Math.max(1, Math.floor(len / 2.6));
        for (let i = 0; i < n; i++) {
          const u = -len / 2 + (i + 0.5) * (len / n);
          if (st === 0 && face === 0 && Math.abs(u - doorU) < 1.3) continue;
          wins.push(u);
        }
      } else if (st === 0 && r() < 0.75) wins.push(range(r, -0.6, 0.6));
      for (const u of wins) openings.push([u - 0.95, u + 0.95]);
      if (st === 0 && face === 0) openings.push([doorU - 0.75, doorU + 0.75]);
      b.within(faceMatrix(face, Ws, Ds, y), () => {
        if (!stone) timberFrame(b, len, STOREY_H, openings, r);
        else {
          for (const s of [-1, 1]) b.add(masonry(0.35, STOREY_H, 0.1, 0.4), P.stonePale, { p: [s * (len / 2 - 0.15), STOREY_H / 2, 0.05], group: 2, jitter: 0.1 });
        }
        for (const u of wins) window_(b, u, 1.45, 0.72, 0.85, spec.shutter, stone);
        if (st === 0 && face === 0) {
          door_(b, doorU, doorW, doorH, stone);
          // step stones down to the ground
          b.add(new THREE.BoxGeometry(1.5, 0.22, 0.5), P.stoneDark, { p: [doorU, -0.12, 0.35], bumpy: 0.02 });
          b.add(new THREE.BoxGeometry(1.7, 0.22, 0.5), P.stone, { p: [doorU, -0.34, 0.65], bumpy: 0.02 });
          // lantern above door
          b.box(0.06, 0.06, 0.4, P.iron, { p: [doorU + 0.85, doorH + 0.15, 0.2], mat: matMetal });
          b.box(0.16, 0.22, 0.16, 0xffffff, { p: [doorU + 0.85, doorH - 0.05, 0.38], mat: structureMaterials.windowGlow });
          b.box(0.2, 0.05, 0.2, P.iron, { p: [doorU + 0.85, doorH + 0.08, 0.38], mat: matMetal });
          if (spec.porch) {
            for (const s of [-1, 1]) b.box(0.18, 2.6, 0.18, P.timber, { p: [doorU + s * 1.2, 1.3 - FOUND_H, 1.6] });
            b.box(2.8, 0.15, 0.15, P.timber, { p: [doorU, 2.55, 1.6] });
            b.box(3.2, 0.12, 2.0, P.shingle, { p: [doorU, 2.8, 0.85], r: [0.3, 0, 0] });
          }
        }
      });
    }
    y += STOREY_H + (st === 0 && spec.storeys > 1 ? 0.0 : 0);
  }
  const topD = D + (spec.storeys > 1 ? 0.6 : 0);
  const rise = gableRoof(b, W, topD, y, spec, r);
  // chimneys
  for (let i = 0; i < spec.chimneys; i++) {
    const cx = (i === 0 ? 1 : -1) * (W / 2 - 0.9);
    const cz = (i === 0 ? -1 : 1) * topD * 0.22;
    const top = y + rise + 0.9;
    b.add(masonry(0.75, top - FOUND_H, 0.75, 0.75), P.stone, { p: [cx, (top + FOUND_H) / 2, cz], group: 2, jitter: 0.12 });
    b.box(0.95, 0.16, 0.95, P.stoneDark, { p: [cx, top, cz] });
    b.box(0.45, 0.3, 0.45, 0x2a2420, { p: [cx, top + 0.2, cz] });
  }
  if (spec.sign) {
    // hanging tavern sign on an iron bracket (upper floor, front)
    const sx = W / 2 - 1.2, sy = FOUND_H + STOREY_H + 0.6, sz = topD / 2 + 0.1;
    b.box(0.08, 0.08, 1.3, P.iron, { p: [sx, sy + 0.9, sz + 0.6], mat: matMetal });
    b.box(0.06, 0.7, 0.06, P.iron, { p: [sx, sy + 0.55, sz + 0.25], r: [0.75, 0, 0], mat: matMetal });
    for (const s of [-1, 1]) b.box(0.02, 0.25, 0.02, P.iron, { p: [sx + s * 0.0, sy + 0.75, sz + 1.0 + s * 0.25], mat: matMetal });
    b.box(0.08, 0.8, 0.85, P.wood, { p: [sx, sy + 0.25, sz + 1.0] });
    b.box(0.1, 0.84, 0.89, P.timber, { p: [sx, sy + 0.25, sz + 1.0], s: [0.9, 1, 1] });
    for (const s of [-1, 1]) {
      // painted tankard on both faces
      b.box(0.02, 0.36, 0.26, P.gold, { p: [sx + s * 0.055, sy + 0.22, sz + 0.98] });
      b.box(0.02, 0.06, 0.3, 0xe8e0c8, { p: [sx + s * 0.055, sy + 0.42, sz + 0.98] });
      b.box(0.02, 0.2, 0.06, P.gold, { p: [sx + s * 0.055, sy + 0.22, sz + 0.82] });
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
  b.add(masonry(W + 0.4, 0.25, D + 0.4, 0.7), P.stoneDark, { p: [0, 0.125, 0], group: 2, jitter: 0.1 });
  // back + side stone walls
  b.add(masonry(W, 3.0, 0.5, 0.6), P.stone, { p: [0, 1.75, -D / 2 + 0.25], group: 2, jitter: 0.12, faceColor: mossy(P.stone, 0.1, 3) });
  b.add(masonry(0.5, 1.5, D - 0.5, 0.6), P.stone, { p: [-W / 2 + 0.25, 1.0, 0.25], group: 2, jitter: 0.12 });
  // front posts + beam
  for (const x of [-W / 2 + 0.25, 0, W / 2 - 0.25]) b.box(0.24, 3.0, 0.24, P.timber, { p: [x, 1.75, D / 2 - 0.2] });
  b.box(0.24, 3.4, 0.24, P.timber, { p: [W / 2 - 0.25, 1.9, -D / 2 + 0.6] });
  b.box(W + 0.2, 0.25, 0.25, P.timber, { p: [0, 3.2, D / 2 - 0.2] });
  b.box(0.22, 0.22, D, P.timber, { p: [W / 2 - 0.25, 3.45, 0] });
  b.box(0.22, 0.22, D, P.timber, { p: [-W / 2 + 0.25, 3.45, 0] });
  // lean-to roof sloping to the front
  const pitch = 0.2;
  const len = (D + 1.2) / Math.cos(pitch);
  b.add(new THREE.BoxGeometry(W + 0.8, 0.18, len), P.shingle, {
    p: [0, 3.75, 0.1], r: [pitch, 0, 0],
    faceColor: (c, n, _f, out) => { if (n.y < -0.3) out.multiplyScalar(0.5); else out.multiplyScalar(Math.floor(c.z / 0.4) % 2 ? 0.88 : 1.04); },
  });
  // forge
  const fx = -W / 2 + 1.5, fz = -D / 2 + 1.1;
  b.add(masonry(2.0, 1.0, 1.4, 0.4), P.stoneWarm, { p: [fx, 0.75, fz], group: 2, jitter: 0.12 });
  b.box(1.6, 0.1, 1.0, 0x2a2420, { p: [fx, 1.28, fz] });
  for (let i = 0; i < 12; i++) {
    b.add(new THREE.IcosahedronGeometry(range(r, 0.07, 0.13), 0), 0xffffff, {
      p: [fx + range(r, -0.65, 0.65), 1.33, fz + range(r, -0.4, 0.4)], s: [1, 0.55, 1],
      mat: matEmissive(r() < 0.5 ? 0xff6a1a : 0xff9a3a, r() < 0.5 ? 2.2 : 1.4),
    });
  }
  // hood + chimney
  b.add(taperBox(2.1, 1.5, 0.8, 0.7, 1.1), P.stoneDark, { p: [fx, 2.2, fz - 0.05] });
  b.add(masonry(0.8, 2.4, 0.7, 0.35), P.stone, { p: [fx, 4.4, fz - 0.05], group: 2, jitter: 0.12 });
  b.box(1.0, 0.15, 0.9, P.stoneDark, { p: [fx, 5.65, fz - 0.05] });
  // bellows
  b.add(prism(0.7, 0.35, 0.5), 0x5a3a26, { p: [fx + 1.35, 0.95, fz + 0.1], r: [0, 0, -Math.PI / 2] });
  b.box(0.08, 0.08, 0.6, P.wood, { p: [fx + 1.7, 0.95, fz + 0.1] });
  // anvil on a stump
  const ax = 0.6, az = 0.4;
  b.add(new THREE.CylinderGeometry(0.32, 0.38, 0.55, 8), P.woodDark, { p: [ax, 0.52, az] });
  b.add(new THREE.CylinderGeometry(0.3, 0.3, 0.02, 8), 0x8a6a4a, { p: [ax, 0.8, az] });
  b.box(0.28, 0.18, 0.2, P.iron, { p: [ax, 0.9, az], mat: matMetal });
  b.box(0.52, 0.16, 0.24, 0x5a5856, { p: [ax, 1.07, az], mat: matMetal });
  b.add(new THREE.ConeGeometry(0.1, 0.32, 5), 0x5a5856, { p: [ax + 0.4, 1.08, az], r: [0, 0, -Math.PI / 2], s: [1, 1, 0.8], mat: matMetal });
  b.box(0.05, 0.05, 0.35, P.wood, { p: [ax - 0.1, 1.18, az + 0.1], r: [0, 0.4, 0] });
  b.box(0.12, 0.08, 0.08, P.iron, { p: [ax - 0.16, 1.19, az - 0.05], mat: matMetal });
  // quench trough
  b.box(1.4, 0.55, 0.6, P.wood, { p: [2.2, 0.52, -1.0] });
  b.box(1.28, 0.02, 0.48, 0x2c3e48, { p: [2.2, 0.76, -1.0], jitter: 0 });
  // tool rack on back wall
  b.box(2.2, 0.12, 0.08, P.timber, { p: [1.6, 2.2, -D / 2 + 0.55] });
  for (let i = 0; i < 5; i++) {
    const x = 0.8 + i * 0.42;
    b.box(0.04, 0.6, 0.04, P.wood, { p: [x, 1.9, -D / 2 + 0.6] });
    b.box(i % 2 ? 0.16 : 0.08, 0.1, 0.06, P.iron, { p: [x, 1.6, -D / 2 + 0.6], mat: matMetal });
  }
  // grindstone
  b.add(new THREE.CylinderGeometry(0.38, 0.38, 0.12, 10), P.stonePale, { p: [2.6, 0.75, 1.4], r: [0, 0, Math.PI / 2] });
  for (const s of [-1, 1]) b.box(0.08, 0.7, 0.08, P.wood, { p: [2.6 + s * 0.12, 0.4, 1.4] });
  // barrel of blades
  b.add(new THREE.CylinderGeometry(0.3, 0.27, 0.7, 9), P.wood, { p: [3.0, 0.6, 2.2] });
  for (let i = 0; i < 4; i++) b.box(0.03, 0.8, 0.07, 0xb8bcc0, { p: [2.92 + (i % 2) * 0.15, 1.2, 2.12 + Math.floor(i / 2) * 0.15], r: [range(r, -0.15, 0.15), 0, range(r, -0.15, 0.15)], mat: matMetal });
  // stacked firewood
  for (let i = 0; i < 6; i++) b.add(new THREE.CylinderGeometry(0.09, 0.09, 1.0, 6), i % 2 ? P.wood : 0x7a5a3c, { p: [-W / 2 + 0.75, 0.35 + Math.floor(i / 3) * 0.17, 1.1 + (i % 3) * 0.19], r: [Math.PI / 2, 0, 0] });
  const out = finish(b, 'blacksmith', W + 0.4, D + 0.4);
  const fireAnchor = new THREE.Object3D();
  fireAnchor.position.set(fx, 1.35, fz);
  out.object.add(fireAnchor);
  return { ...out, fireAnchor };
}

export function createWindmill(): Built & { blades: THREE.Object3D } {
  setColorSeed(401);
  const b = new ModelBuilder();
  const H = 7.4;
  b.add(masonry(5.2, 0.5, 5.2, 0.7), P.stoneDark, { p: [0, 0.25, 0], group: 2, jitter: 0.1 });
  b.add(new THREE.CylinderGeometry(1.9, 2.4, H, 8, 6), P.plaster, {
    p: [0, 0.5 + H / 2, 0], r: [0, Math.PI / 8, 0], group: 2, jitter: 0.04,
    faceColor: (c, _n, _f, out) => { if (c.y < 1.6) out.set(P.stone); },
  });
  // timber bands
  for (const y of [2.4, 4.6, 6.9]) {
    const rr = 2.4 - (0.5 * (y - 0.5)) / H;
    b.add(new THREE.CylinderGeometry(rr + 0.05, rr + 0.07, 0.18, 8, 1, true), P.timber, { p: [0, y, 0], r: [0, Math.PI / 8, 0] });
  }
  // door & windows
  b.within(placeY(0, 0.5, 2.3, 0), () => door_(b, 0, 0.95, 1.9, true));
  b.within(placeY(0, 3.8, 2.05, 0), () => window_(b, 0, 0, 0.5, 0.6, 0x3f5a72, false));
  b.within(placeY(-1.95, 5.3, 0, -Math.PI / 2), () => window_(b, 0, 0, 0.45, 0.55, 0x3f5a72, false));
  // cap (thatched cone)
  b.add(new THREE.CylinderGeometry(2.1, 2.1, 0.3, 8), P.timber, { p: [0, 0.5 + H + 0.1, 0], r: [0, Math.PI / 8, 0] });
  b.add(new THREE.ConeGeometry(2.35, 2.6, 8, 2), P.thatch, { p: [0, 0.5 + H + 1.5, 0], r: [0, Math.PI / 8, 0], bumpy: 0.07, seed: 4 });
  b.add(new THREE.CylinderGeometry(0.05, 0.05, 0.8, 4), P.iron, { p: [0, 0.5 + H + 3.1, 0], mat: matMetal });
  // axle housing
  b.box(0.6, 0.6, 1.2, P.timber, { p: [0, 0.5 + H + 0.6, 1.9] });
  const out = finish(b, 'windmill', 5.2, 5.2);
  // blades rotate around their local Z axis
  const bb = new ModelBuilder();
  bb.aoHeight = 0;
  bb.add(new THREE.CylinderGeometry(0.3, 0.3, 0.5, 8), P.timberLight, { r: [Math.PI / 2, 0, 0] });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    const m = new THREE.Matrix4().makeRotationZ(a);
    bb.within(m, () => {
      bb.box(0.22, 5.2, 0.18, P.timber, { p: [0, 2.7, 0.15] });
      // lattice + canvas sail on one side
      for (let k = 0; k < 6; k++) bb.box(1.25, 0.06, 0.06, P.timberLight, { p: [0.62, 1.2 + k * 0.78, 0.15] });
      bb.box(0.06, 4.0, 0.06, P.timberLight, { p: [1.22, 3.15, 0.15] });
      bb.box(1.1, 3.9, 0.02, P.canvas, { p: [0.65, 3.15, 0.2], jitter: 0.04 });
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
  b.add(new THREE.CylinderGeometry(0.95, 1.0, 0.85, 12, 3, true), P.stone, { p: [0, 0.425, 0], group: 2, jitter: 0.14, faceColor: mossy(P.stone, 0.25, 5) });
  b.add(flipWinding(new THREE.CylinderGeometry(0.72, 0.72, 0.8, 12, 1, true)), P.stoneDark, { p: [0, 0.45, 0] });
  b.add(new THREE.RingGeometry(0.7, 1.02, 12, 1), P.stonePale, { p: [0, 0.86, 0], r: [-Math.PI / 2, 0, 0], jitter: 0.1 });
  b.add(new THREE.CylinderGeometry(0.72, 0.72, 0.04, 12), 0x1e2c34, { p: [0, 0.3, 0], jitter: 0 });
  for (const s of [-1, 1]) {
    b.box(0.16, 2.2, 0.16, P.timber, { p: [s * 0.95, 1.1, 0] });
  }
  b.box(2.3, 0.14, 0.14, P.timber, { p: [0, 2.15, 0] });
  // little roof
  const pitch = 0.6;
  for (const s of [-1, 1]) b.box(2.6, 0.08, 1.1, P.shingle, { p: [0, 2.48, s * 0.42], r: [s * pitch, 0, 0] });
  b.box(2.7, 0.1, 0.12, P.timber, { p: [0, 2.8, 0] });
  // windlass + crank + rope + bucket
  b.add(new THREE.CylinderGeometry(0.1, 0.1, 1.7, 6), P.wood, { p: [0, 1.6, 0], r: [0, 0, Math.PI / 2] });
  b.box(0.06, 0.4, 0.06, P.iron, { p: [1.05, 1.45, 0], mat: matMetal });
  b.box(0.25, 0.05, 0.05, P.iron, { p: [1.15, 1.27, 0], mat: matMetal });
  b.box(0.025, 0.7, 0.025, 0x9a8a6a, { p: [0, 1.2, 0] });
  b.add(new THREE.CylinderGeometry(0.15, 0.12, 0.25, 8), P.wood, { p: [0, 0.78, 0] });
  b.add(new THREE.CylinderGeometry(0.155, 0.155, 0.04, 8), P.iron, { p: [0, 0.84, 0], mat: matMetal });
  return finish(b, 'well', 2.1, 2.1);
}

export function createMarketStall(seed: number): Built {
  const r = rng(seed * 13 + 1);
  setColorSeed(seed + 600);
  const b = new ModelBuilder();
  const cloth = pick(r, [0x8a2e2a, 0x2f4f6f, 0x5a6a2e, 0x7a5a2a, 0x5a3a6a]);
  const W = 3.0, D = 1.8;
  for (const [x, z, h] of [[-W / 2, D / 2, 2.2], [W / 2, D / 2, 2.2], [-W / 2, -D / 2, 2.6], [W / 2, -D / 2, 2.6]] as const) {
    b.box(0.12, h, 0.12, P.timber, { p: [x, h / 2, z] });
  }
  // counter
  b.box(W, 0.08, 1.0, P.wood, { p: [0, 0.92, 0.3] });
  b.box(W, 0.75, 0.06, P.woodDark, { p: [0, 0.52, 0.78], faceColor: (_c, n, f, out) => { if (Math.abs(n.z) > 0.5 && f % 4 < 2) out.multiplyScalar(0.85); } });
  // striped awning
  const pitch = Math.atan2(0.4, D);
  const L = Math.hypot(0.4, D) + 0.6;
  const stripes = 7;
  for (let i = 0; i < stripes; i++) {
    const x = -W / 2 - 0.15 + (i + 0.5) * ((W + 0.3) / stripes);
    b.box((W + 0.3) / stripes, 0.03, L, i % 2 ? P.canvas : cloth, { p: [x, 2.43, 0.05], r: [pitch, 0, 0], jitter: 0.03 });
    // scalloped valance
    b.add(prism((W + 0.3) / stripes, 0.22, 0.02), i % 2 ? cloth : P.canvas, { p: [x, 2.2, D / 2 + 0.31], r: [0, 0, Math.PI], jitter: 0.03 });
  }
  // goods
  const kind = Math.floor(r() * 3);
  for (let i = 0; i < 9; i++) {
    const x = -1.2 + (i % 5) * 0.6 + range(r, -0.08, 0.08);
    const z = 0.1 + Math.floor(i / 5) * 0.4;
    if (kind === 0) {
      b.box(0.45, 0.16, 0.32, P.woodDark, { p: [x, 1.04, z] });
      for (let k = 0; k < 4; k++) b.add(new THREE.IcosahedronGeometry(0.06, 0), pick(r, [0xa8322a, 0xc2602a, 0x7a9a3a]), { p: [x - 0.12 + (k % 2) * 0.24, 1.15, z - 0.07 + Math.floor(k / 2) * 0.14] });
    } else if (kind === 1) {
      b.add(new THREE.CylinderGeometry(0.08, 0.12, 0.28, 7), pick(r, [0x8a5a3a, 0x6a4a3a, 0x9a7a5a]), { p: [x, 1.1, z] });
      b.add(new THREE.CylinderGeometry(0.04, 0.06, 0.08, 7), 0x5a3a2a, { p: [x, 1.28, z] });
    } else {
      b.box(0.4, 0.08, 0.3, pick(r, [0x7a3a5a, 0x3a5a7a, 0xb59a58, 0x5a6a3a]), { p: [x, 1.0, z], r: [0, range(r, -0.2, 0.2), 0] });
      b.box(0.36, 0.06, 0.28, pick(r, [0x8a4a3a, 0x4a6a8a, 0xcfc1a0]), { p: [x, 1.07, z], r: [0, range(r, -0.2, 0.2), 0] });
    }
  }
  // crates & sacks on the ground
  b.box(0.6, 0.5, 0.6, P.wood, { p: [-W / 2 + 0.2, 0.25, -D / 2 - 0.2], r: [0, 0.3, 0] });
  b.add(new THREE.IcosahedronGeometry(0.3, 1), 0xa89068, { p: [W / 2 + 0.2, 0.25, -0.4], s: [1, 0.9, 0.8], bumpy: 0.04 });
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
    const tilt: [number, number, number] = [range(r, -0.05, 0.05), 0, range(r, -0.05, 0.05)];
    b.box(0.13, 1.15, 0.13, pick(r, [P.wood, P.woodDark, 0x5e4a36]), { p: [x, 0.55, 0], r: tilt });
    b.add(new THREE.ConeGeometry(0.09, 0.14, 4), P.woodDark, { p: [x, 1.18, 0], r: [tilt[0], Math.PI / 4, tilt[2]] });
  }
  for (let i = 0; i < n - 1; i++) {
    const x = (xs[i] + xs[i + 1]) / 2;
    const L = xs[i + 1] - xs[i] + 0.2;
    for (const y of [0.45, 0.88]) {
      b.box(L, 0.09, 0.06, pick(r, [P.wood, 0x7a5a3c, 0x5e4a36]), { p: [x, y + range(r, -0.04, 0.04), 0.09], r: [0, 0, range(r, -0.04, 0.04)] });
    }
  }
  return finish(b, 'fence', length, 0.3);
}

// -------------------------------------------------------------------- castle

function merlonRow(b: ModelBuilder, len: number, y: number, z: number, h = 1.1, d = 0.55, step = 1.8): void {
  b.add(masonry(len, 0.5, d, 0.7), P.stone, { p: [0, y + 0.25, z], group: 2, jitter: 0.1 });
  const n = Math.max(1, Math.floor(len / step));
  for (let i = 0; i < n; i++) {
    const x = -len / 2 + (i + 0.5) * (len / n);
    b.add(new THREE.BoxGeometry(step * 0.55, h, d, 1, 2, 1), P.stone, { p: [x, y + 0.5 + h / 2, z], group: 2, jitter: 0.12 });
  }
}

export function createWallSegment(length: number, height: number): Built {
  setColorSeed(Math.round(length * 7 + height * 13));
  const b = new ModelBuilder();
  const T = 2.6;
  b.add(masonry(length, height, T, 1.6), P.stone, {
    p: [0, height / 2, 0], group: 2, jitter: 0.12,
    faceColor: mossy(P.stone, 0.3, Math.round(length)),
  });
  b.add(masonry(length, 1.2, T + 0.6, 1.4), P.stoneDark, { p: [0, 0.6, 0], group: 2, jitter: 0.1 });
  // string course + crenellations on both sides
  for (const s of [-1, 1]) {
    b.box(length, 0.25, 0.35, P.stoneDark, { p: [0, height - 0.15, s * (T / 2 + 0.1)] });
    merlonRow(b, length, height, s * (T / 2 - 0.27), s > 0 ? 1.1 : 0.7);
  }
  // walkway planks hint
  b.box(length, 0.06, T - 1.2, 0x6a6458, { p: [0, height + 0.03, 0], jitter: 0.08, group: 2 });
  // buttresses on the outer face
  const nb = Math.floor(length / 7);
  for (let i = 0; i < nb; i++) {
    const x = -length / 2 + (i + 0.5) * (length / nb);
    b.add(taperBox(1.2, 1.6, 0.9, 0.4, height * 0.7), P.stoneDark, { p: [x, 0, T / 2 + 0.6], jitter: 0.08 });
  }
  return finish(b, 'wall', length, T);
}

export function createTower(height: number): Built {
  setColorSeed(Math.round(height * 11) + 800);
  const r = rng(Math.round(height * 3) + 1);
  const b = new ModelBuilder();
  const R = 3.2;
  b.add(new THREE.CylinderGeometry(R + 0.35, R + 0.6, 1.4, 12, 2), P.stoneDark, { p: [0, 0.7, 0], group: 2, jitter: 0.12 });
  b.add(new THREE.CylinderGeometry(R, R + 0.15, height, 12, Math.round(height / 0.9)), P.stone, {
    p: [0, height / 2, 0], group: 2, jitter: 0.12, faceColor: mossy(P.stone, 0.25, Math.round(height)),
  });
  // corbel ring + parapet
  b.add(new THREE.CylinderGeometry(R + 0.45, R, 0.6, 12), P.stoneDark, { p: [0, height + 0.3, 0] });
  b.add(new THREE.CylinderGeometry(R + 0.45, R + 0.45, 0.6, 12), P.stone, { p: [0, height + 0.9, 0], group: 2 });
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2 + Math.PI / 12;
    b.box(1.0, 1.0, 0.5, P.stone, { p: [Math.sin(a) * (R + 0.2), height + 1.7, Math.cos(a) * (R + 0.2)], r: [0, a, 0] });
  }
  // conical roof
  b.add(new THREE.CylinderGeometry(R - 0.1, R - 0.1, 0.8, 12), P.stone, { p: [0, height + 1.4, 0] });
  b.add(new THREE.ConeGeometry(R + 0.3, height * 0.32 + 2.5, 12, 3), P.slate, {
    p: [0, height + 1.8 + (height * 0.32 + 2.5) / 2, 0], jitter: 0.06,
    faceColor: (c, n, _f, out) => { if (n.y < 0) out.multiplyScalar(0.5); else out.multiplyScalar(Math.floor(c.y / 0.5) % 2 ? 0.9 : 1.05); },
  });
  const top = height + 1.8 + height * 0.32 + 2.5;
  b.add(new THREE.CylinderGeometry(0.04, 0.04, 1.4, 4), P.iron, { p: [0, top + 0.5, 0], mat: matMetal });
  b.add(new THREE.BoxGeometry(0.8, 0.45, 0.02), 0x7a1c1c, { p: [0.42, top + 0.95, 0] });
  // arrow slits
  for (let i = 0; i < 6; i++) {
    const a = r() * Math.PI * 2;
    const y = range(r, 3, height - 1.5);
    b.within(placeY(Math.sin(a) * (R + 0.02), y, Math.cos(a) * (R + 0.02), a), () => {
      b.box(0.16, 0.9, 0.06, 0x18140f, { p: [0, 0, 0.02], jitter: 0 });
      b.box(0.5, 1.2, 0.08, P.stonePale, { p: [0, 0, -0.02] });
    });
  }
  // door with stone surround
  b.within(placeY(0, 0, R + 0.1, 0), () => {
    door_(b, 0, 1.3, 2.4, true);
    b.add(new THREE.CylinderGeometry(0.85, 0.85, 0.3, 8, 1, false, -Math.PI / 2, Math.PI), P.stonePale, { p: [0, 2.45, 0.05], r: [Math.PI / 2, 0, 0] });
  });
  return finish(b, 'tower', R * 2 + 1.2, R * 2 + 1.2);
}

export function createGate(): Built & { portcullis: THREE.Object3D } {
  setColorSeed(901);
  const b = new ModelBuilder();
  const W = 12, D = 7, TH = 12, PW = 6, PH = 5.5;
  // flanking towers
  for (const s of [-1, 1]) {
    const x = s * (PW / 2 + 1.5);
    b.add(masonry(3, TH, D, 1.4), P.stone, { p: [x, TH / 2, 0], group: 2, jitter: 0.12, faceColor: mossy(P.stone, 0.25, 9 + s) });
    b.add(masonry(3.4, 1.0, D + 0.4, 1.2), P.stoneDark, { p: [x, 0.5, 0], group: 2, jitter: 0.1 });
    b.box(3.5, 0.4, D + 0.5, P.stoneDark, { p: [x, TH + 0.2, 0] });
    for (const z of [-1, 1]) for (const xx of [-1, 1]) b.box(0.9, 1.1, 0.6, P.stone, { p: [x + xx * 1.15, TH + 0.95, z * (D / 2 + 0.0)] });
    for (const xx of [-1, 1]) b.box(0.6, 1.1, 0.9, P.stone, { p: [x + xx * 1.45, TH + 0.95, 0] });
    // slits
    for (const y of [4, 8]) b.box(0.18, 1.0, 0.1, 0x18140f, { p: [x, y, D / 2 + 0.01], jitter: 0 });
    // banners hanging from the tower front
    b.box(1.2, 3.2, 0.05, 0x7a1c1c, { p: [x, 8.3, D / 2 + 0.06], jitter: 0.03 });
    b.add(new THREE.OctahedronGeometry(0.35, 0), P.gold, { p: [x, 8.6, D / 2 + 0.1], s: [1, 1.3, 0.1] });
    b.add(prism(1.2, 0.5, 0.05), 0x7a1c1c, { p: [x, 6.7, D / 2 + 0.06], r: [0, 0, Math.PI] });
  }
  // gatehouse above the passage
  b.add(masonry(PW, TH - PH - 1, D, 1.4, true), P.stone, { p: [0, PH + (TH - PH - 1) / 2 + 0, 0], group: 2, jitter: 0.12 });
  for (const z of [-1, 1]) {
    // arch voussoirs
    const n = 9;
    for (let i = 0; i < n; i++) {
      const a = Math.PI * (i / (n - 1));
      const ar = PW / 2;
      b.box(0.7, 0.55, 0.3, i === (n - 1) / 2 ? P.stonePale : P.stoneWarm, {
        p: [Math.cos(a) * ar, PH - ar * 0.35 + Math.sin(a) * ar * 0.35 + 0.15, z * (D / 2 + 0.1)], r: [0, 0, a - Math.PI / 2],
      });
    }
    // machicolation corbels + parapet
    for (let i = 0; i < 6; i++) b.box(0.4, 0.5, 0.6, P.stoneDark, { p: [-PW / 2 + 0.5 + i * 1.0, TH - 1.25, z * (D / 2 + 0.2)] });
    b.box(PW, 0.8, 0.5, P.stone, { p: [0, TH - 0.6, z * (D / 2 + 0.25)] });
    for (let i = 0; i < 3; i++) b.box(1.0, 1.0, 0.5, P.stone, { p: [-PW / 2 + 1.0 + i * 2.0, TH + 0.3, z * (D / 2 + 0.25)] });
  }
  // passage ceiling + floor flagstones
  b.add(masonry(PW, 0.2, D, 1.0), 0x5a5750, { p: [0, 0.05, 0], group: 2, jitter: 0.1 });
  // wooden gate leaves (open, against inner walls)
  for (const s of [-1, 1]) b.box(0.15, PH - 0.6, 2.8, P.door, { p: [s * (PW / 2 - 0.15), (PH - 0.6) / 2, -1.8], faceColor: (_c, n, f, out) => { if (Math.abs(n.x) > 0.5 && f % 4 < 2) out.multiplyScalar(0.85); } });
  // torches
  for (const s of [-1, 1]) {
    b.box(0.08, 0.08, 0.5, P.iron, { p: [s * (PW / 2 + 0.6), 3.6, D / 2 + 0.25], mat: matMetal });
    b.add(new THREE.IcosahedronGeometry(0.14, 0), 0xffffff, { p: [s * (PW / 2 + 0.6), 3.85, D / 2 + 0.5], mat: matEmissive(0xff8a2a, 2.2) });
  }
  const out = finish(b, 'gate', W, D);
  // portcullis (raise via .position.y)
  const pb = new ModelBuilder();
  pb.aoHeight = 0;
  const bars = 7;
  for (let i = 0; i < bars; i++) {
    const x = -PW / 2 + 0.35 + (i * (PW - 0.7)) / (bars - 1);
    pb.box(0.12, PH, 0.12, 0x34322f, { p: [x, PH / 2 + 0.3, 0], mat: matMetal });
    pb.add(new THREE.ConeGeometry(0.1, 0.35, 4), 0x34322f, { p: [x, 0.17, 0], r: [Math.PI, 0, 0], mat: matMetal });
  }
  for (let k = 0; k < 5; k++) pb.box(PW - 0.4, 0.1, 0.1, 0x2c2a28, { p: [0, 0.9 + k * 1.1, 0.06], mat: matMetal });
  const portcullis = pb.build('portcullis');
  portcullis.position.set(0, 0, 1.6);
  out.object.add(portcullis);
  return { ...out, portcullis };
}

export function createKeep(): Built {
  setColorSeed(1001);
  const r = rng(1001);
  const b = new ModelBuilder();
  const S = 14, H = 17;
  b.add(masonry(S + 1.2, 2.0, S + 1.2, 1.3), P.stoneDark, { p: [0, 1.0, 0], group: 2, jitter: 0.1 });
  b.add(masonry(S, H, S, 1.5), P.stone, { p: [0, H / 2, 0], group: 2, jitter: 0.12, faceColor: mossy(P.stone, 0.2, 11) });
  // string courses
  for (const y of [6, 11.5]) b.box(S + 0.3, 0.3, S + 0.3, P.stoneDark, { p: [0, y, 0] });
  for (let s = 0; s < 4; s++) {
    b.within(placeY(0, 0, 0, (s * Math.PI) / 2), () => {
      merlonRow(b, S - 3.6, H, S / 2 - 0.27);
      b.box(S - 3, 0.5, 0.7, P.stoneDark, { p: [0, H - 0.25, S / 2 + 0.15] });
      // windows
      for (const y of [8.5, 13.5]) for (const x of [-3.5, 0, 3.5]) {
        const lit = r() < 0.4;
        b.box(0.7, 1.5, 0.06, 0xffffff, { p: [x, y, S / 2 + 0.03], mat: lit ? structureMaterials.windowGlow : undefined, jitter: 0, faceColor: lit ? undefined : (_c, _n, _f, o) => o.set(0x1a1612) });
        b.add(new THREE.CylinderGeometry(0.35, 0.35, 0.08, 6, 1, false, -Math.PI / 2, Math.PI), 0xffffff, { p: [x, y + 0.75, S / 2 + 0.03], r: [Math.PI / 2, 0, 0], mat: lit ? structureMaterials.windowGlow : undefined, jitter: 0, faceColor: lit ? undefined : (_c, _n, _f, o) => o.set(0x1a1612) });
        b.box(1.0, 0.15, 0.25, P.stonePale, { p: [x, y - 0.8, S / 2 + 0.1] });
      }
      // buttresses
      for (const x of [-4.8, 4.8]) b.add(taperBox(1.0, 1.6, 0.8, 0.5, 9), P.stoneDark, { p: [x, 0, S / 2 + 0.7], jitter: 0.08 });
    });
  }
  // corner turrets
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) {
    const tx = x * S / 2, tz = z * S / 2;
    b.add(new THREE.CylinderGeometry(2.0, 2.2, H + 4, 10, 12), P.stone, { p: [tx, (H + 4) / 2, tz], group: 2, jitter: 0.12 });
    b.add(new THREE.CylinderGeometry(2.35, 2.0, 0.6, 10), P.stoneDark, { p: [tx, H + 4.3, tz] });
    b.add(new THREE.ConeGeometry(2.6, 6, 10, 2), P.slate, {
      p: [tx, H + 4.6 + 3, tz],
      faceColor: (c, n, _f, out) => { if (n.y < 0) out.multiplyScalar(0.5); else out.multiplyScalar(Math.floor(c.y / 0.5) % 2 ? 0.9 : 1.05); },
    });
    b.add(new THREE.CylinderGeometry(0.04, 0.04, 1.6, 4), P.iron, { p: [tx, H + 11.2, tz], mat: matMetal });
    b.box(1.0, 0.55, 0.02, 0x7a1c1c, { p: [tx + 0.52, H + 11.6, tz] });
  }
  // central roof
  b.add(new THREE.ConeGeometry(6.4, 6.5, 4, 1), P.slate, { p: [0, H + 3.25, 0], r: [0, Math.PI / 4, 0] });
  // grand door + stairs
  b.within(placeY(0, 2.0, S / 2, 0), () => {
    door_(b, 0, 2.2, 3.4, true);
    b.add(new THREE.CylinderGeometry(1.35, 1.35, 0.4, 8, 1, false, -Math.PI / 2, Math.PI), P.stonePale, { p: [0, 3.5, 0.15], r: [Math.PI / 2, 0, 0] });
  });
  for (let i = 0; i < 5; i++) b.box(4.4 - i * 0.2, 0.4, 0.6, i % 2 ? P.stone : P.stoneDark, { p: [0, 0.2 + i * 0.4, S / 2 + 3.2 - i * 0.6] });
  return finish(b, 'keep', S + 4.4, S + 4.4);
}

// -------------------------------------------------------------------- ruins & graves

export function createRuinPillar(seed: number): Built {
  setColorSeed(seed + 1100);
  const r = rng(seed * 7 + 5);
  const b = new ModelBuilder();
  const h = range(r, 1.6, 4.2);
  b.add(new THREE.BoxGeometry(1.3, 0.45, 1.3), P.stonePale, { p: [0, 0.22, 0], bumpy: 0.04, seed, faceColor: mossy(P.stonePale, 0.5, seed) });
  b.add(new THREE.BoxGeometry(1.05, 0.25, 1.05), P.stonePale, { p: [0, 0.55, 0], bumpy: 0.03, seed: seed + 1 });
  const col = new THREE.CylinderGeometry(0.42, 0.46, h, 8, 3);
  // jagged break at the top
  const pos = col.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    if (pos.getY(i) > h / 2 - 0.01) pos.setY(i, pos.getY(i) - r() * 0.5);
  }
  b.add(col, P.stonePale, { p: [0, 0.68 + h / 2, 0], r: [range(r, -0.05, 0.05), r() * 3, range(r, -0.05, 0.05)], faceColor: mossy(P.stonePale, 0.45, seed + 2), bumpy: [0.03, 0, 0.03], seed });
  // fallen drum
  const fa = r() * Math.PI * 2;
  b.add(new THREE.CylinderGeometry(0.42, 0.42, range(r, 0.6, 1.2), 8), P.stonePale, { p: [Math.cos(fa) * 1.4, 0.35, Math.sin(fa) * 1.4], r: [Math.PI / 2, fa, 0.2], faceColor: mossy(P.stonePale, 0.6, seed + 3), bumpy: 0.03, seed });
  for (let i = 0; i < 3; i++) {
    const a = r() * Math.PI * 2;
    b.add(new THREE.DodecahedronGeometry(range(r, 0.12, 0.25), 0), P.stonePale, { p: [Math.cos(a) * range(r, 0.9, 1.6), 0.08, Math.sin(a) * range(r, 0.9, 1.6)] });
  }
  return finish(b, 'ruin-pillar', 1.3, 1.3);
}

export function createRuinArch(): Built {
  setColorSeed(1201);
  const b = new ModelBuilder();
  const span = 4.4, ph = 3.6;
  for (const s of [-1, 1]) {
    b.add(masonry(1.0, ph, 1.0, 0.5), P.stonePale, { p: [s * (span / 2 + 0.5), ph / 2, 0], group: 2, jitter: 0.12, faceColor: mossy(P.stonePale, 0.35, 12 + s) });
    b.box(1.3, 0.35, 1.3, P.stonePale, { p: [s * (span / 2 + 0.5), 0.17, 0], faceColor: mossy(P.stonePale, 0.6, 14 + s) });
  }
  const n = 11;
  const R = span / 2 + 0.5;
  for (let i = 0; i < n; i++) {
    if (i === 7) continue; // a fallen voussoir (lies on the ground below)
    const a = Math.PI * (i / (n - 1));
    b.add(new THREE.BoxGeometry(0.82, 0.95, 0.95), i === (n - 1) / 2 ? P.stoneWarm : P.stonePale, {
      p: [Math.cos(a) * R, ph + Math.sin(a) * R, 0], r: [0, 0, a - Math.PI / 2], bumpy: 0.03, seed: i,
      faceColor: mossy(P.stonePale, 0.4, 20 + i),
    });
  }
  // fallen stone + ivy
  b.add(new THREE.BoxGeometry(0.72, 0.95, 0.95), P.stonePale, { p: [-0.8, 0.45, 1.3], r: [0.3, 0.7, 1.4], faceColor: mossy(P.stonePale, 0.6, 30) });
  for (let i = 0; i < 6; i++) b.add(new THREE.IcosahedronGeometry(0.28, 0), 0x46602c, { p: [span / 2 + 0.5 + (i % 2 ? 0.45 : -0.45) * 1.05, 0.6 + i * 0.5, 0.48 * (i % 3 === 0 ? -1 : 1)], s: [0.6, 1, 0.5] });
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
    for (let k = 0; k < hgt; k++) {
      if (k > 0 && r() < 0.08) continue;
      const off = k % 2 ? bw * 0.25 : 0;
      b.add(new THREE.BoxGeometry(bw * range(r, 0.92, 1.0), bh * 0.95, 1.0), pick(r, [P.stonePale, P.stone, P.stoneWarm]), {
        p: [x + off * (c === cols - 1 ? 0 : 1), k * bh + bh / 2, range(r, -0.04, 0.04)], r: [0, range(r, -0.03, 0.03), 0], bumpy: 0.03, seed: c * 10 + k,
        faceColor: mossy(P.stonePale, 0.45, c * 31 + k),
      });
    }
  }
  for (let i = 0; i < 6; i++) {
    b.add(new THREE.BoxGeometry(range(r, 0.4, 0.8), range(r, 0.3, 0.5), range(r, 0.4, 0.8)), P.stonePale, {
      p: [range(r, -len / 2, len / 2), 0.15, range(r, 0.8, 1.6) * (r() < 0.5 ? -1 : 1)], r: [range(r, -0.4, 0.4), r() * 3, range(r, -0.4, 0.4)], faceColor: mossy(P.stonePale, 0.6, 40 + i),
    });
  }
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
      b.box(0.7, 0.85, 0.16, stone, { p: [0, 0.42, 0], faceColor: mossy(stone, 0.4, seed) });
      b.add(new THREE.CylinderGeometry(0.35, 0.35, 0.16, 8, 1, false, -Math.PI / 2, Math.PI), stone, { p: [0, 0.85, 0], r: [Math.PI / 2, 0, 0], faceColor: mossy(stone, 0.5, seed + 1) });
      b.box(0.4, 0.04, 0.02, 0x4a4842, { p: [0, 0.7, 0.085] });
      b.box(0.3, 0.04, 0.02, 0x4a4842, { p: [0, 0.6, 0.085] });
    } else if (kind === 1) {
      b.box(0.16, 1.15, 0.14, stone, { p: [0, 0.57, 0], faceColor: mossy(stone, 0.4, seed) });
      b.box(0.6, 0.15, 0.14, stone, { p: [0, 0.85, 0] });
    } else {
      b.add(taperBox(0.4, 0.4, 0.22, 0.22, 1.2), stone, { faceColor: mossy(stone, 0.4, seed) });
      b.add(new THREE.ConeGeometry(0.16, 0.25, 4), stone, { p: [0, 1.32, 0], r: [0, Math.PI / 4, 0] });
    }
  });
  b.add(new THREE.IcosahedronGeometry(0.6, 1), 0x4a3c2c, { p: [0, -0.05, 0.75], s: [0.75, 0.18, 1.2], bumpy: 0.05, seed });
  return finish(b, 'tombstone', 0.8, 0.5);
}

// -------------------------------------------------------------------- camp & props

export function createCampfire(): Built & { fireAnchor: THREE.Object3D } {
  setColorSeed(1501);
  const r = rng(1501);
  const b = new ModelBuilder();
  b.aoHeight = 0.2;
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2;
    b.add(new THREE.DodecahedronGeometry(range(r, 0.14, 0.2), 0), pick(r, [P.stone, P.stoneDark, P.stonePale]), { p: [Math.cos(a) * 0.62, 0.08, Math.sin(a) * 0.62], s: [1.2, 0.8, 1], bumpy: 0.02, seed: i });
  }
  b.add(new THREE.CylinderGeometry(0.5, 0.55, 0.05, 9), 0x2e2a26, { p: [0, 0.02, 0] });
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    b.add(new THREE.CylinderGeometry(0.05, 0.065, 0.8, 6), P.wood, {
      p: [Math.cos(a) * 0.17, 0.27, Math.sin(a) * 0.17], r: [Math.sin(a) * 0.6, 0, -Math.cos(a) * 0.6],
      faceColor: (c, _n, _f, out) => { if (c.y > 0.4) out.set(0x1e1a16); },
    });
  }
  for (let i = 0; i < 7; i++) {
    b.add(new THREE.IcosahedronGeometry(range(r, 0.05, 0.09), 0), 0xffffff, { p: [range(r, -0.25, 0.25), 0.07, range(r, -0.25, 0.25)], mat: matEmissive(r() < 0.5 ? 0xff5a1a : 0xff8a2a, 2) });
  }
  // cooking spit
  for (const s of [-1, 1]) {
    b.box(0.04, 0.9, 0.04, P.woodDark, { p: [s * 0.85, 0.45, 0] });
    b.box(0.03, 0.18, 0.03, P.woodDark, { p: [s * 0.85 + s * -0.05, 0.92, 0], r: [0, 0, s * 0.5] });
  }
  b.box(1.85, 0.03, 0.03, P.iron, { p: [0, 0.88, 0], mat: matMetal });
  // sitting log
  b.add(new THREE.CylinderGeometry(0.2, 0.2, 1.3, 7), P.wood, { p: [0.2, 0.2, 1.5], r: [0, 0, Math.PI / 2], faceColor: (_c, n, _f, out) => { if (Math.abs(n.x) > 0.9) out.set(0xb08a5a); } });
  const out = finish(b, 'campfire', 1.6, 1.6);
  const fireAnchor = new THREE.Object3D();
  fireAnchor.position.set(0, 0.22, 0);
  out.object.add(fireAnchor);
  return { ...out, fireAnchor };
}

export function createTent(color: number): Built {
  setColorSeed(color % 9973);
  const b = new ModelBuilder();
  const W = 2.6, H = 1.9, D = 3.0;
  b.add(prism(W, H, D), color, { p: [0, 0, 0], jitter: 0.04, faceColor: (_c, n, _f, out) => { if (n.y < -0.5) out.set(0x3a3228); } });
  // dark opening + open flaps at the front
  b.add(prism(W * 0.55, H * 0.75, 0.02), 0x1a1612, { p: [0, 0.01, D / 2 + 0.005], jitter: 0 });
  for (const s of [-1, 1]) b.add(prism(W * 0.3, H * 0.7, 0.03), new THREE.Color(color).multiplyScalar(0.85).getHex(), { p: [s * W * 0.33, 0.01, D / 2 + 0.15], r: [0, s * 0.6, 0] });
  for (const z of [-1, 1]) b.box(0.07, H + 0.25, 0.07, P.woodDark, { p: [0, (H + 0.25) / 2, z * (D / 2 + 0.05)] });
  b.box(0.06, 0.06, D + 0.4, P.woodDark, { p: [0, H + 0.02, 0] });
  // guy ropes + pegs
  for (const z of [-1, 1]) for (const s of [-1, 1]) {
    b.box(0.015, 1.6, 0.015, 0xa89a7a, { p: [s * 0.9, H * 0.7, z * (D / 2 + 0.55)], r: [z * -0.75, 0, 0] });
    b.box(0.04, 0.2, 0.04, P.woodDark, { p: [s * 0.9, 0.05, z * (D / 2 + 1.1)] });
  }
  b.add(new THREE.BoxGeometry(W + 0.2, 0.03, 0.9), 0x5a4a32, { p: [0, 0.015, D / 2 + 0.6] }); // bedroll mat
  return finish(b, 'tent', W + 0.3, D + 0.3);
}

export function createChest(): Built & { lid: THREE.Object3D } {
  setColorSeed(1601);
  const b = new ModelBuilder();
  b.aoHeight = 0.15;
  const W = 0.9, H = 0.48, D = 0.56;
  b.add(new THREE.BoxGeometry(W, H, D, 4, 1, 1), 0x6a4528, { p: [0, H / 2, 0], faceColor: (_c, n, f, out) => { if (Math.abs(n.z) > 0.5 && f % 4 < 2) out.multiplyScalar(0.88); } });
  for (const x of [-0.3, 0.3]) b.box(0.07, H + 0.01, D + 0.02, 0x4a4440, { p: [x, H / 2, 0], mat: matMetal });
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) b.box(0.08, 0.08, 0.08, 0x8a7a50, { p: [x * (W / 2), 0.04, z * (D / 2)], mat: matMetal });
  b.box(0.14, 0.16, 0.03, P.gold, { p: [0, H - 0.08, D / 2 + 0.01], mat: matMetal });
  const out = finish(b, 'chest', W, D);
  const lb = new ModelBuilder();
  lb.aoHeight = 0;
  // lid authored relative to the hinge (back top edge)
  lb.add(new THREE.CylinderGeometry(D / 2, D / 2, W, 8, 1, false, 0, Math.PI), 0x74502e, { p: [0, 0, D / 2], r: [0, 0, Math.PI / 2], s: [1, 1, 0.55] });
  for (const x of [-0.3, 0.3]) lb.add(new THREE.CylinderGeometry(D / 2 + 0.01, D / 2 + 0.01, 0.07, 8, 1, false, 0, Math.PI), 0x4a4440, { p: [x, 0, D / 2], r: [0, 0, Math.PI / 2], s: [1, 1, 0.56], mat: matMetal });
  lb.box(0.1, 0.06, 0.04, P.gold, { p: [0, 0.0, D + 0.01], mat: matMetal });
  const lid = lb.build('chest-lid');
  lid.position.set(0, H, -D / 2);
  out.object.add(lid);
  return { ...out, lid };
}

export function createShardAltar(): Built & { shardAnchor: THREE.Object3D } {
  setColorSeed(1701);
  const b = new ModelBuilder();
  for (let i = 0; i < 3; i++) {
    b.add(new THREE.CylinderGeometry(2.0 - i * 0.45, 2.1 - i * 0.45, 0.3, 8), i % 2 ? P.stonePale : P.stone, { p: [0, 0.15 + i * 0.3, 0], r: [0, Math.PI / 8, 0], group: 2, jitter: 0.1, faceColor: mossy(P.stone, 0.3, 17 + i) });
  }
  b.add(taperBox(0.75, 0.75, 0.55, 0.55, 0.9), P.stoneWarm, { p: [0, 0.9, 0] });
  b.add(taperBox(0.6, 0.6, 0.85, 0.85, 0.18), P.stonePale, { p: [0, 1.8, 0] });
  const rune = matEmissive(0xa070ff, 1.8);
  for (let s = 0; s < 4; s++) {
    b.within(placeY(0, 0, 0, (s * Math.PI) / 2), () => {
      b.box(0.05, 0.42, 0.02, 0xffffff, { p: [0, 1.3, 0.34], mat: rune });
      for (const k of [-1, 1]) b.box(0.045, 0.2, 0.02, 0xffffff, { p: [k * 0.07, 1.46, 0.335], r: [0, 0, k * -0.7], mat: rune });
      b.add(new THREE.OctahedronGeometry(0.05, 0), 0xffffff, { p: [0, 1.12, 0.34], s: [1, 1, 0.3], mat: rune });
      // standing stones
      b.add(taperBox(0.4, 0.3, 0.26, 0.2, 1.5), P.stoneDark, { p: [1.85, 0, 1.85], r: [0, Math.PI / 4, 0.06], bumpy: 0.03, seed: s, faceColor: mossy(P.stoneDark, 0.4, s + 50) });
      b.box(0.05, 0.3, 0.02, 0xffffff, { p: [1.85 - 0.11, 0.95, 1.85 + 0.11], r: [0, Math.PI / 4, 0], mat: rune });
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
  b.add(new THREE.OctahedronGeometry(0.22, 0), 0xffffff, { p: [0, cy, 0], s: [0.85, 1.9, 0.85], r: [0, 0.3, 0], mat: glow });
  b.add(new THREE.OctahedronGeometry(0.1, 0), 0xffffff, { p: [0.14, cy - 0.22, 0.05], s: [0.7, 1.6, 0.7], r: [0.3, 0, -0.5], mat: matEmissive(0xc89cff, 2.2) });
  // broken crown fragment wrapped around the crystal
  const arcN = 5;
  for (let i = 0; i < arcN; i++) {
    const a = -1.2 + (i / (arcN - 1)) * 2.6;
    b.box(0.13, 0.08, 0.035, P.gold, { p: [Math.sin(a) * 0.24, cy - 0.05, Math.cos(a) * 0.24], r: [0, a, 0], mat: matMetal });
    if (i % 2 === 0) b.add(new THREE.ConeGeometry(0.035, 0.14, 4), P.gold, { p: [Math.sin(a) * 0.24, cy + 0.06, Math.cos(a) * 0.24], mat: matMetal });
  }
  b.box(0.04, 0.04, 0.02, 0xffffff, { p: [0, cy - 0.05, 0.255], mat: matEmissive(0xffcf5a, 2.2) });
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    b.add(new THREE.TetrahedronGeometry(0.045, 0), 0xffffff, { p: [Math.cos(a) * 0.42, cy + Math.sin(a * 2) * 0.15, Math.sin(a) * 0.42], mat: glow });
  }
  return finish(b, 'shard', 0.8, 0.8);
}

export function createBanner(color: number): Built {
  setColorSeed(color % 7919);
  const b = new ModelBuilder();
  b.add(new THREE.BoxGeometry(0.6, 0.35, 0.6), P.stone, { p: [0, 0.17, 0], bumpy: 0.03 });
  b.add(new THREE.CylinderGeometry(0.06, 0.07, 4.6, 6), P.woodDark, { p: [0, 2.3, 0] });
  b.add(new THREE.IcosahedronGeometry(0.1, 0), P.gold, { p: [0, 4.66, 0], mat: matMetal });
  b.box(1.35, 0.07, 0.07, P.woodDark, { p: [0, 4.25, 0.08] });
  // cloth with gentle folds + swallowtail
  const cloth = new THREE.BoxGeometry(1.15, 2.2, 0.03, 4, 6, 1);
  const pos = cloth.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) + Math.sin(pos.getX(i) * 6 + pos.getY(i) * 1.5) * 0.04 * (1.1 - pos.getY(i) / 2.2));
  b.add(cloth, color, { p: [0, 3.1, 0.12], jitter: 0.03 });
  for (const s of [-1, 1]) b.add(prism(0.575, 0.45, 0.03), color, { p: [s * 0.2875, 2.0, 0.12], r: [0, 0, Math.PI], jitter: 0.03 });
  const accent = new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 }).l > 0.35 ? 0x2a2420 : P.gold;
  for (const z of [0.145, 0.095]) {
    b.add(new THREE.OctahedronGeometry(0.28, 0), accent, { p: [0, 3.35, z], s: [1, 1.35, 0.06] });
    b.box(0.9, 0.06, 0.01, 0xd8ccb0, { p: [0, 2.7, z] });
    b.box(0.9, 0.06, 0.01, 0xd8ccb0, { p: [0, 3.95, z] });
  }
  return finish(b, 'banner', 0.6, 0.6);
}

export function createTorchPost(): Built & { fireAnchor: THREE.Object3D } {
  setColorSeed(1901);
  const b = new ModelBuilder();
  for (let i = 0; i < 5; i++) {
    const a = (i / 5) * Math.PI * 2;
    b.add(new THREE.DodecahedronGeometry(0.12, 0), P.stone, { p: [Math.cos(a) * 0.2, 0.06, Math.sin(a) * 0.2] });
  }
  b.box(0.16, 2.1, 0.16, P.woodDark, { p: [0, 1.05, 0], r: [0, 0.3, 0] });
  b.add(new THREE.CylinderGeometry(0.13, 0.08, 0.28, 6, 1, true), P.iron, { p: [0, 2.22, 0], mat: matMetal });
  b.add(new THREE.CylinderGeometry(0.14, 0.14, 0.03, 6, 1, true), P.iron, { p: [0, 2.36, 0], mat: matMetal });
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * Math.PI * 2;
    b.box(0.025, 0.3, 0.025, P.iron, { p: [Math.cos(a) * 0.1, 2.22, Math.sin(a) * 0.1], mat: matMetal });
  }
  b.add(new THREE.IcosahedronGeometry(0.11, 0), 0xffffff, { p: [0, 2.38, 0], s: [1, 0.7, 1], mat: matEmissive(0xff7a22, 2.4) });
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
  const plank = (c: THREE.Vector3, n: THREE.Vector3, _f: number, out: THREE.Color) => {
    if (Math.abs(n.y) < 0.5) out.multiplyScalar(Math.floor((c.x + c.z) * 3.3) % 2 ? 0.85 : 1.0);
  };
  // stilts
  for (const [x, z] of [[-1.7, -1.5], [1.7, -1.5], [1.7, 1.5], [-1.7, 1.5], [0, 1.6], [0, -1.6]] as const) {
    b.add(new THREE.CylinderGeometry(0.1, 0.13, deckY + 0.3, 5), 0x3a2e22, { p: [x, (deckY + 0.3) / 2 - 0.3, z], r: [range(r, -0.08, 0.08), 0, range(r, -0.08, 0.08)], bumpy: 0.02 });
  }
  b.box(4.2, 0.14, 3.8, 0x4a3a2a, { p: [0, deckY, 0], faceColor: plank });
  // crooked hut body
  b.within(new THREE.Matrix4().makeRotationZ(0.05).setPosition(0, deckY + 0.07, -0.2), () => {
    b.add(taperBox(3.0, 2.6, 2.7, 2.4, 2.3), 0x4e3d2c, { faceColor: plank, jitter: 0.08 });
    b.box(0.9, 0.6, 0.05, 0x5e4a34, { p: [-0.7, 1.5, 1.27], r: [0, 0, 0.15] }); // patch
    for (const s of [-1, 1]) b.box(0.15, 2.3, 0.15, 0x2e241a, { p: [s * 1.45, 1.15, 1.25] });
    // door + green glowing windows
    b.box(0.8, 1.6, 0.06, 0x2e241a, { p: [0.55, 0.8, 1.23] });
    b.add(new THREE.CylinderGeometry(0.25, 0.25, 0.05, 6), 0xffffff, { p: [-0.75, 1.45, 1.22], r: [Math.PI / 2, 0, 0], mat: matEmissive(0x8cff6a, 1.4) });
    b.add(new THREE.TorusGeometry(0.27, 0.05, 3, 6), 0x2e241a, { p: [-0.75, 1.45, 1.25] });
    b.add(new THREE.CylinderGeometry(0.2, 0.2, 0.05, 6), 0xffffff, { p: [1.42, 1.4, 0], r: [0, 0, Math.PI / 2], mat: matEmissive(0x8cff6a, 1.4) });
    // steep sagging roof
    for (const s of [-1, 1]) {
      b.add(new THREE.BoxGeometry(3.6, 0.3, 2.2, 5, 1, 3), 0x5a5634, { p: [0, 2.85, s * 0.72], r: [s * 0.95, 0, 0], bumpy: 0.08, seed: 20 + s, faceColor: mossy(0x5a5634, 0.4, 22 + s) });
    }
    b.add(prism(2.4, 1.15, 0.12), 0x4e3d2c, { p: [1.32, 2.3, 0], r: [0, Math.PI / 2, 0] });
    b.add(prism(2.4, 1.15, 0.12), 0x4e3d2c, { p: [-1.32, 2.3, 0], r: [0, Math.PI / 2, 0] });
    // crooked chimney
    for (let i = 0; i < 4; i++) b.box(0.5 - i * 0.04, 0.45, 0.5 - i * 0.04, pick(r, [P.stone, P.stoneDark]), { p: [-1.0 + i * 0.08, 3.0 + i * 0.42, -0.6], r: [0, i * 0.2, i * 0.08] });
  });
  // cauldron on the deck
  b.add(new THREE.SphereGeometry(0.4, 8, 4, 0, Math.PI * 2, Math.PI / 2, Math.PI / 2), 0x2a2826, { p: [1.4, deckY + 0.5, 1.3], mat: matMetal });
  b.add(new THREE.CylinderGeometry(0.36, 0.36, 0.04, 8), 0xffffff, { p: [1.4, deckY + 0.48, 1.3], mat: matEmissive(0x7dff5a, 1.6) });
  for (let i = 0; i < 3; i++) b.box(0.05, 0.4, 0.05, 0x2a2826, { p: [1.4 + Math.cos(i * 2.1) * 0.3, deckY + 0.2, 1.3 + Math.sin(i * 2.1) * 0.3], mat: matMetal });
  // ladder
  for (const s of [-1, 1]) b.box(0.07, 2.3, 0.07, 0x3a2e22, { p: [0.55 + s * 0.25, deckY / 2, 2.25], r: [0.35, 0, 0] });
  for (let i = 0; i < 5; i++) b.box(0.5, 0.05, 0.05, 0x3a2e22, { p: [0.55, 0.25 + i * 0.35, 2.55 - i * 0.13] });
  // hanging charms & a skull post
  for (let i = 0; i < 4; i++) {
    b.box(0.01, 0.4, 0.01, 0x8a7a5a, { p: [-1.6 + i * 0.4, deckY + 2.3, 1.55] });
    b.add(new THREE.TetrahedronGeometry(0.06, 0), i % 2 ? 0xd6cdb4 : 0x5a3a2a, { p: [-1.6 + i * 0.4, deckY + 2.05, 1.55] });
  }
  b.box(0.08, 1.3, 0.08, 0x2e241a, { p: [-1.9, deckY + 0.65, 1.7] });
  b.box(0.2, 0.2, 0.22, 0xd6cdb4, { p: [-1.9, deckY + 1.4, 1.7] });
  for (const s of [-1, 1]) b.box(0.05, 0.05, 0.02, 0xffffff, { p: [-1.9 + s * 0.05, deckY + 1.42, 1.82], mat: matEmissive(0x8cff6a, 2) });
  return finish(b, 'witch-hut', 4.4, 4.0);
}

export function createDen(): Built {
  setColorSeed(2101);
  const r = rng(2101);
  const b = new ModelBuilder();
  b.aoHeight = 0.8;
  const rock = (x: number, y: number, z: number, sx: number, sy: number, sz: number, s: number) => {
    b.add(new THREE.DodecahedronGeometry(1, 1), P.stone, {
      p: [x, y, z], s: [sx, sy, sz], r: [range(r, -0.3, 0.3), r() * 6, range(r, -0.3, 0.3)], bumpy: 0.18, seed: s,
      faceColor: (_c, n, _f, out) => {
        if (n.y > 0.55 && r() < 0.8) out.set(P.moss).multiplyScalar(0.85 + r() * 0.3);
        else if (n.y < -0.2) out.set(P.stoneDark);
      },
    });
  };
  // dark cave interior
  b.add(new THREE.SphereGeometry(1.6, 8, 4, 0, Math.PI * 2, 0, Math.PI / 2), 0x0e0c0a, { p: [0, 0, -0.2], s: [1, 1.1, 1.2], jitter: 0 });
  // horseshoe of boulders forming the mouth
  rock(-2.2, 1.0, 0.2, 1.4, 1.3, 1.5, 1);
  rock(2.2, 1.0, 0.0, 1.5, 1.4, 1.4, 2);
  rock(0, 2.6, -0.3, 2.6, 1.0, 1.6, 3);
  rock(-1.2, 1.2, -1.8, 2.0, 1.6, 1.5, 4);
  rock(1.4, 1.3, -1.9, 2.0, 1.7, 1.5, 5);
  rock(0, 1.5, -2.6, 2.6, 1.8, 1.4, 6);
  rock(-3.0, 0.4, 1.2, 0.8, 0.6, 0.8, 7);
  rock(3.1, 0.35, 1.0, 0.7, 0.5, 0.6, 8);
  // scattered bones
  const bone = 0xd6cdb4;
  for (let i = 0; i < 9; i++) {
    const x = range(r, -1.8, 1.8), z = range(r, 0.8, 2.6);
    b.add(new THREE.CylinderGeometry(0.03, 0.03, range(r, 0.3, 0.55), 5), bone, { p: [x, 0.04, z], r: [Math.PI / 2, r() * 3, 0] });
    b.add(new THREE.IcosahedronGeometry(0.05, 0), bone, { p: [x + 0.15, 0.04, z] });
  }
  b.box(0.22, 0.16, 0.26, bone, { p: [0.8, 0.08, 1.6], r: [0.2, 0.6, 0] });
  for (let i = 0; i < 4; i++) b.add(new THREE.TorusGeometry(0.22 - i * 0.02, 0.018, 3, 8, Math.PI), bone, { p: [-0.9, 0.02, 1.4 + i * 0.1], r: [0, 0.3, 0] });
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
    b.box(length / n - 0.03, 0.08, Wd + range(r, -0.1, 0.1), pick(r, [P.wood, 0x7a5a3c, 0x5e4a36]), { p: [x, 0.6 + arch(x) + range(r, -0.015, 0.015), range(r, -0.04, 0.04)], r: [0, range(r, -0.02, 0.02), 0] });
  }
  for (const s of [-1, 1]) {
    // stringers
    const segs = 6;
    for (let k = 0; k < segs; k++) {
      const x0 = -length / 2 + (k * length) / segs, x1 = x0 + length / segs;
      const y0 = 0.45 + arch(x0), y1 = 0.45 + arch(x1);
      b.box(length / segs + 0.05, 0.22, 0.2, P.timber, { p: [(x0 + x1) / 2, (y0 + y1) / 2, s * (Wd / 2 - 0.25)], r: [0, 0, Math.atan2(y1 - y0, x1 - x0)] });
      b.box(length / segs + 0.05, 0.1, 0.1, P.timberLight, { p: [(x0 + x1) / 2, (y0 + y1) / 2 + 1.0, s * (Wd / 2 + 0.05)], r: [0, 0, Math.atan2(y1 - y0, x1 - x0)] });
    }
    const posts = Math.max(2, Math.round(length / 2) + 1);
    for (let k = 0; k < posts; k++) {
      const x = -length / 2 + (k * length) / (posts - 1);
      b.box(0.14, 1.15, 0.14, P.timber, { p: [x, 0.6 + arch(x) + 0.5, s * (Wd / 2 + 0.05)] });
    }
    // piles
    for (const x of [-length / 2 + 0.3, 0, length / 2 - 0.3]) {
      if (x === 0 && length < 8) continue;
      b.add(new THREE.CylinderGeometry(0.15, 0.18, 3.0, 6), P.woodDark, { p: [x, 0.5 + arch(x) - 1.5, s * (Wd / 2 - 0.25)] });
    }
  }
  return finish(b, 'bridge', length, Wd + 0.3);
}

export function createSignpost(): Built {
  setColorSeed(2301);
  const b = new ModelBuilder();
  b.box(0.14, 2.3, 0.14, P.woodDark, { p: [0, 1.15, 0] });
  b.add(new THREE.ConeGeometry(0.12, 0.15, 4), P.timber, { p: [0, 2.37, 0], r: [0, Math.PI / 4, 0] });
  const boards: [number, number, number][] = [[1.95, 0.3, 1], [1.62, -0.9, -1], [1.3, 1.9, 1]];
  for (const [y, rot, dir] of boards) {
    b.within(placeY(0, y, 0, rot), () => {
      b.box(0.85, 0.22, 0.05, P.wood, { p: [dir * 0.47, 0, 0.08] });
      b.add(prism(0.22, 0.14, 0.05), P.wood, { p: [dir * 0.96, 0, 0.08], r: [0, 0, -dir * Math.PI / 2] });
      for (const z of [0.108, 0.052]) b.box(0.5, 0.03, 0.005, 0x2a2018, { p: [dir * 0.45, 0, z], jitter: 0 });
    });
  }
  return finish(b, 'signpost', 0.3, 0.3);
}

export function createHayBale(): Built {
  setColorSeed(2401);
  const b = new ModelBuilder();
  b.add(new THREE.BoxGeometry(1.2, 0.6, 0.7, 3, 2, 2), P.straw, { p: [0, 0.3, 0], bumpy: 0.035, seed: 3, jitter: 0.08 });
  for (const x of [-0.3, 0.3]) b.box(0.03, 0.62, 0.72, 0x6a5a3a, { p: [x, 0.3, 0] });
  b.add(new THREE.BoxGeometry(1.0, 0.5, 0.6, 3, 2, 2), 0xa88f50, { p: [0.1, 0.85, 0], r: [0, 0.35, 0], bumpy: 0.03, seed: 4, jitter: 0.08 });
  for (let i = 0; i < 5; i++) b.box(0.25, 0.02, 0.02, 0xc4ab68, { p: [-0.55 + i * 0.25, 0.02, 0.45 + (i % 2) * 0.1], r: [0, i, 0] });
  return finish(b, 'haybale', 1.2, 0.8);
}

export function createBarrel(): Built {
  setColorSeed(2501);
  const b = new ModelBuilder();
  b.aoHeight = 0.3;
  const pts: THREE.Vector2[] = [];
  for (let i = 0; i <= 6; i++) {
    const t = i / 6;
    pts.push(new THREE.Vector2(0.34 + Math.sin(t * Math.PI) * 0.06, t * 0.95));
  }
  b.add(new THREE.LatheGeometry(pts, 10), P.wood, { faceColor: (_c, _n, f, out) => { if (Math.floor(f / 12) % 2) out.multiplyScalar(0.86); } });
  b.add(new THREE.CylinderGeometry(0.34, 0.34, 0.02, 10), 0x5a3e28, { p: [0, 0.94, 0] });
  for (const y of [0.12, 0.83]) b.add(new THREE.CylinderGeometry(0.37, 0.37, 0.05, 10, 1, true), P.iron, { p: [y < 0.5 ? 0 : 0, y, 0], mat: matMetal });
  for (const y of [0.33, 0.62]) b.add(new THREE.CylinderGeometry(0.405, 0.405, 0.05, 10, 1, true), P.iron, { p: [0, y, 0], mat: matMetal });
  return finish(b, 'barrel', 0.8, 0.8);
}

export function createCrate(): Built {
  setColorSeed(2601);
  const b = new ModelBuilder();
  b.aoHeight = 0.3;
  const S = 0.85;
  b.add(new THREE.BoxGeometry(S, S, S, 3, 3, 3), 0x8a6a44, { p: [0, S / 2, 0], group: 6, jitter: 0.08 });
  const e = 0.08;
  for (const [x, z] of [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const) b.box(e, S + 0.01, e, P.woodDark, { p: [x * (S / 2 - e / 2 + 0.01), S / 2, z * (S / 2 - e / 2 + 0.01)] });
  for (const y of [e / 2, S - e / 2]) {
    for (const z of [-1, 1]) b.box(S, e, e, P.woodDark, { p: [0, y, z * (S / 2 - e / 2 + 0.01)] });
    for (const x of [-1, 1]) b.box(e, e, S, P.woodDark, { p: [x * (S / 2 - e / 2 + 0.01), y, 0] });
  }
  for (const z of [-1, 1]) b.box(0.07, S * 1.25, 0.03, P.woodDark, { p: [0, S / 2, z * (S / 2 + 0.01)], r: [0, 0, Math.PI / 4] });
  return finish(b, 'crate', S, S);
}

export function createCart(): Built {
  setColorSeed(2701);
  const b = new ModelBuilder();
  const bedY = 0.72;
  b.box(1.3, 0.1, 2.1, P.wood, { p: [0, bedY, 0], faceColor: (c, _n, _f, out) => { out.multiplyScalar(Math.floor(c.x * 5) % 2 ? 0.88 : 1); } });
  for (const s of [-1, 1]) b.box(0.06, 0.4, 2.1, P.woodDark, { p: [s * 0.65, bedY + 0.22, 0] });
  b.box(1.3, 0.4, 0.06, P.woodDark, { p: [0, bedY + 0.22, -1.05] });
  b.box(1.3, 0.3, 0.06, P.woodDark, { p: [0, bedY + 0.17, 1.05] });
  b.add(new THREE.CylinderGeometry(0.05, 0.05, 1.7, 6), P.iron, { p: [0, 0.55, -0.1], r: [0, 0, Math.PI / 2], mat: matMetal });
  for (const s of [-1, 1]) {
    const x = s * 0.82;
    b.add(new THREE.TorusGeometry(0.52, 0.045, 4, 12), P.iron, { p: [x, 0.55, -0.1], r: [0, Math.PI / 2, 0], mat: matMetal });
    b.add(new THREE.TorusGeometry(0.47, 0.04, 4, 12), P.woodDark, { p: [x, 0.55, -0.1], r: [0, Math.PI / 2, 0] });
    b.add(new THREE.CylinderGeometry(0.1, 0.1, 0.16, 8), P.woodDark, { p: [x, 0.55, -0.1], r: [0, 0, Math.PI / 2] });
    for (let k = 0; k < 4; k++) b.box(0.04, 0.92, 0.05, P.wood, { p: [x, 0.55, -0.1], r: [(k * Math.PI) / 4, 0, 0] });
    // shafts resting on the ground
    b.box(0.08, 0.08, 2.2, P.wood, { p: [s * 0.45, 0.42, 1.95], r: [0.32, 0, 0] });
  }
  // cargo
  b.add(new THREE.IcosahedronGeometry(0.28, 1), 0xa89068, { p: [-0.25, bedY + 0.3, -0.5], s: [1, 0.8, 1.2], bumpy: 0.04 });
  b.add(new THREE.IcosahedronGeometry(0.26, 1), 0x9a8058, { p: [0.28, bedY + 0.28, -0.6], s: [1, 0.8, 1.1], bumpy: 0.04, seed: 2 });
  b.add(new THREE.CylinderGeometry(0.22, 0.2, 0.55, 9), P.wood, { p: [0.2, bedY + 0.33, 0.4] });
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
