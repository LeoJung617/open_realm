// Vegetation and rock geometries for instancing. Each geometry is a single merged
// vertex-colored BufferGeometry with its origin at the base center.
import * as THREE from 'three';
import { colored, matStandard, setColorSeed } from './materials';
import { ModelBuilder, jitterVerts, recolorFaces, rng, range, shadeFaces, smoothstep, xform } from './util';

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
  trunk: 0x4a3526,
  trunkDark: 0x3a2a20,
  pine: 0x2e4a2e,
  pineTop: 0x3f6237,
  oak: 0x4d6a2c,
  oakLight: 0x6a8a36,
  birchBark: 0xd9d5c9,
  birchMark: 0x2b2a27,
  birchLeaf: 0x8d9b42,
  dead: 0x4b4239,
  snow: 0xe6edf0,
  rock: 0x7b7a73,
  rockDark: 0x5f605c,
  moss: 0x58702f,
  bush: 0x3e5e2b,
  berry: 0x9c2a2a,
  reed: 0x768a45,
  reedTan: 0xa69a64,
  cattail: 0x5a3d24,
};

/** Foliage light: brighter on top-facing faces and higher in the crown. */
function foliageShade(g: THREE.BufferGeometry, minY: number, maxY: number): void {
  shadeFaces(g, (c, n) => (0.72 + 0.4 * smoothstep(-0.7, 0.9, n.y)) * (0.82 + 0.28 * smoothstep(minY, maxY, c.y)));
}

/** Cone with drooping lower rim (pine skirt). */
function skirtCone(r: number, h: number, seg: number, droop: number): THREE.BufferGeometry {
  const g = new THREE.ConeGeometry(r, h, seg, 3, false);
  const pos = g.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const rr = Math.hypot(x, z);
    if (Math.abs(y + h / 2) < 1e-4 && rr > 1e-3) pos.setY(i, y - droop);
    else if (Math.abs(y + h / 2) < 1e-4) pos.setY(i, y + droop * 0.6);
  }
  return g;
}

function makePine(seed: number, snowy: boolean): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const b = new ModelBuilder();
  b.aoHeight = 0.8;
  const H = range(r, 8, 12);
  const trunkH = H * 0.42;
  b.add(new THREE.CylinderGeometry(H * 0.012, H * 0.024, trunkH, 6), C.trunk, { p: [0, trunkH / 2, 0], jitter: 0.08 });
  // root flare
  b.add(new THREE.CylinderGeometry(H * 0.022, H * 0.04, H * 0.05, 6), C.trunkDark, { p: [0, H * 0.025, 0], r: [0, 0.4, 0] });
  const layers = 5;
  for (let i = 0; i < layers; i++) {
    const t = i / (layers - 1);
    const rad = H * (0.23 - 0.15 * t) * range(r, 0.92, 1.08);
    const ch = H * (0.3 - 0.1 * t);
    const baseY = H * (0.2 + 0.15 * i);
    const cone = skirtCone(rad, ch, 8, ch * 0.12);
    jitterVerts(cone, [rad * 0.12, ch * 0.05, rad * 0.12], seed * 7 + i);
    const g = colored(cone, snowy ? C.pine : i === layers - 1 ? C.pineTop : C.pine, 0.07);
    if (snowy) {
      const sr = rng(seed * 31 + i);
      recolorFaces(g, C.pine, (c, n, _f, out) => {
        // snow on the upper two thirds of each tier (the visible band below the next tier
        // gets a jagged snow line from the jittered ring), plus a few drifts lower down
        if (n.y < -0.2) return;
        if (c.y > -ch * 0.2 || (c.y > -ch * 0.36 && sr() < 0.4)) out.set(C.snow).multiplyScalar(0.92 + sr() * 0.1);
      });
    }
    xform(g, { p: [range(r, -0.1, 0.1), baseY + ch / 2, range(r, -0.1, 0.1)], r: [range(r, -0.05, 0.05), r() * 6.28, range(r, -0.05, 0.05)] });
    if (!snowy) foliageShade(g, H * 0.15, H);
    else shadeFaces(g, (_c, n) => 0.8 + 0.25 * smoothstep(-0.7, 0.9, n.y));
    b.addColored(g, matStandard);
  }
  return finalize(b);
}

