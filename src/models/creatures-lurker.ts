// Bog lurker: a squat, cart-wide toad thing that waits in the mire under its own will-o'-wisp.
// Half of it is mouth: an undershot jaw with a fence of pale teeth, a throat sac that swells
// before every attack (the tell), amber eyes set on top of the skull, a warty, mossy, spined back
// and a glowing lure on a stalk. It crawls when slow, bounds when fast, chomps, leaps and belly-flops.
import * as THREE from 'three';
import { matEmissive } from './materials';
import { blob, smoothstep, sweep, type V3 } from './util';
import type { Pose } from './rig';
import {
  C, Loft, SoftRig, V, chain, finishRig, fixedW, horn, legW, limbGeo, makeQuad, noise01, quadAnimator, ramp, rigid, shard, tuft,
  type ActKeys, type BeastRig, type ColFn, type LimbSt, type QuadSpec, type QuadStyle,
} from './creatures-kit';

const SPEC: QuadSpec = {
  H: 0.5,
  body: [0, 0.36, -0.1],
  hip: [0, 0.34, -0.38],
  chest: [0, 0.36, 0.14],
  neck: [0, 0.38, 0.24],
  head: [0, 0.4, 0.34],
  jaw: [0, 0.33, 0.1],
  tail: [[0, 0.3, -0.58]],
  front: { joint: [0.3, 0.3, 0.18], a: 0.24, b: 0.24, c: 0.08, foot: [0.54, 0.32], pole: [0.8, 0.5, -0.4] },
  rear: { joint: [0.3, 0.3, -0.36], a: 0.36, b: 0.36, c: 0.1, foot: [0.6, -0.3], pole: [0.7, 0.6, 0.5] },
};

/** x1 = throat sac (0 slack … 1 swollen). Strikes follow the game: bite 0.55, leap airborne 0.3–0.6, flop 0.7. */
const ACTS: ActKeys = {
  bite: [
    [0, {}],
    [0.16, { by: -0.1, bz: -0.12, hx: -0.25, jaw: 0.5, x1: 0.7 }],
    [0.4, { by: -0.18, bz: -0.26, bx: -0.14, hx: -0.6, jaw: 1, x1: 1 }],
    [0.52, { bz: 0.55, by: 0.08, bx: 0.1, hx: -0.35, jaw: 1, ffz: 0.3, x1: 0.2 }],
    [0.6, { bz: 0.6, by: 0, hx: 0.06, jaw: 0, ffz: 0.3 }],
    [0.76, { bz: 0.3, jaw: 0.12, ffz: 0.15 }],
    [1, {}],
  ],
  pounce: [
    [0, {}],
    [0.14, { by: -0.14, bz: -0.1, bx: -0.1, x1: 0.8 }],
    [0.28, { by: -0.24, bz: -0.18, bx: -0.24, x1: 1, jaw: 0.2 }],
    [0.35, { by: 0.5, bz: 0.1, bx: -0.55, air: 1, fu: -0.5, fl: 0.4, ru: 1.3, rl: -1.5, rp: 0.8, jaw: 0.6 }],
    [0.46, { by: 1.3, bz: 0.25, bx: -0.15, air: 1, fu: -0.9, fl: 0.3, ru: 1.1, rl: -1.2, rp: 0.6, jaw: 1 }],
    [0.56, { by: 0.55, bz: 0.32, bx: 0.4, air: 1, fu: -1.1, fl: 0.2, ru: 0.3, rl: -0.3, jaw: 1 }],
    [0.66, { by: -0.26, bz: 0.2, bx: 0.1, spread: 0.12, jaw: 0.1 }],
    [0.84, { by: -0.1, bz: 0.06 }],
    [1, {}],
  ],
  slam: [
    [0, {}],
    [0.2, { by: -0.16, bz: -0.1, x1: 0.8 }],
    [0.45, { by: 0.55, bz: -0.24, bx: -0.85, ffy: 0.9, ffz: 0.1, hx: -0.2, jaw: 0.8, x1: 1 }],
    [0.62, { by: 0.6, bz: -0.26, bx: -0.9, ffy: 1.0, ffz: 0.1, hx: -0.25, jaw: 1, x1: 1 }],
    [0.7, { by: -0.26, bz: 0.36, bx: 0.12, spread: 0.16, ffz: 0.2, jaw: 0.2 }],
    [0.84, { by: -0.2, bz: 0.3, spread: 0.12, ffz: 0.2 }],
    [1, {}],
  ],
  roar: [
    [0, {}],
    [0.25, { by: 0.3, bx: -0.32, hx: -0.45, jaw: 1, x1: 1.3 }],
    [0.8, { by: 0.32, bx: -0.36, hx: -0.5, jaw: 1, x1: 1.4 }],
    [1, {}],
  ],
  hit: [
    [0, {}],
    [0.18, { bz: -0.26, by: -0.1, broll: 0.3, byaw: 0.25, hx: 0.3, jaw: 0.6, x1: 0.5 }],
    [0.5, { bz: -0.1, broll: 0.1, jaw: 0.2 }],
    [1, {}],
  ],
};
ACTS.howl = ACTS.roar;

