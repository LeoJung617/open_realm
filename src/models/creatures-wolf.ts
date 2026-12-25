// Wolves: the grey dire wolf, the void-touched hollow wolf and the ash-furred pack mother (boss).
// One skeleton and animator, three dressings. Built for the pixel-art picture: high maned withers
// sloping to lean hips, a deep chest on long legs, a big low-carried head with a long muzzle,
// few bold fur locks that break the outline, and glowing eyes.
import * as THREE from 'three';
import { matEmissive, matMetal } from './materials';
import { blob, range, rng, smoothstep, sweep, type V3 } from './util';
import type { Pose } from './rig';
import {
  C, Loft, SoftRig, V, arc, bump, chain, finishRig, fixedW, horn, legW, limbGeo, makeQuad, noise01, quadAnimator, ramp, rigid, shard, tuft, wrapPi,
  type ActKeys, type BeastRig, type ColFn, type LimbSt, type QuadSpec, type QuadStyle, type ShapeFn,
} from './creatures-kit';

/** The sculpt is done at a 1 m shoulder; the game's wolf stands a little lower. */
const SIZE = 0.86;

const WOLF_SPEC: QuadSpec = {
  H: 1.0,
  body: [0, 0.82, -0.04],
  hip: [0, 0.82, -0.42],
  chest: [0, 0.82, 0.3],
  neck: [0, 0.86, 0.5],
  head: [0, 0.84, 0.8],
  jaw: [0, 0.78, 0.84],
  tail: [[0, 0.87, -0.6], [0, 0.87, -0.84], [0, 0.87, -1.06]],
  ear: [0.09, 0.945, 0.84],
  front: { joint: [0.16, 0.78, 0.36], a: 0.28, b: 0.35, c: 0.17, foot: [0.17, 0.4] },
  rear: { joint: [0.15, 0.8, -0.42], a: 0.32, b: 0.33, c: 0.25, foot: [0.17, -0.56] },
};

/** Timings follow the game: a bite lands at 0.55–0.62 of the action, a pounce is airborne 0.3–0.6. */
export const WOLF_ACTS: ActKeys = {
  bite: [
    [0, {}],
    [0.16, { bz: -0.1, by: -0.05, bx: -0.08, nx: -0.3, hx: -0.15, jaw: 0.4, ear: 1, t0: 0.35 }],
    [0.4, { bz: -0.26, by: -0.1, bx: -0.16, hipx: 0.12, nx: -0.55, hx: -0.3, jaw: 1, ear: 1, t0: 0.6 }],
    [0.52, { bz: 0.36, by: -0.17, bx: 0.14, nx: 0.3, hx: 0.12, jaw: 1, ear: 1, ffz: 0.14 }],
    [0.6, { bz: 0.38, by: -0.16, bx: 0.16, nx: 0.36, hx: 0.24, jaw: 0, ear: 1, ffz: 0.14, hyaw: 0.3 }],
    [0.72, { bz: 0.24, by: -0.1, nx: 0.22, hx: 0.1, jaw: 0.15, hyaw: -0.3, ear: 1, ffz: 0.08 }],
    [1, {}],
  ],
  pounce: [
    [0, {}],
    [0.12, { by: -0.2, bz: -0.1, bx: -0.05, nx: -0.15, jaw: 0.3, ear: 1, t0: 0.4 }],
    [0.28, { by: -0.36, bz: -0.2, bx: -0.12, hipx: 0.15, nx: -0.3, hx: -0.1, jaw: 0.6, ear: 1, t0: 0.8 }],
    [0.35, { by: 0.12, bz: 0.12, bx: -0.42, air: 1, fu: -0.9, fl: 0.7, ru: 0.75, rl: -0.6, rp: 0.5, nx: 0.25, jaw: 1, ear: 1, t0: 0.2 }],
    [0.46, { by: 0.5, bz: 0.26, bx: -0.08, air: 1, fu: -1.25, fl: 0.3, ru: 0.95, rl: -0.4, rp: 0.3, nx: 0.2, hx: 0.1, jaw: 1, ear: 1, t0: -0.1 }],
    [0.56, { by: 0.2, bz: 0.32, bx: 0.3, air: 1, fu: -0.95, fl: 0.15, ru: 0.5, rl: 0.15, nx: 0.25, hx: 0.2, jaw: 0.1, ear: 1 }],
    [0.66, { by: -0.24, bz: 0.2, bx: 0.2, nx: 0.2, jaw: 0.2, ear: 1 }],
    [0.84, { by: -0.08, bz: 0.05, bx: 0.04 }],
    [1, {}],
  ],
  howl: [
    [0, {}],
    [0.2, { by: -0.2, bx: -0.4, bz: -0.08, nx: -0.55, hx: -0.4, jaw: 0.15, t0: -0.3, ear: 1 }],
    [0.34, { by: -0.21, bx: -0.44, bz: -0.08, nx: -0.85, hx: -0.75, jaw: 0.75, t0: -0.3, ear: 1 }],
    [0.85, { by: -0.21, bx: -0.44, bz: -0.08, nx: -0.9, hx: -0.8, jaw: 0.85, t0: -0.3, ear: 1 }],
    [1, {}],
  ],
  roar: [
    [0, {}],
    [0.25, { by: -0.14, bz: -0.06, bx: 0.1, nx: 0.05, hx: -0.3, jaw: 1, ear: 1, t0: 0.7, spread: 0.04 }],
    [0.8, { by: -0.15, bz: -0.04, bx: 0.12, nx: 0.08, hx: -0.32, jaw: 1, ear: 1, t0: 0.7, spread: 0.04, hyaw: 0.15 }],
    [1, {}],
  ],
  hit: [
    [0, {}],
    [0.18, { bz: -0.17, by: -0.09, broll: 0.22, byaw: 0.25, nx: -0.3, nyaw: -0.5, hx: 0.3, hroll: 0.3, jaw: 0.7, ear: 1, f1y: 0.14, t0: 0.6 }],
    [0.5, { bz: -0.08, by: -0.04, broll: 0.08, byaw: 0.1, nx: -0.1, nyaw: -0.2, jaw: 0.3, ear: 1 }],
    [1, {}],
  ],
};
WOLF_ACTS.slam = WOLF_ACTS.bite;