function finalize(b: ModelBuilder): THREE.BufferGeometry {
  return b.buildGeometry();
}

function makeOak(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const b = new ModelBuilder();
  b.aoHeight = 0.8;
  const H = range(r, 6, 9);
  const trunkH = H * 0.42;
  const tr = H * 0.045;
  b.add(new THREE.CylinderGeometry(tr * 0.75, tr, trunkH, 7, 2), C.trunk, { p: [0, trunkH / 2, 0], bumpy: [tr * 0.15, 0.05, tr * 0.15], seed });
  b.add(new THREE.CylinderGeometry(tr * 0.9, tr * 1.6, H * 0.08, 7), C.trunkDark, { p: [0, H * 0.04, 0], r: [0, 0.3, 0] });
  const blobs: [number, number, number, number][] = [];
  const nBranch = 3;
  const a0 = r() * 6.28;
  for (let i = 0; i < nBranch; i++) {
    const ang = a0 + (i / nBranch) * Math.PI * 2 + range(r, -0.3, 0.3);
    const tilt = range(r, 0.5, 0.8);
    const len = H * range(r, 0.26, 0.34);
    const geo = new THREE.CylinderGeometry(tr * 0.35, tr * 0.6, len, 5);
    geo.translate(0, len / 2, 0);
    // tilt outward around axis perpendicular to direction
    const g = colored(geo, C.trunk, 0.08);
    const m = new THREE.Matrix4().makeRotationAxis(new THREE.Vector3(Math.cos(ang + Math.PI / 2), 0, Math.sin(ang + Math.PI / 2)), -tilt);
    g.applyMatrix4(m);
    g.translate(0, trunkH * 0.92, 0);
    b.addColored(g, matStandard);
    const ex = Math.cos(ang) * Math.sin(tilt) * len;
    const ez = Math.sin(ang) * Math.sin(tilt) * len;
    const ey = trunkH * 0.92 + Math.cos(tilt) * len;
    blobs.push([ex, ey + H * 0.05, ez, H * range(r, 0.19, 0.24)]);
  }
  blobs.push([0, H * 0.78, 0, H * 0.25]);
  for (let i = 0; i < 3; i++) {
    const ang = r() * 6.28;
    blobs.push([Math.cos(ang) * H * 0.2, H * range(r, 0.58, 0.72), Math.sin(ang) * H * 0.2, H * range(r, 0.13, 0.17)]);
  }
  blobs.forEach(([x, y, z, rad], i) => {
    const big = i === nBranch || i === 0;
    const ico = new THREE.IcosahedronGeometry(rad, big ? 1 : 0);
    jitterVerts(ico, rad * 0.14, seed * 13 + i);
    const g = colored(ico, i % 2 ? C.oak : C.oakLight, 0.08);
    xform(g, { p: [x, y, z], s: [1, range(r, 0.78, 0.9), 1], r: [0, r() * 6, 0] });
    foliageShade(g, H * 0.4, H);
    b.addColored(g, matStandard);
  });
  return finalize(b);
}

