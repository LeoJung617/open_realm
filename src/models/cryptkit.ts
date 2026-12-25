// Underground kit: the pieces every dungeon is assembled from by game/dungeon.ts (see build() there).
//
// Conventions (the same as the runtime's stand-in kit):
//  - floor tiles: 4 x 4 m, centred on the cell, top at y = 0, valid under any quarter turn
//  - wall: 4 m wide, `wallHeight` tall, centred on x = 0, face at z = 0 looking +z. Recesses go back
//    to z = -0.5 (inside the rock); plinths, pilasters and frames stand up to 0.4 m in front
//  - props stand on y = 0; the sconce and the stairs have their back on z = 0 and reach out toward +z
// Underground there is no sky light: only torches, the lantern and the pale light of the way out.
// So shapes are bold, depth steps are 20 cm or more (those get a dark rim from the outline pass),
// value steps are baked, and walls darken toward the top so they rise into the dark instead of ending.
import * as THREE from 'three';
import type { CryptKit } from '../game/dungeon';
import type { Built } from './structures';
import { matCloth, matStandard, mergeColored, setColorSeed } from './materials';
import { ModelBuilder, blob, fixWinding, lathe, noise3, pick, placeY, range, rng, shadeFaces, taperBox } from './util';
import {
  C, addBone, addCandle, addRibs, addRubble, addRune, addSkull, bar, barX, beam, box, cbox, chunk, column as ringColumn,
  createCacheChest, iron, mixHex, moundGeo, pole, propMaterials, rockGeo, stone, tatter, tone, wood, type ShadeOpts,
} from './props';

export type CryptTheme = 'crypt' | 'sunken' | 'frost' | 'barrow';

interface Th {
  /** wall block greys, close in value */
  walls: readonly number[];
  /** plinths, sills, pilasters: the paler dressed stone */
  trim: number;
  /** the back of a recess, and the joints behind the blocks */
  back: number; joint: number;
  floor: readonly number[];
  sh: ShadeOpts;
  /** glow that matches the colour of the theme's flames */
  ember: THREE.Material;
  wood: number;
}

const TH: Record<CryptTheme, Th> = {
  crypt: { walls: [0x6a696e, 0x5f5e64, 0x74737a, 0x58575d], trim: 0x8e8c8e, back: 0x1c1b1f, joint: 0x100f12, floor: [0x55545a, 0x4b4a50, 0x605f66], sh: {}, ember: propMaterials.ember, wood: 0x3e3229 },
  sunken: { walls: [0x44534a, 0x3a4840, 0x4e5e52, 0x333f38], trim: 0x64745e, back: 0x111815, joint: 0x0a100e, floor: [0x38443c, 0x2f3a34, 0x424f44], sh: { moss: 1, mossCol: 0x4f6e2a }, ember: propMaterials.wisp, wood: 0x2c2a22 },
  frost: { walls: [0x5c6c7e, 0x526274, 0x6a7c90, 0x4a5a6c], trim: 0x90a8be, back: 0x151b25, joint: 0x0c1017, floor: [0x4e5c6c, 0x445262, 0x5a6a7c], sh: { rime: 1 }, ember: propMaterials.ghost, wood: 0x3a3836 },
  barrow: { walls: [0x62584a, 0x554c40, 0x6e6454, 0x4a4238], trim: 0x7e725e, back: 0x16120e, joint: 0x0f0c09, floor: [0x3c3026, 0x44372b, 0x352a21], sh: {}, ember: propMaterials.ember, wood: 0x3c2e22 },
};

const H = 4.5;
const SLIME = 0x5c7c2c, ICE = 0xb4d2ea;

/** Walls and tall props darken toward the top (they rise into the dark) and at the damp foot. */
function fadeGeo<T extends THREE.BufferGeometry>(g: T, foot = 0.5): T {
  return shadeFaces(g, (c) => (c.y < foot ? 0.62 + (0.38 * Math.max(0, c.y)) / foot : c.y > 2.7 ? Math.max(0.16, 1 - (c.y - 2.7) * 0.5) : 1));
}

function built(b: ModelBuilder, name: string, w: number, d: number, fade = false): Built {
  const object = b.build(name);
  if (fade) for (const m of object.children) if ((m as THREE.Mesh).material === matStandard) fadeGeo((m as THREE.Mesh).geometry);
  return { object, footprint: { w, d } };
}

function anchor(parent: THREE.Object3D, name: string, x: number, y: number, z: number): THREE.Object3D {
  const a = new THREE.Object3D();
  a.name = name;
  a.position.set(x, y, z);
  parent.add(a);
  return a;
}

/** Convex outline in the xz plane extruded from y0 to y1, with caps. */
function prismY(pts: [number, number][], y0: number, y1: number): THREE.BufferGeometry {
  const arr: number[] = [];
  const n = pts.length;
  let cx = 0, cz = 0;
  for (const [x, z] of pts) { cx += x / n; cz += z / n; }
  for (let i = 0; i < n; i++) {
    const [xa, za] = pts[i], [xb, zb] = pts[(i + 1) % n];
    arr.push(xa, y0, za, xb, y0, zb, xb, y1, zb, xa, y0, za, xb, y1, zb, xa, y1, za);
    arr.push(cx, y1, cz, xa, y1, za, xb, y1, zb);
    arr.push(cx, y0, cz, xb, y0, zb, xa, y0, za);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(arr, 3));
  fixWinding(g, new THREE.Vector3(cx, (y0 + y1) / 2, cz));
  g.computeVertexNormals();
  return g;
}

// ------------------------------------------------------------------ walls of dressed stone

/** x0, x1, y0, y1 on the wall face */
type Hole = [number, number, number, number];
/** x0, x1, y, z: an underside things hang from */
type Ledge = [number, number, number, number];

/** Dark surface behind the blocks (what shows in the joints), left open where a recess goes in. */
function backing(b: ModelBuilder, th: Th, holes: Hole[]): void {
  const xs = [...new Set([-2, 2, ...holes.flatMap((h) => [h[0], h[1]])])].sort((a, c) => a - c);
  const ys = [...new Set([0, H, ...holes.flatMap((h) => [h[2], h[3]])])].sort((a, c) => a - c);
  for (let i = 0; i < xs.length - 1; i++) for (let j = 0; j < ys.length - 1; j++) {
    const xc = (xs[i] + xs[i + 1]) / 2, yc = (ys[j] + ys[j + 1]) / 2;
    if (holes.some(([x0, x1, y0, y1]) => xc > x0 && xc < x1 && yc > y0 && yc < y1)) continue;
    b.add(new THREE.PlaneGeometry(xs[i + 1] - xs[i], ys[j + 1] - ys[j]), th.joint, { p: [xc, yc, -0.17], jitter: 0 });
  }
}

/** Courses of blocks in running bond, their fronts on z = 0 give or take 3 cm, clipped at the cuts. */
function blocks(b: ModelBuilder, th: Th, r: () => number, sh: ShadeOpts, cuts: Hole[], gone: (x: number, y: number) => boolean): void {
  const bw = 0.8, bh = 0.45, y0 = 0.55, y1 = 3.7;
  for (let j = 0; y0 + j * bh < y1 - 0.01; j++) {
    const yc = y0 + (j + 0.5) * bh;
    let x = -2 - (j % 2 ? bw / 2 : 0);
    while (x < 2 - 0.01) {
      let xa = Math.max(x, -2), xb = Math.min(x + bw, 2);
      x += bw;
      for (const [hx0, hx1, hy0, hy1] of cuts) {
        if (yc < hy0 || yc > hy1 || xb <= hx0 || xa >= hx1) continue;
        if (xa < hx0 - 0.01) xb = hx0; else if (xb > hx1 + 0.01) xa = hx1; else xb = xa;
      }
      if (xb - xa < 0.12 || gone((xa + xb) / 2, yc)) continue;
      const k = r();
      const f = k < 0.1 ? 0.72 : k > 0.9 ? 1.22 : range(r, 0.93, 1.07);
      stone(b, box(xb - xa - 0.05, bh - 0.05, 0.2), tone(pick(r, th.walls), f), { p: [(xa + xb) / 2, yc, -0.1 + range(r, -0.035, 0.03)], jitter: 0.03 }, sh);
    }
  }
}

