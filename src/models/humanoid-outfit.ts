// What a humanoid wears and carries: garments by armour class (cloth, leather, mail, plate, robe),
// headwear (hoods, helms, crown, hats), cloaks and mantles, belts, scabbards, packs and aprons.
// Composition rule for the pixel-art picture: few bold layered shapes, neighbours far apart in
// value (dark leather | pale linen | bright steel), and an outline broken by hood peaks, torn
// hems, a single pauldron, a scabbard and whatever is strapped to the back.
import * as THREE from 'three';
import { matMetal, matStandard } from './materials';
import { lathe, smoothstep, sweep, welded, type V3 } from './util';
import {
  TAU, band, chunk, clamp, desat, ell, grid, hash1, hoop, interp, lerp, lining, loft, luma, mix, orient, paints, rigid, ringAt, ringAtOff, shade,
  skirtW, spow, capeW, torsoPt, torsoW, torsoZ, topLight, vgrad, jointW,
  type AO, type Kit, type Paint, type Ring, type WFn,
} from './humanoid-kit';
import { ARM, LEG, Frame, Head, buildArms, buildHead, buildLegs, buildTorso, glowMat, limbRings, type Look } from './humanoid-body';

const _p = new THREE.Vector3();
const _q = new THREE.Vector3();
const M: AO = { mat: matMetal, surf: 'metal' };
/**
 * Corroded metal (what the undead wear) is drawn dull instead of polished: polished metal shows
 * only what it reflects, and underground there is nothing to reflect, so it would vanish.
 * Switch on before building such a figure and off again after.
 */
export function corroded(on: boolean): void {
  M.mat = on ? matStandard : matMetal;
}

function sat(hex: number): number {
  const r = (hex >> 16) & 255, g = (hex >> 8) & 255, b = hex & 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
  return mx === 0 ? 0 : (mx - mn) / mx;
}

// ================================================================ skirts, belts, small gear

interface SkirtO {
  yTop?: number; yBot: number;
  rx: number; zf: number; zb: number;
  fold?: number; folds?: number;
  off?: number;
  /** hem: 'even' | 'ragged' | 'dagged' (triangular teeth) | 'tabs' (rounded leather tabs) */
  hem?: 'even' | 'ragged' | 'dagged' | 'tabs';
  cols?: number; rows?: number;
  surf?: 'cloth' | 'leather' | 'metal';
  mat?: THREE.Material;
  /** band of this colour along the hem */
  trim?: number | null;
  lining?: number;
  /** open front: the skirt is slit from this azimuth half-width (radians) */
  slit?: number;
}

/** Skirt hanging from the belt line: a two-sided shell whose front and back follow the thighs. */
export function buildSkirt(F: Frame, color: number, o: SkirtO): void {
  const { K, L } = F;
  const yTop = F.ty(o.yTop ?? 1.0), yBot = F.ty(o.yBot);
  const r0 = ringAtOff(F.R, yTop, o.off ?? 0.014);
  const fold = o.fold ?? 0.05, nf = o.folds ?? 6;
  const cols = o.cols ?? 14, rows = o.rows ?? 4;
  const hem = o.hem ?? 'even';
  const pt = (a: number, t: number, out: THREE.Vector3) => {
    const f = 1 + fold * t * Math.sin(a * nf + 0.5 + L.seed);
    const s = Math.sin(a), c = Math.cos(a);
    const tt = Math.pow(t, 0.8);
    const rx = lerp(r0.rx, o.rx, tt) * f, zf = lerp(r0.zf, o.zf, tt) * f, zb = lerp(r0.zb ?? r0.zf, o.zb, tt) * f;
    let y = lerp(yTop, yBot, t);
    if (t > 0.99) {
      if (hem === 'ragged') y += 0.05 * hash1(Math.round(a * 40) + L.seed * 7) - 0.01;
      else if (hem === 'dagged') y += 0.07 * Math.abs(((a * cols) / TAU) % 2 - 1) - 0.02;
      else if (hem === 'tabs') y += 0.05 * Math.pow(Math.abs(Math.sin((a * cols) / 4)), 3);
      else y += 0.012 * Math.sin(a * 5 + 1);
    }
    out.set(rx * spow(s, 0.88), y, (c >= 0 ? zf : zb) * spow(c, 0.88));
  };
  const slit = o.slit ?? 0;
  const a0 = slit, a1 = TAU - slit;
  const g = slit
    ? grid(cols, rows, false, (u, v, out) => pt(lerp(a0, a1, u), v, out))
    : grid(cols, rows, true, (u, v, out) => pt(u * TAU, v, out));
  const trim = o.trim != null ? new THREE.Color(o.trim) : null;
  const span = yTop - yBot;
  K.sheet(g, color, skirtW(K.B, yTop - 0.02, yBot + 0.2 * span), {
    surf: o.surf ?? 'cloth', mat: o.mat, lining: o.lining ?? shade(color, 0.42),
    paint: (p, n, c) => {
      const a = Math.atan2(p.x, p.z);
      c.multiplyScalar(0.8 + 0.16 * (0.5 + 0.5 * Math.sin(a * nf + 0.5 + L.seed)) * smoothstep(yTop, yTop - 0.15, p.y) + 0.14 * smoothstep(yBot, yTop, p.y) + 0.06 * n.y);
      if (trim && p.y < yBot + 0.055) c.copy(trim);
      else c.multiplyScalar(lerp(0.78, 1, smoothstep(yBot, yBot + 0.12, p.y)));
    },
  });
}

/** Belt round the waist with a big buckle; returns the z of the front so gear can hang from it. */
export function buildBelt(F: Frame, color: number, o: { y?: number; h?: number; buckle?: number | null; rope?: boolean } = {}): void {
  const { K } = F;
  const tw = torsoW(K.B, K.J);
  const y = o.y ?? 1.005, h = o.h ?? 0.075;
  const ys = [y - h / 2, y - h / 2 + 0.012, y + h / 2 - 0.012, y + h / 2];
  K.addW(loft(ys.map((yy, i) => ringAtOff(F.R, F.ty(yy), i === 0 || i === 3 ? 0.014 : 0.03)), 12), color, tw, { surf: o.rope ? 'cloth' : 'leather', paint: topLight(0.25) });
  if (o.buckle !== null) {
    const bz = torsoZ(F.R, 0, F.ty(y), true, 0.034);
    const bc = o.buckle ?? 0x9a7b3a;
    K.addW(chunk(0.095, 0.09, 0.03, 0.26), bc, rigid(K.B.hips), { p: [0, F.ty(y), bz], paint: topLight(0.3) });
    K.addW(chunk(0.05, 0.045, 0.02, 0.3), shade(color, 0.7), rigid(K.B.hips), { p: [0, F.ty(y), bz + 0.012] });
  }
}

/** Belt pouch with a lighter flap, hung at azimuth a (0 = front, + = towards the left hip). */
export function buildPouch(F: Frame, a: number, color: number, size = 1): void {
  const { K } = F;
  const y = F.ty(0.93);
  torsoPt(F.R, y, a, 0.05 * size, _p);
  const rot: V3 = [0, a, 0];
  K.addW(chunk(0.12 * size, 0.13 * size, 0.08 * size, 0.24, 0.9, 0.9), color, rigid(K.B.hips), { surf: 'leather', p: [_p.x, y, _p.z], r: rot, paint: (p, n, c) => c.multiplyScalar(0.85 + 0.2 * n.y + 0.2 * smoothstep(y - 0.06, y + 0.06, p.y)) });
  K.addW(chunk(0.13 * size, 0.06 * size, 0.09 * size, 0.3), shade(color, 1.35), rigid(K.B.hips), { surf: 'leather', p: [_p.x, y + 0.045 * size, _p.z], r: rot });
  torsoPt(F.R, y, a, 0.094 * size, _q);
  K.addW(chunk(0.03, 0.035, 0.02, 0.3), 0x9a7b3a, rigid(K.B.hips), { p: [_q.x, y + 0.012, _q.z], r: rot });
}

/** Empty scabbard hanging from the left hip on its own swinging bone. */
export function buildScabbard(F: Frame, long = true): void {
  const { K, L } = F;
  const b = K.B.scab;
  const len = long ? 0.74 : 0.36;
  // down and back from the hip
  const dir = new THREE.Vector3(0.1, -0.84, -0.53).normalize();
  const pts: V3[] = [];
  for (let i = 0; i <= 3; i++) { const t = i / 3; pts.push([0.03 + dir.x * len * t, -0.02 + dir.y * len * t, -0.02 + dir.z * len * t]); }
  const col = shade(L.leather, 0.72);
  K.add(b, sweep(pts, (t) => 0.044 - 0.014 * t, 6, { flat: [0.55, 1] }), col, {
    surf: 'leather',
    paint: (p, _n, c) => {
      const t = (-0.02 - p.y) / (-dir.y * len);
      if (t < 0.1 || t > 0.86) c.setHex(shade(L.metal, 1.15)); // throat and chape
      else if (Math.abs(t - 0.36) < 0.045) c.setHex(shade(L.metal, 0.9));
    },
  });
  // suspension strap up to the belt
  K.add(b, sweep([[0.0, 0.03, 0.03], [0.035, -0.03, -0.02], [0.05, -0.16, -0.1]], 0.022, 4, { flat: [0.4, 1] }), shade(L.leather, 1.1), { surf: 'leather' });
}

