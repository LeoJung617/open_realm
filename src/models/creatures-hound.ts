// Bone hound: the skeleton of a big dog that still guards its crypt. Chunky ivory bones (nothing
// thinner than a few centimetres), a cold blue soul burning inside the rib cage and in the eye
// sockets, a rusted spiked collar with a broken chain. Shares the wolf's skeleton and attacks,
// but rattles while it stands and falls apart into a heap when it dies.
import * as THREE from 'three';
import { matEmissive, matMetal } from './materials';
import { blob, smoothstep, sweep, type V3 } from './util';
import type { Pose } from './rig';
import {
  C, Loft, SoftRig, V, arc, boneShaft, bump, chain, finishRig, fixedW, horn, makeQuad, noise01, quadAnimator, rigid, shard, tuft, wrapPi,
  type BeastRig, type ColFn, type QuadSpec, type QuadStyle, type ShapeFn,
} from './creatures-kit';
import { WOLF_ACTS } from './creatures-wolf';

const HOUND_SPEC: QuadSpec = {
  H: 0.8,
  body: [0, 0.66, -0.04],
  hip: [0, 0.66, -0.36],
  chest: [0, 0.66, 0.26],
  neck: [0, 0.7, 0.42],
  head: [0, 0.72, 0.66],
  jaw: [0, 0.67, 0.69],
  tail: [[0, 0.7, -0.5], [0, 0.7, -0.68], [0, 0.7, -0.86]],
  front: { joint: [0.14, 0.62, 0.3], a: 0.22, b: 0.28, c: 0.14, foot: [0.15, 0.33] },
  rear: { joint: [0.13, 0.64, -0.36], a: 0.26, b: 0.27, c: 0.2, foot: [0.15, -0.48] },
};

/** Whatever held it together lets go: the frame drops, folds its legs under it and tips over; the skull rolls aside. */
function houndDeath(at: number, t: Pose, side: number): void {
  const k1 = smoothstep(0, 0.2, at), k2 = smoothstep(0.22, 0.62, at);
  const thud = Math.sin(Math.PI * smoothstep(0.16, 0.36, at)) * 0.05 + Math.sin(Math.PI * smoothstep(0.58, 0.8, at)) * 0.03;
  t.by += -0.4 * k1 * (1 - k2) - 0.56 * k2 + thud;
  t.broll += side * 1.35 * k2;
  t.byaw += side * 0.3 * k2;
  t.air += k1;
  t.fu += -0.9 * k1; t.fl += 1.7 * k1; t.fp += -0.6 * k1;
  t.ru += 0.8 * k1; t.rl += -1.6 * k1; t.rp += 0.9 * k1;
  t.nx += 0.6 * k1; t.nyaw += -side * 0.8 * k2; t.hx += 0.3 * k1; t.hroll += side * 1.2 * k2; t.jaw += k1;
  t.t0 += 0.4 * k1; t.hipx += 0.3 * k2; t.chx += -0.25 * k2;
}

const HOUND_STYLE: QuadStyle = {
  acts: WOLF_ACTS, dead: houndDeath,
  gallop: [3.0, 5.2], walkT: 0.7, runT: 0.38, lift: [0.1, 0.2], bob: [0.02, 0.06], rock: 0.1, flex: 0.2,
  tail: -0.45, tailRun: 0.5, jawOpen: 0.85, headRun: 0.1, look: 0.35, rattle: 0.8, rest: { nx: 0.14, hx: -0.06, jaw: 0.16 },
};

/** The bones are sculpted at a 0.8 m shoulder; the hound stands as tall as a wolf, with a longer back. */
const SIZE = 1.25;

const path = (f: (t: number) => V3, n: number): V3[] => Array.from({ length: n + 1 }, (_, i) => f(i / n));