/** The five inner faces of a recess. */
function recess(b: ModelBuilder, th: Th, [x0, x1, y0, y1]: Hole, depth = 0.5): void {
  const w = x1 - x0, h = y1 - y0, xc = (x0 + x1) / 2, yc = (y0 + y1) / 2;
  b.add(new THREE.PlaneGeometry(w, h), th.back, { p: [xc, yc, -depth], jitter: 0.05 });
  b.add(new THREE.PlaneGeometry(depth, h).rotateY(Math.PI / 2), tone(th.back, 1.7), { p: [x0, yc, -depth / 2], jitter: 0 });
  b.add(new THREE.PlaneGeometry(depth, h).rotateY(-Math.PI / 2), tone(th.back, 1.7), { p: [x1, yc, -depth / 2], jitter: 0 });
  b.add(new THREE.PlaneGeometry(w, depth).rotateX(-Math.PI / 2), tone(th.walls[3], 0.8), { p: [xc, y0, -depth / 2], jitter: 0 });
  b.add(new THREE.PlaneGeometry(w, depth).rotateX(Math.PI / 2), th.back, { p: [xc, y1, -depth / 2], jitter: 0 });
}

/** Icicles (frost) or slime (sunken) hanging from every ledge. */
function hang(b: ModelBuilder, t: CryptTheme, r: () => number, ledges: Ledge[]): void {
  for (const [x0, x1, y, z] of ledges) {
    if (t === 'frost') {
      for (let i = 0, n = Math.round((x1 - x0) * 1.5); i < n; i++) {
        const len = range(r, 0.22, 0.75);
        b.add(new THREE.ConeGeometry(range(r, 0.05, 0.08), len, 4).rotateX(Math.PI), ICE, { p: [range(r, x0 + 0.1, x1 - 0.1), y - len / 2, z + range(r, -0.03, 0.06)], jitter: 0.08 });
      }
    } else if (t === 'sunken') {
      for (let i = 0, n = Math.round((x1 - x0) * 0.9); i < n; i++) {
        const len = range(r, 0.3, 1.2), x = range(r, x0 + 0.1, x1 - 0.1), col = tone(SLIME, range(r, 0.7, 1.15));
        b.add(box(0.09, len, 0.05), col, { p: [x, y - len / 2, z + 0.02], jitter: 0.05 });
        b.add(new THREE.OctahedronGeometry(0.075, 0), col, { p: [x, y - len, z + 0.02], s: [1, 1.4, 0.6], jitter: 0 });
      }
    }
  }
}

const JARS: [number, number][][] = [
  [[0.1, 0], [0.2, 0.08], [0.24, 0.3], [0.17, 0.5], [0.1, 0.58], [0.14, 0.66], [0.11, 0.68]],
  [[0.12, 0], [0.22, 0.1], [0.2, 0.3], [0.12, 0.42], [0.15, 0.48], [0.12, 0.5]],
  [[0.08, 0], [0.15, 0.12], [0.19, 0.42], [0.13, 0.66], [0.07, 0.78], [0.1, 0.86], [0.08, 0.88]],
];

/** A funerary jar standing on y = 0 of the frame `m`: glazed, with one dark band and a dark mouth. */
function jar(b: ModelBuilder, kind: number, col: number, m: THREE.Matrix4): void {
  const p = JARS[((kind % 3) + 3) % 3], top = p[p.length - 1];
  const g = lathe(p, 7);
  // band and glaze are painted in the jar's own space, before it is placed
  const body = new ModelBuilder();
  body.aoHeight = 0;
  body.add(g, col, { jitter: 0.05, faceColor: (c, _n, _f, out) => { const v = c.y / top[1]; out.multiplyScalar(v > 0.42 && v < 0.56 ? 0.5 : 0.8 + 0.35 * v); } });
  body.add(new THREE.CylinderGeometry(top[0], top[0], 0.03, 7), tone(col, 0.35), { p: [0, top[1] - 0.01, 0], jitter: 0 });
  b.addColored(body.buildGeometry().applyMatrix4(b.frame ? b.frame.clone().multiply(m) : m), matStandard);
}

type WallKind = 'plain' | 'ring' | 'pilaster' | 'niche' | 'urn' | 'loculi' | 'breach';

function masonryWall(t: CryptTheme, kind: WallKind, seed: number): THREE.BufferGeometry {
  const th = TH[t];
  setColorSeed(seed + 7100);
  const r = rng(seed * 97 + 5);
  const b = new ModelBuilder();
  b.aoHeight = 0;
  const sh: ShadeOpts = { damp: 0, ...th.sh, seed };
  const holes: Hole[] = kind === 'niche' || kind === 'urn' ? [[-0.8, 0.8, 1.0, 2.8]] : kind === 'loculi' ? [[-1.4, 1.4, 1.0, 1.9], [-1.4, 1.4, 2.35, 3.25]] : [];
  const cover: Hole[] = kind === 'pilaster' ? [[-0.3, 0.3, 0, H]] : [];
  const bx = range(r, -0.9, 0.9);
  const gone = kind === 'breach'
    ? (x: number, y: number) => ((x - bx) / 1.0) ** 2 + ((y - 1.9) / 0.85) ** 2 < 0.7 + noise3(x * 2, y * 2, seed, seed) * 0.6
    : () => r() < 0.03;
  backing(b, th, holes);
  blocks(b, th, r, sh, [...holes, ...cover], gone);
  // the band the dark swallows, and the string course under it
  stone(b, box(4, H - 3.9, 0.2), tone(th.walls[3], 0.9), { p: [0, (H + 3.9) / 2, -0.1], jitter: 0.03 }, sh);
  stone(b, box(4, 0.2, 0.42), th.trim, { p: [0, 3.8, 0.01], jitter: 0.03 }, sh);
  // plinth: three stones with a sloped top
  const px = [-2, range(r, -0.95, -0.45), range(r, 0.45, 0.95), 2];
  for (let i = 0; i < 3; i++) {
    const w = px[i + 1] - px[i] - 0.04, xc = (px[i] + px[i + 1]) / 2, col = tone(th.trim, range(r, 0.78, 0.95));
    stone(b, box(w, 0.4, 0.44), col, { p: [xc, 0.2, 0.02], jitter: 0.03 }, sh);
    stone(b, taperBox(w, 0.44, w, 0.24, 0.15, 0, -0.1), col, { p: [xc, 0.4, 0.02], jitter: 0.03 }, sh);
  }
  const ledges: Ledge[] = [[-2, 2, 3.7, 0.12]];

  if (kind === 'ring') {
    // an iron ring, a length of chain and an open manacle
    const x = range(r, -1.1, 1.1);
    iron(b, cbox(0.18, 0.18, 0.1, 0.02), { p: [x, 2.2, 0.05] }, 0x2c2a28);
    iron(b, new THREE.TorusGeometry(0.15, 0.036, 4, 8), { p: [x, 2.02, 0.12] }, 0x3a3734);
    for (let i = 0; i < 5; i++) iron(b, cbox(0.075, 0.16, 0.04, 0.012), { p: [x, 1.8 - i * 0.12, 0.12], r: [0, i % 2 ? Math.PI / 2 : 0, 0] }, i % 2 ? 0x45423e : 0x2c2a28);
    iron(b, new THREE.TorusGeometry(0.09, 0.032, 4, 7, Math.PI * 1.5), { p: [x, 1.16, 0.12], r: [0, 0, 0.6] }, mixHex(C.iron, C.rust, 0.5));
  } else if (kind === 'pilaster') {
    stone(b, box(0.86, 0.55, 0.6), tone(th.trim, 0.85), { p: [0, 0.275, 0.1], jitter: 0.03 }, sh);
    stone(b, chunk(0.8, 0.34, 0.56, seed + 1, 0.02), th.trim, { p: [0, 0.72, 0.08] }, sh);
    stone(b, box(0.6, 2.66, 0.46), tone(th.trim, 0.92), { p: [0, 2.22, 0.03], jitter: 0.03 }, sh);
    stone(b, chunk(0.84, 0.3, 0.56, seed + 2, 0.02), th.trim, { p: [0, 3.55, 0.08] }, sh);
    for (const s of [-1, 1]) b.add(box(0.08, 2.2, 0.02), tone(th.walls[3], 0.55), { p: [s * 0.13, 2.2, 0.262], jitter: 0 });
  } else if (kind === 'niche' || kind === 'urn') {
    const [x0, x1, y0, y1] = holes[0];
    recess(b, th, holes[0]);
    stone(b, chunk(2.1, 0.18, 0.5, seed + 1, 0.02), th.trim, { p: [0, y0 - 0.09, 0.03] }, sh);
    for (const s of [-1, 1]) stone(b, box(0.24, y1 - y0, 0.38), tone(th.trim, 0.9), { p: [s * (x1 + 0.12), (y0 + y1) / 2, 0.03], jitter: 0.03 }, sh);
    stone(b, taperBox(2.3, 0.42, 0.5, 0.42, 0.55), th.trim, { p: [0, y1, 0.03], jitter: 0.03 }, sh);
    ledges.push([x0, x1, y1, -0.1]);
    if (kind === 'niche') {
      // three of the family, and the stub of the candle someone last lit for them
      for (const [x, ry] of [[-0.45, 0.25], [0.02, -0.1], [0.47, -0.3]]) addSkull(b, placeY(x, y0, -0.2, ry), 1.15, true, pick(r, [C.bone, C.boneOld]));
      addCandle(b, -0.22, y0, -0.02, 0.18, false);
    } else {
      jar(b, 2, pick(r, [C.clay, 0x8a7a62, 0x4a3c34]), placeY(0, y0, -0.24).scale(new THREE.Vector3(1.5, 1.5, 1.5)));
      addCandle(b, -0.5, y0, -0.1, 0.24, false);
      addCandle(b, 0.52, y0, -0.16, 0.14, false);
    }
  } else if (kind === 'loculi') {
    holes.forEach((hole, i) => {
      recess(b, th, hole);
      stone(b, chunk(3.1, 0.16, 0.5, seed + i, 0.02), th.trim, { p: [0, hole[2] - 0.08, 0.03] }, sh);
      ledges.push([hole[0], hole[1], hole[3], -0.1]);
    });
    // below: someone in a shroud, bound with cord. Above: a sealed half, and loose bones
    b.add(blob(0.3, { detail: 1, amp: 0.16, seed, scale: [3.4, 0.62, 0.6] }), C.rag, { p: [0.15, 1.2, -0.25], surf: 'cloth', jitter: 0.08, faceColor: (_c, n, _f, out) => { out.multiplyScalar(n.y > 0.3 ? 1.15 : 0.7); } });
    for (const x of [-0.5, 0.15, 0.8]) b.add(box(0.05, 0.42, 0.4), tone(C.rope, 0.6), { p: [x, 1.2, -0.25], jitter: 0 });
    addSkull(b, placeY(-1.08, 1.0, -0.22, 0.4), 1.1, true, C.boneOld);
    stone(b, chunk(1.45, 0.86, 0.14, seed + 9, 0.03), tone(th.trim, 0.8), { p: [-0.66, 2.78, -0.07], r: [0.06, 0, 0.02] }, sh);
    b.within(new THREE.Matrix4().makeTranslation(-0.66, 2.56, 0.0), () => addRune(b, seed % 9, 0.44, matStandard, 0.18, 0.012, th.joint));
    addBone(b, placeY(0.5, 2.35, -0.2, 0.5), 0.5, 1.2, C.boneOld);
    addBone(b, placeY(0.85, 2.35, -0.3, -0.9), 0.4, 1.2, C.bone);
    addSkull(b, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0, -0.4, 1.3)).setPosition(1.05, 2.42, -0.18), 1.05, true, C.bone);
  } else if (kind === 'breach') {
    // what came through: earth (crypt), black seep (sunken), ice (frost)
    if (t === 'frost') b.add(blob(0.55, { detail: 1, amp: 0.25, seed, scale: [1.3, 1.0, 0.5] }), 0x9fc4dd, { p: [bx, 1.7, -0.05], jitter: 0.06, faceColor: (_c, n, _f, out) => { out.multiplyScalar(n.y > 0.3 ? 1.25 : n.y < -0.3 ? 0.7 : 1); } });
    else b.add(blob(0.6, { detail: 1, amp: 0.3, seed, scale: [1.3, 0.9, 0.4] }), t === 'sunken' ? 0x1c2a22 : 0x2c231b, { p: [bx, 1.6, -0.12], surf: 'dirt', jitter: 0.1 });
    addRubble(b, 4, bx, 0.45, 0.7, 0.2, seed, th.walls, [0.25, 0.42], { moss: 0, ...th.sh });
  }
  hang(b, t, r, ledges);
  return fadeGeo(b.buildGeometry(), t === 'sunken' ? 1.3 : 0.5);
}