/** Apron over the chest and lap (smith: scorched leather, innkeeper: stained linen). */
export function buildApron(F: Frame, color: number): void {
  const { K } = F;
  const { B, J } = K;
  const tw = torsoW(B, J);
  const yTop = F.ty(1.33), yBelt = F.ty(1.0), yBot = F.ty(0.5);
  const half = 1.05;
  const g = grid(6, 7, false, (u, v, out) => {
    const y = lerp(yTop, yBot, v);
    const narrow = y > yBelt ? lerp(1, 0.62, smoothstep(yBelt + 0.05, yTop, y)) : 1;
    const a = (u - 0.5) * 2 * half * narrow;
    if (y >= yBelt) torsoPt(F.R, y, a, 0.03, out);
    else {
      const t = (yBelt - y) / (yBelt - yBot);
      const r0 = ringAtOff(F.R, yBelt, 0.03);
      const rx = lerp(r0.rx, 0.24 * F.bw, t), zf = lerp(r0.zf, 0.19 + 0.02 * F.bw, t);
      out.set(rx * spow(Math.sin(a), 0.88), y, zf * spow(Math.cos(a), 0.88));
    }
  });
  const leather = luma(color) < 0.3;
  const wf: WFn = (p) => (p.y >= yBelt - 0.02 ? tw(p) : skirtW(B, yBelt - 0.02, yBot + 0.15)(p));
  K.sheet(g, color, wf, {
    surf: leather ? 'leather' : 'cloth', thick: 0.012,
    paint: (p, n, c) => {
      c.multiplyScalar(0.86 + 0.2 * smoothstep(yBot, yTop, p.y) + 0.06 * n.y);
      if (leather) c.multiplyScalar(lerp(0.62, 1, smoothstep(yBot, yBot + 0.22, p.y))); // soot
      else c.multiplyScalar(1 - 0.22 * Math.max(0, Math.sin(p.x * 31 + p.y * 17)) * smoothstep(yBelt, yBot, p.y)); // stains
    },
  });
  // neck loop and waist tie
  const zc = torsoZ(F.R, 0.07, yTop, true, 0.032);
  for (const s of [-1, 1]) {
    K.addW(sweep([[s * 0.07, yTop, zc], [s * 0.1, F.ty(1.43), 0.05], [s * 0.085, F.ty(1.47), -0.04]], 0.016, 4, { flat: [0.5, 1] }), shade(color, 0.8), rigid(B.chest), { surf: leather ? 'leather' : 'cloth' });
  }
  K.addW(loft([ringAtOff(F.R, yBelt - 0.025, 0.036), ringAtOff(F.R, yBelt + 0.025, 0.036)], 12), shade(color, 0.82), tw, { surf: leather ? 'leather' : 'cloth' });
}

// ================================================================ shoulders

/** Layered shoulder guard on an upper-arm bone. size 1 = boiled leather, 1.25 = plate, 1.5 = boss. */
export function buildPauldron(F: Frame, side: number, o: { color: number; rim: number; size?: number; metal?: boolean; spike?: number; lames?: number; fur?: number | null }): void {
  const { K } = F;
  const ua = side > 0 ? K.B.uaL : K.B.uaR;
  const k = (o.size ?? 1) * (0.9 + 0.1 * F.bw);
  const ao: AO = o.metal ? M : { surf: 'leather' };
  const tilt: V3 = [0, 0, side * -0.42];
  // dome over the shoulder cap (open underneath)
  const dome = new THREE.SphereGeometry(1, 8, 4, 0, TAU, 0, 1.75).scale(0.118 * k, 0.1 * k, 0.128 * k);
  K.add(ua, dome, o.color, { ...ao, p: [side * 0.02, 0.012, 0], r: tilt, paint: (_p2, n, c) => c.multiplyScalar(0.8 + 0.34 * Math.max(0, n.y)) });
  // rim: a bright edge that draws the shape in two pixels
  const rimAt = (yy: number, rr: number, out: THREE.Vector3, u: number) => { const a = u * TAU; out.set(Math.sin(a) * rr * 0.92, yy, Math.cos(a) * rr); };
  K.add(ua, hoop(10, 4, 0.016 * k, (u, out) => rimAt(-0.018 * k, 0.118 * k, out, u), [0.7, 1]), o.rim, { ...ao, p: [side * 0.02, 0.012, 0], r: tilt });
  const lames = o.lames ?? 1;
  for (let i = 0; i < lames; i++) {
    const yy = -0.05 - i * 0.052, rr = (0.105 - i * 0.012) * k;
    const lame = loft([
      { y: yy - 0.05, rx: rr * 0.86, zf: rr * 0.96, e: 0.9 },
      { y: yy - 0.01, rx: rr * 0.98, zf: rr * 1.06, e: 0.9 },
      { y: yy + 0.03, rx: rr * 0.9, zf: rr, e: 0.9 },
    ], 8);
    K.add(ua, lame, shade(o.color, 0.9 - i * 0.08), { ...ao, p: [side * (0.03 + i * 0.012), 0, 0], r: [0, 0, side * -0.16], paint: (p, _n, c) => c.multiplyScalar(p.y < yy - 0.035 ? 0.7 : 1) });
  }
  if (o.spike) {
    // upswept spikes: the boss silhouette
    const n = o.spike >= 2 ? 3 : 1;
    for (let i = 0; i < n; i++) {
      const zz = (i - (n - 1) / 2) * 0.085 * k;
      const len = (0.16 + (i === (n - 1) / 2 ? 0.07 : 0)) * k * (o.spike >= 2 ? 1.25 : 1);
      K.add(ua, sweep([[side * 0.05, 0.06 * k, zz], [side * 0.1 * k, 0.1 * k + len * 0.5, zz * 1.1], [side * 0.085 * k, 0.1 * k + len, zz * 1.15]], [0.034 * k, 0.024 * k, 0.006], 5), shade(o.rim, 0.9), { ...ao, r: tilt });
    }
  }
  if (o.fur != null) {
    K.add(ua, ell(0.13 * k, 0.07 * k, 0.14 * k, 8, 4), o.fur, { surf: 'fur', p: [side * -0.02, 0.07 * k, 0], r: tilt, paint: (p, n, c) => c.multiplyScalar(0.8 + 0.3 * n.y + 0.14 * Math.sin(p.z * 60)) });
  }
}

// ================================================================ hood, mantle, cowl

/** Shoulder cape of a hood: over the shoulders with a dagged edge, pointed front and back. */
export function buildMantle(F: Frame, color: number, o: { short?: number; surf?: 'cloth' | 'leather' | 'metal'; mat?: THREE.Material; even?: boolean } = {}): void {
  const { K, L } = F;
  const { B, J } = K;
  const yNeck = F.ty(1.505), yEdge = F.ty(1.3);
  const short = o.short ?? 1;
  const belly = Math.max(0, F.bw - 1.1) * 0.12;
  const g = welded(grid(16, 4, true, (u, v, out) => {
    const a = u * TAU, s = Math.sin(a), c = Math.cos(a);
    const rx = interp([[0, 0.1], [0.3, 0.19 * (0.8 + 0.2 * F.bw)], [0.65, J.shX + 0.098], [1, J.shX + 0.122]], v);
    const rz = interp([[0, 0.098], [0.3, 0.135], [0.65, 0.172], [1, 0.198]], v) * (c >= 0 ? 0.96 : 1.06) + belly * v;
    const point = o.even ? 0.03 : 0.11;
    const edge = yEdge - point * Math.pow(Math.abs(c), 3) * short + (o.even ? 0 : 0.026 * Math.sin(a * 7 + L.seed * 1.3)) + (1 - short) * 0.07;
    const y = interp([[0, yNeck], [0.3, F.ty(1.458)], [0.65, lerp(F.ty(1.415), F.ty(1.39), Math.abs(c))], [1, edge]], v);
    out.set(rx * spow(s, 0.9), y, rz * spow(c, 0.9) - 0.012);
  }));
  const wf: WFn = (p) => {
    if (p.y > F.ty(1.46)) return [B.chest, B.neck, 0.7 * smoothstep(F.ty(1.46), F.ty(1.51), p.y)];
    const ax = Math.abs(p.x);
    if (ax > 0.17) return [B.chest, p.x > 0 ? B.uaL : B.uaR, 0.55 * smoothstep(0.17, 0.3, ax)];
    return [B.chest, B.chest, 0];
  };
  K.sheet(g, color, wf, {
    surf: o.surf ?? 'cloth', mat: o.mat, lining: shade(color, 0.36),
    paint: (p, n, c) => c.multiplyScalar(0.82 + 0.24 * smoothstep(yEdge - 0.08, yNeck - 0.04, p.y) + 0.12 * n.y + 0.07 * Math.sin(Math.atan2(p.x, p.z) * 7 + L.seed)),
  });
}

/** Hood worn up: a deep cowl with a brim that shades the face and a peak that tips backwards. */
export function buildHoodUp(F: Frame, H: Head, color: number, o: { peak?: number; deep?: number; tall?: number } = {}): void {
  const { K, L } = F;
  const h = K.B.head;
  const peak = o.peak ?? 1, deep = o.deep ?? 1, tall = o.tall ?? 0;
  const TH = 2.5;
  const hoodPt = (u: number, v: number, out: THREE.Vector3) => {
    const th = v * TH;
    // half-width of the face opening by height: closed over the crown, widest at the cheeks
    const w = (1.02 - 0.12 * deep) * smoothstep(0.7, 1.15, th) - 0.2 * smoothstep(1.95, TH, th);
    const phi = w + u * (TAU - 2 * w);
    const back = Math.max(0, -Math.cos(phi));
    const front = Math.max(0, Math.cos(phi));
    H.shell(phi, Math.min(th, 2.0), 0.04, out);
    // falls from the jaw onto the shoulders
    const lowT = smoothstep(1.9, TH, th);
    _q.set(out.x - H.c.x, 0, out.z - H.c.z).normalize();
    out.addScaledVector(_q, lowT * 0.055);
    out.y -= lowT * 0.11;
    // the peak: pulled up and back, then drooping
    const pk = Math.exp(-(((th - 0.6) / 0.42) ** 2)) * Math.pow(back, 1.6) * peak;
    out.y += 0.035 * pk;
    out.z -= 0.085 * pk;
    if (tall) {
      // a tall hood: the crown drawn up into a point that leans back
      const tl = tall * Math.exp(-((th / 0.6) ** 2));
      out.y += 0.2 * tl;
      out.z -= 0.09 * tl * tl;
    }
    // loose cloth standing off the back of the head and neck
    out.z -= 0.03 * back * smoothstep(0.9, 1.9, th);
    // brim over the brow
    const brim = Math.exp(-(((th - 0.92) / 0.24) ** 2)) * Math.pow(front, 3);
    out.z += 0.05 * brim * deep;
    out.y -= 0.012 * brim;
    // sides stand off the cheeks
    out.x *= 1 + 0.06 * smoothstep(0.9, 1.6, th) * (1 - back);
  };
  const g = welded(grid(16, 9, false, hoodPt));
  K.add(h, g, color, {
    surf: 'cloth',
    paint: (p, n, c) => c.multiplyScalar(0.84 + 0.2 * Math.max(0, n.y) + 0.08 * Math.sin(Math.atan2(p.x, p.z) * 5 + L.seed) - 0.12 * smoothstep(0.1, -0.08, p.y)),
  });
  K.add(h, lining(g, 0.014), shade(color, 0.22), { surf: 'cloth' });
  // rolled rim along the face opening
  const rim: V3[] = [];
  const rows = 9;
  for (let i = rows; i >= 0; i--) {
    if ((i / rows) * TH < 0.74) break;
    hoodPt(0, i / rows, _p);
    rim.push([_p.x, _p.y, _p.z]);
  }
  hoodPt(0, 0.7 / TH, _p);
  rim.push([_p.x, _p.y, _p.z + 0.004]);
  for (let i = 0; i <= rows; i++) {
    if ((i / rows) * TH < 0.74) continue;
    hoodPt(1, i / rows, _p);
    rim.push([_p.x, _p.y, _p.z]);
  }
  K.add(h, sweep(rim, 0.016, 5, { flat: [1, 0.75] }), shade(color, 1.22), { surf: 'cloth' });
}

