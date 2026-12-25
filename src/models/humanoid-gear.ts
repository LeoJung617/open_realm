// Hand-held gear of the humanoid rigs: weapons, tools and shields as small static models that
// hang on a hand or forearm bone. Sized about 1.3× life and never thinner than ~3 cm, so a blade
// is still a few solid pixels when the whole figure is 80 pixels tall.
import * as THREE from 'three';
import { colored, matEmissive, matMetal, matStandard } from './materials';
import { ModelBuilder, lathe, smoothstep, sweep, xform, type V3 } from './util';
import { TAU, chunk, ell, indexed, lerp, loft, mix, orient, paint, shade, type AO, type Paint, type Ring, type WeaponKind } from './humanoid-kit';

export interface WeaponModel {
  group: THREE.Group;
  /** tip in the group's space (VFX anchor) */
  tip: THREE.Vector3;
  /** held in the left hand (bows) */
  left: boolean;
  /** needs both hands on the grip */
  twoHanded: boolean;
  string?: { a: THREE.Mesh; b: THREE.Mesh; top: THREE.Vector3; bottom: THREE.Vector3; rest: THREE.Vector3 };
}

const WOOD = 0x5a4028;
const GRIP = 0x2e2018;
const IRON = 0x6f747a;
const STEEL = 0xb9bfc6;
const BRASS = 0xa9853c;

function mb(b: ModelBuilder, geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, o: AO = {}): void {
  const g = colored(geo, color, 0, 1, o.surf ?? 'plain');
  xform(g, o);
  if (o.paint) paint(g, o.paint);
  b.addColored(g, o.mat ?? matStandard);
}
const M: AO = { mat: matMetal, surf: 'metal' };

/**
 * Faceted blade along +z: width along x, thickness along y. A flat with two bevels per side,
 * straight to `len - tipLen`, then an angular point. Flat-shaded so each bevel catches its own light.
 */
function bladeGeo(len: number, hw0: number, hw1: number, ht: number, tipLen: number): THREE.BufferGeometry {
  const sec = (hw: number, t: number): number[][] => [[hw, 0], [hw * 0.4, t], [-hw * 0.4, t], [-hw, 0], [-hw * 0.4, -t], [hw * 0.4, -t]];
  const stations: [number, number, number][] = [[0, hw0, ht], [(len - tipLen) * 0.55, lerp(hw0, hw1, 0.55), ht], [len - tipLen, hw1, ht * 0.9], [len - tipLen * 0.4, hw1 * 0.6, ht * 0.7]];
  const pos: number[] = [], idx: number[] = [];
  for (const [z, hw, t] of stations) for (const [x, y] of sec(hw, t)) pos.push(x, y, z);
  const n = 6;
  for (let i = 0; i < stations.length - 1; i++) {
    for (let j = 0; j < n; j++) {
      const a = i * n + j, b = i * n + ((j + 1) % n), c = a + n, d = b + n;
      idx.push(a, b, c, b, d, c);
    }
  }
  const tip = pos.length / 3;
  pos.push(0, 0, len);
  const last = (stations.length - 1) * n;
  for (let j = 0; j < n; j++) idx.push(last + j, last + ((j + 1) % n), tip);
  const base = pos.length / 3;
  pos.push(0, 0, 0);
  for (let j = 0; j < n; j++) idx.push(base, (j + 1) % n, j);
  const g = orient(indexed(pos, idx)).toNonIndexed();
  g.computeVertexNormals();
  return g;
}
/** lighter bevels, darker fuller down the middle */
const bladePaint = (hw: number): Paint => (p, _n, c) => {
  const ax = Math.abs(p.x) / hw;
  c.multiplyScalar(ax > 0.42 ? 1.18 : 0.74);
};