export function createHound(opts: { scale?: number } = {}): BeastRig {
  const rb = new SoftRig();
  const B = makeQuad(rb, HOUND_SPEC);
  const glow = matEmissive(0x6ad0ff, 2.4);
  const ivory = C(0xb9ad8e), stain = C(0x4a4032), black = C(0x0e0d0c);
  const boneCol: ColFn = (p, n, _s, out) => {
    const nz = noise01(p, 14, 3);
    out.copy(ivory).lerp(stain, Math.min(1, smoothstep(0.25, -0.6, n.y) * 0.65 + smoothstep(0.42, 0.75, nz) * 0.5));
  };
  const bone = { color: boneCol, surf: 'bone' as const };

  // ---- spine with a saw of neural spines, rib cage, breast bone
  const spW = chain((p) => p.z, [[B.hip, -0.4], [B.hip, -0.3], [B.body, -0.14], [B.body, 0.08], [B.chest, 0.2]]);
  rb.add(null, sweep(path((t) => [0, 0.7 + 0.02 * Math.sin(t * Math.PI) + 0.03 * t, -0.52 + t * 0.94], 26), (t) => 0.034 * (1 + 0.28 * Math.cos(t * Math.PI * 2 * 9)), 6), { ...bone, w: spW });
  for (let i = 0; i < 7; i++) {
    const z = 0.36 - i * 0.12;
    const p = V(0, 0.72 + 0.02 * bump(z, 0.3, 0.2), z);
    const len = 0.14 + 0.12 * bump(z, 0.26, 0.2);
    rb.add(null, shard(p, V(0, 0.8, -0.6), len, 0.036, 4, i + 1), { ...bone, w: fixedW(spW(p, 0)) });
  }
  for (let i = 0; i < 5; i++) {
    const z = 0.28 - i * 0.085, k = 1 - i * 0.07;
    for (const sx of [-1, 1]) {
      const pts = arc([sx * 0.03, 0.69, z], [sx * 0.27 * k, 0.7, z - 0.04], [sx * 0.1 * k, 0.37 + i * 0.03, z + 0.06 - i * 0.025], 5);
      rb.add(null, sweep(pts, [0.026, 0.031, 0.031, 0.029, 0.026, 0.018], 5), { ...bone, w: rigid(i < 3 ? B.chest : B.body) });
    }
  }
  rb.add(null, sweep([[0, 0.38, 0.36], [0, 0.35, 0.24], [0, 0.37, 0.1], [0, 0.42, 0.0]], [0.02, 0.026, 0.024, 0.014], 5), { ...bone, w: rigid(B.chest) });
  // the soul: a cold light caged by the ribs
  rb.add(null, blob(0.12, { detail: 1, amp: 0.2, seed: 5, scale: [0.95, 1.0, 1.7] }), { p: [0, 0.54, 0.13], color: 0xffffff, mat: glow, w: rigid(B.chest) });

  // ---- pelvis and shoulder blades
  rb.add(null, blob(0.085, { detail: 1, amp: 0.25, seed: 9, scale: [1.5, 0.8, 1.25] }), { p: [0, 0.67, -0.38], ...bone, w: rigid(B.hip) });
  for (const sx of [-1, 1]) {
    rb.add(null, shard(V(sx * 0.07, 0.68, -0.36), V(sx * 0.45, 0.55, 0.7), 0.2, 0.04, 4, 3 + sx), { ...bone, w: rigid(B.hip) });
    rb.add(null, tuft(V(sx * 0.165, 0.56, 0.31), V(sx, 0, 0), V(0, 1, -0.4), 0.27, 0.08, 0.022, { curl: 0, rings: 3 }), { ...bone, w: rigid(B.chest) });
  }

  // ---- legs: knobbed long bones, three thick claws
  for (const L of B.legs) {
    rb.add(L.up, boneShaft([0, 0.02, 0], [0, -L.a, 0], 0.036, 0.8, 6, [0, 0, L.front ? -0.02 : 0.025]), bone);
    rb.add(L.lo, boneShaft([0, 0, 0], [0, -L.b, 0], 0.03, 0.75, 6), bone);
    rb.add(L.paw, boneShaft([0, 0, 0], [0, -L.c + 0.04, 0.012], 0.026, 0.6, 5), bone);
    for (let k = -1; k <= 1; k++) {
      rb.add(L.paw, horn(arc([k * 0.03, -L.c + 0.05, 0.0], [k * 0.042, -L.c + 0.055, 0.1], [k * 0.048, -L.c + 0.004, 0.15], 3), 0.021, 0.006, 4), bone);
    }
  }

  // ---- neck, collar and chain
  const nkW = chain((p) => p.z, [[B.chest, 0.36], [B.neck, 0.44], [B.neck, 0.56], [B.head, 0.64]]);
  rb.add(null, sweep(path((t) => [0, 0.735 + 0.01 * t, 0.4 + t * 0.24], 10), (t) => 0.036 * (1 + 0.28 * Math.cos(t * Math.PI * 2 * 3.5)), 6), { ...bone, w: nkW });
  const rust = 0x3c3532;
  const ringPts: V3[] = [];
  for (let i = 0; i <= 12; i++) { const a = (i / 12) * Math.PI * 2; ringPts.push([Math.cos(a) * 0.08, 0.735 + Math.sin(a) * 0.08, 0.5 + Math.sin(a) * 0.02]); }
  rb.add(null, sweep(ringPts, 0.024, 5, { caps: false }), { color: rust, surf: 'metal', mat: matMetal, w: rigid(B.neck) });
  for (let i = 0; i < 5; i++) {
    const a = -0.5 + i * 1.05;
    const p = V(Math.cos(a) * 0.085, 0.735 + Math.sin(a) * 0.085, 0.5 + Math.sin(a) * 0.02);
    rb.add(null, shard(p, V(Math.cos(a), Math.sin(a), 0), 0.1, 0.024, 4, i + 7), { color: 0x4a4440, surf: 'metal', mat: matMetal, w: rigid(B.neck) });
  }
  rb.add(null, sweep(path((t) => [Math.sin(t * 5) * 0.012, 0.655 - t * 0.22, 0.5], 9), (t) => 0.017 * (1 + 0.4 * Math.cos(t * Math.PI * 2 * 3.5)), 5), { color: rust, surf: 'metal', mat: matMetal, w: rigid(B.neck) });

  // ---- skull (head-bone space): long, heavy-browed, with dark sockets and a burning stare
  const skull = new Loft([
    { c: [0, 0.0, -0.07], w: 0.055, up: 0.055, dn: 0.05 },
    { c: [0, 0.016, -0.01], w: 0.112, up: 0.11, dn: 0.08 },
    { c: [0, 0.008, 0.08], w: 0.12, up: 0.1, dn: 0.07, wb: 0.08 },
    { c: [0, -0.018, 0.17], w: 0.082, up: 0.066, dn: 0.05 },
    { c: [0, -0.034, 0.28], w: 0.066, up: 0.052, dn: 0.036, n: 2.4 },
    { c: [0, -0.044, 0.38], w: 0.054, up: 0.044, dn: 0.03, n: 2.4 },
    { c: [0, -0.05, 0.42], w: 0.03, up: 0.028, dn: 0.022 },
  ]);
  const skullShape: ShapeFn = (s, th) => {
    const a = Math.abs(wrapPi(th));
    return 1 + bump(s, 2.5, 0.45) * bump(a, 0.6, 0.3) * 0.2 + bump(s, 1.6, 0.6) * bump(a, 1.8, 0.4) * 0.12 - bump(s, 2.2, 0.5) * bump(a, 1.25, 0.3) * 0.22;
  };
  const eyeP: V3 = [0.094, 0.014, 0.115];
  rb.add(B.head, skull.geometry(12, 2, { shape: skullShape, caps: [0.5, 0.4] }), {
    color: (p, n, s, out) => {
      boneCol(p, n, s, out);
      const ex = Math.abs(p.x) - eyeP[0], ey = p.y - eyeP[1], ez = p.z - eyeP[2];
      out.lerp(black, smoothstep(0.085, 0.045, Math.sqrt(ex * ex + ey * ey * 1.2 + ez * ez)));
      // nose opening and the shadow under the cheek bones
      out.lerp(black, smoothstep(0.34, 0.39, p.z) * smoothstep(0.2, 0.7, n.y) * smoothstep(0.03, 0.01, Math.abs(p.x)));
      out.lerp(stain, smoothstep(-0.2, -0.7, n.y) * 0.6);
    },
    localColor: true, surf: 'bone',
  });
  for (const sx of [-1, 1]) {
    rb.add(B.head, new THREE.SphereGeometry(0.036, 7, 5), { p: [sx * 0.082, eyeP[1], eyeP[2]], s: [0.9, 0.9, 1.1], color: 0xffffff, mat: glow });
    // fangs and a jagged row of teeth
    rb.add(B.head, horn(arc([sx * 0.044, -0.07, 0.35], [sx * 0.05, -0.13, 0.36], [sx * 0.046, -0.175, 0.345], 3), 0.019, 0.004, 5), bone);
    const up: V3[] = [], lo: V3[] = [];
    for (let k = 0; k <= 6; k++) {
      up.push([sx * (0.062 - k * 0.003), -0.066 - k * 0.003 - (k % 2) * 0.026, 0.14 + k * 0.032]);
      lo.push([sx * (0.05 - k * 0.003), -0.008 - k * 0.004 + (k % 2) * 0.024, 0.07 + k * 0.036]);
    }
    rb.add(B.head, sweep(up, 0.012, 4), bone);
    rb.add(B.jaw, sweep(lo, 0.011, 4), bone);
    rb.add(B.jaw, horn(arc([sx * 0.034, -0.03, 0.29], [sx * 0.038, 0.01, 0.3], [sx * 0.037, 0.055, 0.29], 3), 0.016, 0.004, 5), bone);
  }
  const jawL = new Loft([
    { c: [0, 0.0, -0.05], w: 0.05, up: 0.02, dn: 0.03 },
    { c: [0, -0.012, 0.02], w: 0.074, up: 0.024, dn: 0.044 },
    { c: [0, -0.03, 0.14], w: 0.052, up: 0.02, dn: 0.03 },
    { c: [0, -0.04, 0.26], w: 0.042, up: 0.018, dn: 0.024 },
    { c: [0, -0.042, 0.33], w: 0.026, up: 0.016, dn: 0.018 },
  ]);
  rb.add(B.jaw, jawL.geometry(8, 2, { caps: [0.5, 0.6] }), { color: boneCol, localColor: true, surf: 'bone' });

  // ---- tail: three vertebrae and a spur
  B.tail.forEach((tb, i) => {
    const len = i < 2 ? 0.17 : 0.16;
    rb.add(tb, i < 2 ? boneShaft([0, 0, 0.01], [0, 0, -len], 0.026 - i * 0.004, 0.6, 5) : horn([[0, 0, 0.01], [0, 0.005, -len * 0.5], [0, 0.02, -len]], 0.02, 0.005, 5), bone);
  });

  return finishRig(rb, (opts.scale ?? 1) * SIZE, 0.95, 1.5, quadAnimator(B, HOUND_STYLE), 'bone-hound');
}