/** Hood thrown back: a thick roll of cloth round the neck with the empty hood hanging behind. */
export function buildCowl(F: Frame, color: number): void {
  const { K } = F;
  const { B } = K;
  const y0 = F.ty(1.475);
  K.addW(hoop(10, 6, 0.05, (u, out) => {
    const a = u * TAU, back = Math.max(0, -Math.cos(a));
    out.set(Math.sin(a) * 0.125, y0 - 0.02 * Math.cos(a) + 0.012 * back, Math.cos(a) * (Math.cos(a) > 0 ? 0.105 : 0.14) - 0.02);
  }, [1.05, 0.8]), shade(color, 1.12), rigid(B.chest), { surf: 'cloth', paint: (p, n, c) => c.multiplyScalar(0.82 + 0.3 * Math.max(0, n.y) + 0.06 * Math.sin(Math.atan2(p.x, p.z) * 6)) });
  // the hood itself, hanging down the back in a point
  const sack = loft([
    { y: F.ty(1.13), rx: 0.016, zf: 0.014, z: -0.215 },
    { y: F.ty(1.22), rx: 0.06, zf: 0.034, z: -0.235 },
    { y: F.ty(1.34), rx: 0.118, zf: 0.055, z: -0.235 },
    { y: F.ty(1.445), rx: 0.15, zf: 0.062, z: -0.195 },
    { y: F.ty(1.5), rx: 0.11, zf: 0.045, z: -0.15 },
  ], 8, { capBot: true, capTop: true });
  K.addW(sack, color, rigid(B.chest), { surf: 'cloth', paint: (p, n, c) => c.multiplyScalar(0.78 + 0.26 * smoothstep(F.ty(1.2), F.ty(1.48), p.y) + 0.1 * n.y) });
}

// ================================================================ cloaks

export function buildCloak(F: Frame, o: { pinY?: number } = {}): void {
  const { K, L } = F;
  const { B, J } = K;
  if (L.cape == null || L.cloak === 'none') return;
  const kind = L.cloak;
  const col = L.cape;
  const plate = L.armor === 'plate';
  const half = kind === 'half', royal = kind === 'royal', tat = kind === 'tattered';
  // Azimuth 0 = straight behind, + = round the left shoulder. The half-cloak hangs from the left
  // shoulder only: the sword arm, the right of the back and what is strapped there stay in view,
  // and its hem runs in one long diagonal from the left calf up to the right hip.
  const aL = half ? 1.75 : royal ? 1.9 : plate ? 1.0 : 1.5;
  const aR = half ? 0.02 : aL;
  // a rolled blanket strapped under the cloak pushes it out
  const rollY = L.pack === 'bedroll' ? F.ty(1.06) : -9;
  const cols = half ? 10 : royal ? 14 : 11, rows = 8;
  const top = F.ty(plate ? 1.44 : 1.425);
  const wide = (plate ? -0.03 : 0) + (royal ? 0.06 : 0);
  const hemAt = (u: number): number => {
    const c0 = Math.round(u * cols);
    if (half) return interp([[0, 0.86], [0.2, 0.56], [0.48, 0.4], [0.74, 0.62], [1, 1.04]], u) + 0.05 * hash1(c0 + L.seed * 13);
    if (tat) return 0.36 + 0.34 * hash1(c0 * 3 + L.seed * 5 + 1);
    if (royal) return 0.03;
    return 0.3 + 0.05 * hash1(c0 + L.seed * 11);
  };
  const pt = (u: number, v: number, out: THREE.Vector3) => {
    const a = lerp(aL, -aR, u);
    const s = Math.sin(a), c = Math.cos(a);
    const w = Math.pow(v, 0.75);
    const fold = (0.012 + 0.055 * v) * Math.sin(a * 5.2 + 0.7 + L.seed);
    const Rx = lerp(J.shX + 0.09 + wide, (royal ? 0.5 : half ? 0.33 : 0.38) * (0.85 + 0.15 * F.bw) + wide, w);
    const Rz = lerp(0.185 + wide, royal ? 0.36 : 0.25, w);
    const yTop = top - 0.045 * Math.abs(s);
    const yBot = F.ly(hemAt(u));
    let y = lerp(yTop, yBot, v);
    let z = -Rz * c * (1 + fold) - 0.035 - 0.04 * w;
    z -= 0.075 * Math.exp(-(((y - rollY) / 0.14) ** 2)) * Math.max(0, c);
    if (royal && v > 0.62) {
      // the train lies out behind on the ground
      const t = (v - 0.62) / 0.38;
      z -= 0.55 * t * t * Math.max(0.2, c);
      y = Math.max(y, 0.03);
    }
    out.set(Rx * s * (1 + fold * 0.6), y, z);
  };
  // tears: notches cut up into the hem
  const skip = (c: number, r: number): boolean => {
    if (royal) return r === rows - 1 && hash1(c * 7 + L.seed * 3 + 2) < 0.3;
    const depth = tat ? 1 + Math.floor(hash1(c * 5 + L.seed + 9) * 3.2) : hash1(c * 5 + L.seed + 9) < 0.3 ? 1 : 0;
    return r >= rows - depth && (tat ? c % 2 === 1 : true) && depth > 0;
  };
  const g = grid(cols, rows, false, pt, skip);
  const pin = o.pinY ?? F.ty(1.3);
  const dirt = new THREE.Color(mix(shade(col, 0.4), 0x2a2622, 0.5));
  K.sheet(g, col, capeW(B, J, pin), {
    surf: 'cloth', lining: L.regal ? mix(shade(col, 0.5), L.trim, 0.12) : shade(col, 0.36), thick: 0.016,
    paint: (p, n, c) => {
      const a = Math.atan2(p.x, -p.z);
      const f = 0.5 + 0.5 * Math.sin(a * 5.2 + 0.7 + L.seed);
      // deep folds, a shadow under the mantle, and a hem dark with road dirt
      const depth = smoothstep(top, top - 0.45, p.y);
      c.multiplyScalar(lerp(1, 0.62 + 0.62 * f, depth) * (1 + 0.06 * n.y));
      c.multiplyScalar(lerp(0.66, 1, smoothstep(top - 0.02, top - 0.18, p.y)));
      c.lerp(dirt, 0.75 * smoothstep(F.ly(0.62), F.ly(0.3), p.y) * (royal ? 0.4 : 1));
    },
  });
  if (royal) {
    // heavy fur collar across the shoulders
    const fur = desat(mix(0x3a3238, col, 0.25), 0.3);
    K.addW(hoop(12, 6, 0.075, (u, out) => {
      const a = u * TAU, c = Math.cos(a);
      out.set(Math.sin(a) * (J.shX + 0.07), F.ty(1.455) - 0.035 * Math.abs(Math.sin(a)) - (c > 0 ? 0.07 * c : 0), c * (c > 0 ? 0.15 : 0.2) - 0.02);
    }, [1.1, 0.85]), fur, rigid(B.chest), { surf: 'fur', paint: (p, n, c) => c.multiplyScalar(0.74 + 0.4 * Math.max(0, n.y) + 0.16 * Math.sin(p.x * 55 + p.z * 40)) });
  } else if (plate || L.hood === 'none') {
    // collar roll and clasps where the cloak hangs from the shoulders
    const pts: V3[] = [];
    for (let i = 0; i <= 6; i++) { pt(0.03 + (0.94 * i) / 6, 0.0, _p); pts.push([_p.x, _p.y + 0.012, _p.z]); }
    K.addW(sweep(pts, 0.03, 5, { flat: [1, 0.7] }), shade(col, 1.15), rigid(B.chest), { surf: 'cloth' });
    for (const s of [-1, 1]) {
      pt(s > 0 ? 0.02 : 0.98, 0, _p);
      K.addW(chunk(0.06, 0.06, 0.035, 0.3), L.trim, rigid(B.chest), { p: [_p.x * 0.9, _p.y + 0.01, _p.z + 0.03], r: [0, s * 0.8, 0] });
    }
  }
}

// ================================================================ packs