/** wrapped grip along z */
function gripGeo(z0: number, z1: number, r: number): THREE.BufferGeometry {
  const prof: [number, number][] = [];
  const n = Math.max(2, Math.round((z1 - z0) / 0.035));
  for (let i = 0; i <= n; i++) prof.push([r + (i % 2 ? 0.004 : 0), lerp(z0, z1, i / n)]);
  return lathe(prof, 7).rotateX(Math.PI / 2);
}
/** round shaft along z with a slight wobble so it is not a perfect stick */
function shaftGeo(z0: number, z1: number, r0: number, r1: number, wobble = 0.006, n = 6): THREE.BufferGeometry {
  const pts: V3[] = [];
  for (let k = 0; k <= n; k++) pts.push([wobble * Math.sin(k * 1.7), wobble * Math.cos(k * 2.3), lerp(z0, z1, k / n)]);
  return sweep(pts, (t) => lerp(r0, r1, t), 6);
}

/** axe blade: a lens from the eye (thick) to the edge (thin), growing wider towards the edge; edge towards −y */
function axeHead(reach: number, eyeLen: number, edgeLen: number, thick: number, beard = 0.3): THREE.BufferGeometry {
  const rings: Ring[] = [];
  for (let i = 0; i <= 5; i++) {
    const u = i / 5;
    const half = lerp(eyeLen / 2, edgeLen / 2, Math.pow(u, 1.5));
    const zc = -beard * edgeLen * Math.pow(u, 1.6) * 0.5;
    rings.push({ y: -u * reach, rx: lerp(thick / 2, 0.006, Math.pow(u, 0.7)), zf: half, zb: half, z: zc, e: 0.55 });
  }
  // crescent edge: the middle of the edge bulges out
  return loft(rings, 10, { capBot: false, capTop: true, fn: (p, _a, i) => { if (i >= 4) { const t = p.z / (edgeLen / 2); p.y -= reach * 0.14 * (1 - Math.min(1, t * t)) * (i === 5 ? 1 : 0.5); } } });
}