function makeBirch(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const b = new ModelBuilder();
  b.aoHeight = 0.6;
  const H = range(r, 7, 10);
  const tH = H * 0.8;
  const tr = 0.13;
  const trunk = new THREE.CylinderGeometry(tr * 0.55, tr, tH, 6, 4);
  trunk.translate(0, tH / 2, 0);
  jitterVerts(trunk, [0.04, 0.02, 0.04], seed);
  // gentle lean
  const pos = trunk.attributes.position as THREE.BufferAttribute;
  const lean = range(r, -0.25, 0.25);
  for (let i = 0; i < pos.count; i++) pos.setX(i, pos.getX(i) + lean * (pos.getY(i) / tH) ** 2);
  const tg = colored(trunk, C.birchBark, 0.05);
  const rr = rng(seed + 99);
  recolorFaces(tg, C.birchBark, (c, _n, f, out) => {
    if (c.y < 0.3) out.set(0x5a554b);
    else if (rr() < 0.28) out.set(C.birchMark);
  });
  b.addColored(tg, matStandard);
  const n = 4;
  for (let i = 0; i < n; i++) {
    const ang = r() * 6.28;
    const y = H * range(r, 0.55, 0.9);
    const rad = H * range(r, 0.1, 0.15);
    const dist = H * 0.08;
    const ico = new THREE.IcosahedronGeometry(rad, i === 0 ? 1 : 0);
    jitterVerts(ico, rad * 0.15, seed * 3 + i);
    const g = colored(ico, i % 2 ? C.birchLeaf : 0x7d8c3a, 0.08);
    xform(g, { p: [Math.cos(ang) * dist + lean * (y / tH) ** 2, y, Math.sin(ang) * dist], s: [1, 1.35, 1] });
    foliageShade(g, H * 0.4, H);
    b.addColored(g, matStandard);
  }
  // tiny branch stubs
  for (let i = 0; i < 3; i++) {
    const ang = r() * 6.28;
    const y = H * range(r, 0.45, 0.7);
    b.add(new THREE.CylinderGeometry(0.02, 0.035, 0.8, 4), C.birchMark, {
      p: [Math.cos(ang) * 0.3 + lean * (y / tH) ** 2, y + 0.2, Math.sin(ang) * 0.3],
      r: [Math.sin(ang) * 0.9, 0, -Math.cos(ang) * 0.9],
    });
  }
  return finalize(b);
}

function branch(b: ModelBuilder, r: () => number, base: THREE.Vector3, dir: THREE.Vector3, len: number, rad: number, depth: number, color: number): void {
  const geo = new THREE.CylinderGeometry(rad * 0.55, rad, len, 5);
  geo.translate(0, len / 2, 0);
  const g = colored(geo, color, 0.08);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().normalize());
  g.applyQuaternion(q);
  g.translate(base.x, base.y, base.z);
  b.addColored(g, matStandard);
  if (depth <= 0) return;
  const end = base.clone().addScaledVector(dir.clone().normalize(), len);
  const kids = depth > 1 ? 2 : 1 + Math.round(r());
  for (let k = 0; k < kids; k++) {
    const nd = dir.clone().normalize().add(new THREE.Vector3(range(r, -0.9, 0.9), range(r, -0.1, 0.5), range(r, -0.9, 0.9))).normalize();
    branch(b, r, end.clone().addScaledVector(dir.clone().normalize(), -len * 0.05), nd, len * range(r, 0.5, 0.7), rad * 0.55, depth - 1, color);
  }
}

function makeDeadTree(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const b = new ModelBuilder();
  b.aoHeight = 0.6;
  const H = range(r, 5, 8);
  const tH = H * 0.6;
  const trunk = new THREE.CylinderGeometry(0.12, 0.28, tH, 6, 3);
  trunk.translate(0, tH / 2, 0);
  jitterVerts(trunk, [0.07, 0.05, 0.07], seed);
  const pos = trunk.attributes.position as THREE.BufferAttribute;
  const bend = range(r, -0.5, 0.5);
  for (let i = 0; i < pos.count; i++) pos.setZ(i, pos.getZ(i) + bend * Math.sin((pos.getY(i) / tH) * 2.4));
  b.addColored(colored(trunk, C.dead, 0.08), matStandard);
  b.add(new THREE.CylinderGeometry(0.25, 0.45, 0.35, 6), 0x3d352e, { p: [0, 0.17, 0], bumpy: 0.05, seed });
  const top = new THREE.Vector3(0, tH * 0.95, bend * Math.sin(2.4));
  branch(b, r, top, new THREE.Vector3(range(r, -0.3, 0.3), 1, range(r, -0.3, 0.3)), H * 0.3, 0.1, 2, C.dead);
  for (let i = 0; i < 3; i++) {
    const y = tH * range(r, 0.45, 0.85);
    const ang = r() * 6.28;
    const d = new THREE.Vector3(Math.cos(ang), range(r, 0.3, 0.8), Math.sin(ang));
    branch(b, r, new THREE.Vector3(0, y, bend * Math.sin((y / tH) * 2.4)), d, H * range(r, 0.22, 0.32), 0.07, 1, C.dead);
  }
  return finalize(b);
}