export function buildPack(F: Frame): void {
  const { K, L } = F;
  const { B, J } = K;
  const tw = torsoW(B, J);
  const zb = (y: number, off = 0) => torsoZ(F.R, 0, F.ty(y), false, off);
  const overCloak = L.cloak !== 'none' ? 0.075 : 0.02;
  const strapCol = shade(L.leather, 0.85);
  // strap across the body from the right shoulder to the left hip (front and back)
  const strap = (): void => {
    for (const front of [true, false]) {
      const pts: V3[] = [];
      for (let i = 0; i <= 5; i++) {
        const t = i / 5, x = lerp(-0.14 * F.bw, 0.15 * F.bw, t), y = lerp(1.44, 1.02, t);
        pts.push([x, F.ty(y), torsoZ(F.R, x, F.ty(y), front, front ? 0.03 : overCloak + 0.012)]);
      }
      K.addW(sweep(pts, 0.03, 4, { flat: [0.4, 1] }), strapCol, tw, { surf: 'leather' });
    }
  };
  if (L.pack === 'bedroll') {
    strap();
    // rolled blanket across the small of the back, tilted, over the cloak
    const y = F.ty(1.06), z = zb(1.06) - 0.105;
    const roll = lathe([[0.001, -0.235], [0.062, -0.23], [0.086, -0.19], [0.09, 0.19], [0.062, 0.23], [0.001, 0.235]], 8).rotateZ(Math.PI / 2);
    const lin = mix(0x6a6852, L.pants, 0.3);
    K.addW(roll, lin, rigid(B.spine), {
      surf: 'cloth', p: [0.01, y, z], r: [0, 0, 0.26],
      paint: (p, n, c) => {
        // local x along the roll after the tilt is close to world x here
        const ends = Math.abs(p.x - 0.01) > 0.215;
        c.multiplyScalar(ends ? 0.5 : 0.8 + 0.34 * Math.max(0, n.y) - 0.2 * Math.max(0, -n.y));
      },
    });
    for (const s of [-1, 1]) {
      K.addW(hoop(8, 4, 0.018, (u, out) => { const a = u * TAU; out.set(0, Math.sin(a) * 0.096, Math.cos(a) * 0.096); }, [1, 1.7]), shade(strapCol, 0.7), rigid(B.spine), { surf: 'leather', p: [0.01 + s * 0.12 * Math.cos(0.26), y + s * 0.12 * Math.sin(0.26), z], r: [0, 0, 0.26] });
    }
  } else if (L.pack === 'satchel') {
    strap();
    const a = 2.2; // left hip, towards the back
    torsoPt(F.R, F.ty(0.95), a, 0.075, _p);
    K.addW(chunk(0.2, 0.19, 0.1, 0.22, 0.92, 0.9), shade(L.leather, 1.25), rigid(B.hips), { surf: 'leather', p: [_p.x, F.ty(0.93), _p.z], r: [0, a, 0], paint: topLight(0.25) });
    K.addW(chunk(0.21, 0.09, 0.11, 0.25), shade(L.leather, 1.7), rigid(B.hips), { surf: 'leather', p: [_p.x, F.ty(0.99), _p.z], r: [0, a, 0] });
  } else if (L.pack === 'basket') {
    // wicker pannier on the back with greens showing over the rim
    const y = F.ty(1.2), z = zb(1.2) - overCloak - 0.13;
    const wick = 0x7a6238;
    K.addW(lathe([[0.001, -0.19], [0.11, -0.19], [0.125, -0.1], [0.15, 0.16], [0.158, 0.19], [0.14, 0.19]], 9), wick, rigid(B.chest), {
      surf: 'thatch', p: [0, y, z], paint: (p, n, c) => c.multiplyScalar((Math.floor((p.y - y + 0.2) / 0.055) % 2 ? 0.8 : 1.05) * (0.9 + 0.2 * n.y)),
    });
    K.addW(ell(0.13, 0.07, 0.12, 7, 4), 0x4a5a2c, rigid(B.chest), { surf: 'foliage', p: [0.01, y + 0.2, z], paint: (p, n, c) => c.multiplyScalar(0.8 + 0.35 * Math.max(0, n.y) + 0.12 * Math.sin(p.x * 50)) });
    for (const s of [-1, 1]) {
      const pts: V3[] = [[s * 0.1, F.ty(1.2), zb(1.2) - 0.04], [s * 0.13, F.ty(1.44), -0.03], [s * 0.12, F.ty(1.38), torsoZ(F.R, s * 0.12, F.ty(1.38), true, 0.03)], [s * 0.13, F.ty(1.16), torsoZ(F.R, s * 0.13, F.ty(1.16), true, 0.03)]];
      K.addW(sweep(pts, 0.026, 4, { flat: [0.4, 1] }), strapCol, rigid(B.chest), { surf: 'leather' });
    }
  } else if (L.pack === 'quiver') {
    strap();
    // quiver slung from the left hip up past the right shoulder, fletchings above the shoulder line
    const z0 = zb(1.2) - overCloak - 0.05;
    const a: V3 = [0.13, F.ty(0.98), z0], b: V3 = [-0.17 * F.bw, F.ty(1.5), z0 - 0.02];
    const dir = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
    const len = dir.length();
    dir.normalize();
    const at = (t: number): V3 => [a[0] + dir.x * len * t, a[1] + dir.y * len * t, a[2] + dir.z * len * t];
    K.addW(sweep([at(0), at(0.5), at(1)], [0.05, 0.058, 0.064], 7), shade(L.leather, 1.15), rigid(B.chest), {
      surf: 'leather', paint: (p, _n, c) => { const t = (p.y - a[1]) / (b[1] - a[1]); c.multiplyScalar(t > 0.9 ? 1.5 : t < 0.12 ? 0.7 : 1); },
    });
    for (let i = 0; i < 4; i++) {
      const ox = (i % 2 ? 1 : -1) * 0.022, oz = (i < 2 ? 1 : -1) * 0.02;
      const p0 = at(0.92), p1 = at(1.22 + 0.04 * (i % 3));
      K.addW(sweep([[p0[0] + ox, p0[1], p0[2] + oz], [p1[0] + ox * 1.6, p1[1], p1[2] + oz * 1.6]], 0.012, 4), 0x6a5236, rigid(B.chest), { surf: 'wood' });
      K.addW(chunk(0.045, 0.085, 0.045, 0.25, 0.6, 0.6), i % 2 ? 0xb9ae96 : 0x8a3a2a, rigid(B.chest), { p: [p1[0] + ox * 1.6, p1[1] - 0.03, p1[2] + oz * 1.6], r: [0, 0, 0.45] });
    }
  }
}

// ================================================================ helms, crown, hats

/** aventail / coif: mail from the helm's edge down over the neck and collar */
function buildAventail(F: Frame, color: number): void {
  buildMantle(F, color, { short: 0.25, even: true, surf: 'metal' });
}

function mailPaint(scale = 1): Paint {
  return (p, n, c) => c.multiplyScalar((Math.floor(p.y / (0.032 * scale)) % 2 ? 0.8 : 1.06) * (0.92 + 0.14 * n.y));
}

/** Open-faced helm with a nasal and cheek guards; for the hollow the opening is a black void with eyes. */
export function buildHelm(F: Frame, H: Head): void {
  const { K, L } = F;
  const h = K.B.head;
  const col = L.metal;
  const TH = 2.2, cols = 16, rows = 6;
  const helmPt = (u: number, v: number, out: THREE.Vector3) => {
    const phi = Math.PI + (u - 0.5) * TAU; // seam at the front centre
    const th = v * TH;
    H.shell(phi, th, 0.03, out);
    out.y += 0.03 * Math.pow(Math.max(0, 1 - th / 0.9), 2); // slight point
    const low = smoothstep(1.3, TH, th);
    out.x *= 1 + 0.05 * low;
    out.z -= 0.02 * low * Math.max(0, -Math.cos(phi)); // neck guard flares back
  };
  // face opening: the columns either side of the front centre are left out below the brow
  const open = (c: number, r: number): boolean => r >= 3 && (c <= 1 || c >= cols - 2);
  const g = welded(grid(cols, rows, false, helmPt, open));
  K.add(h, g, col, { ...M, paint: (p, n, c) => c.multiplyScalar(0.8 + 0.3 * Math.max(0, n.y) + 0.1 * smoothstep(0.1, 0.3, p.y)) });
  K.add(h, lining(g, 0.012), 0x0b0a0c, {});
  // brow band, nasal, comb
  K.add(h, hoop(14, 4, 0.016, (u, out) => { H.shell(u * TAU, 1.16, 0.036, out); }, [0.6, 1]), shade(col, 0.7), M);
  const nz = H.faceZ(0, 0.17) + 0.036;
  K.add(h, chunk(0.036, 0.13, 0.026, 0.25, 1.2, 1), shade(col, 0.82), { ...M, p: [0, 0.145, nz], r: [-0.08, 0, 0] });
  const comb: V3[] = [];
  for (let i = 0; i <= 5; i++) { helmPt(0.5 + (i <= 2 ? 0 : 0), 0, _p); const th = lerp(-1.1, 1.5, i / 5); H.shell(th < 0 ? 0 : Math.PI, Math.abs(th), 0.04, _p); comb.push([_p.x, _p.y + 0.03 * Math.pow(Math.max(0, 1 - Math.abs(th) / 0.9), 2), _p.z]); }
  K.add(h, sweep(comb, (t) => 0.012 + 0.012 * Math.sin(Math.PI * t), 4, { flat: [0.45, 1] }), shade(col, 0.72), M);
  if (L.hollow) {
    // nothing inside but the dark and two lights
    K.add(h, ell(0.1, 0.125, 0.105, 8, 6), 0x06050a, { p: [0, 0.135, 0.0] });
    for (const s of [-1, 1]) K.add(h, ell(0.024, 0.014, 0.012, 6, 4), 0xffffff, { p: [s * 0.045, 0.152, H.faceZ(s * 0.045, 0.152) - 0.012], mat: glowMat(L.glow!) });
    if (L.armor === 'plate') {
      // horns: one whole, one broken
      const horn = (s: number, len: number) => K.add(h, sweep([[s * 0.11, 0.2, -0.01], [s * 0.2, 0.25, -0.02], [s * 0.225, 0.25 + len * 0.6, 0.0], [s * 0.19, 0.25 + len, 0.03]], [0.04, 0.034, 0.024, len > 0.15 ? 0.006 : 0.018], 5), 0x2a2630, { surf: 'bone', paint: (p, _n, c) => c.multiplyScalar(0.8 + 1.2 * smoothstep(0.25, 0.5, p.y)) });
      horn(1, 0.22);
      horn(-1, 0.1);
    }
  } else if (L.armor === 'plate' && L.cape != null) {
    // captain's plume
    K.add(h, sweep([[0, 0.3, 0.02], [0, 0.4, -0.04], [0, 0.37, -0.17], [0, 0.2, -0.25], [0, 0.07, -0.24]], [0.03, 0.045, 0.045, 0.036, 0.012], 5, { flat: [0.6, 1] }), shade(L.cape, 1.35), { surf: 'hair', paint: (p, _n, c) => c.multiplyScalar(0.8 + 0.4 * smoothstep(0.1, 0.4, p.y)) });
  }
}

/** Flat-topped bucket helm with a brass cross and a dark sight. */
export function buildGreathelm(F: Frame, H: Head): void {
  const { K, L } = F;
  const h = K.B.head;
  const col = L.metal;
  const r0 = 0.16;
  const S: V3 = [0.93, 1, 1.04];
  K.add(h, lathe([[r0 * 1.02, -0.045], [r0 * 1.03, 0.0], [r0, 0.12], [r0 * 0.96, 0.27], [r0 * 0.9, 0.315], [r0 * 0.7, 0.335], [0.001, 0.338]], 10), col, {
    ...M, s: S, p: [0, 0, 0.008],
    paint: (p, n, c) => c.multiplyScalar(0.78 + 0.32 * Math.max(0, n.y) + 0.12 * smoothstep(0.0, 0.3, p.y)),
  });
  const arc = (y: number, half: number, off: number): V3[] => {
    const pts: V3[] = [];
    for (let i = 0; i <= 6; i++) { const a = lerp(-half, half, i / 6); pts.push([Math.sin(a) * (r0 + off) * S[0], y, Math.cos(a) * (r0 + off) * S[2] + 0.008]); }
    return pts;
  };
  // sight: a dark slot, lit from within for the hollow
  K.add(h, sweep(arc(0.158, 0.85, 0.004), 0.017, 4, { flat: [0.5, 1] }), 0x070608, {});
  if (L.glow != null) for (const s of [-1, 1]) K.add(h, ell(0.026, 0.012, 0.012, 6, 3), 0xffffff, { p: [s * 0.05, 0.158, Math.cos(0.33) * (r0 + 0.008) * S[2] + 0.008], mat: glowMat(L.glow) });
  // brass cross
  const brass = mix(L.trim, 0x6a5a3a, 0.2);
  K.add(h, sweep(arc(0.19, 0.95, 0.008), 0.014, 4, { flat: [0.5, 1] }), brass, M);
  K.add(h, sweep(arc(0.126, 0.95, 0.008), 0.014, 4, { flat: [0.5, 1] }), brass, M);
  K.add(h, chunk(0.04, 0.3, 0.024, 0.25), brass, { ...M, p: [0, 0.12, r0 * S[2] + 0.014] });
  // breaths
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++) K.add(h, chunk(0.022, 0.022, 0.012, 0.3), 0x070608, { p: [s * (0.05 + i * 0.04), 0.06, Math.cos(0.3 + i * 0.26) * (r0 + 0.004) * S[2] + 0.008] });
  // rim
  K.add(h, hoop(12, 4, 0.014, (u, out) => { const a = u * TAU; out.set(Math.sin(a) * r0 * 1.03 * S[0], -0.04, Math.cos(a) * r0 * 1.03 * S[2] + 0.008); }, [0.7, 1]), shade(col, 0.65), M);
  if (L.variant === 'champion' || L.hollow) {
    for (const s of [-1, 1]) K.add(h, sweep([[s * 0.13, 0.25, 0], [s * 0.23, 0.3, -0.01], [s * 0.26, 0.42, 0.01], [s * 0.21, 0.52, 0.04]], [0.045, 0.038, 0.026, 0.006], 5), 0x2a2630, { surf: 'bone', paint: (p, _n, c) => c.multiplyScalar(0.8 + 1.1 * smoothstep(0.3, 0.52, p.y)) });
  }
}