/** It sags, heaves over onto its back and lies belly-up with its legs in the air. */
function lurkerDeath(at: number, t: Pose, side: number): void {
  const k1 = smoothstep(0, 0.18, at), k2 = smoothstep(0.2, 0.7, at);
  t.by += -0.16 * k1 * (1 - k2) + Math.sin(Math.PI * k2) * 0.5 + 0.06 * k2;
  t.broll += side * Math.PI * k2;
  t.spread += 0.1 * k1 * (1 - k2);
  t.air += k2;
  t.fu += -0.5 * k2; t.fl += 0.5 * k2; t.ru += 0.5 * k2; t.rl += -0.7 * k2;
  t.jaw += 0.55 * k2; t.hx += -0.1 * k2;
  t.x1 += 0.8 * k1 * (1 - k2) - 0.5 * k2;
}

export function createLurker(opts: { scale?: number } = {}): BeastRig {
  const rb = new SoftRig();
  const B = makeQuad(rb, SPEC);
  const sac = rb.bone('sac', B.jaw, [0, -0.15, 0.2]);
  const lure0 = rb.bone('lure0', B.head, [0, 0.2, 0.04]);
  const lure1 = rb.bone('lure1', lure0, [0, 0.36, 0.22]);
  const eyeGlow = matEmissive(0xffb040, 1.6);
  const lureGlow = matEmissive(0x8cff5a, 2.2);

  // ---- palette: mud-brown hide with moss on the back, pale belly and throat, dark limbs
  const mud = C(0x443a2c), moss = C(0x2b381c), bellyC = C(0xb4a880), dark = C(0x1c1913), wartC = C(0x5e5238), maw = C(0x3c1016), boneC = C(0xddd3b4);
  const skinCol: ColFn = (p, n, _s, out) => {
    const nz = noise01(p, 5, 3), n2 = noise01(p, 13, 8);
    out.copy(mud).lerp(moss, smoothstep(0.35, 0.6, nz) * smoothstep(-0.1, 0.5, n.y));
    out.lerp(wartC, smoothstep(0.66, 0.8, n2) * 0.7);
    out.lerp(dark, smoothstep(0.55, 0.9, n.y) * smoothstep(0.5, 0.35, nz) * 0.45);
    out.lerp(bellyC, smoothstep(-0.05, -0.5, n.y + (nz - 0.5) * 0.3));
  };

  // ---- body: a wide, low mound
  const torso = new Loft([
    { c: [0, 0.3, -0.62], w: 0.08, up: 0.07, dn: 0.07 },
    { c: [0, 0.33, -0.5], w: 0.3, up: 0.2, dn: 0.18 },
    { c: [0, 0.37, -0.3], w: 0.43, up: 0.28, dn: 0.27 },
    { c: [0, 0.39, -0.08], w: 0.45, up: 0.31, dn: 0.3 },
    { c: [0, 0.4, 0.12], w: 0.42, up: 0.27, dn: 0.3 },
    { c: [0, 0.4, 0.28], w: 0.36, up: 0.2, dn: 0.24 },
    { c: [0, 0.4, 0.36], w: 0.2, up: 0.1, dn: 0.12 },
  ]);
  const bw = chain((_p, s) => s, [[B.hip, 1.3], [B.body, 2.3], [B.body, 3.2], [B.chest, 4.0], [B.chest, 4.6], [B.neck, 5.4]]);
  rb.add(null, torso.geometry(16, 2, { caps: [0.6, 0.3] }), { color: skinCol, surf: 'leather', w: bw });
  // spines down the back and a scatter of big warts
  const spines: [number, number, number][] = [[1.5, 0.4, 0.13], [2.2, 0.38, 0.18], [3.0, 0.36, 0.22], [3.8, 0.34, 0.18], [4.5, 0.3, 0.13]];
  for (const [s, th, len] of spines) for (const sx of [-1, 1]) {
    const { p } = torso.point(s, sx * th, -0.04);
    const dir = V(sx * 0.3, 0.85, -0.45);
    rb.add(null, shard(p, dir, len, 0.045, 5, Math.round(s * 7) + sx), { color: ramp(p, dir, len, C(0x2c2c1a), C(0x9a9268), 0.2, 1), surf: 'bone', w: fixedW(bw(p, s)) });
  }
  const warts: [number, number, number][] = [[1.8, 1.0, 0.07], [2.6, 0.85, 0.08], [3.4, 1.1, 0.075], [4.2, 0.9, 0.07], [2.1, -0.95, 0.075], [3.0, -1.1, 0.08], [3.9, -0.85, 0.07], [4.6, -1.15, 0.06]];
  warts.forEach(([s, th, rad], i) => {
    const { p } = torso.point(s, th, -0.025);
    rb.add(null, blob(rad, { detail: 1, amp: 0.2, seed: i + 2 }), { p: [p.x, p.y, p.z], color: wartC.clone().lerp(moss, (i % 3) * 0.3), surf: 'leather', w: fixedW(bw(p, s)) });
  });

  // ---- legs: short bowed forelegs, huge folded hind legs, three-toed feet
  const frontSt: LimbSt[] = [[-0.06, 0, 0.07, 0.07, 0.07], [0.05, 0, 0.09, 0.09, 0.09], [0.22, 0, 0.074, 0.074, 0.074], [0.36, 0, 0.062, 0.062, 0.062], [0.49, 0, 0.056, 0.056, 0.056]];
  const rearSt: LimbSt[] = [[-0.07, 0, 0.09, 0.1, 0.1], [0.08, 0, 0.14, 0.15, 0.15], [0.3, 0, 0.105, 0.105, 0.105], [0.42, 0, 0.095, 0.095, 0.1], [0.6, 0, 0.068, 0.068, 0.072], [0.73, 0, 0.058, 0.058, 0.058]];
  for (const L of B.legs) {
    const top = L.joint.y;
    rb.add(null, limbGeo([L.joint.x, L.joint.y, L.joint.z], L.front ? frontSt : rearSt, 8, 2), {
      color: (p, n, s, out) => {
        skinCol(p, n, s, out);
        const d = top - p.y;
        out.lerp(dark, smoothstep(0.1, L.a + L.b, d) * 0.7 + smoothstep(0.04, 0.02, Math.abs(d - L.a)) * 0.3);
      },
      surf: 'leather', w: legW(L, [0.06, 0.05, 0.04]),
    });
    const c = L.c, long = L.front ? 0.2 : 0.3;
    rb.add(L.paw, blob(0.07, { detail: 1, amp: 0.1, seed: 4, scale: [1.1, 0.8, 1.2] }), { p: [0, -c + 0.05, 0.02], color: dark, surf: 'leather' });
    for (let k = -1; k <= 1; k++) {
      const base = V(k * 0.03, -c + 0.035, 0.03), dir = V(k * 0.55, 0, 1);
      rb.add(L.paw, tuft(base, V(0, 1, 0), dir, long, 0.05, 0.032, { curl: 0.08, rings: 3, radial: 5 }), { color: ramp(base, dir, long, dark, bellyC.clone().multiplyScalar(0.8), 0.4, 1), localColor: true, surf: 'leather' });
    }
  }

  // ---- upper head (head-bone space): wide and flat, the eyes ride on top
  const head = new Loft([
    { c: [0, 0.02, -0.16], w: 0.34, up: 0.2, dn: 0.1 },
    { c: [0, 0.03, 0.0], w: 0.4, up: 0.19, dn: 0.07 },
    { c: [0, 0.01, 0.16], w: 0.37, up: 0.14, dn: 0.06, n: 2.3 },
    { c: [0, -0.01, 0.3], w: 0.28, up: 0.1, dn: 0.05, n: 2.3 },
    { c: [0, -0.02, 0.39], w: 0.14, up: 0.06, dn: 0.04 },
  ]);
  rb.add(B.head, head.geometry(14, 2, { caps: [0.3, 0.5] }), {
    color: (p, n, s, out) => {
      skinCol(p, n, s, out);
      // the roof of the mouth and a dark lip
      out.lerp(maw, smoothstep(-0.55, -0.85, n.y));
      out.lerp(dark, smoothstep(-0.1, -0.45, n.y) * smoothstep(-0.02, -0.06, p.y) * (1 - smoothstep(-0.55, -0.85, n.y)) * 0.8);
    },
    localColor: true, surf: 'leather',
  });
  for (const sx of [-1, 1]) {
    rb.add(B.head, blob(0.105, { detail: 1, amp: 0.12, seed: 6 + sx }), { p: [sx * 0.21, 0.17, 0.0], color: mud.clone().lerp(dark, 0.35), surf: 'leather' });
    rb.add(B.head, new THREE.SphereGeometry(0.064, 8, 6), { p: [sx * 0.25, 0.185, 0.07], s: [0.8, 0.55, 1], color: 0xffffff, mat: eyeGlow });
    // heavy lid: a dark slab over the top of the eye, slanted to a scowl
    rb.add(B.head, blob(0.08, { detail: 1, amp: 0.05, seed: 3, scale: [1.15, 0.45, 1.3] }), { p: [sx * 0.24, 0.235, 0.06], r: [0.45, 0, sx * -0.35], color: dark, surf: 'leather' });
  }
  // upper teeth, hidden until the mouth opens
  for (let k = -3; k <= 3; k++) {
    const x = k * 0.08, z = 0.33 - k * k * 0.022;
    rb.add(B.head, horn([[x, -0.03, z], [x, -0.09, z + 0.005], [x * 0.98, -0.14, z]], 0.028, 0.006, 5), { color: boneC, surf: 'bone' });
  }

  // ---- lower jaw (jaw-bone space): a scoop that juts past the upper lip, with a fence of teeth
  const jawL = new Loft([
    { c: [0, -0.02, -0.07], w: 0.3, up: 0.06, dn: 0.14 },
    { c: [0, -0.04, 0.12], w: 0.41, up: 0.07, dn: 0.2 },
    { c: [0, -0.05, 0.33], w: 0.4, up: 0.06, dn: 0.17, n: 2.3 },
    { c: [0, -0.05, 0.55], w: 0.33, up: 0.05, dn: 0.1, n: 2.3 },
    { c: [0, -0.04, 0.7], w: 0.16, up: 0.04, dn: 0.05 },
  ]);
  rb.add(B.jaw, jawL.geometry(14, 2, { caps: [0.3, 0.5] }), {
    color: (p, n, _s, out) => {
      const nz = noise01(p, 6, 12);
      out.copy(bellyC).lerp(mud, smoothstep(-0.3, 0.3, n.y) * 0.9).lerp(dark, smoothstep(0.1, 0.5, n.y) * 0.7);
      out.lerp(maw, smoothstep(0.6, 0.9, n.y));
      out.multiplyScalar(0.9 + nz * 0.2);
    },
    localColor: true, surf: 'leather',
  });
  for (let k = -3; k <= 3; k++) {
    const x = k * 0.092, z = 0.675 - k * k * 0.027, big = Math.abs(k) === 2 ? 1.7 : 1;
    rb.add(B.jaw, horn([[x, -0.03, z], [x * 1.02, 0.04 * big, z + 0.012], [x * 1.0, 0.1 * big, z + 0.004]], 0.032, 0.007, 5), { color: boneC, surf: 'bone' });
  }
  rb.add(B.jaw, blob(0.13, { detail: 1, amp: 0.08, seed: 2, scale: [1.3, 0.28, 1.9] }), { p: [0, 0.0, 0.26], color: 0x8a4c4c, surf: 'skin' });
  // throat sac (its own bone: it swells as the tell of every attack)
  rb.add(sac, blob(0.2, { detail: 2, amp: 0.05, seed: 8, scale: [1.35, 0.85, 1.15] }), {
    color: (p, n, _s, out) => { out.copy(bellyC).lerp(C(0xd8c890), smoothstep(-0.2, -0.8, n.y)).lerp(mud, smoothstep(0.3, 0.8, n.y) * 0.5); out.multiplyScalar(0.92 + 0.16 * noise01(p, 9, 5)); },
    localColor: true, surf: 'skin',
  });

  // ---- the lure: a stalk from between the eyes with a wisp of sick light at its tip
  const lw = chain((p) => p.z, [[B.head, 0.36], [lure0, 0.43], [lure0, 0.56], [lure1, 0.7]]);
  const stalk: V3[] = [[0, 0.56, 0.36], [0, 0.76, 0.39], [0, 0.93, 0.5], [0, 1.0, 0.68], [0, 0.97, 0.84], [0, 0.9, 0.93]];
  rb.add(null, sweep(stalk, [0.05, 0.04, 0.034, 0.03, 0.028, 0.03], 6), { color: (p, _n, _s, out) => { out.copy(mud).lerp(dark, smoothstep(0.6, 0.95, p.y) * 0.7); }, surf: 'leather', w: lw });
  rb.add(null, new THREE.SphereGeometry(0.08, 8, 6), { p: [0, 0.86, 0.97], color: 0xffffff, mat: lureGlow, w: rigid(lure1) });
  for (const a of [0.4, 2.5, 4.6]) {
    const base = V(0, 0.9, 0.94), dir = V(Math.cos(a) * 0.5, 0.2 + Math.sin(a) * 0.4, 0.8);
    rb.add(null, tuft(base, V(0, 1, 0), dir, 0.14, 0.035, 0.03, { curl: 0.5, curlTo: V(0, -1, 0.2), rings: 3, radial: 5 }), { color: dark, surf: 'leather', w: rigid(lure1) });
  }

  const style: QuadStyle = {
    acts: ACTS, dead: lurkerDeath,
    gallop: [1.6, 3.2], walkT: 0.95, runT: 0.6, lift: [0.08, 0.3], bob: [0.03, 0.34], rock: 0.24, flex: 0.1,
    tail: 0, tailRun: 0, jawOpen: 1.05, headRun: 0, look: 0.1, fold: 0.3,
    extra: (cur, time, a) => {
      const idle = a.action === 'idle' ? 1 : 0;
      const k = 0.62 + 0.6 * Math.max(-0.5, cur.x1) + idle * 0.14 * Math.max(0, Math.sin(time * 2.3));
      sac.scale.set(k, 0.7 + 0.5 * (k - 0.62) + 0.3 * k, k);
      const sway = a.action === 'dead' ? 0 : 1;
      lure0.rotation.set(Math.sin(time * 1.1) * 0.1 * sway - cur.bx * 0.35 + cur.x1 * 0.08, 0, Math.sin(time * 0.8) * 0.14 * sway);
      lure1.rotation.set(Math.sin(time * 1.1 - 0.9) * 0.2 * sway + (1 - sway) * 0.6, 0, Math.sin(time * 0.8 - 1.0) * 0.24 * sway);
    },
  };
  return finishRig(rb, opts.scale ?? 1, 1.0, 1.35, quadAnimator(B, style), 'bog-lurker', { center: [0, 0.5, 0], radius: 1.4 });
}