// ------------------------------------------------------------------ walls of the barrow: boulders, earth, timber

type BarrowKind = 'plain' | 'post' | 'cist' | 'carved';

function barrowWall(kind: BarrowKind, seed: number): THREE.BufferGeometry {
  const th = TH.barrow;
  setColorSeed(seed + 7300);
  const r = rng(seed * 89 + 7);
  const b = new ModelBuilder();
  b.aoHeight = 0;
  const sh: ShadeOpts = { damp: 0, seed };
  b.add(new THREE.PlaneGeometry(4, H), 0x1c1611, { p: [0, H / 2, -0.3], surf: 'dirt', jitter: 0.06 });
  // three upright slabs
  const xs = [-2, -0.72 + range(r, -0.12, 0.12), 0.68 + range(r, -0.12, 0.12), 2];
  const tops = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const w = xs[i + 1] - xs[i] - 0.07, xc = (xs[i] + xs[i + 1]) / 2;
    if (kind === 'cist' && i === 1) { tops[i] = 1.5; continue; }
    const h = tops[i] = range(r, 2.3, 3.0), lean = range(r, -0.06, 0.06);
    const g = ringColumn([{ y: -0.05, rx: w / 2, rz: 0.3 }, { y: h * 0.4, rx: (w / 2) * 1.03, rz: 0.3, ox: lean * 0.4 }, { y: h * 0.8, rx: (w / 2) * 0.92, rz: 0.25, ox: lean * 0.8 }, { y: h, rx: (w / 2) * 0.6, rz: 0.17, ox: lean }], 6, 0.06, seed * 7 + i);
    stone(b, g, tone(pick(r, th.walls), range(r, 0.85, 1.18)), { p: [xc, 0, -0.1], jitter: 0.07 }, { ...sh, lichen: 0.5 });
    if (kind === 'carved' && i === 1) {
      // marks older than the kingdom
      for (const [y, s] of [[0.75, 0.46], [1.4, 0.4]]) b.within(new THREE.Matrix4().makeTranslation(xc, y, 0.2), () => addRune(b, seed + Math.round(y * 3), s, matStandard, 0.2, 0.01, 0x15110d));
    }
  }
  // dry-stone packing above the slabs, up to the roof beam
  for (let j = 0; j < 8; j++) {
    const y = 1.45 + j * 0.29;
    let x = -2 - (j % 2 ? 0.3 : 0);
    while (x < 2 - 0.01) {
      const w = range(r, 0.5, 0.95), xa = Math.max(x, -2), xb = Math.min(x + w, 2);
      x += w;
      if (xb - xa < 0.15) continue;
      const xc = (xa + xb) / 2, i = xc < xs[1] ? 0 : xc < xs[2] ? 1 : 2;
      if (y + 0.2 < tops[i]) continue;
      const k = r();
      stone(b, box(xb - xa - 0.04, 0.25, 0.3), tone(pick(r, th.walls), k < 0.12 ? 0.7 : k > 0.88 ? 1.22 : range(r, 0.9, 1.08)), { p: [xc, y + 0.145, -0.14 + range(r, -0.04, 0.04)], r: [0, 0, range(r, -0.03, 0.03)], jitter: 0.04 }, sh);
    }
  }
  wood(b, barX(4, 0.36, 0.42, 0.06), th.wood, { p: [0, 3.95, 0.04] }, { damp: 0 });
  b.add(box(4, H - 4.13, 0.24), 0x241c15, { p: [0, (H + 4.13) / 2, -0.1], surf: 'dirt', jitter: 0.06 });
  for (let i = 0; i < 6; i++) {
    const len = range(r, 0.35, 1.3);
    b.add(box(0.05, len, 0.045), pick(r, [0x5a4a34, 0x6e5c42, 0x40342a]), { p: [range(r, -1.9, 1.9), 3.78 - len / 2, range(r, 0.02, 0.2)], r: [0, 0, range(r, -0.12, 0.12)], jitter: 0.05 });
  }
  // earth bank at the foot
  b.add(taperBox(4, 0.7, 4, 0.2, 0.34, 0, -0.25), 0x32281e, { p: [0, 0, 0.1], surf: 'dirt', jitter: 0.1 });
  if (kind === 'post') {
    const x = range(r, -1.3, 1.3);
    wood(b, pole([x, 0, 0.36], [x + range(r, -0.08, 0.08), 3.78, 0.3], 0.18, 0.15, 7), tone(th.wood, 1.2), { surf: 'bark' }, { damp: 0.4 });
    wood(b, beam([x - 0.75, 3.6, 0.3], [x - 0.08, 2.75, 0.32], 0.14, 0.14, 0.03), th.wood, {}, { damp: 0 });
    stone(b, chunk(0.6, 0.2, 0.55, seed, 0.04), th.walls[2], { p: [x, 0.08, 0.38] }, sh);
  } else if (kind === 'cist') {
    const x0 = xs[1] + 0.05, x1 = xs[2] - 0.05;
    recess(b, th, [x0 + 0.25, x1 - 0.25, 0.3, 1.18]);
    for (const x of [x0 + 0.13, x1 - 0.13]) stone(b, chunk(0.3, 1.25, 0.5, seed + Math.round(x * 9), 0.05), th.walls[2], { p: [x, 0.6, -0.02] }, sh);
    stone(b, chunk(x1 - x0 + 0.3, 0.32, 0.62, seed + 3, 0.06), th.trim, { p: [(x0 + x1) / 2, 1.36, 0.03] }, sh);
    addSkull(b, placeY((x0 + x1) / 2 - 0.2, 0.3, -0.2, 0.3), 1.15, true, C.boneOld);
    jar(b, 1, 0x5a4636, placeY((x0 + x1) / 2 + 0.28, 0.3, -0.24));
  }
  return fadeGeo(b.buildGeometry());
}