export function buildCrown(F: Frame, H: Head): void {
  const { K, L } = F;
  const h = K.B.head;
  const regal = L.regal || L.hollow;
  const gold = regal ? mix(L.trim, 0x8f8a84, 0.35) : L.trim;
  const hairOff = L.hairStyle === 'bald' ? 0.01 : 0.03;
  const y0 = 0.225;
  const at = (a: number, dy: number, k: number, out: THREE.Vector3) => out.set(Math.sin(a) * (H.rx + hairOff) * k, y0 + dy - 0.014 * Math.cos(a), Math.cos(a) * (H.rz + hairOff) * k + 0.006);
  K.add(h, hoop(12, 4, 0.03, (u, out) => at(u * TAU, 0, 1, out), [0.42, 1]), gold, { ...M, paint: topLight(0.3) });
  const n = regal ? 7 : 6;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * TAU;
    const front = Math.cos(a);
    // the hollow king's crown: tall uneven tines, the highest over the brow
    const tall = regal ? 0.1 + 0.07 * hash1(i * 3 + 5) + (i === 0 ? 0.07 : 0) : i % 2 === 0 ? 0.085 : 0.055;
    at(a, 0.015, 1.02, _p);
    const lean = regal ? 0.22 : 0.12;
    K.add(h, lathe([[0.03, 0], [0.019, tall * 0.5], [0.004, tall]], 4), gold, { ...M, p: [_p.x, _p.y, _p.z], r: [lean * 1, a, 0], order: 'YXZ', s: [1, 1, 0.55], paint: (p, _nn, c) => c.multiplyScalar(0.85 + 2.0 * Math.max(0, p.y - _p.y - tall * 0.4)) });
    void front;
  }
  // stones
  const gem = L.glow != null ? L.glow : 0x8a1626;
  at(0, 0.0, 1.06, _p);
  if (L.glow != null) K.add(h, chunk(0.04, 0.05, 0.03, 0.3), 0xffffff, { p: [_p.x, _p.y, _p.z], mat: glowMat(gem) });
  else K.add(h, chunk(0.04, 0.05, 0.03, 0.3), gem, { p: [_p.x, _p.y, _p.z], paint: topLight(0.5) });
}

export function buildHat(F: Frame, H: Head): void {
  const { K, L } = F;
  const h = K.B.head;
  switch (L.hat) {
    case 'straw': {
      const straw = 0x9c8a52;
      K.add(h, lathe([[0.3, 0.2], [0.27, 0.215], [0.14, 0.25], [0.125, 0.3], [0.09, 0.345], [0.001, 0.36]], 10), straw, {
        surf: 'thatch', s: [1, 1, 1.05], r: [-0.08, 0, 0.04],
        paint: (p, n, c) => { const r = Math.hypot(p.x, p.z); c.multiplyScalar((r > 0.26 ? 0.7 : 0.85 + 0.25 * Math.max(0, n.y)) * (Math.floor(r / 0.05) % 2 ? 0.92 : 1.04)); },
      });
      K.add(h, lathe([[0.3, 0.2], [0.14, 0.235], [0.001, 0.24]], 10), shade(straw, 0.45), { s: [1, 1, 1.05], r: [-0.08, 0, 0.04] });
      K.add(h, lathe([[0.128, 0.262], [0.134, 0.285], [0.126, 0.3]], 10), shade(L.tunic, 0.8), { surf: 'cloth', s: [1, 1, 1.05], r: [-0.08, 0, 0.04] });
      break;
    }
    case 'kettle': {
      const col = L.metal;
      K.add(h, lathe([[0.215, 0.18], [0.2, 0.2], [0.135, 0.225], [0.128, 0.27], [0.1, 0.32], [0.05, 0.345], [0.001, 0.352]], 10), col, { ...M, s: [0.98, 1, 1.06], p: [0, 0, 0.006], r: [-0.06, 0, 0], paint: (p, n, c) => c.multiplyScalar(0.78 + 0.34 * Math.max(0, n.y) - (Math.hypot(p.x, p.z) > 0.19 ? 0.18 : 0)) });
      K.add(h, lathe([[0.215, 0.18], [0.13, 0.2], [0.001, 0.205]], 10), 0x0d0c0e, { s: [0.98, 1, 1.06], p: [0, 0, 0.006], r: [-0.06, 0, 0] });
      // padded coif under it
      buildCoif(F, H, shade(L.linen, 0.8));
      break;
    }
    case 'coif':
      buildCoif(F, H, L.linen);
      break;
    case 'kerchief': {
      const col = mix(L.linen, L.tunic, 0.3);
      const g = welded(grid(12, 4, true, (u, v, out) => { const phi = u * TAU; H.shell(phi, v * (1.2 + 0.5 * Math.max(0, -Math.cos(phi))), 0.03 + 0.006 * Math.sin(phi * 5), out); }));
      K.add(h, orient(g, H.c), col, { surf: 'cloth', paint: (p, n, c) => c.multiplyScalar(0.84 + 0.24 * Math.max(0, n.y) + 0.06 * Math.sin(p.x * 60)) });
      // knot and tail at the nape
      K.add(h, chunk(0.07, 0.06, 0.06, 0.3), shade(col, 0.85), { surf: 'cloth', p: [0, 0.1, -0.15] });
      K.add(h, sweep([[0, 0.09, -0.16], [0.02, 0.0, -0.19], [0.01, -0.1, -0.17]], [0.035, 0.03, 0.012], 5, { flat: [1, 0.5] }), shade(col, 0.9), { surf: 'cloth' });
      break;
    }
    case 'cap': {
      // hunter's cap: soft crown tipped back, upturned brim, a feather
      const col = L.cape != null ? shade(L.cape, 1.15) : mix(L.tunic, 0x3a4a2a, 0.5);
      const g = welded(grid(12, 4, true, (u, v, out) => {
        const phi = u * TAU, back = Math.max(0, -Math.cos(phi));
        H.shell(phi, v * 1.15, 0.03, out);
        const pk = Math.pow(1 - v, 2);
        out.y += 0.05 * pk; out.z -= 0.09 * pk + 0.02 * back * (1 - v);
      }));
      K.add(h, orient(g, H.c), col, { surf: 'cloth', paint: (_pp, n, c) => c.multiplyScalar(0.82 + 0.3 * Math.max(0, n.y)) });
      K.add(h, hoop(12, 4, 0.024, (u, out) => { const phi = u * TAU; H.shell(phi, 1.15, 0.04 + 0.03 * Math.max(0, Math.cos(phi)), out); out.y += 0.012; }, [0.6, 1]), shade(col, 0.75), { surf: 'cloth' });
      K.add(h, sweep([[0.11, 0.24, 0.02], [0.15, 0.34, -0.06], [0.14, 0.42, -0.17]], [0.012, 0.03, 0.008], 4, { flat: [0.35, 1] }), 0xb9ae96, { surf: 'hair' });
      break;
    }
    default:
  }
}

function buildCoif(F: Frame, H: Head, col: number): void {
  const { K } = F;
  const g = welded(grid(12, 5, true, (u, v, out) => { const phi = u * TAU; const lim = 1.05 + 0.95 * smoothstep(0.75, 1.2, Math.abs(Math.atan2(Math.sin(phi), Math.cos(phi)))); H.shell(phi, v * lim, 0.022, out); }));
  K.add(K.B.head, orient(g, H.c), col, { surf: 'cloth', paint: (_pp, n, c) => c.multiplyScalar(0.84 + 0.22 * Math.max(0, n.y)) });
  // chin strap
  K.add(K.B.head, sweep([[-0.1, 0.11, 0.04], [-0.075, 0.03, 0.07], [0, 0.0, 0.09], [0.075, 0.03, 0.07], [0.1, 0.11, 0.04]], 0.016, 4, { flat: [0.5, 1] }), shade(col, 0.85), { surf: 'cloth' });
}

/** Cloth over the nose and mouth, or a blank bone mask over the whole face. */
export function buildMask(F: Frame, H: Head): void {
  const { K, L } = F;
  const h = K.B.head;
  if (L.mask === 'cloth') {
    const col = shade(L.cape ?? L.tunic, 0.6);
    const g = welded(grid(8, 3, false, (u, v, out) => {
      const phi = (u - 0.5) * 2 * 1.5;
      H.shell(phi, lerp(1.72, 2.62, v), 0.016 + 0.014 * Math.cos(phi) * Math.sin(Math.PI * Math.min(1, v * 1.3)), out);
      if (v > 0.6) out.y -= 0.03 * (v - 0.6) / 0.4 * Math.cos(phi);
    }));
    K.add(h, orient(g, H.c), col, { surf: 'cloth', paint: (p, n, c) => c.multiplyScalar(0.85 + 0.2 * n.y + 0.08 * Math.sin(p.y * 160)) });
  } else if (L.mask === 'bone') {
    // pale, expressionless, with black eyes
    const bone = 0xc9c0a8;
    const g = welded(grid(8, 6, false, (u, v, out) => {
      const phi = (u - 0.5) * 2 * 1.05;
      H.shell(phi, lerp(0.95, 2.75, v), 0.024, out);
      out.z += 0.012 * Math.cos(phi) * Math.sin(Math.PI * v);
      if (v > 0.7) out.y -= 0.05 * ((v - 0.7) / 0.3) * Math.cos(phi); // long chin
    }));
    K.add(h, orient(g, H.c), bone, { surf: 'bone', paint: (p, n, c) => c.multiplyScalar(0.78 + 0.26 * Math.max(0, n.y) + 0.14 * smoothstep(0.02, 0.2, p.y)) });
    for (const s of [-1, 1]) {
      const ex = s * 0.046, ey = 0.152, ez = H.faceZ(ex, ey) + 0.03;
      K.add(h, ell(0.026, 0.02, 0.012, 6, 4), 0x060508, { p: [ex, ey, ez] });
      if (L.glow != null) K.add(h, ell(0.013, 0.011, 0.008, 5, 3), 0xffffff, { p: [ex, ey, ez + 0.006], mat: glowMat(L.glow) });
    }
    // a painted line down from the brow
    K.add(h, chunk(0.018, 0.1, 0.012, 0.3), shade(L.trim, 0.8), { p: [0, 0.225, H.faceZ(0, 0.225) + 0.03] });
  }
}

