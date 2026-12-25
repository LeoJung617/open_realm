// Game of the old forest: the stag and the great boar. Both stand on the shared quadruped
// skeleton. The stag is all legs, neck and antlers (a pale rump and a white tail flag that goes up
// when it runs); the boar is a wedge: a huge low head with ivory tusks, a shoulder hump with a
// crest of bristles, short legs under it, ember eyes.
import * as THREE from 'three';
import { matEmissive } from './materials';
import { blob, smoothstep, type V3 } from './util';
import {
  C, Loft, SoftRig, V, arc, bump, chain, fallDeath, finishRig, fixedW, horn, legW, limbGeo, makeQuad, noise01, quadAnimator, ramp, rigid, tuft, wrapPi,
  type ActKeys, type BeastRig, type ColFn, type LimbSt, type QuadBones, type QuadSpec, type QuadStyle, type ShapeFn,
} from './creatures-kit';
import { WOLF_ACTS } from './creatures-wolf';

/** Cannon bone and a dark cloven hoof, in the space of the paw bone (c = its length to the ground). */
function addHooves(rb: SoftRig, B: QuadBones, legC: THREE.Color, k: number): void {
  const hoofC = C(0x0c0a09);
  for (const L of B.legs) {
    const c = L.c;
    const g = new Loft([
      { c: [0, 0.05, 0], w: 0.036 * k, up: 0.04 * k, dn: 0.04 * k },
      { c: [0, -c * 0.5, 0], w: 0.032 * k, up: 0.035 * k, dn: 0.037 * k },
      { c: [0, -c + 0.09, 0.006], w: 0.038 * k, up: 0.046 * k, dn: 0.042 * k },
      { c: [0, -c + 0.05, 0.02], w: 0.05 * k, up: 0.078 * k, dn: 0.046 * k, n: 2.5 },
      { c: [0, -c + 0.012, 0.026], w: 0.052 * k, up: 0.09 * k, dn: 0.046 * k, n: 2.6 },
    ], [1, 0, 0]);
    rb.add(L.paw, g.geometry(8, 2, { caps: [0.3, 0.1] }), {
      color: (p, _n, _s, out) => { out.copy(legC).lerp(hoofC, smoothstep(-c + 0.11, -c + 0.07, p.y)); },
      localColor: true, surf: 'fur',
    });
  }
}

// ====================================================================== stag

const DEER_SPEC: QuadSpec = {
  H: 1.1,
  body: [0, 1.0, -0.04],
  hip: [0, 1.0, -0.42],
  chest: [0, 1.0, 0.3],
  neck: [0, 1.12, 0.46],
  head: [0, 1.5, 0.66],
  jaw: [0, 1.45, 0.7],
  tail: [[0, 1.08, -0.62], [0, 1.07, -0.74]],
  ear: [0.085, 1.55, 0.63],
  front: { joint: [0.13, 0.92, 0.34], a: 0.3, b: 0.42, c: 0.22, foot: [0.13, 0.36] },
  rear: { joint: [0.13, 0.96, -0.42], a: 0.34, b: 0.4, c: 0.3, foot: [0.14, -0.56] },
};

const DEER_ACTS: ActKeys = {
  // antlers down, then a thrust that rakes upward
  bite: [
    [0, {}],
    [0.2, { bz: -0.1, by: -0.04, nx: 0.5, hx: 0.5, ear: 1, f1y: 0.12, f1z: 0.08 }],
    [0.42, { bz: -0.2, by: -0.08, bx: 0.06, nx: 0.85, hx: 0.75, ear: 1, t0: 0.8 }],
    [0.53, { bz: 0.3, by: -0.08, bx: 0.1, nx: 0.8, hx: 0.6, ear: 1, ffz: 0.12, t0: 0.8 }],
    [0.61, { bz: 0.36, by: 0.0, bx: -0.1, nx: 0.1, hx: -0.1, ear: 1, ffz: 0.14 }],
    [0.76, { bz: 0.18, by: -0.03, nx: -0.1, ear: 1, ffz: 0.06 }],
    [1, {}],
  ],
  pounce: WOLF_ACTS.pounce,
  // the bellow: neck stretched forward and up, mouth open
  roar: [
    [0, {}],
    [0.25, { by: -0.03, bx: -0.06, nx: 0.35, hx: -0.75, jaw: 1, ear: 1, t0: 0.5 }],
    [0.8, { by: -0.03, bx: -0.07, nx: 0.3, hx: -0.8, jaw: 1, ear: 1, t0: 0.5 }],
    [1, {}],
  ],
  hit: [
    [0, {}],
    [0.18, { bz: -0.14, by: -0.07, broll: 0.2, byaw: 0.22, nx: -0.3, nyaw: -0.5, hx: 0.25, hroll: 0.25, ear: 1, f1y: 0.2, t0: 1.2 }],
    [0.5, { bz: -0.06, by: -0.03, broll: 0.07, byaw: 0.08, nx: -0.1, nyaw: -0.2, ear: 1, t0: 0.8 }],
    [1, {}],
  ],
};
DEER_ACTS.slam = DEER_ACTS.bite;
DEER_ACTS.howl = DEER_ACTS.roar;