export function buildWeapon(kind: WeaponKind, tint?: number, glow?: number): WeaponModel | null {
  if (kind === 'none') return null;
  const b = new ModelBuilder();
  b.aoHeight = 0;
  let tip = new THREE.Vector3(0, 0, 1);
  let string: WeaponModel['string'];
  let left = false, twoHanded = false;
  const steel = tint ?? STEEL;
  const guardCol = mix(shade(steel, 0.55), BRASS, 0.45);
  switch (kind) {
    case 'sword': {
      mb(b, gripGeo(-0.1, 0.1, 0.02), GRIP, { surf: 'leather' });
      mb(b, chunk(0.07, 0.06, 0.07, 0.3), guardCol, { ...M, p: [0, 0, -0.135] });
      mb(b, chunk(0.3, 0.04, 0.05, 0.3), guardCol, { ...M, p: [0, 0, 0.115] });
      for (const s of [-1, 1]) mb(b, chunk(0.05, 0.05, 0.065, 0.3), shade(guardCol, 0.85), { ...M, p: [s * 0.15, 0, 0.128] });
      mb(b, bladeGeo(0.95, 0.044, 0.034, 0.013, 0.2), steel, { ...M, p: [0, 0, 0.13], paint: bladePaint(0.044) });
      tip = new THREE.Vector3(0, 0, 1.06);
      break;
    }
    case 'dagger': {
      mb(b, gripGeo(-0.07, 0.07, 0.019), GRIP, { surf: 'leather' });
      mb(b, chunk(0.055, 0.05, 0.05, 0.3), guardCol, { ...M, p: [0, 0, -0.095] });
      mb(b, chunk(0.16, 0.036, 0.04, 0.3), guardCol, { ...M, p: [0, 0, 0.085] });
      mb(b, bladeGeo(0.38, 0.034, 0.026, 0.012, 0.14), steel, { ...M, p: [0, 0, 0.095], paint: bladePaint(0.034) });
      tip = new THREE.Vector3(0, 0, 0.46);
      break;
    }
    case 'greatsword': {
      twoHanded = true;
      mb(b, gripGeo(-0.27, 0.14, 0.023), GRIP, { surf: 'leather' });
      mb(b, chunk(0.09, 0.075, 0.09, 0.3), shade(IRON, 0.8), { ...M, p: [0, 0, -0.31] });
      mb(b, chunk(0.5, 0.05, 0.06, 0.3), shade(IRON, 0.8), { ...M, p: [0, 0, 0.16] });
      for (const s of [-1, 1]) mb(b, chunk(0.07, 0.06, 0.1, 0.3), shade(IRON, 0.65), { ...M, p: [s * 0.25, 0, 0.19] });
      // ricasso lugs
      for (const s of [-1, 1]) mb(b, chunk(0.06, 0.03, 0.06, 0.3), shade(steel, 0.8), { ...M, p: [s * 0.075, 0, 0.36] });
      mb(b, bladeGeo(1.45, 0.066, 0.05, 0.017, 0.3), steel, { ...M, p: [0, 0, 0.18], paint: bladePaint(0.066) });
      tip = new THREE.Vector3(0, 0, 1.6);
      break;
    }
    case 'axe': {
      mb(b, shaftGeo(-0.2, 0.8, 0.024, 0.027), WOOD, { surf: 'wood' });
      mb(b, gripGeo(-0.17, 0.05, 0.028), GRIP, { surf: 'leather' });
      mb(b, axeHead(0.25, 0.11, 0.3, 0.06), steel, { ...M, p: [0, -0.02, 0.69], paint: (p, _n, c) => c.multiplyScalar(p.y < -0.2 ? 1.3 : 0.8) });
      mb(b, chunk(0.07, 0.09, 0.13, 0.25), shade(IRON, 0.7), { ...M, p: [0, 0.01, 0.69] });
      mb(b, chunk(0.04, 0.09, 0.06, 0.3, 0.3, 0.5), shade(IRON, 0.8), { ...M, p: [0, 0.085, 0.69] });
      tip = new THREE.Vector3(0, -0.24, 0.69);
      break;
    }
    case 'greataxe': {
      twoHanded = true;
      mb(b, shaftGeo(-0.55, 1.2, 0.028, 0.03), shade(WOOD, 0.8), { surf: 'wood' });
      mb(b, gripGeo(-0.3, 0.12, 0.033), GRIP, { surf: 'leather' });
      for (const z of [0.55, 0.78]) mb(b, chunk(0.075, 0.075, 0.05, 0.3), shade(IRON, 0.7), { ...M, p: [0, 0, z] });
      mb(b, axeHead(0.42, 0.16, 0.6, 0.08, 0.2), steel, { ...M, p: [0, -0.02, 1.04], paint: (p, _n, c) => c.multiplyScalar(p.y < -0.33 ? 1.3 : 0.75) });
      mb(b, axeHead(0.2, 0.14, 0.24, 0.07, 0), shade(steel, 0.85), { ...M, p: [0, 0.02, 1.04], r: [0, 0, Math.PI] });
      mb(b, chunk(0.085, 0.11, 0.19, 0.25), shade(IRON, 0.6), { ...M, p: [0, 0, 1.04] });
      mb(b, lathe([[0.03, 0], [0.022, 0.1], [0.001, 0.2]], 5).rotateX(Math.PI / 2), shade(steel, 0.9), { ...M, p: [0, 0, 1.2] });
      tip = new THREE.Vector3(0, -0.3, 1.1);
      break;
    }
    case 'mace': {
      mb(b, shaftGeo(-0.16, 0.62, 0.023, 0.025, 0.002), shade(IRON, 0.7), M);
      mb(b, gripGeo(-0.14, 0.07, 0.027), GRIP, { surf: 'leather' });
      mb(b, chunk(0.06, 0.06, 0.05, 0.3), shade(IRON, 0.8), { ...M, p: [0, 0, -0.18] });
      mb(b, ell(0.075, 0.075, 0.095, 8, 5), shade(steel, 0.8), { ...M, p: [0, 0, 0.7] });
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        mb(b, chunk(0.035, 0.075, 0.17, 0.25, 1, 0.45), steel, { ...M, p: [Math.cos(a) * 0.085, Math.sin(a) * 0.085, 0.7], r: [0, 0, a - Math.PI / 2] });
      }
      mb(b, lathe([[0.03, 0], [0.001, 0.08]], 5).rotateX(Math.PI / 2), steel, { ...M, p: [0, 0, 0.78] });
      tip = new THREE.Vector3(0, 0, 0.84);
      break;
    }
    case 'hammer': {
      mb(b, shaftGeo(-0.16, 0.5, 0.024, 0.026), WOOD, { surf: 'wood' });
      mb(b, gripGeo(-0.13, 0.06, 0.028), GRIP, { surf: 'leather' });
      mb(b, chunk(0.1, 0.24, 0.11, 0.18), steel, { ...M, p: [0, 0, 0.5], paint: (p, _n, c) => c.multiplyScalar(Math.abs(p.y) > 0.085 ? 1.2 : 0.8) });
      mb(b, chunk(0.115, 0.05, 0.125, 0.2), shade(steel, 0.7), { ...M, p: [0, 0, 0.5] });
      tip = new THREE.Vector3(0, -0.12, 0.5);
      break;
    }
    case 'club': {
      const pts: V3[] = [[0, 0, -0.16], [0.004, 0.003, 0.15], [-0.004, 0.006, 0.5], [0.004, 0, 0.74], [0, 0, 0.8]];
      mb(b, sweep(pts, [0.022, 0.026, 0.05, 0.058, 0.03], 7), shade(WOOD, 0.9), { surf: 'wood' });
      mb(b, gripGeo(-0.14, 0.06, 0.027), GRIP, { surf: 'leather' });
      for (let i = 0; i < 5; i++) {
        const a = i * 2.4, z = 0.5 + i * 0.06;
        mb(b, lathe([[0.018, 0], [0.001, 0.07]], 4), shade(IRON, 1.1), { ...M, p: [Math.cos(a) * 0.05, Math.sin(a) * 0.05, z], r: [0, 0, a - Math.PI / 2] });
      }
      mb(b, chunk(0.12, 0.12, 0.04, 0.3), shade(IRON, 0.7), { ...M, p: [0, 0, 0.62] });
      tip = new THREE.Vector3(0, 0, 0.8);
      break;
    }
    case 'spear': {
      twoHanded = false;
      mb(b, shaftGeo(-0.75, 1.15, 0.021, 0.021, 0.003, 8), WOOD, { surf: 'wood' });
      mb(b, gripGeo(-0.1, 0.1, 0.025), GRIP, { surf: 'leather' });
      mb(b, lathe([[0.03, 0], [0.024, 0.1], [0.03, 0.13]], 6).rotateX(Math.PI / 2), shade(IRON, 0.8), { ...M, p: [0, 0, 1.08] });
      mb(b, bladeGeo(0.36, 0.05, 0.036, 0.014, 0.2), steel, { ...M, p: [0, 0, 1.2], paint: bladePaint(0.05) });
      mb(b, lathe([[0.001, 0], [0.024, 0.05], [0.021, 0.1]], 6).rotateX(Math.PI / 2), shade(IRON, 0.7), { ...M, p: [0, 0, -0.8] });
      tip = new THREE.Vector3(0, 0, 1.56);
      break;
    }
    case 'scythe': {
      twoHanded = true;
      mb(b, shaftGeo(-0.7, 1.15, 0.024, 0.024, 0.012, 8), shade(WOOD, 0.7), { surf: 'wood' });
      mb(b, gripGeo(-0.28, -0.08, 0.029), GRIP, { surf: 'leather' });
      mb(b, chunk(0.065, 0.1, 0.09, 0.25), shade(IRON, 0.6), { ...M, p: [0, 0, 1.12] });
      // long curved blade sweeping down (−y) and back
      const pts: V3[] = [];
      for (let i = 0; i <= 7; i++) { const t = i / 7; pts.push([0, -0.03 - 0.78 * Math.sin(t * 1.45), 1.13 + 0.3 * Math.sin(t * 2.6) - 0.34 * t * t]); }
      mb(b, sweep(pts, (t) => 0.075 * (1 - 0.9 * Math.pow(t, 1.6)) + 0.006, 6, { flat: [0.2, 1] }), steel, { ...M, paint: (_p, n, c) => c.multiplyScalar(0.8 + 0.4 * Math.abs(n.x)) });
      tip = new THREE.Vector3(0, -0.8, 1.02);
      break;
    }
    case 'shovel': {
      twoHanded = true;
      mb(b, shaftGeo(-0.5, 0.62, 0.021, 0.022, 0.003), WOOD, { surf: 'wood' });
      mb(b, chunk(0.15, 0.04, 0.045, 0.3), shade(WOOD, 0.85), { surf: 'wood', p: [0, 0, -0.52] });
      // spade: a shallow scoop
      const scoop: Ring[] = [
        { y: 0.6, rx: 0.045, zf: 0.016, e: 0.6 }, { y: 0.68, rx: 0.115, zf: 0.016, e: 0.5 }, { y: 0.84, rx: 0.115, zf: 0.014, e: 0.5 }, { y: 0.93, rx: 0.075, zf: 0.008, e: 0.7 }, { y: 0.965, rx: 0.02, zf: 0.005 },
      ];
      mb(b, loft(scoop, 8, { capBot: true, capTop: true }).rotateX(Math.PI / 2), shade(IRON, 1.05), { ...M, paint: (p, _n, c) => c.multiplyScalar(p.z > 0.88 ? 1.3 : 0.85) });
      tip = new THREE.Vector3(0, 0, 0.96);
      break;
    }
    case 'staff': {
      const wood = tint ?? WOOD;
      const pts: V3[] = [];
      for (let k = 0; k <= 8; k++) pts.push([0.012 * Math.sin(k * 1.7), 0.011 * Math.cos(k * 2.3), lerp(-0.85, 1.0, k / 8)]);
      mb(b, sweep(pts, (t) => 0.024 + 0.008 * t + 0.004 * Math.sin(t * 23), 6), wood, { surf: 'wood' });
      mb(b, gripGeo(-0.1, 0.12, 0.034), GRIP, { surf: 'leather' });
      // gnarled claw holding the stone
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * TAU + 0.4;
        const c = Math.cos(a), s = Math.sin(a), c2 = Math.cos(a + 0.5), s2 = Math.sin(a + 0.5);
        mb(b, sweep([[c * 0.02, s * 0.02, 0.96], [c * 0.085, s * 0.085, 1.07], [c2 * 0.09, s2 * 0.09, 1.2], [c2 * 0.04, s2 * 0.04, 1.3]], (t) => 0.024 - 0.012 * t, 5), shade(wood, 0.8), { surf: 'wood' });
      }
      mb(b, new THREE.OctahedronGeometry(0.062, 0), 0xffffff, { p: [0, 0, 1.17], s: [1, 1, 1.45], mat: matEmissive(glow ?? 0x9a7bff, 2.2) });
      tip = new THREE.Vector3(0, 0, 1.2);
      break;
    }
    case 'torch': {
      mb(b, shaftGeo(-0.14, 0.46, 0.024, 0.03, 0.003), WOOD, { surf: 'wood' });
      const prof: [number, number][] = [];
      for (let i = 0; i <= 5; i++) { const t = i / 5; prof.push([0.036 + 0.026 * Math.sin(Math.PI * Math.min(1, t * 1.1)) + (i % 2 ? 0.005 : 0), lerp(0.42, 0.6, t)]); }
      mb(b, lathe(prof, 7).rotateX(Math.PI / 2), 0x241a14, { surf: 'cloth' });
      mb(b, lathe([[0.04, 0.4], [0.044, 0.42], [0.04, 0.44]], 7).rotateX(Math.PI / 2), shade(IRON, 0.7), M);
      const flame = matEmissive(tint ?? 0xff8a2a, 2.5);
      mb(b, lathe([[0.001, 0.56], [0.055, 0.6], [0.062, 0.66], [0.04, 0.74], [0.001, 0.84]], 6).rotateX(Math.PI / 2), 0xffffff, { mat: flame });
      tip = new THREE.Vector3(0, 0, 0.7);
      break;
    }
    case 'bow': {
      left = true;
      const wood2 = tint ?? 0x6b4a2c;
      const L = 0.78;
      const pts: V3[] = [];
      for (let i = 0; i <= 12; i++) {
        const u = -1 + (2 * i) / 12;
        const au = Math.abs(u);
        pts.push([0, 0.2 * u * u - 0.1 * smoothstep(0.74, 1, au) * (au - 0.74) * 4, u * L]);
      }
      mb(b, sweep(pts, (t) => 0.027 - 0.012 * Math.abs(2 * t - 1) ** 0.9, 6, { flat: [1, 0.75] }), wood2, { surf: 'wood', paint: (p, _n, c) => c.multiplyScalar(Math.abs(p.z) > 0.6 ? 0.7 : 1) });
      mb(b, gripGeo(-0.1, 0.1, 0.03), GRIP, { surf: 'leather' });
      for (const s of [-1, 1]) mb(b, chunk(0.04, 0.045, 0.06, 0.3), 0xd8cdb0, { surf: 'bone', p: [0, pts[s > 0 ? 12 : 0][1], s * (L - 0.01)] });
      const top = new THREE.Vector3(...pts[12]).add(new THREE.Vector3(0, 0.004, -0.02));
      const bottom = new THREE.Vector3(...pts[0]).add(new THREE.Vector3(0, 0.004, 0.02));
      const rest = new THREE.Vector3(0, top.y, 0);
      const sg = new THREE.BoxGeometry(0.014, 0.014, 1);
      const sa = new THREE.Mesh(sg, matStandard);
      const sb = new THREE.Mesh(sg.clone(), matStandard);
      for (const m of [sa, sb]) {
        const n = m.geometry.attributes.position.count;
        const col = new Float32Array(n * 3).fill(0.78);
        m.geometry.setAttribute('color', new THREE.BufferAttribute(col, 3));
        m.geometry.setAttribute('surf', new THREE.BufferAttribute(new Float32Array(n), 1));
        m.castShadow = false;
      }
      string = { a: sa, b: sb, top, bottom, rest };
      tip = new THREE.Vector3(0, -0.05, 0);
      break;
    }
  }
  const group = b.build('weapon-' + kind);
  if (string) group.add(string.a, string.b);
  return { group, tip, left, twoHanded, string };
}