// ================================================================ the human figure

export function buildHuman(K: Kit, L: Look): void {
  const F = new Frame(K, L);
  const sf = L.soft;
  const H = new Head(0.117 - 0.006 * sf, 0.15 - 0.004 * sf, 0.132 - 0.004 * sf, sf);
  const { B, J } = K;
  const tw = torsoW(B, J);
  const armor = L.armor;
  const plate = armor === 'plate', chain = armor === 'chain', leather = armor === 'leather', cloth = armor === 'cloth';
  const linen = L.outfit === 'bandit' ? shade(desat(L.linen, 0.2), 0.72) : L.linen;
  const leatherCol = L.leather;
  const tabard = sat(L.tunic) > 0.14 || L.cape == null ? L.tunic : L.cape;
  const mail = shade(L.metal, 0.78);
  const hasMetal = plate || chain || L.helmet === 'helm' || L.helmet === 'greathelm';
  const buckle = L.regal ? L.trim : 0x8c7238;

  // ---- torso garment
  const torsoCol = plate ? shade(L.tunic, 0.45) : chain ? mail : L.tunic;
  if (chain) {
    K.addW(loft(F.R, 12, { capBot: true, capTop: true }), mail, tw, { surf: 'metal', paint: paints(mailPaint(), vgrad(F.ty(1.0), 0.82, F.ty(1.38), 1.08)) });
    buildNeck(F);
  } else buildTorso(F, torsoCol, leather ? 'leather' : 'cloth');

  // ---- head
  if (L.helmet === 'greathelm') buildGreathelm(F, H);
  else if (L.helmet === 'helm' && L.hollow) buildHelm(F, H);
  else {
    buildHead(F, H);
    if (L.mask !== 'none') buildMask(F, H);
    if (L.helmet === 'helm') buildHelm(F, H);
    else if (L.helmet === 'crown') buildCrown(F, H);
    else if (L.hat !== 'none') buildHat(F, H);
  }

  // ---- arms
  const robe = L.robe;
  const rolled = L.sleeves === 'rolled' && (cloth || leather) && !robe;
  if (plate) {
    buildArms(F, { upper: shade(L.tunic, 0.4), fore: shade(L.tunic, 0.4), hand: shade(L.metal, 0.8), handSurf: 'metal', handMat: matMetal });
    buildPlateArms(F);
  } else if (chain) {
    buildArms(F, { upper: mail, upperSurf: 'metal', fore: shade(tabard, 0.7), hand: shade(leatherCol, 0.9), handSurf: 'leather', puff: 0.014 });
    buildBracers(F, shade(L.metal, 0.95), shade(L.metal, 0.6), true);
    // flared end of the mail sleeve
    for (const s of [-1, 1]) {
      const r = interp(ARM, 1.13) * F.lk + 0.03;
      K.addW(band(s * J.shX, 0, F.ay(1.1), F.ay(1.17), r * 0.96, r * 1.02, r, 8, 0.006), shade(mail, 0.8), rigid(s > 0 ? B.uaL : B.uaR), { surf: 'metal' });
    }
  } else if (leather) {
    buildArms(F, { upper: linen, fore: rolled ? L.skin : linen, foreSurf: rolled ? 'skin' : 'cloth', rolled, hand: L.skin });
    buildBracers(F, shade(leatherCol, 0.8), shade(leatherCol, 1.7), false);
  } else if (robe) {
    buildArms(F, { upper: L.tunic, fore: L.tunic, hand: L.skin, puff: 0.012 });
    buildBellSleeves(F, L.tunic, L.hollow || L.outfit === 'elder' ? null : null);
  } else {
    const wraps = L.sleeves === 'wrapped' ? linen : null;
    buildArms(F, { upper: L.tunic, fore: rolled ? L.skin : L.tunic, foreSurf: rolled ? 'skin' : 'cloth', rolled, cuff: rolled || wraps != null ? null : shade(L.tunic, 0.66), wraps, hand: L.skin });
  }

  // ---- legs
  if (robe) buildLegs(F, { pants: L.pants, boots: L.boots, feetOnly: true });
  else if (plate) {
    buildLegs(F, { pants: shade(L.pants, 0.7), boots: shade(L.metal, 0.7), bootTop: 0.1 });
    buildPlateLegs(F);
  } else {
    const tall = leather || chain || L.outfit === 'wanderer';
    buildLegs(F, {
      pants: L.pants, boots: L.boots,
      cuff: L.child ? null : shade(L.boots, tall ? 2.2 : 1.7),
      bootTop: L.child || (sf && cloth) ? 0.26 : tall ? 0.41 : 0.34,
      knee: leather || chain ? (chain ? shade(L.metal, 0.9) : shade(leatherCol, 1.2)) : L.outfit === 'wanderer' ? shade(L.pants, 1.5) : null,
      strap: tall ? shade(L.boots, 0.6) : null,
    });
  }

  // ---- below the belt
  if (robe) {
    const ragged = L.hollow || L.outfit === 'none' && L.hood === 'up';
    buildSkirt(F, L.tunic, { yBot: 0.06, rx: 0.3 * F.bw, zf: 0.24, zb: 0.28, fold: 0.07, folds: 7, rows: 6, hem: ragged ? 'ragged' : 'even', trim: ragged ? null : shade(L.tunic, 0.6) });
  } else if (plate) buildFauld(F, tabard);
  else if (chain) {
    buildSkirt(F, mail, { yBot: 0.62, rx: 0.22 * F.bw, zf: 0.16, zb: 0.17, fold: 0.03, hem: 'dagged', surf: 'metal', lining: shade(mail, 0.4), off: 0.018 });
    buildTabard(F, tabard, 1.36, 0.56);
  } else if (leather) {
    buildSkirt(F, shade(linen, 0.8), { yBot: 0.66, rx: 0.215 * F.bw, zf: 0.15, zb: 0.16, fold: 0.05, hem: 'ragged' });
    buildSkirt(F, shade(L.tunic, 0.82), { yBot: 0.79, rx: 0.228 * F.bw, zf: 0.165, zb: 0.175, fold: 0.0, hem: 'tabs', cols: 12, rows: 3, surf: 'leather', off: 0.022, lining: shade(L.tunic, 0.4) });
  } else {
    const dress = sf && !L.child;
    buildSkirt(F, L.tunic, { yBot: dress ? 0.4 : L.child ? 0.62 : 0.67, rx: (dress ? 0.27 : 0.225) * F.bw, zf: dress ? 0.2 : 0.16, zb: dress ? 0.22 : 0.17, fold: dress ? 0.07 : 0.05, rows: dress ? 5 : 4, hem: L.outfit === 'wanderer' || L.outfit === 'bandit' ? 'ragged' : 'even', trim: dress ? shade(L.tunic, 0.62) : null });
  }

  // ---- collar / chest details
  if (cloth && !robe) {
    // open neck with the shirt showing
    const zc = torsoZ(F.R, 0, F.ty(1.4), true, 0.012);
    K.addW(chunk(0.1, 0.11, 0.02, 0.3, 1.5, 1), linen, rigid(B.chest), { surf: 'cloth', p: [0, F.ty(1.4), zc - 0.004], r: [-0.25, 0, 0] });
  }
  if (leather) buildJerkinDetails(F, leatherCol, buckle);
  if (plate) buildCuirass(F);
  if (robe) buildRobeDetails(F);

  // ---- belt and what hangs from it
  if (robe) {
    buildBelt(F, L.outfit === 'monk' ? shade(L.linen, 0.8) : mix(L.belt, L.trim, 0.35), { h: 0.06, buckle: null, rope: true });
    // hanging ends of the sash
    const bz = torsoZ(F.R, 0.06, F.ty(1.0), true, 0.035);
    K.addW(sweep([[0.06, F.ty(1.0), bz], [0.075, F.ty(0.86), bz + 0.02], [0.07, F.ty(0.7), bz + 0.045]], [0.026, 0.024, 0.03], 4, { flat: [0.4, 1] }), mix(L.belt, L.trim, 0.35), skirtW(B, F.ty(0.98), F.ty(0.5)), { surf: 'cloth' });
  } else if (!plate) {
    buildBelt(F, L.belt, { buckle });
    if (!L.child) buildPouch(F, -1.05, shade(leatherCol, 1.25));
    if (L.outfit === 'wanderer' || L.outfit === 'merchant') buildPouch(F, -2.3, shade(leatherCol, 0.95), 0.85);
  }
  if (L.scabbard) buildScabbard(F, L.weapon !== 'dagger');
  if (L.lantern) {
    // a small lit lantern on the hip
    const a = -0.8;
    torsoPt(F.R, F.ty(0.86), a, 0.07, _p);
    K.addW(chunk(0.07, 0.1, 0.07, 0.25), 0x2a2622, rigid(B.hips), { p: [_p.x, F.ty(0.84), _p.z] });
    K.addW(chunk(0.045, 0.06, 0.075, 0.3), 0xffffff, rigid(B.hips), { p: [_p.x, F.ty(0.84), _p.z], r: [0, a, 0], mat: glowMat(0xff8a2a, 2) });
  }
  if (L.apron != null) buildApron(F, L.apron);

  // ---- shoulders
  if (cloth && L.outfit === 'wanderer') {
    // one boiled-leather guard on the sword shoulder, the side the half-cloak leaves bare
    buildPauldron(F, -1, { color: shade(leatherCol, 1.15), rim: shade(leatherCol, 2.1), size: 0.98 });
  } else if (leather && !L.child) {
    const pc = shade(leatherCol, 1.1), rim = hasMetal ? shade(L.metal, 1.05) : shade(leatherCol, 2.0);
    if (L.outfit === 'guard') { buildPauldron(F, 1, { color: pc, rim, size: 0.95 }); buildPauldron(F, -1, { color: pc, rim, size: 0.95 }); }
    else buildPauldron(F, -1, { color: pc, rim, size: 1.08, lames: 2 });
  } else if (chain) {
    buildPauldron(F, -1, { color: shade(L.metal, 0.95), rim: shade(L.metal, 1.25), size: 1.05, metal: true });
    buildPauldron(F, 1, { color: shade(L.metal, 0.95), rim: shade(L.metal, 1.25), size: 0.95, metal: true });
  } else if (plate) {
    const size = L.regal ? 1.5 : L.hollow ? 1.36 : 1.2;
    const rim = L.regal ? L.trim : shade(L.metal, L.hollow ? 1.7 : 1.3);
    for (const s of [1, -1]) buildPauldron(F, s, { color: L.metal, rim, size: s > 0 ? size : size * 0.94, metal: true, lames: 2, spike: L.regal ? 2 : L.hollow ? 1 : 0 });
  }

  // ---- hood, mantle, cloak, pack
  // a head item on a traveller is a hood of thick hide instead of the cloak's own cloth hood
    const hideHood = L.helmet === 'hood' && L.outfit === 'wanderer';
  const hoodCol = hideHood ? shade(leatherCol, 1.5) : L.outfit === 'wanderer' && L.cape != null ? mix(0x353a44, desat(L.cape, 0.6), 0.18) : L.cape == null ? shade(desat(L.tunic, 0.3), 0.6) : L.robe ? L.cape : mix(shade(desat(L.cape, 0.5), 0.55), 0x2e2a28, 0.4);
  const mantleCol = shade(hoodCol, 1.16);
  if (L.hood === 'up') {
    buildMantle(F, mantleCol, {});
    buildHoodUp(F, H, hoodCol, { peak: L.robe ? 1.25 : 1, deep: L.outfit === 'bandit' || L.robe ? 1.2 : 1 });
  } else if (L.hood === 'down') {
    buildMantle(F, mantleCol, { short: 0.8 });
    buildCowl(F, hoodCol);
  } else if ((L.helmet === 'helm' || L.hat === 'kettle') && !plate) {
    buildAventail(F, chain || L.helmet === 'helm' ? mail : shade(L.linen, 0.7));
  } else if (chain) buildAventail(F, mail);
  const pinned = L.pack === 'bedroll' || L.pack === 'basket' || L.pack === 'quiver';
  buildCloak(F, { pinY: pinned ? F.ty(1.02) : undefined });
  if (L.pack !== 'none') buildPack(F);
}