// ------------------------------------------------------------------ floors

function floorGeo(t: CryptTheme, kind: number, seed: number): THREE.BufferGeometry {
  const th = TH[t];
  setColorSeed(seed + 7500);
  const r = rng(seed * 61 + 3);
  const b = new ModelBuilder();
  b.aoHeight = 0;
  const sh: ShadeOpts = { damp: 0, top: 1, seed };
  const flat = (g: THREE.BufferGeometry) => g.rotateX(-Math.PI / 2);
  if (t === 'barrow') {
    // trodden earth with a few flat stones pressed into it
    const g = new THREE.PlaneGeometry(4, 4, 4, 4);
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) if (Math.abs(pos.getX(i)) < 1.9 && Math.abs(pos.getY(i)) < 1.9) pos.setZ(i, -range(r, 0, 0.06));
    b.add(flat(g), pick(r, th.floor), { surf: 'dirt', jitter: 0.12, group: 2 });
    for (let i = 0, n = 2 + kind; i < n; i++) {
      const s = range(r, 0.45, 0.95);
      stone(b, rockGeo(seed + i, 0), tone(pick(r, th.walls), range(r, 0.5, 0.78)), { p: [range(r, -1.4, 1.4), -0.02, range(r, -1.4, 1.4)], s: [s * 0.62, 0.07, s * range(r, 0.36, 0.5)], r: [0, r() * 6, 0] }, sh);
    }
    if (kind === 3) for (let i = 0; i < 2; i++) b.add(pole([range(r, -1.7, -0.5), 0.0, range(r, -1.5, 1.5)], [range(r, 0.5, 1.7), 0.0, range(r, -1.5, 1.5)], 0.045, 0.03, 4), 0x4a3a28, { surf: 'bark', jitter: 0.06 });
    return b.buildGeometry();
  }
  b.add(flat(new THREE.PlaneGeometry(4, 4)), th.joint, { p: [0, -0.04, 0], jitter: 0 });
  const n = kind === 1 ? 2 : kind === 2 ? 4 : 3;
  const cuts = (k: number) => { const a = [-2]; for (let i = 1; i < k; i++) a.push(-2 + (4 * i) / k + range(r, -0.22, 0.22)); a.push(2); return a; };
  const xs = cuts(n);
  for (let i = 0; i < n; i++) {
    const zs = cuts(kind === 2 ? 3 : n); // every strip has its own joints: a running bond
    for (let j = 0; j < zs.length - 1; j++) {
      const w = xs[i + 1] - xs[i], d = zs[j + 1] - zs[j], xc = (xs[i] + xs[i + 1]) / 2, zc = (zs[j] + zs[j + 1]) / 2;
      if (kind === 2 && i === 1 && j === 1) {
        // a slab has gone: packed earth and its last bits
        b.add(flat(new THREE.PlaneGeometry(w, d)), 0x241d18, { p: [xc, -0.035, zc], surf: 'dirt', jitter: 0.08 });
        for (let k = 0; k < 3; k++) stone(b, chunk(0.24, 0.12, 0.18, seed + k, 0.03), th.floor[k % 3], { p: [xc + range(r, -0.3, 0.3), 0.0, zc + range(r, -0.3, 0.3)], r: [0, r() * 6, 0.3] }, sh);
        continue;
      }
      const k = r();
      const f = k < 0.12 ? 0.74 : k > 0.88 ? 1.2 : range(r, 0.92, 1.08);
      stone(b, box(w - 0.07, 0.1, d - 0.07), tone(pick(r, th.floor), f), { p: [xc, -0.05 - range(r, 0, 0.02), zc], jitter: 0.04 }, sh);
    }
  }
  if (kind === 3) {
    const x = range(r, -0.6, 0.6), z = range(r, -0.6, 0.6);
    if (t === 'sunken') {
      // standing black water with two glints
      b.add(flat(new THREE.CircleGeometry(1, 9)), 0x0a1110, { p: [x, 0.004, z], s: [range(r, 0.9, 1.3), 1, range(r, 0.7, 1.0)], r: [0, r() * 3, 0], jitter: 0 });
      for (let i = 0; i < 2; i++) b.add(box(range(r, 0.25, 0.4), 0.004, 0.05), 0x5a7a56, { p: [x + range(r, -0.4, 0.4), 0.008, z + range(r, -0.3, 0.3)], jitter: 0 });
      b.add(blob(0.3, { detail: 0, amp: 0.3, seed }), SLIME, { p: [x + 1.0, 0, z - 0.6], s: [1.3, 0.16, 1], jitter: 0.1 });
    } else if (t === 'frost') {
      // a sheet of ice, cracked
      b.add(flat(new THREE.CircleGeometry(1, 8)), 0x8fb4cf, { p: [x, 0.004, z], s: [range(r, 0.9, 1.3), 1, range(r, 0.8, 1.1)], r: [0, r() * 3, 0], jitter: 0.04 });
      for (let i = 0; i < 3; i++) b.add(box(range(r, 0.3, 0.6), 0.004, 0.04), 0xdfeaf2, { p: [x + range(r, -0.4, 0.4), 0.008, z + range(r, -0.4, 0.4)], r: [0, r() * 3, 0], jitter: 0 });
    } else {
      // an old dark stain and what was dropped in it
      b.add(flat(new THREE.CircleGeometry(0.8, 8)), 0x1a1618, { p: [x, 0.004, z], s: [1.2, 1, 0.8], r: [0, r() * 3, 0], jitter: 0.05 });
      addBone(b, placeY(x + 0.3, 0, z + 0.2, r() * 3), 0.4, 1.1, C.boneOld);
      addBone(b, placeY(x - 0.4, 0, z - 0.1, r() * 3), 0.3, 1.1, C.bone);
    }
  }
  return b.buildGeometry();
}

// ------------------------------------------------------------------ props

function sconce(t: CryptTheme): Built & { fireAnchor: THREE.Object3D } {
  const th = TH[t];
  const b = new ModelBuilder();
  b.aoHeight = 0;
  iron(b, cbox(0.26, 0.6, 0.07, 0.02), { p: [0, 2.3, 0.035] }, 0x2c2a28);
  for (const y of [2.1, 2.5]) iron(b, new THREE.OctahedronGeometry(0.05, 0), { p: [0, y, 0.08] }, 0x5a5650);
  iron(b, beam([0, 2.16, 0.05], [0, 2.3, 0.36], 0.08, 0.08, 0.015), {}, 0x2c2a28);
  iron(b, new THREE.CylinderGeometry(0.115, 0.075, 0.14, 6), { p: [0, 2.37, 0.37] }, 0x3a3734);
  wood(b, pole([0, 2.24, 0.36], [0, 2.78, 0.39], 0.045, 0.06, 5), th.wood, {}, { damp: 0 });
  b.add(new THREE.CylinderGeometry(0.095, 0.07, 0.2, 6), C.tar, { p: [0, 2.84, 0.395], surf: 'cloth', jitter: 0.08 });
  b.add(new THREE.OctahedronGeometry(0.075, 0), 0xffffff, { p: [0, 2.97, 0.4], s: [1, 1.3, 1], mat: th.ember, jitter: 0 });
  const o = built(b, 'sconce', 0.3, 0.5);
  return Object.assign(o, { fireAnchor: anchor(o.object, 'fire', 0, 2.98, 0.4) });
}