/** Legs give way (prone by 0.15 — also the sleeping pose), then the body rolls onto its side. */
function wolfDeath(at: number, t: Pose, side: number): void {
  const k1 = smoothstep(0, 0.15, at), k2 = smoothstep(0.24, 0.78, at);
  const thud = Math.sin(Math.PI * smoothstep(0.12, 0.34, at)) * 0.035 + Math.sin(Math.PI * smoothstep(0.74, 0.95, at)) * 0.03;
  t.by += -0.44 * k1 * (1 - k2) - 0.585 * k2 + thud;
  t.broll += side * 1.5 * k2;
  t.byaw += side * 0.2 * k2;
  t.ffz += 0.3 * k1; t.rfz += 0.26 * k1; t.spread += 0.03 * k1;
  t.nx += 0.3 * k1 - 0.1 * k2; t.hx += -0.25 * k1 + 0.35 * k2; t.nyaw += -side * 0.35 * k2;
  t.jaw += 0.4 * k2; t.t0 += 0.45 * k1 + 0.3 * k2; t.ear += k2;
  t.air += k2;
  t.fu += -0.45 * k2; t.fl += 0.35 * k2; t.ru += 0.25 * k2; t.rl += -0.25 * k2; t.rp += 0.3 * k2;
}

const WOLF_STYLE: QuadStyle = {
  acts: WOLF_ACTS, dead: wolfDeath,
  gallop: [3.2, 5.6], walkT: 0.8, runT: 0.42, lift: [0.1, 0.22], bob: [0.018, 0.06], rock: 0.1, flex: 0.22,
  tail: -0.8, tailRun: 0.6, jawOpen: 0.75, headRun: 0.12, look: 0.3,
};