function buildNeck(F: Frame): void {
  // the mail torso has no skin neck of its own: a padded collar stands in
  const { K, L } = F;
  K.addW(loft([
    { y: F.ty(1.42), rx: 0.075, zf: 0.068, zb: 0.074, z: -0.008 },
    { y: F.ty(1.54), rx: 0.06, zf: 0.056, zb: 0.06 },
  ], 8), shade(L.skin, 0.8), rigid(K.B.neck), { surf: 'skin' });
}

/** forearm guards: dark body with two bright bands */
function buildBracers(F: Frame, color: number, bandCol: number, metal: boolean): void {
  const { K } = F;
  const { B, J } = K;
  const ao: AO = metal ? M : { surf: 'leather' };
  for (const s of [-1, 1]) {
    const fa = s > 0 ? B.faL : B.faR;
    const x = s * J.shX;
    K.addW(loft(limbRings(ARM, x, 1.06, 0.895, 0.02, F.lk, F.ay), 8, { capBot: true, capTop: true }), color, rigid(fa), { ...ao, paint: topLight(0.2) });
    for (const y of [1.045, 0.91]) {
      const r = interp(ARM, y) * F.lk + 0.027;
      K.addW(band(x, 0, F.ay(y - 0.016), F.ay(y + 0.016), r * 0.96, r * 1.02, r, 8, 0.003), bandCol, rigid(fa), ao);
    }
  }
}

function buildBellSleeves(F: Frame, color: number, trim: number | null): void {
  const { K } = F;
  const { B, J } = K;
  for (const s of [-1, 1]) {
    const fa = s > 0 ? B.faL : B.faR;
    const x = s * J.shX;
    const bell: Ring[] = [];
    for (let i = 0; i <= 4; i++) {
      const t = i / 4, y = lerp(1.13, 0.87, t);
      const rr = interp(ARM, y) * F.lk + 0.016 + 0.07 * Math.pow(t, 1.5);
      bell.push({ y: F.ay(y), x: x + s * 0.008 * t, z: -0.02 * t, rx: rr * 0.9, zf: rr * 0.95, zb: rr * 1.25, e: 0.95 });
    }
    const g = loft(bell, 10, { fn: (p, a, i) => { if (i === 4) p.y -= 0.05 * Math.max(0, -Math.cos(a)) - 0.012 * Math.sin(a * 2); } });
    K.addW(g, color, rigid(fa), { surf: 'cloth', paint: (p, n, c) => c.multiplyScalar(lerp(0.74, 1, smoothstep(F.ay(0.86), F.ay(1.1), p.y)) + 0.06 * n.y) });
    K.addW(lining(g, 0.012), shade(color, 0.32), rigid(fa), { surf: 'cloth' });
    void trim;
  }
}

/** straps, buckle and stitched panels of a leather or padded jerkin */
function buildJerkinDetails(F: Frame, leatherCol: number, buckle: number): void {
  const { K, L } = F;
  const { B, J } = K;
  const tw = torsoW(B, J);
  const dark = shade(leatherCol, 0.72);
  // baldric from the right shoulder to the left hip, front and back
  for (const front of [true, false]) {
    const pts: V3[] = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5, x = lerp(-0.15 * F.bw, 0.15 * F.bw, t), y = lerp(1.43, 1.04, t);
      pts.push([x, F.ty(y), torsoZ(F.R, x, F.ty(y), front, 0.024)]);
    }
    K.addW(sweep(pts, 0.034, 4, { flat: [0.4, 1] }), dark, tw, { surf: 'leather' });
    if (front) K.addW(chunk(0.065, 0.065, 0.026, 0.3), buckle, rigid(B.chest), { p: [pts[2][0], pts[2][1], pts[2][2] + 0.016], r: [0, 0, 0.7] });
  }
  // collar and hem of the jerkin drawn as darker bands
  K.addW(loft([ringAtOff(F.R, F.ty(1.385), 0.014), ringAtOff(F.R, F.ty(1.43), 0.016), ringAtOff(F.R, F.ty(1.455), 0.02)], 12), shade(L.tunic, 0.66), tw, { surf: 'leather' });
  // linen at the throat
  const zc = torsoZ(F.R, 0, F.ty(1.42), true, 0.022);
  K.addW(chunk(0.08, 0.07, 0.02, 0.3, 1.6, 1), L.linen, rigid(B.chest), { surf: 'cloth', p: [0, F.ty(1.425), zc], r: [-0.3, 0, 0] });
}

function buildRobeDetails(F: Frame): void {
  const { K, L } = F;
  const { B, J } = K;
  const tw = torsoW(B, J);
  if (L.hollow || L.hood === 'up' && L.outfit === 'none') {
    // a hag's trinkets: bones and a pouch on the sash
    const bz = torsoZ(F.R, -0.09, F.ty(0.95), true, 0.04);
    for (let i = 0; i < 3; i++) K.addW(chunk(0.03, 0.09 - i * 0.015, 0.03, 0.3), 0xc9c0a8, rigid(B.hips), { surf: 'bone', p: [-0.06 - i * 0.045, F.ty(0.92) - i * 0.01, bz + 0.01], r: [0, 0, 0.2 * (i - 1)] });
    return;
  }
  // front seam and collar in a darker band
  const pts: V3[] = [];
  for (let i = 0; i <= 5; i++) { const y = lerp(1.44, 1.04, i / 5); pts.push([0, F.ty(y), torsoZ(F.R, 0, F.ty(y), true, 0.012)]); }
  K.addW(sweep(pts, 0.028, 4, { flat: [0.3, 1] }), shade(L.tunic, 0.6), tw, { surf: 'cloth' });
  K.addW(loft([ringAtOff(F.R, F.ty(1.4), 0.012), ringAtOff(F.R, F.ty(1.44), 0.02), ringAtOff(F.R, F.ty(1.465), 0.022)], 12), shade(L.tunic, 0.6), tw, { surf: 'cloth' });
}

/** cloth panel front and back over mail or plate, with a device on the chest */
function buildTabard(F: Frame, color: number, yTop: number, yBot: number): void {
  const { K, L } = F;
  const { B, J } = K;
  const tw = torsoW(B, J);
  const yBelt = F.ty(1.0);
  const trim = new THREE.Color(L.trim);
  for (const s of [1, -1]) {
    const g = grid(4, 6, false, (u, v, out) => {
      const y = lerp(F.ty(yTop), F.ty(yBot), v);
      const halfW = (y > yBelt ? lerp(0.105, 0.075, smoothstep(yBelt, F.ty(yTop), y)) : lerp(0.105, 0.135, (yBelt - y) / (yBelt - F.ty(yBot)))) * F.bw;
      const x = (u - 0.5) * 2 * halfW * (s > 0 ? 1 : -1);
      let z: number;
      if (y >= yBelt) z = torsoZ(F.R, x, y, s > 0, 0.028);
      else {
        const t = (yBelt - y) / (yBelt - F.ty(yBot));
        const z0 = torsoZ(F.R, x, yBelt, s > 0, 0.03);
        z = z0 + s * t * 0.065;
      }
      out.set(x, y + (v > 0.99 ? 0.03 * Math.abs(u - 0.5) * 2 - 0.02 : 0), z);
    });
    const wf: WFn = (p) => (p.y >= yBelt - 0.02 ? tw(p) : skirtW(B, yBelt - 0.02, F.ty(yBot) + 0.1)(p));
    K.sheet(g, color, wf, {
      surf: 'cloth', thick: 0.012,
      paint: (p, n, c) => {
        c.multiplyScalar(0.84 + 0.18 * smoothstep(F.ty(yBot), F.ty(yTop), p.y) + 0.06 * n.y);
        if (p.y < F.ty(yBot) + 0.05) c.lerp(trim, 0.8);
      },
    });
  }
  // device: a lozenge on the chest
  const zc = torsoZ(F.R, 0, F.ty(1.24), true, 0.036);
  K.addW(chunk(0.085, 0.12, 0.016, 0.45), L.trim, rigid(B.chest), { p: [0, F.ty(1.24), zc], r: [0, 0, Math.PI / 4], s: [0.8, 1, 1] });
}

// ================================================================ plate