function makeBush(seed: number, berries: boolean): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const b = new ModelBuilder();
  b.aoHeight = 0.5;
  b.aoStrength = 0.3;
  const n = 4 + Math.floor(r() * 2);
  for (let i = 0; i < n; i++) {
    const ang = (i / n) * 6.28 + r();
    const d = i === 0 ? 0 : range(r, 0.25, 0.45);
    const rad = i === 0 ? 0.55 : range(r, 0.3, 0.42);
    const ico = new THREE.IcosahedronGeometry(rad, i === 0 ? 1 : 0);
    jitterVerts(ico, rad * 0.15, seed * 5 + i);
    const g = colored(ico, i % 2 ? C.bush : 0x4a6a30, 0.08);
    xform(g, { p: [Math.cos(ang) * d, rad * 0.8 + (i === 0 ? 0.1 : 0), Math.sin(ang) * d], s: [1, 0.8, 1], r: [0, r() * 6, 0] });
    foliageShade(g, 0, 1.1);
    b.addColored(g, matStandard);
  }
  if (berries) {
    for (let i = 0; i < 9; i++) {
      const ang = r() * 6.28;
      const y = range(r, 0.35, 0.85);
      const rr = 0.55 * Math.sin(Math.acos((y - 0.5) / 0.6)) + 0.05;
      b.add(new THREE.IcosahedronGeometry(0.05, 0), C.berry, { p: [Math.cos(ang) * rr, y, Math.sin(ang) * rr] });
    }
  }
  return finalize(b);
}

function makeRock(seed: number, kind: number): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const b = new ModelBuilder();
  b.aoHeight = 0.4;
  const one = (sx: number, sy: number, sz: number, x: number, z: number, s: number) => {
    const geo = new THREE.DodecahedronGeometry(1, 1);
    jitterVerts(geo, 0.2, s);
    const g = colored(geo, C.rock, 0.07);
    xform(g, { p: [x, sy * 0.55, z], s: [sx, sy, sz], r: [range(r, -0.2, 0.2), r() * 6.28, range(r, -0.2, 0.2)] });
    const mr = rng(s + 5);
    recolorFaces(g, C.rock, (c, n, _f, out) => {
      if (n.y > 0.62 && mr() < 0.85) out.set(C.moss).lerp(new THREE.Color(0x6b7d3a), mr() * 0.5);
      else if (n.y < -0.2) out.set(C.rockDark);
      else if (mr() < 0.15) out.set(0x8a877d);
    });
    b.addColored(g, matStandard);
  };
  if (kind === 0) {
    one(0.8, 0.6, 0.7, 0, 0, seed);
  } else if (kind === 1) {
    one(1.6, 1.4, 1.3, 0, 0, seed);
    one(0.7, 0.55, 0.6, 1.5, 0.6, seed + 1);
    one(0.4, 0.3, 0.45, -1.0, 1.1, seed + 2);
  } else {
    one(0.6, 0.22, 0.5, 0, 0, seed);
    one(0.3, 0.18, 0.28, 0.55, -0.3, seed + 3);
  }
  return finalize(b);
}

function makeReed(seed: number): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const b = new ModelBuilder();
  b.aoHeight = 0.5;
  b.aoStrength = 0.35;
  const n = 11;
  for (let i = 0; i < n; i++) {
    const ang = r() * 6.28;
    const d = range(r, 0, 0.25);
    const h = range(r, 0.9, 1.7);
    const tilt = range(r, 0.05, 0.3);
    b.add(new THREE.ConeGeometry(0.03, h, 3), r() < 0.3 ? C.reedTan : C.reed, {
      p: [Math.cos(ang) * d + Math.cos(ang) * Math.sin(tilt) * h * 0.5, h / 2, Math.sin(ang) * d + Math.sin(ang) * Math.sin(tilt) * h * 0.5],
      r: [Math.sin(ang) * tilt, r() * 3, -Math.cos(ang) * tilt],
      jitter: 0.1,
    });
  }
  for (let i = 0; i < 3; i++) {
    const ang = r() * 6.28;
    const d = range(r, 0, 0.15);
    const h = range(r, 1.2, 1.6);
    const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    b.add(new THREE.CylinderGeometry(0.012, 0.015, h, 3), C.reed, { p: [x, h / 2, z] });
    b.add(new THREE.CylinderGeometry(0.04, 0.04, 0.22, 5), C.cattail, { p: [x, h - 0.12, z] });
  }
  return finalize(b);
}