const DEER_STYLE: QuadStyle = {
  acts: DEER_ACTS, dead: fallDeath(0.62, 0.72),
  gallop: [3.4, 6.0], walkT: 0.95, runT: 0.5, lift: [0.14, 0.3], bob: [0.02, 0.1], rock: 0.13, flex: 0.16,
  tail: -1.0, tailRun: 2.2, jawOpen: 0.3, headRun: -0.06, look: 0.55, fold: 1.0,
};

/** The sculpt is a big red stag; the game's deer stands a little lower. */
const DEER_SIZE = 0.9;

export function createDeer(opts: { scale?: number } = {}): BeastRig {
  const rb = new SoftRig();
  const B = makeQuad(rb, DEER_SPEC);
  const coat = C(0x77553a), dark = C(0x2a1e17), maneC = C(0x3a2a20), pale = C(0xd6c8a8), legC = C(0x1d1612), black = C(0x0d0b0a);

  const bodyCol: ColFn = (p, n, _s, out) => {
    const nz = noise01(p, 6, 5) - 0.5;
    const neckK = smoothstep(0.38, 0.5, p.z);
    const dorsal = smoothstep(0.3, 0.75, n.y + nz * 0.4) * (1 - neckK);
    const ventral = smoothstep(-0.25, -0.6, n.y + nz * 0.3) * smoothstep(0.42, 0.28, p.z);
    const rump = smoothstep(-0.44, -0.56, p.z) * smoothstep(0.1, -0.4, n.z) * smoothstep(0.72, 0.86, p.y);
    out.copy(coat);
    out.lerp(dark, dorsal * 0.8);
    out.lerp(maneC, neckK * 0.75);
    out.lerp(pale, Math.min(1, Math.max(ventral, rump)));
    out.lerp(legC, smoothstep(0.66, 0.38, p.y + nz * 0.08));
    out.multiplyScalar(1 + nz * 0.2);
  };

  // ---- torso and the long neck: one loft from the rump up to the back of the skull
  const torso = new Loft([
    { c: [0, 1.02, -0.66], w: 0.04, up: 0.04, dn: 0.05 },
    { c: [0, 1.0, -0.58], w: 0.13, up: 0.11, dn: 0.16 },
    { c: [0, 0.98, -0.42], w: 0.18, up: 0.15, dn: 0.22 },
    { c: [0, 0.97, -0.2], w: 0.17, up: 0.14, dn: 0.2 },
    { c: [0, 0.96, 0.0], w: 0.19, up: 0.16, dn: 0.24 },
    { c: [0, 0.97, 0.2], w: 0.2, up: 0.2, dn: 0.28 },
    { c: [0, 1.0, 0.36], w: 0.18, up: 0.21, dn: 0.28 },
    { c: [0, 1.12, 0.48], w: 0.135, up: 0.16, dn: 0.22 },
    { c: [0, 1.28, 0.56], w: 0.105, up: 0.12, dn: 0.17 },
    { c: [0, 1.42, 0.62], w: 0.085, up: 0.09, dn: 0.115 },
    { c: [0, 1.5, 0.66], w: 0.04, up: 0.04, dn: 0.05 },
  ]);
  const torsoShape: ShapeFn = (s, th) => {
    const a = Math.abs(wrapPi(th));
    return 1 + bump(s, 6.0, 0.7) * bump(a, 0.9, 0.4) * 0.08 + bump(s, 2.0, 0.8) * bump(a, 1.25, 0.5) * 0.1 + bump(s, 6.2, 0.8) * bump(a, 0, 0.4) * 0.08;
  };
  const bw = chain((_p, s) => s, [[B.hip, 1.5], [B.body, 3.0], [B.body, 3.9], [B.chest, 5.2], [B.chest, 6.2], [B.neck, 7.2], [B.neck, 8.6], [B.head, 9.6]]);
  rb.add(null, torso.geometry(14, 2, { shape: torsoShape, caps: [0.7, 0.4] }), { color: bodyCol, surf: 'fur', w: bw });
  // shaggy throat ruff: big dark locks hanging from the front of the neck
  ([[7.1, 0.24], [7.7, 0.26], [8.3, 0.22], [8.9, 0.16]] as [number, number][]).forEach(([s, len], i) => {
    for (const th of i % 2 ? [Math.PI] : [Math.PI - 0.5, Math.PI + 0.5]) {
      const { p, n } = torso.point(s, th, -0.03);
      const dir = V(n.x * 0.4, -1, 0.12);
      rb.add(null, tuft(p, n, dir, len, 0.1, 0.05, { curl: 0.1, rings: 3 }), { color: ramp(p, dir, len, maneC, dark.clone().lerp(coat, 0.35)), surf: 'fur', w: fixedW(bw(p, s)) });
    }
  });

  // ---- long legs, hooves
  const frontSt: LimbSt[] = [[-0.16, 0, 0.05, 0.07, 0.07], [-0.02, 0, 0.075, 0.105, 0.1], [0.14, -0.01, 0.065, 0.085, 0.09], [0.3, -0.01, 0.048, 0.055, 0.06], [0.45, 0, 0.037, 0.04, 0.043], [0.6, 0, 0.034, 0.036, 0.037], [0.73, 0, 0.038, 0.04, 0.04]];
  const rearSt: LimbSt[] = [[-0.12, 0, 0.07, 0.1, 0.1], [0.04, 0, 0.098, 0.14, 0.15], [0.2, 0, 0.08, 0.11, 0.12], [0.34, 0, 0.055, 0.065, 0.07], [0.48, 0, 0.039, 0.043, 0.05], [0.64, 0, 0.034, 0.037, 0.043], [0.75, 0, 0.038, 0.04, 0.044]];
  for (const L of B.legs) {
    rb.add(null, limbGeo([L.joint.x - L.side * 0.01, L.joint.y, L.joint.z], L.front ? frontSt : rearSt, 8, 2), { color: bodyCol, surf: 'fur', w: legW(L, [0.1, 0.05, 0.04]) });
  }
  addHooves(rb, B, legC, 1);

  // ---- white flag of a tail
  const tp = V(0, 1.08, -0.6), tdir = V(0, -0.12, -1);
  rb.add(null, tuft(tp, V(0, 1, 0), tdir, 0.26, 0.1, 0.045, { curl: 0.05, rings: 3 }), {
    color: (_p, n, _s, out) => { out.copy(dark).lerp(C(0xf0e8d4), smoothstep(0.25, -0.15, n.y)); }, surf: 'fur', w: rigid(B.tail[0]),
  });

  // ---- head (head-bone space): long, fine, dark-nosed
  const head = new Loft([
    { c: [0, 0.0, -0.06], w: 0.05, up: 0.05, dn: 0.05 },
    { c: [0, 0.012, 0.0], w: 0.088, up: 0.088, dn: 0.088 },
    { c: [0, 0.0, 0.08], w: 0.098, up: 0.088, dn: 0.09 },
    { c: [0, -0.03, 0.17], w: 0.072, up: 0.066, dn: 0.07 },
    { c: [0, -0.066, 0.26], w: 0.054, up: 0.05, dn: 0.044 },
    { c: [0, -0.09, 0.33], w: 0.048, up: 0.045, dn: 0.038 },
    { c: [0, -0.1, 0.375], w: 0.03, up: 0.03, dn: 0.026 },
  ]);
  const eyeP: V3 = [0.082, 0.02, 0.1];
  const headCol: ColFn = (p, n, s, out) => {
    out.copy(coat).lerp(dark, smoothstep(0.2, 0.8, n.y) * smoothstep(4.6, 2.4, s) * 0.6);
    out.lerp(pale, Math.min(1, smoothstep(0.1, -0.5, n.y) * smoothstep(1.6, 3.0, s) + smoothstep(4.2, 4.9, s) * 0.8));
    out.lerp(black, smoothstep(5.3, 5.8, s));
    const ex = Math.abs(p.x) - eyeP[0], ey = p.y - eyeP[1], ez = p.z - eyeP[2];
    const d = Math.sqrt(ex * ex + ey * ey + ez * ez);
    out.lerp(pale, smoothstep(0.075, 0.045, d) * 0.7).lerp(black, smoothstep(0.042, 0.026, d));
  };
  rb.add(B.head, head.geometry(12, 2, { caps: [0.5, 0.5] }), { color: headCol, localColor: true, surf: 'fur' });
  const jawL = new Loft([
    { c: [0, 0.0, -0.03], w: 0.04, up: 0.02, dn: 0.03 },
    { c: [0, -0.02, 0.06], w: 0.05, up: 0.02, dn: 0.036 },
    { c: [0, -0.045, 0.18], w: 0.037, up: 0.018, dn: 0.027 },
    { c: [0, -0.06, 0.28], w: 0.026, up: 0.015, dn: 0.02 },
  ]);
  rb.add(B.jaw, jawL.geometry(8, 2, { caps: [0.5, 0.6] }), { color: pale.clone().multiplyScalar(0.85), surf: 'fur' });

  // ears: broad leaves held out to the sides
  const earL = new Loft([
    { c: [0, -0.03, 0], w: 0.04, up: 0.026, dn: 0.024 },
    { c: [0, 0.05, -0.004], w: 0.062, up: 0.024, dn: 0.02 },
    { c: [0, 0.13, -0.01], w: 0.05, up: 0.018, dn: 0.015 },
    { c: [0, 0.2, -0.018], w: 0.012, up: 0.008, dn: 0.008 },
  ]);
  const cup: ShapeFn = (_s, th) => (Math.cos(th) < 0 ? 1 - 1.5 * smoothstep(0.0, -0.4, Math.cos(th)) * (1 - Math.abs(Math.sin(th)) * 0.2) : 1);
  B.ears.forEach((eb, i) => {
    const sx = i === 0 ? 1 : -1;
    rb.add(eb, earL.geometry(8, 2, { shape: cup, caps: [0.3, 0.5] }), {
      r: [-0.25, sx * -0.35, sx * -1.0],
      color: (p, n, _s, out) => { out.copy(coat).lerp(pale, smoothstep(0.1, 0.6, n.z) * smoothstep(0.05, 0.02, Math.abs(p.x)) * 0.8).lerp(black, smoothstep(0.15, 0.2, p.y) * 0.6); },
      localColor: true, surf: 'fur',
    });
  });

  // ---- antlers: thick beams that sweep back, out and up again, each with a brow tine and three more
  const antDark = C(0x4a3626), antPale = C(0xdccfae);
  const ant = { color: ((p, _n, _s, out) => { out.copy(antDark).lerp(antPale, smoothstep(0.12, 0.5, p.y)); }) as ColFn, localColor: true, surf: 'bone' as const };
  for (const sx of [-1, 1]) {
    const beam = arc([sx * 0.055, 0.06, 0.0], [sx * 0.2, 0.44, -0.36], [sx * 0.42, 0.72, 0.02], 7);
    rb.add(B.head, horn(beam, 0.036, 0.014, 6), ant);
    rb.add(B.head, horn(arc([sx * 0.07, 0.11, -0.02], [sx * 0.1, 0.13, 0.17], [sx * 0.13, 0.31, 0.25], 3), 0.027, 0.008, 5), ant);
    for (const [i, len] of [[2, 0.27], [4, 0.31], [5, 0.24]] as [number, number][]) {
      const b = beam[i];
      rb.add(B.head, horn(arc(b, [b[0] + sx * 0.02, b[1] + len * 0.5, b[2] + len * 0.35], [b[0] + sx * 0.07, b[1] + len, b[2] + len * 0.38], 3), 0.025, 0.008, 5), ant);
    }
  }

  return finishRig(rb, (opts.scale ?? 1) * DEER_SIZE, 2.0, 1.7, quadAnimator(B, DEER_STYLE), 'stag', { center: [0, 1.1, 0.1], radius: 1.7 });
}