function buildCuirass(F: Frame): void {
  const { K, L } = F;
  const { B, J } = K;
  const tw = torsoW(B, J);
  const col = L.metal;
  const edge = L.regal ? L.trim : shade(col, 0.6);
  // breast and back in one shell: a keel down the front, widest at the chest
  const ys = [1.1, 1.17, 1.25, 1.33, 1.4, 1.445, 1.47];
  const rings: Ring[] = ys.map((y) => {
    const r = ringAt(F.R, F.ty(y));
    const k = y > 1.43 ? 0.5 : 1;
    return { y: F.ty(y), rx: r.rx + 0.03 * k, zf: r.zf + 0.045 * k, zb: r.zb + 0.03 * k, e: 0.8 };
  });
  K.addW(loft(rings, 12, { fn: (p, a) => { const c = Math.cos(a); if (c > 0) p.z += 0.03 * Math.pow(c, 5) * smoothstep(F.ty(1.46), F.ty(1.3), p.y); } }), col, rigid(B.chest), {
    ...M,
    paint: (p, n, c) => c.multiplyScalar(0.72 + 0.34 * Math.max(0, n.y) + 0.2 * smoothstep(F.ty(1.1), F.ty(1.42), p.y)),
  });
  K.addW(loft([ringAtOff(F.R, F.ty(1.075), 0.03), ringAtOff(F.R, F.ty(1.105), 0.046), ringAtOff(F.R, F.ty(1.13), 0.034)], 12), edge, rigid(B.chest), M);
  // gorget
  K.addW(loft([
    { y: F.ty(1.425), rx: 0.16 * (0.8 + 0.2 * F.bw), zf: 0.125, zb: 0.13, e: 0.9 },
    { y: F.ty(1.47), rx: 0.115, zf: 0.1, zb: 0.105, e: 0.9 },
    { y: F.ty(1.525), rx: 0.09, zf: 0.085, zb: 0.09, e: 0.9 },
  ], 10), shade(col, 0.86), rigid(B.chest), { ...M, paint: topLight(0.3) });
  K.addW(loft([ringAtOff(F.R, F.ty(0.985), 0.03), ringAtOff(F.R, F.ty(1.02), 0.046), ringAtOff(F.R, F.ty(1.05), 0.03)], 12), shade(L.belt, 1.0), tw, { surf: 'leather' });
  if (L.hollow) {
    // the void shows through a split in the breastplate
    const z = (y: number) => torsoZ(F.R, 0.02, F.ty(y), true, 0.078);
    const g = glowMat(L.glow!);
    const seg: [number, number, number, number][] = [[0.02, 1.36, 0.1, 0.2], [-0.012, 1.28, 0.1, -0.35], [0.018, 1.2, 0.09, 0.3]];
    for (const [x, y, len, rot] of seg) K.addW(chunk(0.032, len, 0.02, 0.3), 0xffffff, rigid(B.chest), { p: [x, F.ty(y), z(y)], r: [0, 0, rot], mat: g });
    if (L.regal) K.addW(chunk(0.09, 0.11, 0.03, 0.4), 0xffffff, rigid(B.chest), { p: [0, F.ty(1.3), z(1.3) + 0.004], r: [0, 0, Math.PI / 4], mat: g });
  } else {
    const zc = torsoZ(F.R, 0, F.ty(1.3), true, 0.082);
    K.addW(chunk(0.07, 0.1, 0.016, 0.45), L.trim, rigid(B.chest), { ...M, p: [0, F.ty(1.31), zc], r: [0, 0, Math.PI / 4], s: [0.8, 1, 1] });
  }
}

function buildFauld(F: Frame, tabard: number): void {
  const { K, L } = F;
  const { B } = K;
  const col = L.metal;
  const edge = L.regal ? L.trim : shade(col, 0.6);
  // lames below the waist
  const lames: [number, number, THREE.Bone][] = [[1.0, 0.92, B.hips], [0.93, 0.84, B.hips]];
  lames.forEach(([y0, y1, bone], i) => {
    const r0 = ringAtOff(F.R, F.ty(y0), 0.034 + i * 0.008), r1 = ringAtOff(F.R, F.ty(y1), 0.05 + i * 0.012);
    K.addW(loft([{ ...r1, y: F.ty(y1) - 0.006, rx: r1.rx - 0.012, zf: r1.zf - 0.012, zb: (r1.zb ?? r1.zf) - 0.012 }, r1, r0], 12), shade(col, 0.94 - i * 0.08), rigid(bone), { ...M, paint: (p, _n, c) => c.multiplyScalar(p.y < F.ty(y1) + 0.004 ? 0.7 : 1) });
  });
  // tassets over the thighs
  for (const s of [-1, 1]) {
    const th = s > 0 ? B.thL : B.thR;
    K.add(th, chunk(0.17 * F.lk, 0.2, 0.05, 0.22, 0.85, 1), shade(col, 0.9), { ...M, p: [s * 0.022, -0.08, 0.085 * F.lk], r: [0.1, s * 0.3, 0], paint: (p, n, c) => c.multiplyScalar(p.y < -0.16 ? 0.7 : 0.85 + 0.3 * Math.max(0, n.y)) });
    K.add(th, chunk(0.175 * F.lk, 0.03, 0.056, 0.3), edge, { ...M, p: [s * 0.022, -0.175, 0.09 * F.lk], r: [0.1, s * 0.3, 0] });
  }
  buildTabardLower(F, tabard);
}

/** the hanging part of a tabard between the tassets, front and back */
function buildTabardLower(F: Frame, color: number): void {
  const { K, L } = F;
  const { B } = K;
  const yBelt = F.ty(1.0), yBot = F.ty(L.regal ? 0.36 : 0.5);
  const trim = new THREE.Color(L.trim);
  for (const s of [1, -1]) {
    const g = grid(3, 4, false, (u, v, out) => {
      const y = lerp(yBelt, yBot, v);
      const x = (u - 0.5) * 2 * lerp(0.085, 0.115, v) * F.bw * s;
      const z0 = torsoZ(F.R, x, yBelt, s > 0, 0.056);
      out.set(x, y + (v > 0.99 ? 0.05 * Math.abs(u - 0.5) * 2 - 0.03 : 0), z0 + s * v * 0.075);
    });
    K.sheet(g, color, skirtW(B, yBelt - 0.02, yBot + 0.12), {
      surf: 'cloth', thick: 0.012,
      paint: (p, n, c) => { c.multiplyScalar(0.8 + 0.2 * smoothstep(yBot, yBelt, p.y) + 0.06 * n.y); if (p.y < yBot + 0.06 || Math.abs(p.x) > 0.082 * F.bw) c.lerp(trim, 0.75); },
    });
  }
}

function buildPlateArms(F: Frame): void {
  const { K, L } = F;
  const { B, J } = K;
  const col = L.metal;
  const edge = L.regal ? L.trim : shade(col, 0.62);
  for (const s of [-1, 1]) {
    const ua = s > 0 ? B.uaL : B.uaR, fa = s > 0 ? B.faL : B.faR, hd = s > 0 ? B.hdL : B.hdR;
    const x = s * J.shX;
    K.addW(loft(limbRings(ARM, x, 1.33, 1.16, 0.02, F.lk, F.ay), 8, { capBot: true, capTop: true }), shade(col, 0.92), rigid(ua), { ...M, paint: topLight(0.25) });
    K.addW(loft(limbRings(ARM, x, 1.075, 0.89, 0.022, F.lk, F.ay), 8, { capBot: true, capTop: true }), col, rigid(fa), { ...M, paint: topLight(0.25) });
    // couter with a wing
    K.add(fa, ell(0.074 * F.lk, 0.07, 0.078 * F.lk, 7, 5), shade(col, 1.08), { ...M, p: [0, 0.004, -0.012], paint: topLight(0.3) });
    K.add(fa, chunk(0.03, 0.1, 0.11, 0.3), edge, { ...M, p: [s * 0.07 * F.lk, 0.0, -0.01] });
    // gauntlet cuff
    K.add(hd, loft([{ y: -0.03, rx: 0.058, zf: 0.062 }, { y: 0.02, rx: 0.07, zf: 0.074 }, { y: 0.065, rx: 0.084, zf: 0.088 }], 8, { capTop: true }), shade(col, 0.95), { ...M, paint: topLight(0.2) });
    K.add(hd, hoop(8, 4, 0.012, (u, out) => { const a = u * TAU; out.set(Math.sin(a) * 0.084, 0.065, Math.cos(a) * 0.088); }), edge, M);
  }
}

function buildPlateLegs(F: Frame): void {
  const { K, L } = F;
  const { B, J } = K;
  const col = L.metal;
  const edge = L.regal ? L.trim : shade(col, 0.62);
  for (const s of [-1, 1]) {
    const th = s > 0 ? B.thL : B.thR, sn = s > 0 ? B.snL : B.snR, ft = s > 0 ? B.ftL : B.ftR;
    const x = s * J.legX;
    K.addW(loft(limbRings(LEG, x, 0.8, 0.55, 0.018, F.lk, F.ly), 8, { capBot: true, capTop: true }), shade(col, 0.9), rigid(th), { ...M, paint: topLight(0.2) });
    // poleyn with a side fan
    K.add(sn, ell(0.082 * F.lk, 0.08, 0.066, 7, 5), shade(col, 1.08), { ...M, p: [0, 0.008, 0.04], paint: topLight(0.3) });
    K.add(sn, chunk(0.03, 0.1, 0.1, 0.3), edge, { ...M, p: [s * 0.078 * F.lk, 0.006, 0.02] });
    // greave
    K.addW(loft(limbRings(LEG, x, 0.42, 0.11, 0.02, F.lk, F.ly, { calf: true }), 8, { capTop: true }), col, rigid(sn), { ...M, paint: (p, n, c) => c.multiplyScalar(0.78 + 0.22 * smoothstep(F.ly(0.1), F.ly(0.4), p.y) + 0.1 * n.y) });
    const r = interp(LEG, 0.42) * F.lk + 0.03;
    K.addW(band(x, 0, F.ly(0.4), F.ly(0.44), r * 0.96, r * 1.02, r * 1.12, 8, 0.004), edge, rigid(sn), M);
    // sabaton: plates over the boot
    K.add(ft, chunk(0.135, 0.06, 0.2, 0.3, 0.75, 0.8), shade(col, 0.95), { ...M, p: [0, -0.018, 0.08], r: [0.16, 0, 0], paint: (p, _n, c) => c.multiplyScalar(Math.floor(p.z / 0.05) % 2 ? 0.8 : 1.05) });
  }
}

export { buildBellSleeves, buildBracers, buildCuirass, buildFauld, buildTabard, mailPaint };