function makeMushroom(seed: number, kind: number): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const b = new ModelBuilder();
  b.aoHeight = 0.12;
  const caps = [0xa8322a, 0x8a6a44, 0x5fc8c0][kind];
  const spots = [0xeee6d4, 0xc9b48c, 0xd8f6ff][kind];
  const n = kind === 1 ? 4 : 3;
  for (let i = 0; i < n; i++) {
    const ang = r() * 6.28;
    const d = i === 0 ? 0 : range(r, 0.08, 0.16);
    const s = (i === 0 ? 1 : range(r, 0.45, 0.75)) * (kind === 2 ? 1.25 : 1);
    const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    const sh = 0.16 * s;
    const tilt = i === 0 ? 0 : 0.2;
    b.add(new THREE.CylinderGeometry(0.022 * s, 0.03 * s, sh, 6), 0xe0d6c0, { p: [x, sh / 2, z], r: [Math.sin(ang) * tilt, 0, -Math.cos(ang) * tilt] });
    const cap = new THREE.SphereGeometry(0.09 * s, 8, 3, 0, Math.PI * 2, 0, Math.PI / 2);
    const g = colored(cap, caps, 0.06);
    const sr = rng(seed + i * 7);
    recolorFaces(g, caps, (c, nn, _f, out) => {
      if (nn.y > 0.3 && sr() < 0.25) out.set(spots);
    });
    xform(g, { p: [x + Math.cos(ang) * tilt * sh, sh * 0.95, z + Math.sin(ang) * tilt * sh], s: [1, kind === 1 ? 0.6 : 0.85, 1], r: [Math.sin(ang) * tilt, 0, -Math.cos(ang) * tilt] });
    b.addColored(g, matStandard);
    b.add(new THREE.CylinderGeometry(0.088 * s, 0.04 * s, 0.015, 8), kind === 2 ? 0x9fe8e0 : 0xcbb898, {
      p: [x + Math.cos(ang) * tilt * sh, sh * 0.95 - 0.006, z + Math.sin(ang) * tilt * sh],
      r: [Math.sin(ang) * tilt, 0, -Math.cos(ang) * tilt],
    });
  }
  return finalize(b);
}

function makeFlower(seed: number, palette: number[]): THREE.BufferGeometry {
  const r = rng(seed);
  setColorSeed(seed);
  const b = new ModelBuilder();
  b.aoHeight = 0.1;
  const n = 5;
  for (let i = 0; i < n; i++) {
    const ang = r() * 6.28;
    const d = range(r, 0, 0.18);
    const h = range(r, 0.18, 0.38);
    const x = Math.cos(ang) * d, z = Math.sin(ang) * d;
    b.add(new THREE.CylinderGeometry(0.006, 0.008, h, 3), 0x4f7a32, { p: [x, h / 2, z] });
    const col = palette[i % palette.length];
    b.add(new THREE.IcosahedronGeometry(0.045, 0), col, { p: [x, h, z], s: [1, 0.4, 1], r: [0, r() * 3, 0] });
    b.add(new THREE.IcosahedronGeometry(0.018, 0), 0xe0b93a, { p: [x, h + 0.015, z] });
  }
  for (let i = 0; i < 3; i++) {
    const ang = r() * 6.28;
    b.add(new THREE.TetrahedronGeometry(0.07, 0), 0x46703a, { p: [Math.cos(ang) * 0.08, 0.03, Math.sin(ang) * 0.08], s: [1, 0.25, 0.5], r: [0, ang, 0] });
  }
  return finalize(b);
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
    flower: [makeFlower(101, [0xe3c04a, 0xe8e4d8]), makeFlower(102, [0x7b6fd0, 0x9a8ae0]), makeFlower(103, [0xc2453b, 0xd9774a])],
  };
  return cache;
}