// ====================================================================== boar

const BOAR_SPEC: QuadSpec = {
  H: 0.8,
  body: [0, 0.6, -0.04],
  hip: [0, 0.6, -0.36],
  chest: [0, 0.62, 0.24],
  neck: [0, 0.6, 0.42],
  head: [0, 0.56, 0.58],
  jaw: [0, 0.48, 0.62],
  tail: [[0, 0.68, -0.58], [0, 0.66, -0.7]],
  ear: [0.11, 0.7, 0.58],
  front: { joint: [0.15, 0.52, 0.3], a: 0.2, b: 0.22, c: 0.12, foot: [0.16, 0.32] },
  rear: { joint: [0.15, 0.54, -0.36], a: 0.22, b: 0.22, c: 0.16, foot: [0.16, -0.46] },
};

const BOAR_ACTS: ActKeys = {
  // head down, a foreleg scrapes the ground twice, then the charge ends in an upward rip of the tusks
  bite: [
    [0, {}],
    [0.14, { bz: -0.08, by: -0.04, nx: 0.25, hx: 0.2, f1y: 0.14, f1z: 0.12, t0: 0.9 }],
    [0.24, { bz: -0.12, by: -0.06, nx: 0.32, hx: 0.28, f1y: 0.02, f1z: -0.14, t0: 0.9 }],
    [0.34, { bz: -0.16, by: -0.08, nx: 0.36, hx: 0.3, f1y: 0.14, f1z: 0.12, t0: 0.9 }],
    [0.44, { bz: -0.22, by: -0.1, bx: 0.08, nx: 0.42, hx: 0.35, f1z: -0.12, t0: 0.9, jaw: 0.3 }],
    [0.53, { bz: 0.34, by: -0.08, bx: 0.1, nx: 0.25, hx: 0.15, jaw: 0.5, ffz: 0.12 }],
    [0.6, { bz: 0.42, by: 0.03, bx: -0.18, nx: -0.5, hx: -0.5, jaw: 0.7, ffz: 0.14 }],
    [0.74, { bz: 0.22, by: -0.04, bx: -0.06, nx: -0.2, hx: -0.2, jaw: 0.2, ffz: 0.08 }],
    [1, {}],
  ],
  // the charge: it drives off its hind legs with the head low and tosses it at the end
  pounce: [
    [0, {}],
    [0.14, { bz: -0.14, by: -0.08, nx: 0.3, hx: 0.3, f1y: 0.14, f1z: 0.12, t0: 1 }],
    [0.28, { bz: -0.2, by: -0.12, bx: 0.06, nx: 0.42, hx: 0.35, t0: 1 }],
    [0.36, { bz: 0.1, by: -0.02, bx: 0.1, air: 1, fu: -0.8, fl: 0.5, ru: 0.7, rl: -0.5, nx: 0.35, hx: 0.3, t0: 1.2 }],
    [0.48, { bz: 0.24, by: 0.1, bx: 0.02, air: 1, fu: -1.0, fl: 0.3, ru: 0.8, rl: -0.3, nx: 0.2, hx: 0.2, jaw: 0.4, t0: 1.2 }],
    [0.58, { bz: 0.3, by: -0.02, bx: -0.2, nx: -0.55, hx: -0.5, jaw: 0.7, ffz: 0.1 }],
    [0.72, { bz: 0.16, by: -0.08, bx: -0.05, nx: -0.2 }],
    [1, {}],
  ],
  roar: [
    [0, {}],
    [0.25, { by: -0.06, bz: -0.05, bx: -0.1, nx: -0.3, hx: -0.4, jaw: 1, t0: 1, spread: 0.03 }],
    [0.8, { by: -0.06, bz: -0.04, bx: -0.1, nx: -0.32, hx: -0.42, jaw: 1, t0: 1, spread: 0.03, hyaw: 0.2 }],
    [1, {}],
  ],
  hit: WOLF_ACTS.hit,
};
BOAR_ACTS.slam = BOAR_ACTS.bite;
BOAR_ACTS.howl = BOAR_ACTS.roar;