/**
 * Round shield: tinted boards (or a steel face when the tint is a grey), a dark iron rim, a boss
 * and the inside with its arm strap. Built with the face towards +x, centred on the forearm.
 */
export function buildShield(tint: number, style: 'round' | 'kite' = 'round'): THREE.Group {
  const b = new ModelBuilder();
  b.aoHeight = 0;
  const c = new THREE.Color(tint);
  const sat = Math.max(c.r, c.g, c.b) - Math.min(c.r, c.g, c.b);
  const steelFace = sat < 0.06 && c.g > 0.2;
  const R = 0.37;
  const face: AO = steelFace ? { mat: matMetal, surf: 'metal' } : { surf: 'wood' };
  const kite = style === 'kite';
  // outline radius by angle (0 = up): round, or a kite that runs to a point at the bottom
  const rad = (a: number): number => {
    if (!kite) return R;
    const down = Math.max(0, -Math.cos(a));
    return R * (0.92 + 0.62 * Math.pow(down, 2.2));
  };
  const dome = (r01: number) => 0.06 * (1 - r01 * r01);
  const rings = 3, seg = 14;
  const disc = (side: number, off: number): THREE.BufferGeometry => {
    const pos: number[] = [0.03 * side + (side > 0 ? dome(0) : 0) + off, 0, 0], idx: number[] = [];
    for (let i = 1; i <= rings; i++) {
      for (let j = 0; j < seg; j++) {
        const a = (j / seg) * TAU, t = i / rings, r = rad(a) * t;
        pos.push(0.03 * side + (side > 0 ? dome(t) : -0.012 * (1 - t)) + off, Math.cos(a) * r, Math.sin(a) * r);
      }
    }
    for (let j = 0; j < seg; j++) idx.push(0, 1 + j, 1 + ((j + 1) % seg));
    for (let i = 1; i < rings; i++) {
      for (let j = 0; j < seg; j++) {
        const a0 = 1 + (i - 1) * seg + j, b0 = 1 + (i - 1) * seg + ((j + 1) % seg), c0 = a0 + seg, d0 = b0 + seg;
        idx.push(a0, c0, b0, b0, c0, d0);
      }
    }
    return orient(indexed(pos, idx), new THREE.Vector3(-side * 5, 0, 0));
  };
  // face: boards (alternating tones) with a darker lower half, like a parted field
  mb(b, disc(1, 0), tint, {
    ...face,
    paint: (p, _n, cc) => {
      const board = Math.floor((p.z + R) / (R * 2 / 5));
      cc.multiplyScalar((steelFace ? 1 : board % 2 ? 0.86 : 1.06) * (p.y < -0.02 ? 0.72 : 1));
    },
  });
  mb(b, disc(-1, 0), shade(steelFace ? 0x4a3a2a : tint, 0.5), { surf: 'wood' });
  // rim
  const rimGeo = (() => {
    const pos: number[] = [], idx: number[] = [];
    const prof: [number, number][] = [[-0.03, -0.022], [0.045, -0.022], [0.06, 0.012], [0.03, 0.03], [-0.03, 0.02]];
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * TAU, r = rad(a);
      for (const [px, pr] of prof) pos.push(px, Math.cos(a) * (r + pr), Math.sin(a) * (r + pr));
    }
    const n = prof.length;
    for (let j = 0; j < seg; j++) {
      for (let k = 0; k < n; k++) {
        const a0 = j * n + k, b0 = j * n + ((k + 1) % n), c0 = ((j + 1) % seg) * n + k, d0 = ((j + 1) % seg) * n + ((k + 1) % n);
        idx.push(a0, c0, b0, b0, c0, d0);
      }
    }
    return orient(indexed(pos, idx));
  })();
  mb(b, rimGeo, shade(IRON, 0.62), M);
  // boss and studs
  mb(b, lathe([[0.115, 0], [0.105, 0.02], [0.075, 0.06], [0.03, 0.085], [0.0, 0.09]], 9).rotateZ(-Math.PI / 2), shade(IRON, 1.05), { ...M, p: [0.075, 0, 0] });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU + 0.52, r = rad(a) * 0.8;
    mb(b, chunk(0.03, 0.045, 0.045, 0.3), shade(IRON, 1.1), { ...M, p: [0.05, Math.cos(a) * r, Math.sin(a) * r] });
  }
  // arm strap and grip on the inside
  mb(b, chunk(0.04, 0.3, 0.07, 0.25), 0x2e2018, { surf: 'leather', p: [-0.045, 0, 0] });
  const g = b.build('shield');
  return g;
}

export { IRON, STEEL, BRASS, WOOD };