function brazier(t: CryptTheme): Built & { fireAnchor: THREE.Object3D } {
  const th = TH[t];
  const b = new ModelBuilder();
  b.aoHeight = 0.2; b.aoStrength = 0.3;
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    iron(b, beam([Math.cos(a) * 0.34, 0, Math.sin(a) * 0.34], [Math.cos(a) * 0.2, 0.66, Math.sin(a) * 0.2], 0.07, 0.07, 0.015), {}, 0x2c2a28);
    iron(b, cbox(0.14, 0.05, 0.14, 0.015), { p: [Math.cos(a) * 0.35, 0.025, Math.sin(a) * 0.35] }, 0x3a3734);
  }
  iron(b, new THREE.TorusGeometry(0.25, 0.03, 4, 8).rotateX(Math.PI / 2), { p: [0, 0.34, 0] }, 0x3a3734);
  iron(b, lathe([[0.1, 0.58], [0.3, 0.68], [0.41, 0.86], [0.43, 0.92], [0.36, 0.92], [0.34, 0.84]], 8), {}, 0x33302d);
  b.add(new THREE.CylinderGeometry(0.34, 0.34, 0.04, 8), C.char, { p: [0, 0.84, 0], jitter: 0.1 });
  const r = rng(31);
  for (let i = 0; i < 7; i++) {
    const a = r() * 6.28, d = range(r, 0, 0.24), lit = i % 2 === 0;
    b.add(new THREE.IcosahedronGeometry(range(r, 0.06, 0.1), 0), lit ? 0xffffff : C.char, { p: [Math.cos(a) * d, 0.9, Math.sin(a) * d], s: [1, 0.7, 1], mat: lit ? th.ember : matStandard, jitter: lit ? 0 : 0.1 });
  }
  const o = built(b, 'brazier', 0.86, 0.86);
  return Object.assign(o, { fireAnchor: anchor(o.object, 'fire', 0, 0.98, 0) });
}

/** The way out: steps climbing to a doorway full of pale daylight. Stands against the wall (back on z = 0). */
function stairsUp(t: CryptTheme): Built & { doorAnchor: THREE.Object3D } {
  const th = TH[t];
  setColorSeed(7700);
  const b = new ModelBuilder();
  b.aoHeight = 0.4; b.aoStrength = 0.25;
  const sh: ShadeOpts = { damp: 0.3, ...th.sh };
  const day = 0xb9c8e6;
  for (const s of [-1, 1]) {
    // the porch hides the wall behind it: deep jambs, then cheek walls stepping down beside the steps
    stone(b, chunk(0.75, 4.0, 0.6, 3 + s, 0.03), th.walls[0], { p: [s * 1.3, 2.0, 0.3] }, sh);
    stone(b, chunk(0.9, 0.5, 0.72, 5 + s, 0.03), th.trim, { p: [s * 1.3, 0.25, 0.36] }, sh);
    stone(b, chunk(0.5, 1.75, 0.75, 7 + s, 0.03), th.walls[1], { p: [s * 1.2, 0.875, 0.95] }, sh);
    stone(b, chunk(0.5, 1.1, 0.7, 9 + s, 0.03), th.walls[2], { p: [s * 1.2, 0.55, 1.62] }, sh);
    stone(b, chunk(0.58, 0.16, 0.8, 11 + s, 0.02), th.trim, { p: [s * 1.2, 1.82, 0.95] }, sh);
    stone(b, chunk(0.58, 0.16, 0.76, 13 + s, 0.02), th.trim, { p: [s * 1.2, 1.18, 1.62] }, sh);
  }
  stone(b, chunk(3.5, 0.52, 0.72, 15, 0.03), th.trim, { p: [0, 4.22, 0.36] }, sh);
  stone(b, taperBox(1.1, 0.76, 0.5, 0.76, 0.3), tone(th.trim, 0.9), { p: [0, 3.96, 0.36], r: [Math.PI, 0, 0] }, sh);
  // steps: the higher, the more daylight on them
  const step = (i: number) => mixHex(th.floor[i % 3], day, 0.12 + i * 0.1);
  for (let i = 0; i < 5; i++) {
    const hgt = 0.32 * (i + 1);
    stone(b, box(1.9, hgt, 0.34), step(i), { p: [0, hgt / 2, 2.05 - i * 0.34], jitter: 0.03 }, { damp: 0, top: 1.3 });
  }
  stone(b, box(1.9, 1.6, 0.56), step(5), { p: [0, 0.8, 0.26], jitter: 0.03 }, { damp: 0, top: 1.3 });
  b.add(new THREE.PlaneGeometry(1.86, 2.4), 0xffffff, { p: [0, 2.8, 0.38], mat: propMaterials.daylight, jitter: 0 });
  if (t === 'frost' || t === 'sunken') hang(b, t, rng(5), [[-0.9, 0.9, 3.66, 0.5]]);
  const o = built(b, 'stairs-up', 3.5, 2.3, true);
  return Object.assign(o, { doorAnchor: anchor(o.object, 'door', 0, 0, 2.5) });
}

function sarcophagus(t: CryptTheme): Built & { lid: THREE.Object3D } {
  const th = TH[t];
  setColorSeed(7800);
  const b = new ModelBuilder();
  b.aoHeight = 0.3; b.aoStrength = 0.3;
  const sh: ShadeOpts = { ...th.sh };
  const lb = new ModelBuilder();
  lb.aoHeight = 0;
  if (t === 'barrow') {
    // a cist: four slabs on edge and a capstone
    for (const s of [-1, 1]) {
      stone(b, chunk(0.2, 0.72, 2.2, 3 + s, 0.05), th.walls[0], { p: [s * 0.5, 0.34, 0], r: [0, 0, s * 0.06] }, sh);
      stone(b, chunk(0.9, 0.66, 0.2, 5 + s, 0.05), th.walls[1], { p: [0, 0.31, s * 1.05] }, sh);
    }
    b.add(box(0.8, 0.02, 2.0), C.black, { p: [0, 0.6, 0], jitter: 0 });
    stone(lb, chunk(1.4, 0.3, 2.5, 9, 0.08), th.trim, { p: [0, 0.15, 0] }, { ...sh, lichen: 0.5 });
  } else {
    stone(b, chunk(1.3, 0.2, 2.5, 1, 0.02), tone(th.trim, 0.8), { p: [0, 0.1, 0] }, sh);
    stone(b, cbox(1.02, 0.62, 2.22, 0.03), th.walls[0], { p: [0, 0.51, 0] }, sh);
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) stone(b, cbox(0.16, 0.66, 0.16, 0.02), th.trim, { p: [sx * 0.5, 0.53, sz * 1.1] }, sh);
    for (const sx of [-1, 1]) for (const k of [-1, 0, 1]) b.add(box(0.03, 0.36, 0.5), th.back, { p: [sx * 0.515, 0.52, k * 0.66], jitter: 0 });
    for (const sz of [-1, 1]) b.add(box(0.6, 0.36, 0.03), th.back, { p: [0, 0.52, sz * 1.115], jitter: 0 });
    b.add(box(0.9, 0.02, 2.1), C.black, { p: [0, 0.83, 0], jitter: 0 });
    // lid with the sleeper carved on it: head on a pillow, a sword under the hands
    stone(lb, cbox(1.2, 0.18, 2.4, 0.04), th.trim, { p: [0, 0.09, 0] }, sh);
    stone(lb, taperBox(0.52, 1.5, 0.4, 1.4, 0.16), th.walls[2], { p: [0, 0.18, 0.15], jitter: 0.03 }, sh);
    stone(lb, box(0.5, 0.08, 0.36), tone(th.trim, 0.85), { p: [0, 0.22, -0.82], jitter: 0.03 }, sh);
    stone(lb, blob(0.16, { detail: 0, amp: 0.05, seed: 3 }), th.walls[2], { p: [0, 0.34, -0.8], jitter: 0.03 }, sh);
    stone(lb, box(0.36, 0.2, 0.16), th.walls[2], { p: [0, 0.28, 0.98], jitter: 0.03 }, sh);
    lb.add(box(0.07, 0.05, 1.1), tone(th.trim, 1.25), { p: [0, 0.365, 0.22], jitter: 0 });
    lb.add(box(0.34, 0.05, 0.07), tone(th.trim, 1.25), { p: [0, 0.365, -0.2], jitter: 0 });
    if (t !== 'crypt') hang(lb, t, rng(9), [[-0.55, 0.55, 0.02, 1.2], [-0.55, 0.55, 0.02, -1.24]]);
  }
  const o = built(b, 'sarcophagus', 1.3, 2.5);
  const lid = lb.build('sarcophagus-lid');
  // someone has been here before: the lid sits askew and the dark shows
  lid.position.set(0.12, t === 'barrow' ? 0.62 : 0.84, 0.05);
  lid.rotation.y = 0.07;
  o.object.add(lid);
  return Object.assign(o, { lid });
}