const BOAR_STYLE: QuadStyle = {
  acts: BOAR_ACTS, dead: fallDeath(0.36, 0.43),
  gallop: [2.8, 4.8], walkT: 0.66, runT: 0.34, lift: [0.07, 0.15], bob: [0.02, 0.055], rock: 0.09, flex: 0.1,
  tail: 0.3, tailRun: 0.7, jawOpen: 0.5, headRun: 0.2, look: 0.2, rest: { nx: 0.1, hx: 0.06 },
};

const BOAR_SIZE = 0.92;

export function createBoar(opts: { scale?: number } = {}): BeastRig {
  const rb = new SoftRig();
  const B = makeQuad(rb, BOAR_SPEC);
  const coat = C(0x54422f), dark = C(0x15110e), rust = C(0x7a5638), legC = C(0x120f0d), black = C(0x0b0908), snout = C(0x9a7868), ivory = C(0xe8dcbc);
  const glow = matEmissive(0xff8a3a, 1.7);

  const bodyCol: ColFn = (p, n, _s, out) => {
    const nz = noise01(p, 7, 9) - 0.5;
    const dorsal = smoothstep(0.15, 0.7, n.y + nz * 0.5);
    const ventral = smoothstep(-0.3, -0.7, n.y);
    out.copy(coat).lerp(dark, dorsal * 0.9).lerp(rust, Math.min(1, ventral * 0.5 + smoothstep(0.55, 0.75, noise01(p, 3, 4)) * 0.4 * (1 - dorsal)));
    out.multiplyScalar(1 + nz * 0.3);
  };
  const legCol: ColFn = (p, n, s, out) => { bodyCol(p, n, s, out); out.lerp(legC, smoothstep(0.42, 0.2, p.y)); };

  // ---- torso: small hindquarters, a mountain of shoulder, no neck to speak of
  const torso = new Loft([
    { c: [0, 0.64, -0.6], w: 0.04, up: 0.04, dn: 0.05 },
    { c: [0, 0.62, -0.52], w: 0.15, up: 0.12, dn: 0.17 },
    { c: [0, 0.6, -0.36], w: 0.21, up: 0.17, dn: 0.24 },
    { c: [0, 0.6, -0.16], w: 0.22, up: 0.2, dn: 0.25 },
    { c: [0, 0.62, 0.04], w: 0.25, up: 0.28, dn: 0.29 },
    { c: [0, 0.64, 0.22], w: 0.27, up: 0.36, dn: 0.32 },
    { c: [0, 0.63, 0.38], w: 0.25, up: 0.32, dn: 0.3 },
    { c: [0, 0.6, 0.5], w: 0.2, up: 0.23, dn: 0.24 },
    { c: [0, 0.57, 0.6], w: 0.08, up: 0.08, dn: 0.1 },
  ]);
  const torsoShape: ShapeFn = (s, th) => {
    const a = Math.abs(wrapPi(th));
    return 1 + bump(s, 5.0, 0.8) * bump(a, 0.95, 0.4) * 0.07 + bump(s, 2.0, 0.8) * bump(a, 1.3, 0.5) * 0.08;
  };
  const bw = chain((_p, s) => s, [[B.hip, 1.5], [B.body, 3.0], [B.body, 3.8], [B.chest, 4.8], [B.chest, 6.0], [B.neck, 6.8], [B.neck, 7.2], [B.head, 7.9]]);
  rb.add(null, torso.geometry(16, 2, { shape: torsoShape, caps: [0.7, 0.4] }), { color: bodyCol, surf: 'fur', w: bw });
  // crest: a row of broad dark blades from the poll to the loins, tallest over the hump
  for (let i = 0; i < 9; i++) {
    const s = 7.3 - i * 0.62;
    const { p } = torso.point(s, 0, -0.04);
    const len = 0.13 + 0.15 * bump(s, 5.0, 1.5);
    const dir = V(0, 1, -0.5 - i * 0.04);
    rb.add(null, tuft(p, V(1, 0, 0), dir, len * 1.15, 0.115, 0.05, { curl: 0.12, curlTo: V(0, 0, -1), rings: 3, sharp: 1.3 }), {
      color: ramp(p, dir, len * 1.15, black, dark.clone().lerp(coat, i % 2 ? 0.5 : 0.25), 0.3, 1.0), surf: 'fur', w: fixedW(bw(p, s)),
    });
  }

  // ---- short thick legs
  const frontSt: LimbSt[] = [[-0.16, 0, 0.07, 0.09, 0.09], [-0.02, 0, 0.1, 0.13, 0.13], [0.1, 0, 0.085, 0.1, 0.105], [0.2, 0, 0.062, 0.07, 0.072], [0.31, 0, 0.047, 0.05, 0.05], [0.43, 0, 0.044, 0.046, 0.046]];
  const rearSt: LimbSt[] = [[-0.12, 0, 0.08, 0.11, 0.11], [0.02, 0, 0.11, 0.15, 0.15], [0.12, 0, 0.09, 0.115, 0.12], [0.22, 0, 0.064, 0.072, 0.076], [0.33, 0, 0.047, 0.05, 0.054], [0.45, 0, 0.044, 0.046, 0.05]];
  for (const L of B.legs) {
    rb.add(null, limbGeo([L.joint.x - L.side * 0.01, L.joint.y, L.joint.z], L.front ? frontSt : rearSt, 8, 2), { color: legCol, surf: 'fur', w: legW(L, [0.09, 0.045, 0.035]) });
  }
  addHooves(rb, B, legC, 1.2);

  // ---- tail: a short whip with a tassel
  const tp = V(0, 0.68, -0.56), tdir = V(0, 0.15, -1);
  rb.add(null, tuft(tp, V(0, 1, 0), tdir, 0.24, 0.045, 0.04, { curl: 0.3, rings: 3, sharp: 0.3 }), { color: ramp(tp, tdir, 0.24, coat, black), surf: 'fur', w: rigid(B.tail[0]) });

  // ---- head (head-bone space): a long heavy wedge ending in a pale disc
  const head = new Loft([
    { c: [0, 0.02, -0.08], w: 0.08, up: 0.08, dn: 0.08 },
    { c: [0, 0.03, -0.01], w: 0.17, up: 0.17, dn: 0.16 },
    { c: [0, 0.02, 0.08], w: 0.175, up: 0.16, dn: 0.17, wb: 0.15 },
    { c: [0, -0.02, 0.18], w: 0.13, up: 0.12, dn: 0.13 },
    { c: [0, -0.07, 0.29], w: 0.09, up: 0.085, dn: 0.075, n: 2.4 },
    { c: [0, -0.1, 0.39], w: 0.078, up: 0.072, dn: 0.06, n: 2.6 },
    { c: [0, -0.115, 0.45], w: 0.072, up: 0.068, dn: 0.058, n: 2.8 },
  ]);
  const headShape: ShapeFn = (s, th) => 1 + bump(s, 2.6, 0.5) * bump(Math.abs(wrapPi(th)), 0.75, 0.3) * 0.18;
  const eyeP: V3 = [0.118, 0.07, 0.15];
  const headCol: ColFn = (p, n, s, out) => {
    const nz = noise01(p, 9, 2) - 0.5;
    out.copy(coat).lerp(dark, smoothstep(0.0, 0.7, n.y + nz * 0.4) * 0.9).lerp(rust, smoothstep(-0.2, -0.7, n.y) * 0.5);
    const ex = Math.abs(p.x) - eyeP[0], ey = p.y - eyeP[1], ez = p.z - eyeP[2];
    out.lerp(black, smoothstep(0.075, 0.035, Math.sqrt(ex * ex + ey * ey + ez * ez)));
    // snout disc with two dark nostrils
    const disc = smoothstep(0.42, 0.455, p.z) * smoothstep(0.3, 0.7, n.z);
    out.lerp(snout, Math.max(disc, smoothstep(4.6, 5.6, s) * 0.35));
    const nx = Math.abs(p.x) - 0.03, ny = p.y + 0.11;
    out.lerp(black, disc * smoothstep(0.022, 0.012, Math.sqrt(nx * nx + ny * ny)));
    out.lerp(black, smoothstep(-0.5, -0.85, n.y) * smoothstep(3.4, 4.2, s) * 0.8);
  };
  rb.add(B.head, head.geometry(14, 2, { shape: headShape, caps: [0.5, 0.12] }), { color: headCol, localColor: true, surf: 'fur' });
  for (const sx of [-1, 1]) {
    rb.add(B.head, new THREE.SphereGeometry(0.026, 7, 5), { p: [sx * (eyeP[0] + 0.004), eyeP[1], eyeP[2]], s: [0.8, 0.8, 1.2], color: 0xffffff, mat: glow });
    // upper tusks: short stubs that whet the lower ones
    rb.add(B.head, horn(arc([sx * 0.08, -0.1, 0.3], [sx * 0.14, -0.09, 0.33], [sx * 0.15, -0.02, 0.31], 3), 0.03, 0.012, 5), { color: ivory, surf: 'bone' });
    // jowl locks
    const jp = V(sx * 0.15, -0.06, 0.08), jd = V(sx * 0.35, -1, -0.3);
    rb.add(B.head, tuft(jp, V(sx, 0, 0), jd, 0.2, 0.1, 0.045, { curl: 0.1, rings: 3 }), { color: ramp(jp, jd, 0.2, coat, rust), surf: 'fur' });
  }
  // small sharp ears
  const earL = new Loft([
    { c: [0, -0.03, 0], w: 0.05, up: 0.028, dn: 0.026 },
    { c: [0, 0.05, -0.004], w: 0.058, up: 0.024, dn: 0.02 },
    { c: [0, 0.12, -0.012], w: 0.034, up: 0.016, dn: 0.014 },
    { c: [0, 0.17, -0.02], w: 0.01, up: 0.007, dn: 0.007 },
  ]);
  B.ears.forEach((eb, i) => {
    const sx = i === 0 ? 1 : -1;
    rb.add(eb, earL.geometry(8, 2, { caps: [0.3, 0.5] }), { r: [-0.3, sx * -0.3, sx * -0.6], color: dark.clone().lerp(coat, 0.3), surf: 'fur' });
  });

  // ---- lower jaw (jaw-bone space) and the great tusks
  const jawL = new Loft([
    { c: [0, 0.0, -0.05], w: 0.09, up: 0.03, dn: 0.05 },
    { c: [0, -0.03, 0.05], w: 0.12, up: 0.035, dn: 0.07 },
    { c: [0, -0.07, 0.17], w: 0.085, up: 0.03, dn: 0.05 },
    { c: [0, -0.1, 0.29], w: 0.064, up: 0.026, dn: 0.04 },
    { c: [0, -0.11, 0.36], w: 0.04, up: 0.02, dn: 0.03 },
  ]);
  rb.add(B.jaw, jawL.geometry(10, 2, { caps: [0.5, 0.6] }), {
    color: (_p, n, _s, out) => { out.copy(coat).lerp(rust, 0.4).lerp(C(0x6a1e1e), smoothstep(0.6, 0.9, n.y)); }, localColor: true, surf: 'fur',
  });
  for (const sx of [-1, 1]) {
    rb.add(B.jaw, horn(arc([sx * 0.06, -0.09, 0.25], [sx * 0.17, -0.07, 0.33], [sx * 0.165, 0.13, 0.27], 5), 0.036, 0.009, 6), {
      color: (p, _n, _s, out) => { out.copy(C(0x8a7a5c)).lerp(ivory, smoothstep(-0.08, 0.02, p.y)); }, localColor: true, surf: 'bone',
    });
  }
  // a wet dark nose pad on the disc reads as the snout from far off
  rb.add(B.head, blob(0.03, { detail: 1, amp: 0.05, seed: 3, scale: [1.6, 0.7, 0.5] }), { p: [0, -0.075, 0.465], color: black, surf: 'leather' });

  return finishRig(rb, (opts.scale ?? 1) * BOAR_SIZE, 1.05, 1.6, quadAnimator(B, BOAR_STYLE), 'great-boar', { center: [0, 0.6, 0.1], radius: 1.4 });
}