export function createWolf(opts: { fur?: number; scale?: number; glowEyes?: number | null; hollow?: boolean } = {}): BeastRig {
  const hollow = !!opts.hollow;
  // the ash-furred pack mother: a hollow wolf with its own fur colour (boss)
  const boss = hollow && opts.fur != null;
  const plain = !hollow;
  const voidT = hollow && !boss;
  const furHex = opts.fur ?? (hollow ? 0x2c2834 : 0x6b6259);
  const rb = new SoftRig();
  const B = makeQuad(rb, WOLF_SPEC);
  const r = rng(hollow ? (boss ? 913 : 412) : 77);
  const glowHex = opts.glowEyes ?? (hollow ? 0xa060ff : 0xffb040);
  const glow = matEmissive(glowHex, plain ? 1.6 : 2.4);

  // ---- palette: dark back and mane, mid flanks, pale belly / throat / mask, dark legs
  const F = C(furHex);
  const back = plain ? F.clone().multiplyScalar(0.34).lerp(C(0x1c1816), 0.3) : boss ? C(0x3a3634) : C(0x100e16);
  const side = plain ? F.clone().multiplyScalar(1.05) : F.clone();
  const pale = plain ? F.clone().lerp(C(0xd8ccb4), 0.75) : boss ? C(0xd6d0c4) : F.clone().lerp(C(0x8a84a0), 0.55);
  const legC = plain ? F.clone().multiplyScalar(0.4) : boss ? C(0x1c1917) : C(0x0d0b12);
  const tipC = plain ? F.clone().lerp(C(0xc4b8a2), 0.6) : boss ? C(0xe6e0d4) : C(0x4a4460);
  const black = C(0x0f0d0c);
  const mouthC = C(voidT ? 0x2a1638 : 0x6a1e1e);
  const boneC = C(0xe6dcc4);

  const bodyCol: ColFn = (p, n, _s, out) => {
    const nz = noise01(p, 6, 5) - 0.5;
    // saddle: the upper surfaces, coming down as a cape over the shoulders
    const cape = 0.1 * bump(p.z, 0.3, 0.22);
    const dorsal = smoothstep(0.02, 0.36, n.y + nz * 0.5) * smoothstep(0.68 - cape, 0.84 - cape, p.y);
    const ventral = smoothstep(-0.15, -0.5, n.y + nz * 0.3);
    const bib = smoothstep(0.36, 0.5, p.z) * smoothstep(0.86, 0.7, p.y) * smoothstep(-0.2, 0.3, n.z - n.y * 0.4);
    out.copy(side);
    out.lerp(back, Math.min(1, dorsal));
    out.lerp(pale, Math.min(1, Math.max(ventral, bib)));
    // legs darken toward the paws
    out.lerp(legC, smoothstep(0.58, 0.28, p.y + nz * 0.08));
    if (voidT) out.lerp(black, smoothstep(0.5, 0.7, noise01(p, 3.5, 21)) * 0.6);
    if (boss) out.lerp(back, smoothstep(0.55, 0.75, noise01(p, 3.0, 33)) * 0.45 * (1 - ventral));
    out.multiplyScalar(1 + nz * 0.22);
  };

  // ---- torso + neck: one loft from the rump to the back of the skull
  const lean = voidT ? 0.84 : 1; // the hollow wolf is starved: tucked belly, a hunched spine
  const arch = voidT ? 0.05 : 0;
  const mane = boss ? 1.3 : 1;
  const torso = new Loft([
    { c: [0, 0.85, -0.63], w: 0.04, up: 0.04, dn: 0.05 },
    { c: [0, 0.84, -0.56], w: 0.12, up: 0.1, dn: 0.15 },
    { c: [0, 0.81, -0.42], w: 0.18, up: 0.15, dn: 0.23 * lean },
    { c: [0, 0.8 + arch, -0.2], w: 0.15 * lean, up: 0.145, dn: 0.17 * lean * lean },
    { c: [0, 0.8 + arch, 0.0], w: 0.185 * lean, up: 0.19, dn: 0.26 * lean },
    { c: [0, 0.8, 0.2], w: 0.22, up: 0.26, dn: 0.33 },
    { c: [0, 0.82, 0.36], w: 0.225, up: 0.28, dn: 0.34 },
    { c: [0, 0.85, 0.5], w: 0.19, up: 0.23, dn: 0.3 },
    { c: [0, 0.86, 0.63], w: 0.155, up: 0.165, dn: 0.22 },
    { c: [0, 0.85, 0.75], w: 0.125, up: 0.115, dn: 0.15 },
    { c: [0, 0.84, 0.84], w: 0.05, up: 0.05, dn: 0.06 },
  ]);
  const torsoShape: ShapeFn = (s, th) => {
    const a = Math.abs(wrapPi(th));
    const blade = bump(s, 6.0, 0.7) * bump(a, 0.9, 0.4);
    const haunch = bump(s, 2.0, 0.8) * bump(a, 1.25, 0.5);
    const crest = bump(s, 6.6, 1.7) * bump(a, 0, 0.42);
    return 1 + blade * 0.07 + haunch * 0.08 + crest * (voidT ? 0.04 : 0.15 * mane);
  };
  const bw = chain((_p, s) => s, [[B.hip, 1.5], [B.body, 3.0], [B.body, 3.9], [B.chest, 5.2], [B.chest, 6.5], [B.neck, 7.5], [B.neck, 8.5], [B.head, 9.5]]);
  rb.add(null, torso.geometry(16, 2, { shape: torsoShape, caps: [0.7, 0.4] }), { color: bodyCol, surf: 'fur', w: bw });

  // ---- legs: heavy shoulder and thigh, thick lower legs, big paws
  const frontSt: LimbSt[] = [[-0.2, 0, 0.06, 0.08, 0.08], [-0.04, 0, 0.09, 0.125, 0.115], [0.12, -0.01, 0.085, 0.105, 0.115], [0.27, -0.02, 0.07, 0.078, 0.095], [0.4, -0.005, 0.058, 0.064, 0.066], [0.53, 0.004, 0.05, 0.053, 0.052], [0.645, 0.004, 0.05, 0.054, 0.05]];
  const rearSt: LimbSt[] = [[-0.14, 0, 0.07, 0.1, 0.1], [0.02, 0, 0.1, 0.14, 0.15], [0.17, 0, 0.092, 0.12, 0.135], [0.32, 0, 0.066, 0.078, 0.082], [0.46, 0, 0.05, 0.054, 0.066], [0.6, 0, 0.044, 0.044, 0.055], [0.665, 0, 0.046, 0.048, 0.055]];
  const thin = voidT ? 0.86 : 1;
  for (const L of B.legs) {
    const j: V3 = [L.joint.x - L.side * 0.015, L.joint.y, L.joint.z];
    const st = (L.front ? frontSt : rearSt).map(([d, dz, w, f, b]) => [d, dz, w * thin, f * thin, b * thin] as LimbSt);
    rb.add(null, limbGeo(j, st, 8, 2), { color: bodyCol, surf: 'fur', w: legW(L, [0.1, 0.055, 0.04]) });
    // pastern / metatarsus and a broad paw with dark toes
    const c = L.c;
    const paw = new Loft([
      { c: [0, 0.05, 0], w: 0.045, up: 0.05, dn: 0.05 },
      { c: [0, -c * 0.5, 0.004], w: 0.044, up: 0.048, dn: 0.05 },
      { c: [0, -c + 0.085, 0.012], w: 0.052, up: 0.066, dn: 0.052 },
      { c: [0, -c + 0.045, 0.035], w: 0.074, up: 0.12, dn: 0.06, n: 2.5 },
      { c: [0, -c + 0.012, 0.04], w: 0.072, up: 0.125, dn: 0.055, n: 2.6 },
    ], [1, 0, 0]);
    rb.add(L.paw, paw.geometry(8, 2, { caps: [0.3, 0.1] }), {
      color: (p, n, _s, out) => { out.copy(legC).lerp(black, smoothstep(-c + 0.08, -c + 0.02, p.y) * 0.7 + smoothstep(0.5, 0.9, n.z) * smoothstep(-c + 0.1, -c + 0.04, p.y) * 0.3); },
      localColor: true, surf: 'fur',
    });
    if (!plain) {
      // long pale claws
      for (let k = -1; k <= 1; k++) {
        rb.add(L.paw, horn(arc([k * 0.038, -c + 0.05, 0.14], [k * 0.044, -c + 0.055, 0.2], [k * 0.046, -c + 0.004, 0.225], 2), 0.017, 0.004, 4), { color: boss ? 0x1a1614 : 0xb8b0c8, surf: 'bone' });
      }
    }
  }

  // ---- tail: a heavy brush of big locks (ragged and thin on the hollow wolf)
  const tz = WOLF_SPEC.tail[0][2], ty = WOLF_SPEC.tail[0][1];
  const tailR = voidT ? 0.55 : 1;
  const tail = new Loft([
    { c: [0, ty - 0.02, tz + 0.1], w: 0.045, up: 0.045, dn: 0.045 },
    { c: [0, ty, tz - 0.02], w: 0.065 * tailR, up: 0.065 * tailR, dn: 0.07 * tailR },
    { c: [0, ty, tz - 0.2], w: 0.1 * tailR, up: 0.095 * tailR, dn: 0.115 * tailR },
    { c: [0, ty, tz - 0.38], w: 0.11 * tailR, up: 0.1 * tailR, dn: 0.125 * tailR },
    { c: [0, ty, tz - 0.54], w: 0.075 * tailR, up: 0.07 * tailR, dn: 0.085 * tailR },
    { c: [0, ty, tz - 0.66], w: 0.02, up: 0.02, dn: 0.02 },
  ], [-1, 0, 0]);
  const tailW = chain((p) => -p.z, [[B.hip, -tz - 0.06], [B.tail[0], -tz + 0.04], [B.tail[0], -tz + 0.17], [B.tail[1], -tz + 0.29], [B.tail[1], -tz + 0.4], [B.tail[2], -tz + 0.5]]);
  const tailCol: ColFn = (p, n, _s, out) => {
    const u = (tz - p.z) / 0.66;
    out.copy(side).lerp(back, smoothstep(-0.1, 0.5, n.y)).lerp(pale, smoothstep(-0.3, -0.8, n.y) * 0.7);
    out.lerp(black, smoothstep(0.7, 0.95, u) * (boss ? 0.2 : 0.85));
    if (boss) out.lerp(pale, smoothstep(0.6, 0.95, u) * 0.6);
  };
  rb.add(null, tail.geometry(8, 2, { caps: [0.4, 0.8] }), { color: tailCol, surf: 'fur', w: tailW });
  const tailLocks: [number, number, number][] = voidT
    ? [[1.6, 2.6, 0.24], [2.8, -2.4, 0.26], [3.8, 0.4, 0.22]]
    : [[1.5, 0.5, 0.2], [2.2, 2.7, 0.26], [2.9, -0.6, 0.22], [3.3, -2.6, 0.26], [3.9, 0.3, 0.22], [4.3, 3.0, 0.24]];
  tailLocks.forEach(([s, th, len0], i) => {
    const { p, n } = tail.point(s, th, -0.03);
    const len = len0 * range(r, 0.9, 1.15) * mane;
    const dir = V(n.x * 0.45, n.y * 0.55 - 0.08, -1);
    const c0 = C(0);
    tailCol(p, n, s, c0);
    rb.add(null, tuft(p, n, dir, len, 0.085 * (voidT ? 0.6 : 1) * mane, 0.05, { curl: 0.15, rings: 3 }), {
      color: ramp(p, dir, len, c0.clone().multiplyScalar(0.8), i >= tailLocks.length - 2 && !boss ? black : c0.clone().lerp(tipC, 0.5)), surf: 'fur', w: fixedW(tailW(p, s)),
    });
  });

  // ---- head (head-bone space): broad flat skull, heavy brow, long deep muzzle
  const head = new Loft([
    { c: [0, 0.0, -0.08], w: 0.06, up: 0.06, dn: 0.06 },
    { c: [0, 0.01, -0.02], w: 0.125, up: 0.115, dn: 0.115 },
    { c: [0, 0.008, 0.07], w: 0.15, up: 0.12, dn: 0.125, wb: 0.125 },
    { c: [0, -0.006, 0.16], w: 0.125, up: 0.108, dn: 0.11, wb: 0.098 },
    { c: [0, -0.034, 0.24], w: 0.088, up: 0.074, dn: 0.07 },
    { c: [0, -0.05, 0.34], w: 0.078, up: 0.066, dn: 0.05, n: 2.4 },
    { c: [0, -0.062, 0.44], w: 0.07, up: 0.06, dn: 0.044, n: 2.4 },
    { c: [0, -0.072, 0.51], w: 0.048, up: 0.046, dn: 0.036 },
  ]);
  const headShape: ShapeFn = (s, th) => {
    const a = Math.abs(wrapPi(th));
    const brow = bump(s, 3.0, 0.45) * bump(a, 0.72, 0.32);
    const cheek = bump(s, 2.2, 0.7) * bump(a, 1.9, 0.4);
    const stop = bump(s, 3.8, 0.4) * bump(a, 0, 0.45);
    return 1 + brow * 0.2 + cheek * 0.1 - stop * 0.07;
  };
  const eyeP: V3 = [0.092, 0.034, 0.185];
  const headCol: ColFn = (p, n, s, out) => {
    const top = smoothstep(0.0, 0.5, n.y);
    out.copy(side).lerp(back, top * smoothstep(4.6, 2.6, s));
    // pale mask: cheeks, muzzle sides and chin; dark bridge of the nose
    const mask = smoothstep(0.25, -0.25, n.y) * smoothstep(1.6, 2.6, s) + smoothstep(0.55, 0.1, n.y) * smoothstep(3.6, 4.4, s);
    out.lerp(pale, Math.min(1, mask));
    out.lerp(back, top * smoothstep(3.8, 5.0, s) * 0.75);
    // pale brow spots above the eyes, dark sockets around them
    const ex = Math.abs(p.x) - eyeP[0], ey = p.y - eyeP[1], ez = p.z - eyeP[2];
    const brow = Math.exp(-((Math.abs(p.x) - 0.07) ** 2 + (p.y - 0.1) ** 2 * 1.5 + (p.z - 0.15) ** 2) / 0.0008);
    if (plain) out.lerp(pale, brow * 0.9);
    out.lerp(black, smoothstep(0.06, 0.034, Math.sqrt(ex * ex + ey * ey * 1.6 + ez * ez)));
    // lips and the roof of the mouth
    out.lerp(black, smoothstep(-0.3, -0.55, n.y) * smoothstep(3.9, 4.5, s) * 0.9);
    out.lerp(mouthC, smoothstep(-0.75, -0.92, n.y) * smoothstep(4.0, 4.6, s));
    if (voidT) out.lerp(black, smoothstep(0.5, 0.7, noise01(p, 9, 21)) * 0.5);
    out.multiplyScalar(0.95 + 0.1 * noise01(p, 20, 4));
  };
  rb.add(B.head, head.geometry(14, 2, { shape: headShape, caps: [0.5, 0.5] }), { color: headCol, localColor: true, surf: 'fur' });
  rb.add(B.head, blob(0.042, { detail: 1, amp: 0.05, seed: 3, scale: [1.15, 0.85, 1] }), { p: [0, -0.06, 0.515], color: black, surf: 'leather' });

  // eyes: slanted glowing slits under the brow (the hollow wolf has three a side; the mother has lost her left)
  const eye = (x: number, y: number, z: number, rad: number, sx: number) => {
    rb.add(B.head, new THREE.SphereGeometry(rad, 7, 5), { p: [sx * x, y, z], r: [0.1, sx * 0.75, sx * -0.38], s: [1.4, 0.62, 0.8], order: 'YXZ', color: 0xffffff, mat: glow });
  };
  for (const sx of [-1, 1]) {
    if (boss && sx > 0) continue;
    eye(eyeP[0], eyeP[1], eyeP[2], 0.032, sx);
    if (voidT) {
      eye(0.115, 0.06, 0.115, 0.02, sx);
      eye(0.074, 0.008, 0.25, 0.018, sx);
    }
  }

  // ears: tall pointed blades (the mother's left ear is torn short)
  const earL = new Loft([
    { c: [0, -0.03, 0], w: 0.064, up: 0.028, dn: 0.026 },
    { c: [0, 0.05, -0.004], w: 0.062, up: 0.024, dn: 0.02 },
    { c: [0, 0.13, -0.012], w: 0.04, up: 0.017, dn: 0.014 },
    { c: [0, 0.21, -0.022], w: 0.008, up: 0.006, dn: 0.006 },
  ]);
  const cup: ShapeFn = (_s, th) => (Math.cos(th) < 0 ? 1 - 1.5 * smoothstep(0.0, -0.4, Math.cos(th)) * (1 - Math.abs(Math.sin(th)) * 0.2) : 1);
  const earCol: ColFn = (p, n, _s, out) => {
    const inner = smoothstep(0.1, 0.6, n.z) * smoothstep(0.05, 0.022, Math.abs(p.x) + Math.max(0, p.y - 0.1) * 0.3);
    out.copy(back).lerp(side, 0.25).lerp(plain ? pale : legC, inner * 0.8).lerp(black, smoothstep(0.15, 0.21, p.y) * 0.5);
  };
  B.ears.forEach((eb, i) => {
    const sx = i === 0 ? 1 : -1;
    const eg = earL.geometry(8, 2, { shape: cup, caps: [0.3, 0.5] });
    if (boss && sx > 0) eg.scale(1, 0.55, 1);
    rb.add(eb, eg, { r: [-0.22, sx * -0.3, sx * -0.34], color: earCol, localColor: true, surf: 'fur' });
  });

  // lower jaw (jaw-bone space) with a dark mouth, tongue and big fangs
  const jawL = new Loft([
    { c: [0, 0.0, -0.07], w: 0.07, up: 0.035, dn: 0.045 },
    { c: [0, -0.02, 0.02], w: 0.092, up: 0.035, dn: 0.06 },
    { c: [0, -0.04, 0.13], w: 0.07, up: 0.03, dn: 0.045 },
    { c: [0, -0.052, 0.25], w: 0.058, up: 0.026, dn: 0.036 },
    { c: [0, -0.06, 0.36], w: 0.048, up: 0.024, dn: 0.03 },
    { c: [0, -0.062, 0.425], w: 0.03, up: 0.02, dn: 0.022 },
  ]);
  rb.add(B.jaw, jawL.geometry(10, 2, { caps: [0.5, 0.6] }), {
    color: (p, n, _s, out) => { out.copy(pale).lerp(black, smoothstep(0.0, 0.35, n.y) * 0.9).lerp(mouthC, smoothstep(0.45, 0.8, n.y) * smoothstep(-0.02, 0.05, p.z)); },
    localColor: true, surf: 'fur',
  });
  const fangLen = boss ? 1.6 : hollow ? 1.3 : 1;
  for (const sx of [-1, 1]) {
    // upper canines hang outside the lower lip; the lower ones rise in front of them
    rb.add(B.head, horn(arc([sx * 0.058, -0.09, 0.43], [sx * 0.064, -0.14 * fangLen, 0.445], [sx * 0.06, -0.115 - 0.075 * fangLen, 0.43], 3), 0.02, 0.004, 5), { color: boneC, surf: 'bone' });
    rb.add(B.jaw, horn(arc([sx * 0.04, -0.045, 0.37], [sx * 0.044, 0.0, 0.385], [sx * 0.043, -0.01 + 0.05 * fangLen, 0.375], 3), 0.016, 0.004, 5), { color: boneC, surf: 'bone' });
    // rows of teeth behind them: a jagged pale line when the jaws open
    const up: V3[] = [], lo: V3[] = [];
    for (let k = 0; k <= 6; k++) {
      const z = 0.21 + k * 0.034;
      up.push([sx * (0.072 - k * 0.003), -0.078 - (z - 0.21) * 0.11 - (k % 2) * 0.026, z]);
      lo.push([sx * (0.056 - k * 0.003), -0.018 - k * 0.006 + (k % 2) * 0.022, 0.1 + k * 0.04]);
    }
    rb.add(B.head, sweep(up, 0.012, 4), { color: boneC, surf: 'bone' });
    rb.add(B.jaw, sweep(lo, 0.011, 4), { color: boneC, surf: 'bone' });
  }
  if (voidT) {
    // void light in the throat: a thin violet line between the teeth, a bright maw when it opens
    rb.add(B.jaw, blob(0.034, { detail: 1, amp: 0, scale: [1.0, 0.3, 3.6] }), { p: [0, -0.012, 0.16], color: 0xffffff, mat: glow });
  } else {
    rb.add(B.jaw, blob(0.034, { detail: 1, amp: 0, scale: [0.9, 0.3, 3.4] }), { p: [0, -0.012, 0.16], color: 0x9a3e3e, surf: 'skin' });
  }

  // ---- sculpted fur: few, bold locks that break the outline
  const lock = (s: number, th: number, len: number, wid: number, dir: THREE.Vector3, o: { thick?: number; curl?: number; curlTo?: THREE.Vector3; nrm?: THREE.Vector3; tip?: THREE.Color; push?: number; root?: number } = {}) => {
    const { p, n } = torso.point(s, th, o.push ?? -0.03, torsoShape);
    const c0 = C(0);
    bodyCol(p, n, s, c0);
    rb.add(null, tuft(p, o.nrm ?? n, dir, len, wid, o.thick ?? 0.04, { curl: o.curl ?? 0.2, curlTo: o.curlTo, rings: 4 }), {
      color: ramp(p, dir, len, c0.clone().multiplyScalar(o.root ?? 0.85), o.tip ?? c0.clone().lerp(tipC, 0.55)), surf: 'fur', w: fixedW(bw(p, s)),
    });
  };
  if (!voidT) {
    // the mane: broad back-swept shingles from the skull to the loin, tallest over the withers
    const crest: [number, number, number][] = [[9.0, 0.15, 0.07], [8.2, 0.22, 0.09], [7.4, 0.29, 0.105], [6.6, 0.34, 0.115], [5.8, 0.31, 0.11], [5.0, 0.25, 0.095], [4.1, 0.19, 0.08], [3.1, 0.14, 0.065]];
    crest.forEach(([s, len, wid], i) => {
      const up = 0.5 + 0.2 * bump(s, 6.6, 1.5);
      lock(s, (i % 2 ? 1 : -1) * 0.1, len * mane, wid * mane, V((i % 2 ? 1 : -1) * 0.08, up, -0.8), {
        nrm: V(0, 0.8, up), thick: 0.06 * mane, curl: 0.3, curlTo: V(0, -0.5, -1), tip: tipC.clone().lerp(back, 0.25), root: 1, push: -0.05,
      });
    });
    // neck ruff: a ragged collar behind the cheeks, and the bib that hangs in front of the chest
    for (const sx of [-1, 1]) {
      const ruff: [number, number, number, number][] = [[8.7, 1.5, 0.26, 0.095], [8.1, 2.15, 0.3, 0.1], [7.3, 1.75, 0.3, 0.105]];
      if (boss) ruff.push([7.8, 0.9, 0.3, 0.1], [6.7, 1.3, 0.3, 0.1], [6.5, 2.1, 0.3, 0.1]);
      for (const [s, th, len, wid] of ruff) {
        lock(s, sx * th, len * mane, wid * mane, V(sx * 0.4, -0.6 - (th > 1.9 ? 0.25 : 0), -0.7), { curl: 0.16, thick: 0.055 });
      }
    }
    lock(8.0, Math.PI, 0.3 * mane, 0.11 * mane, V(0, -0.9, -0.25), { thick: 0.065, curl: 0.12, curlTo: V(0, 0, -1) });
    lock(7.0, Math.PI, 0.3 * mane, 0.12 * mane, V(0, -0.85, -0.4), { thick: 0.07, curl: 0.12, curlTo: V(0, 0, -1) });
    lock(5.9, Math.PI, 0.22 * mane, 0.09, V(0, -0.6, -0.8), { thick: 0.05 });
    // breeches behind the thighs
    for (const sx of [-1, 1]) lock(1.7, sx * 2.0, 0.24, 0.085, V(sx * 0.15, -0.65, -0.75), { thick: 0.05 });
  } else {
    // the hollow wolf's coat has fallen out in patches: a few lank locks only
    for (const sx of [-1, 1]) {
      lock(8.3, sx * 1.7, 0.3, 0.07, V(sx * 0.3, -0.9, -0.4), { curl: 0.3 });
      lock(7.3, sx * 2.3, 0.28, 0.07, V(sx * 0.2, -0.95, -0.3), { curl: 0.3 });
    }
    lock(7.0, Math.PI, 0.3, 0.085, V(0, -0.95, -0.3), { thick: 0.05 });
  }
  // cheek ruffs frame the face
  for (const sx of [-1, 1]) {
    for (let i = 0; i < (voidT ? 1 : 2); i++) {
      const base = V(sx * 0.125, -0.02 - i * 0.06, 0.05 - i * 0.02);
      const dir = V(sx * 0.6, -0.3 - i * 0.35, -0.7);
      const len = (0.22 - i * 0.03) * mane;
      rb.add(B.head, tuft(base, V(sx, 0, 0.2), dir, len, 0.08 * mane, 0.045, { curl: 0.12, rings: 3 }), { color: ramp(base, dir, len, pale.clone().multiplyScalar(0.8), pale.clone().lerp(tipC, 0.4)), localColor: true, surf: 'fur' });
    }
  }
  // elbow feathers
  for (const L of B.legs) {
    if (!L.front || voidT) continue;
    const base = V(L.joint.x, L.joint.y - 0.26, L.joint.z - 0.08);
    const dir = V(0, -0.5, -0.85);
    rb.add(null, tuft(base, V(L.side, 0, 0), dir, 0.2, 0.07, 0.045, { rings: 3 }), { color: ramp(base, dir, 0.2, side.clone().multiplyScalar(0.8), pale), surf: 'fur', w: rigid(L.up) });
  }

  // ---- the hollow wolf: void crystals through the spine, glowing cracks, a flank eaten down to the ribs
  if (voidT) {
    const cry: [number, number, number, number][] = [[8.5, 0.18, 0.05, 0.2], [7.4, 0.32, 0.07, -0.25], [6.4, 0.44, 0.09, 0.12], [5.5, 0.3, 0.07, -0.3], [4.4, 0.36, 0.075, 0.22], [3.2, 0.22, 0.06, -0.15], [2.0, 0.15, 0.045, 0.1]];
    cry.forEach(([s, len, rad, leanX], i) => {
      const { p } = torso.point(s, leanX, -0.05, torsoShape);
      const dir = V(leanX * 1.4, 0.85, -0.5 + (i % 2) * 0.25);
      const g = shard(p, dir, len, rad, 5, i + 2);
      rb.add(null, g, { color: ramp(p, dir, len, C(0x16121f), C(0x9a86e6), 0.2, 1.0), surf: 'stone', w: fixedW(bw(p, s)) });
    });
    // shoulder growths
    for (const sx of [-1, 1]) {
      const { p } = torso.point(6.1, sx * 0.85, -0.05, torsoShape);
      const dir = V(sx * 0.7, 0.7, -0.3);
      rb.add(null, shard(p, dir, 0.28, 0.065, 5, 11 + sx), { color: ramp(p, dir, 0.28, C(0x16121f), C(0x9a86e6), 0.2, 1.0), surf: 'stone', w: fixedW(bw(p, 6.1)) });
    }
    // cracks: thick jagged veins of light
    const cracks: [number, number, number, number][] = [[6.6, 1.15, 1, 1.5], [2.5, 1.0, 1, 1.2], [7.9, 1.5, -1, 1.2], [5.9, 1.2, -1, 1.5], [2.3, 1.25, -1, 1.3]];
    for (const [s0, th0, sx, len] of cracks) {
      const pts: V3[] = [];
      for (let k = 0; k <= 4; k++) {
        const q = torso.point(s0 - k * 0.28 * len, sx * (th0 + (k % 2 ? 0.28 : -0.12) + k * 0.1), 0.004, torsoShape).p;
        pts.push([q.x, q.y, q.z]);
      }
      rb.add(null, sweep(pts, [0.008, 0.026, 0.03, 0.022, 0.006], 4, { flat: [1, 0.55] }), { color: 0xffffff, mat: glow, w: bw });
    }
    // the eaten flank (left side): pale ribs over a lightless hollow that glows at its rim
    for (let i = 0; i < 4; i++) {
      const s = 3.5 + i * 0.5;
      const pts: V3[] = [];
      for (let k = 0; k <= 4; k++) {
        const q = torso.point(s - k * 0.06, -(0.75 + k * 0.42), 0.014, torsoShape).p;
        pts.push([q.x, q.y, q.z]);
      }
      rb.add(null, sweep(pts, [0.016, 0.024, 0.025, 0.022, 0.014], 5), { color: 0xb9b2a0, surf: 'bone', w: fixedW([[B.body, 1]]) });
      if (i < 3) {
        const gp: V3[] = [];
        for (let k = 0; k <= 3; k++) {
          const q = torso.point(s + 0.25 - k * 0.05, -(0.95 + k * 0.4), 0.002, torsoShape).p;
          gp.push([q.x, q.y, q.z]);
        }
        rb.add(null, sweep(gp, [0.005, 0.024, 0.024, 0.005], 4, { flat: [1, 0.4] }), { color: 0xffffff, mat: glow, w: fixedW([[B.body, 1]]) });
      }
    }
  }

  // ---- the mother: embers under the ash, old scars, and the spears of those who tried
  if (boss) {
    const ember: [number, number, number, number][] = [[6.4, 1.1, 1, 1.3], [5.2, 1.5, 1, 1.1], [2.6, 1.0, 1, 1.2], [7.6, 1.5, -1, 1.2], [5.8, 1.15, -1, 1.4], [2.4, 1.3, -1, 1.2]];
    for (const [s0, th0, sx, len] of ember) {
      const pts: V3[] = [];
      for (let k = 0; k <= 4; k++) {
        const q = torso.point(s0 - k * 0.26 * len, sx * (th0 + (k % 2 ? 0.26 : -0.1) + k * 0.1), 0.004, torsoShape).p;
        pts.push([q.x, q.y, q.z]);
      }
      rb.add(null, sweep(pts, [0.005, 0.02, 0.024, 0.018, 0.004], 4, { flat: [1, 0.55] }), { color: 0xffffff, mat: glow, w: bw });
    }
    // three claw scars across the blind left eye, still glowing
    for (let i = 0; i < 3; i++) {
      const z0 = 0.1 + i * 0.05;
      rb.add(B.head, sweep([[0.035, 0.12, z0], [0.085, 0.09, z0 + 0.035], [0.12, 0.025, z0 + 0.065], [0.118, -0.04, z0 + 0.08]], [0.005, 0.014, 0.014, 0.005], 4, { flat: [1, 0.6] }), { color: 0xffffff, mat: glow });
    }
    // broken spears and arrows left standing in her shoulders
    const shaft = 0x4a3524;
    const stick = (s: number, th: number, dir: THREE.Vector3, len: number, rad: number, fletch: boolean) => {
      const { p } = torso.point(s, th, -0.06, torsoShape);
      const d = dir.clone().normalize();
      const e = p.clone().addScaledVector(d, len);
      const w = fixedW(bw(p, s));
      rb.add(null, sweep([[p.x, p.y, p.z], [e.x, e.y, e.z]], rad, 5), { color: shaft, surf: 'wood', w });
      if (fletch) {
        for (const a of [0, 1, 2]) {
          const side2 = V(Math.cos(a * 2.1), 0, Math.sin(a * 2.1));
          rb.add(null, tuft(e.clone().addScaledVector(d, -0.16), side2, d, 0.16, 0.04, 0.012, { curl: 0, rings: 3, radial: 4 }), { color: 0x8a2a22, surf: 'cloth', w });
        }
      } else {
        // splintered end and a rag of pennant
        rb.add(null, shard(e, dir, 0.12, rad * 1.1, 4, 5), { color: 0x6a5238, surf: 'wood', w });
        rb.add(null, tuft(e.clone().addScaledVector(d, -0.1), V(1, 0, 0), V(0, -0.3, -1), 0.3, 0.07, 0.012, { curl: 0.5, rings: 4, radial: 4 }), { color: 0x6e1f1f, surf: 'cloth', w });
      }
    };
    stick(6.3, 0.35, V(0.25, 1, -0.35), 0.66, 0.022, false);
    stick(5.3, -0.45, V(-0.3, 1, -0.5), 0.54, 0.02, false);
    stick(4.4, 0.3, V(0.2, 1, -0.2), 0.36, 0.014, true);
    stick(7.1, -0.5, V(-0.45, 1, 0.1), 0.32, 0.014, true);
    stick(2.6, -0.3, V(-0.15, 1, -0.45), 0.34, 0.014, true);
    // an iron trap ring still hangs on her left foreleg
    const fl = B.legs[0];
    const ring: V3[] = [];
    for (let i = 0; i <= 10; i++) { const a = (i / 10) * Math.PI * 2; ring.push([Math.cos(a) * 0.07, -0.05 + Math.sin(a * 2) * 0.006, Math.sin(a) * 0.07]); }
    rb.add(fl.paw, sweep(ring, 0.018, 5, { caps: false }), { color: 0x3a3a3e, surf: 'metal', mat: matMetal });
  }

  const style: QuadStyle = voidT
    ? { ...WOLF_STYLE, rattle: 0.45, tail: -1.1, rest: { nx: 0.28, hx: -0.16, jaw: 0.3 } }
    : boss ? { ...WOLF_STYLE, walkT: 0.95, runT: 0.5, look: 0.2, rest: { nx: -0.08, jaw: 0.12 } } : WOLF_STYLE;
  return finishRig(rb, (opts.scale ?? 1) * SIZE, 1.3, 2.0, quadAnimator(B, style), boss ? 'wolf-mother' : hollow ? 'hollow-wolf' : 'wolf');
}