function coffin(t: CryptTheme): Built {
  const th = TH[t];
  setColorSeed(7900);
  const b = new ModelBuilder();
  b.aoHeight = 0.25; b.aoStrength = 0.3;
  const out: [number, number][] = [[-0.2, -0.95], [0.2, -0.95], [0.36, -0.42], [0.24, 0.95], [-0.24, 0.95], [-0.36, -0.42]];
  const grow = (k: number): [number, number][] => out.map(([x, z]) => [x * k, z * (1 + (k - 1) * 0.3)]);
  const planks = (c: THREE.Vector3, n: THREE.Vector3, _f: number, o: THREE.Color) => { if (n.y > 0.5) o.multiplyScalar(Math.floor((c.x + 2) / 0.16) % 2 ? 0.8 : 1.12); else o.multiplyScalar(Math.floor((c.y + 2) / 0.14) % 2 ? 0.82 : 1.0); };
  for (const z of [-0.6, 0.6]) wood(b, barX(0.9, 0.12, 0.14, 0.02), tone(th.wood, 0.8), { p: [0, 0.06, z] });
  b.add(prismY(out, 0.12, 0.52), th.wood, { surf: 'wood', jitter: 0.05, faceColor: planks });
  b.add(prismY(grow(0.88), 0.5, 0.526), C.black, { jitter: 0 });
  // the lid has been pushed aside
  b.within(new THREE.Matrix4().makeRotationY(0.09).setPosition(0.1, 0.53, 0.03), () => {
    b.add(prismY(grow(1.06), 0, 0.07), tone(th.wood, 1.3), { surf: 'wood', jitter: 0.05, faceColor: planks });
    for (const z of [-0.5, 0.45]) iron(b, box(0.84, 0.03, 0.1), { p: [0, 0.075, z] }, mixHex(C.iron, C.rust, 0.4));
  });
  if (t === 'frost') b.add(box(0.5, 0.02, 1.2), 0xc4d2da, { p: [0.08, 0.612, 0.1], r: [0, 0.3, 0], jitter: 0.05 });
  if (t === 'sunken') b.add(blob(0.22, { detail: 0, amp: 0.3, seed: 2 }), SLIME, { p: [0.2, 0.6, 0.4], s: [1.4, 0.2, 1], jitter: 0.1 });
  return built(b, 'coffin', 0.9, 2.0);
}

function altar(t: CryptTheme): Built {
  const th = TH[t];
  setColorSeed(8000);
  const b = new ModelBuilder();
  b.aoHeight = 0.3; b.aoStrength = 0.3;
  const sh: ShadeOpts = { ...th.sh };
  stone(b, chunk(2.2, 0.16, 1.3, 1, 0.02), tone(th.trim, 0.8), { p: [0, 0.08, 0] }, sh);
  for (const s of [-1, 1]) stone(b, chunk(0.5, 0.66, 0.8, 2 + s, 0.03), th.walls[0], { p: [s * 0.62, 0.49, 0] }, sh);
  b.add(box(0.8, 0.6, 0.5), th.back, { p: [0, 0.48, -0.1], jitter: 0.04 });
  stone(b, chunk(2.0, 0.18, 1.05, 4, 0.025), th.trim, { p: [0, 0.91, 0] }, { ...sh, moss: 0, rime: 0 });
  // something under the altar still answers
  b.within(new THREE.Matrix4().makeTranslation(0, 0.26, 0.16), () => addRune(b, 5, 0.42, propMaterials.rune, 0.18));
  b.add(box(0.7, 0.02, 1.07), C.ragRed, { p: [0, 1.01, 0], mat: matCloth, surf: 'cloth', jitter: 0.06 });
  b.add(tatter(0.7, 0.72, 4, { nx: 4, ny: 4, torn: 0.4, fold: 0.04 }), C.ragRed, { p: [0, 1.01, 0.54], mat: matCloth, surf: 'cloth', jitter: 0.08 });
  addCandle(b, -0.75, 1.0, 0.12, 0.28, true);
  addCandle(b, -0.6, 1.0, -0.2, 0.15, false);
  addCandle(b, 0.8, 1.0, 0.2, 0.32, true);
  addCandle(b, 0.66, 1.0, -0.12, 0.2, true);
  addSkull(b, placeY(-0.05, 1.02, 0.05, 0.15), 1.1, false, C.boneOld);
  iron(b, lathe([[0.05, 0], [0.13, 0.03], [0.17, 0.1], [0.15, 0.1], [0.1, 0.04]], 7), { p: [0.38, 1.0, 0.22] }, C.brass);
  return built(b, 'altar', 2.2, 1.3);
}

function gate(t: CryptTheme): Built {
  const th = TH[t];
  setColorSeed(8100);
  const b = new ModelBuilder();
  b.aoHeight = 0.4; b.aoStrength = 0.25;
  const sh: ShadeOpts = { damp: 0.3, ...th.sh };
  for (const s of [-1, 1]) {
    stone(b, chunk(0.8, 0.3, 0.8, 1 + s, 0.03), th.trim, { p: [s * 1.65, 0.15, 0] }, sh);
    stone(b, chunk(0.62, 1.1, 0.62, 3 + s, 0.03), th.walls[0], { p: [s * 1.65, 0.85, 0] }, sh);
    stone(b, chunk(0.56, 1.1, 0.56, 5 + s, 0.03), th.walls[1], { p: [s * 1.65, 1.95, 0] }, sh);
    stone(b, chunk(0.62, 0.8, 0.62, 7 + s, 0.03), th.walls[2], { p: [s * 1.65, 2.9, 0] }, sh);
  }
  stone(b, chunk(4.1, 0.5, 0.7, 9, 0.03), th.trim, { p: [0, 3.55, 0] }, sh);
  stone(b, taperBox(1.3, 0.62, 0.36, 0.62, 0.5), th.walls[0], { p: [0, 3.8, 0], jitter: 0.03 }, sh);
  addSkull(b, placeY(0, 3.86, 0.32), 1.5, false, C.boneOld);
  // the portcullis, hauled up and left there
  for (let i = -3; i <= 3; i++) {
    iron(b, bar(0.075, 1.25, 0.075, 0.012), { p: [i * 0.42, 2.68, 0] }, 0x2c2a28);
    iron(b, new THREE.ConeGeometry(0.07, 0.2, 4).rotateX(Math.PI), { p: [i * 0.42, 1.96, 0] }, 0x45423e);
  }
  for (const y of [2.3, 2.95]) iron(b, barX(2.9, 0.075, 0.1, 0.012), { p: [0, y, 0] }, 0x33312e);
  if (t === 'frost' || t === 'sunken') hang(b, t, rng(7), [[-1.3, 1.3, 2.05, 0.02]]);
  return built(b, 'gate', 4.1, 0.8, true);
}

function rubble(t: CryptTheme, seed: number): Built {
  const th = TH[t];
  setColorSeed(seed + 8200);
  const b = new ModelBuilder();
  b.aoHeight = 0.2; b.aoStrength = 0.3;
  b.add(moundGeo(0.75, 0.5, 0.16, seed, 8, 2, 0.4, 0.2), tone(th.walls[3], 0.55), { surf: 'dirt', jitter: 0.1 });
  addRubble(b, 6, 0, 0, 0.62, 0.4, seed, th.walls, [0.22, 0.5], { moss: 0, ...th.sh });
  stone(b, chunk(0.78, 0.42, 0.24, seed, 0.04), th.walls[seed % 4], { p: [range(rng(seed), -0.3, 0.3), 0.24, -0.25], r: [-0.5, 0.2, 0.15] }, { ...th.sh });
  return built(b, 'rubble', 1.6, 1.2);
}

function bones(seed: number): Built {
  setColorSeed(seed + 8300);
  const r = rng(seed * 13 + 1);
  const b = new ModelBuilder();
  b.aoHeight = 0.1; b.aoStrength = 0.25;
  for (let i = 0; i < 5; i++) addBone(b, placeY(range(r, -0.42, 0.42), 0, range(r, -0.42, 0.42), r() * 6.28), range(r, 0.3, 0.52), range(r, 1.05, 1.35), pick(r, [C.bone, C.boneOld, tone(C.boneOld, 0.8)]));
  addSkull(b, r() < 0.5 ? placeY(range(r, -0.25, 0.25), 0, range(r, -0.2, 0.3), range(r, -1, 1)) : new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.2, r() * 6, 1.35)).setPosition(range(r, -0.2, 0.2), 0.09, range(r, -0.2, 0.2)), 1.1, false, C.bone);
  if (r() < 0.6) addRibs(b, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.25, r() * 6, 0.15)).setPosition(range(r, -0.3, 0.3), 0, range(r, -0.3, 0.3)), 4, 1.15);
  return built(b, 'bones', 1.1, 1.1);
}

function urns(t: CryptTheme, seed: number): Built {
  setColorSeed(seed + 8400);
  const r = rng(seed * 17 + 5);
  const b = new ModelBuilder();
  b.aoHeight = 0.2; b.aoStrength = 0.3;
  const cols = t === 'frost' ? [0x6a7a8a, 0x8a98a6, 0x4a5462] : t === 'sunken' ? [0x4a5440, 0x5e5a40, 0x363c34] : [C.clay, 0x4a3c34, 0x8a7a62, 0x3a3432];
  const fallen = r() < 0.6 ? Math.floor(r() * 3) : -1;
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.44 + range(r, -0.04, 0.04), z = range(r, -0.1, 0.1), s = range(r, 0.95, 1.25), col = pick(r, cols);
    if (i === fallen) {
      // one has gone over and spilled what it kept
      jar(b, i + seed, col, new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(Math.PI / 2 - 0.08, 0, range(r, -0.5, 0.5))).setPosition(x, 0.2 * s, z - 0.1).scale(new THREE.Vector3(s, s, s)));
      b.add(new THREE.CircleGeometry(0.3, 7).rotateX(-Math.PI / 2), 0x4c4a48, { p: [x, 0.012, z + 0.5 * s], s: [0.9, 1, 1.2], surf: 'dirt', jitter: 0.12 });
    } else jar(b, i + seed, col, placeY(x, 0, z).scale(new THREE.Vector3(s, s, s)));
  }
  return built(b, 'urns', 1.4, 0.7);
}

/** Free-standing pillar for `p` cells: its top is black so it rises into the dark like the walls. */
function columnProp(t: CryptTheme, seed: number): Built {
  const th = TH[t];
  setColorSeed(seed + 8500);
  const r = rng(seed * 29 + 3);
  const b = new ModelBuilder();
  b.aoHeight = 0.4; b.aoStrength = 0.25;
  const sh: ShadeOpts = { ...th.sh, seed };
  if (t === 'barrow') {
    // a tree trunk on a stone pad, holding the roof beam
    stone(b, chunk(1.1, 0.26, 1.1, seed, 0.06), th.walls[seed % 4], { p: [0, 0.12, 0] }, sh);
    wood(b, pole([0, 0.2, 0], [range(r, -0.08, 0.08), H - 0.42, 0], 0.27, 0.22, 7), tone(th.wood, 1.25), { surf: 'bark' }, { damp: 0.4, dampH: 0.9 });
    wood(b, barX(1.7, 0.4, 0.44, 0.06), th.wood, { p: [0, H - 0.22, 0] }, { damp: 0 });
    for (const s of [-1, 1]) wood(b, beam([s * 0.7, H - 0.45, 0], [s * 0.16, H - 1.35, 0], 0.15, 0.15, 0.03), tone(th.wood, 1.1), {}, { damp: 0 });
    b.add(new THREE.TorusGeometry(0.25, 0.04, 4, 8).rotateX(Math.PI / 2), C.rope, { p: [0, H - 1.25, 0], surf: 'cloth', jitter: 0.08 });
    b.add(new THREE.PlaneGeometry(1.74, 0.48).rotateX(-Math.PI / 2), 0x08080a, { p: [0, H + 0.002, 0], jitter: 0 });
    return built(b, 'column', 1.2, 1.2, true);
  }
  stone(b, chunk(1.2, 0.3, 1.2, seed, 0.02), tone(th.trim, 0.85), { p: [0, 0.15, 0] }, sh);
  stone(b, chunk(0.98, 0.26, 0.98, seed + 1, 0.02), th.trim, { p: [0, 0.42, 0] }, sh);
  const band = new THREE.Color(th.trim);
  stone(b, ringColumn([{ y: 0.55, rx: 0.42 }, { y: 0.74, rx: 0.36 }, { y: 1.92, rx: 0.36 }, { y: 1.96, rx: 0.42 }, { y: 2.14, rx: 0.42 }, { y: 2.18, rx: 0.35 }, { y: 3.6, rx: 0.34 }, { y: 3.75, rx: 0.4 }, { y: 3.98, rx: 0.58 }], 8, 0, seed, false), tone(th.walls[seed % 4], 1.3), {
    r: [0, Math.PI / 8, 0], jitter: 0.04,
    faceColor: (c, _n, _f, out) => { if (c.y > 1.9 && c.y < 2.2) out.lerp(band, 0.7); else out.multiplyScalar(0.9 + 0.2 * noise3(c.x * 3, c.y * 0.8, c.z * 3, seed)); },
  });
  stone(b, chunk(1.26, 0.52, 1.26, seed + 2, 0.02), th.trim, { p: [0, H - 0.26, 0] }, sh);
  b.add(new THREE.PlaneGeometry(1.3, 1.3).rotateX(-Math.PI / 2), 0x08080a, { p: [0, H + 0.002, 0], jitter: 0 });
  const k = seed % 3;
  if (k === 0) {
    // cracked from the plinth up
    let x = 0;
    for (let i = 0; i < 5; i++) { const nx = x + (i % 2 ? -1 : 1) * range(r, 0.06, 0.13); b.add(box(0.05, 0.34, 0.02), th.joint, { p: [(x + nx) / 2, 0.9 + i * 0.3, 0.345], r: [0, 0, -Math.atan2(nx - x, 0.3)], jitter: 0 }); x = nx; }
  } else if (k === 1) {
    // a bite out of the shaft, and the pieces at its foot
    b.add(box(0.36, 0.5, 0.2), th.back, { p: [0.14, 1.35, 0.27], r: [0, 0.4, 0.2], jitter: 0 });
    addRubble(b, 3, 0.5, 0.6, 0.35, 0.25, seed, th.walls, [0.2, 0.34], { moss: 0, ...th.sh });
  } else {
    // an iron band, a ring and a chain
    iron(b, new THREE.CylinderGeometry(0.39, 0.39, 0.12, 8, 1, true), { p: [0, 2.6, 0], r: [0, Math.PI / 8, 0] }, 0x2c2a28);
    iron(b, new THREE.TorusGeometry(0.11, 0.03, 4, 7), { p: [0, 2.48, 0.4] }, 0x45423e);
    for (let i = 0; i < 6; i++) iron(b, cbox(0.07, 0.15, 0.035, 0.012), { p: [0, 2.3 - i * 0.115, 0.4], r: [0, i % 2 ? Math.PI / 2 : 0, 0] }, i % 2 ? 0x45423e : 0x2c2a28);
  }
  hang(b, t, r, [[-0.55, 0.55, H - 0.52, 0.5], [-0.55, 0.55, H - 0.52, -0.56]]);
  if (t === 'sunken') b.add(blob(0.5, { detail: 0, amp: 0.3, seed }), SLIME, { p: [0.3, 0.3, 0.45], s: [1.2, 0.2, 0.8], jitter: 0.1 });
  return built(b, 'column', 1.2, 1.2, true);
}

function rewardChest(t: CryptTheme): Built & { lid: THREE.Object3D } {
  const th = TH[t];
  setColorSeed(8600);
  const c = createCacheChest(t === 'barrow' ? 'iron' : 'reliquary', 7);
  c.object.scale.setScalar(t === 'barrow' ? 1.3 : 1.6);
  c.object.position.y = 0.16;
  const b = new ModelBuilder();
  b.aoHeight = 0;
  stone(b, chunk(1.7, 0.16, 1.15, 3, 0.02), tone(th.trim, 0.8), { p: [0, 0.08, 0] }, { ...th.sh });
  for (const [x, z, h] of [[-0.72, 0.42, 0.22], [0.74, 0.4, 0.14], [0.7, -0.42, 0.26]]) addCandle(b, x, 0.16, z, h, true);
  const o = built(b, 'reward-chest', 1.7, 1.15);
  o.object.add(c.object);
  return Object.assign(o, { lid: c.lid });
}

// ------------------------------------------------------------------ the kit

function simple(fn: (b: ModelBuilder) => void): THREE.BufferGeometry {
  const b = new ModelBuilder();
  b.aoHeight = 0;
  fn(b);
  return fadeGeo(b.buildGeometry());
}

export function createCryptKit(theme: CryptTheme): CryptKit {
  const th = TH[theme];
  const sh: ShadeOpts = { damp: 0, ...th.sh };
  const wall = theme === 'barrow'
    ? (['plain', 'plain', 'plain', 'post', 'post', 'cist', 'carved'] as BarrowKind[]).map((k, i) => barrowWall(k, 11 + i))
    : (['plain', 'plain', 'ring', 'pilaster', 'pilaster', 'niche', 'urn', 'loculi', 'breach'] as WallKind[]).map((k, i) => masonryWall(theme, k, 11 + i));
  return {
    wallHeight: H,
    floor: [0, 0, 1, 2, 3].map((k, i) => floorGeo(theme, k, 21 + i)),
    wall,
    // not used by the runtime yet (no ceilings, no doorway arches): plain pieces in the theme's stone
    pillar: simple((b) => {
      stone(b, box(0.9, 0.5, 0.9), th.trim, { p: [0, 0.25, 0] }, sh);
      stone(b, box(0.7, H - 0.5, 0.7), th.walls[0], { p: [0, (H + 0.5) / 2, 0] }, sh);
    }),
    ceiling: simple((b) => { stone(b, box(4, 0.25, 4), tone(th.walls[3], 0.6), { p: [0, H + 0.125, 0] }, sh); }),
    arch: simple((b) => {
      stone(b, box(4, 0.5, 0.6), th.trim, { p: [0, H - 0.25, 0] }, sh);
      for (const s of [-1, 1]) stone(b, box(0.6, 0.5, 0.6), th.walls[0], { p: [s * 1.7, H - 0.75, 0] }, sh);
    }),
    sarcophagus: () => sarcophagus(theme),
    coffin: () => coffin(theme),
    altar: () => altar(theme),
    gate: () => gate(theme),
    sconce: () => sconce(theme),
    brazier: () => brazier(theme),
    stairsUp: () => stairsUp(theme),
    rubble: (seed) => rubble(theme, seed),
    bones: (seed) => bones(seed),
    urns: (seed) => urns(theme, seed),
    column: (seed) => columnProp(theme, seed),
    rewardChest: () => rewardChest(theme),
  };
}

// ------------------------------------------------------------------ preview (gallery only)

/** A small test dungeon. Extra letters for the preview: s sarcophagus, k coffin, u urns, b bones, r rubble, a altar, z brazier, g gate. */
export const CRYPT_PREVIEW = [
  '#########',
  '#t.E.t.s#',
  '#..p.p..#',
  '#u.....k#',
  '#..p.p.b#',
  '#r..B..z#',
  '####g####',
  '###t.t###',
  '###.a.###',
  '#########',
];

export interface CryptPreview { object: THREE.Group; flames: THREE.Vector3[]; exit: THREE.Vector3; w: number; h: number }

/** Assembles a layout by the same rules as Dungeons.build() in game/dungeon.ts (keep the two in step). Local space: cell (0, 0) starts at the origin. */
export function buildCryptPreview(theme: CryptTheme, rows: string[] = CRYPT_PREVIEW): CryptPreview {
  const kit = createCryptKit(theme);
  const CELL = 4, top = kit.wallHeight;
  const group = new THREE.Group();
  const r = rng(77);
  const w = rows[0].length, h = rows.length;
  const at = (cx: number, cz: number) => (cx < 0 || cz < 0 || cx >= w || cz >= h ? '#' : rows[cz][cx] ?? '#');
  const open = (cx: number, cz: number) => at(cx, cz) !== '#';
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), one = new THREE.Vector3(1, 1, 1), v = new THREE.Vector3();
  const put = (geo: THREE.BufferGeometry, x: number, y: number, z: number, rot = 0) => geo.clone().applyMatrix4(m.compose(v.set(x, y, z), q.setFromAxisAngle(up, rot), one));
  const solid: THREE.BufferGeometry[] = [];
  const cb = new ModelBuilder();
  cb.aoHeight = 0;
  cb.add(new THREE.PlaneGeometry(CELL, CELL).rotateX(-Math.PI / 2), 0x08080a, { jitter: 0 });
  const capGeo = cb.buildGeometry();
  const DIRS: [number, number][] = [[0, -1], [1, 0], [0, 1], [-1, 0]];
  const flames: THREE.Vector3[] = [];
  const exit = new THREE.Vector3();
  const prop = <T extends Built>(b: T, x: number, z: number, rot: number): T => { b.object.position.set(x, 0, z); b.object.rotation.y = rot; group.add(b.object); return b; };
  const flame = (a: THREE.Object3D) => { group.updateMatrixWorld(true); flames.push(a.getWorldPosition(new THREE.Vector3())); };
  for (let cz = 0; cz < h; cz++) for (let cx = 0; cx < w; cx++) {
    const x = (cx + 0.5) * CELL, z = (cz + 0.5) * CELL, c = at(cx, cz);
    if (!open(cx, cz)) {
      let edge = false;
      for (let dz = -1; dz <= 1 && !edge; dz++) for (let dx = -1; dx <= 1; dx++) if (open(cx + dx, cz + dz)) { edge = true; break; }
      if (edge) solid.push(put(capGeo, x, top, z));
      continue;
    }
    solid.push(put(kit.floor[Math.floor(r() * kit.floor.length)], x, 0, z, (Math.floor(r() * 4) * Math.PI) / 2));
    const walls: [number, number][] = [];
    for (const [dx, dz] of DIRS) {
      if (open(cx + dx, cz + dz)) continue;
      walls.push([dx, dz]);
      solid.push(put(kit.wall[Math.floor(r() * kit.wall.length)], x + (dx * CELL) / 2, 0, z + (dz * CELL) / 2, Math.atan2(-dx, -dz)));
    }
    const [wx, wz] = walls[0] ?? [0, -1];
    const inward = Math.atan2(-wx, -wz), edgeD = CELL / 2 - 0.02, off = CELL / 2 - 0.9;
    if (c === 't') flame(prop(kit.sconce(), x + wx * edgeD, z + wz * edgeD, inward).fireAnchor);
    else if (c === 'p') prop(kit.column(Math.floor(r() * 1e6)), x, z, r() * Math.PI * 2);
    else if (c === 'E') { prop(kit.stairsUp(), x + wx * edgeD, z + wz * edgeD, inward); exit.set(x + wx * 1.2, 2.6, z + wz * 1.2); }
    else if (c === 'B') prop(kit.rewardChest(), x, z, walls.length ? inward : Math.PI);
    else if (c === 's') prop(kit.sarcophagus(), x + wx * (off - 0.25), z + wz * (off - 0.25), inward + Math.PI / 2);
    else if (c === 'k') prop(kit.coffin(), x + wx * off, z + wz * off, inward + Math.PI / 2 + 0.12);
    else if (c === 'u') prop(kit.urns(5), x + wx * off, z + wz * off, inward);
    else if (c === 'b') prop(kit.bones(3), x + wx * (off - 0.3), z + wz * (off - 0.3), 1.1);
    else if (c === 'r') prop(kit.rubble(4), x + wx * off, z + wz * off, inward);
    else if (c === 'a') prop(kit.altar(), x + wx * off, z + wz * off, inward);
    else if (c === 'z') flame(prop(kit.brazier(), x, z, 0).fireAnchor);
    else if (c === 'g') prop(kit.gate(), x, z, walls.some(([dx]) => dx !== 0) ? 0 : Math.PI / 2);
  }
  const mesh = new THREE.Mesh(mergeColored(solid), matStandard);
  mesh.receiveShadow = true;
  group.add(mesh);
  return { object: group, flames, exit, w: w * CELL, h: h * CELL };
}
