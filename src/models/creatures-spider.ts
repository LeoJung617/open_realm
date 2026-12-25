// Grave spider: waist-high, eight thick high-kneed legs around a low head-chest and a swollen
// abdomen that carries a bone-white skull mark. A cluster of sick-green eyes, pale fangs.
// The feet are planted by IK and walk in two alternating groups of four; when it rears, the two
// front pairs leave the ground; when it dies it flips onto its back and the legs curl in.
import * as THREE from 'three';
import { matEmissive } from './materials';
import { damp, sampleKeys, type Pose } from './rig';
import { smoothstep, sweep, type V3 } from './util';
import {
  C, Loft, SoftRig, V, arc, bump, chain, clamp, finishRig, horn, lerp, limbGeo, noise01, rigMatrix, rigid, solveLeg, tuft,
  type ActKeys, type BeastAnim, type BeastRig, type ColFn, type IKLeg, type LimbSt,
} from './creatures-kit';

const BODY: V3 = [0, 0.44, 0];
/** +x side: hip joint and resting foot [x, z] of each pair, front to back */
const PAIRS: { j: V3; f: [number, number] }[] = [
  { j: [0.17, 0.44, 0.2], f: [0.62, 0.92] },
  { j: [0.2, 0.44, 0.08], f: [0.98, 0.34] },
  { j: [0.2, 0.44, -0.05], f: [1.0, -0.3] },
  { j: [0.17, 0.44, -0.17], f: [0.66, -0.86] },
];
const LA = 0.55, LB = 0.75, LC = 0.25;

const KEYS = ['by', 'bz', 'bx', 'byaw', 'broll', 'abx', 'jaw', 'rear', 'f2', 'f1z', 'tuck', 'curl', 'wave', 'low'] as const;

/** Distances in metres, angles in radians. `rear` lifts the front pair, `f2` the second pair. */
const ACTS: ActKeys = {
  bite: [
    [0, {}],
    [0.18, { by: 0.06, bz: -0.12, bx: -0.25, rear: 0.5, jaw: 0.6 }],
    [0.4, { by: 0.14, bz: -0.26, bx: -0.6, rear: 1, f2: 0.55, jaw: 1, abx: 0.25 }],
    [0.52, { by: -0.14, bz: 0.42, bx: 0.28, rear: 0.2, f1z: 0.4, jaw: 1 }],
    [0.6, { by: -0.16, bz: 0.46, bx: 0.32, f1z: 0.45, jaw: 0 }],
    [0.76, { by: -0.06, bz: 0.22, bx: 0.1, jaw: 0.3 }],
    [1, {}],
  ],
  pounce: [
    [0, {}],
    [0.14, { by: -0.12, bz: -0.1, bx: 0.06, rear: 0.2, jaw: 0.4 }],
    [0.28, { by: -0.22, bz: -0.2, bx: 0.12, low: 1, jaw: 0.7 }],
    [0.35, { by: 0.25, bz: 0.1, bx: -0.4, tuck: 0.8, jaw: 1 }],
    [0.46, { by: 0.7, bz: 0.25, bx: -0.1, tuck: 1, jaw: 1, abx: 0.3 }],
    [0.56, { by: 0.3, bz: 0.32, bx: 0.36, tuck: 0.35, rear: 0.3, f1z: 0.4, jaw: 0.2 }],
    [0.66, { by: -0.2, bz: 0.2, bx: 0.18, low: 0.6 }],
    [0.84, { by: -0.06, bz: 0.05 }],
    [1, {}],
  ],
  roar: [
    [0, {}],
    [0.22, { by: 0.1, bz: -0.12, bx: -0.6, rear: 1, f2: 0.7, jaw: 1, abx: -0.3, wave: 1 }],
    [0.82, { by: 0.12, bz: -0.12, bx: -0.66, rear: 1, f2: 0.7, jaw: 1, abx: -0.34, wave: 1 }],
    [1, {}],
  ],
  hit: [
    [0, {}],
    [0.18, { by: -0.12, bz: -0.22, broll: 0.28, byaw: 0.3, tuck: 0.32, jaw: 0.7, abx: 0.3 }],
    [0.5, { by: -0.05, bz: -0.1, broll: 0.1, byaw: 0.1, tuck: 0.1, jaw: 0.3 }],
    [1, {}],
  ],
};
ACTS.slam = ACTS.bite;
ACTS.howl = ACTS.roar;

interface SLeg extends IKLeg { side: number; pair: number; rest: THREE.Vector3; out: THREE.Vector3; tuck: THREE.Vector3; curl: THREE.Vector3 }

export function createSpider(opts: { scale?: number } = {}): BeastRig {
  const rb = new SoftRig();
  const body = rb.bone('body', null, BODY);
  const abdomen = rb.bone('abdomen', body, [0, 0.04, -0.14]);
  const jaw = rb.bone('jaw', body, [0, -0.03, 0.36]);
  const glow = matEmissive(0x8cff5a, 2.2);
  const shell = C(0x1f1a18), shellHi = C(0x3c2a22), band = C(0x9c8c68), boneC = C(0xdcd2b6), black = C(0x0c0b0a);

  // ---- head-chest: a low domed shield
  const chest = new Loft([
    { c: [0, 0.44, -0.24], w: 0.1, up: 0.08, dn: 0.07 },
    { c: [0, 0.45, -0.1], w: 0.21, up: 0.14, dn: 0.1 },
    { c: [0, 0.45, 0.08], w: 0.24, up: 0.15, dn: 0.1 },
    { c: [0, 0.43, 0.24], w: 0.2, up: 0.13, dn: 0.09 },
    { c: [0, 0.41, 0.36], w: 0.14, up: 0.1, dn: 0.08 },
    { c: [0, 0.4, 0.43], w: 0.06, up: 0.05, dn: 0.05 },
  ]);
  rb.add(null, chest.geometry(12, 2, { caps: [0.5, 0.5] }), {
    color: (p, n, _s, out) => {
      out.copy(shell).lerp(shellHi, smoothstep(0.2, 0.8, n.y) * (0.6 + 0.4 * noise01(p, 9, 2)));
      // a pale ridge down the middle of the shield
      out.lerp(band, smoothstep(0.035, 0.012, Math.abs(p.x)) * smoothstep(0.5, 0.9, n.y) * smoothstep(-0.15, 0.0, p.z) * smoothstep(0.3, 0.2, p.z) * 0.8);
    },
    surf: 'leather', w: rigid(body),
  });

  // ---- abdomen: a raised bulb with the skull mark on top
  const abd = new Loft([
    { c: [0, 0.5, -0.12], w: 0.08, up: 0.07, dn: 0.07 },
    { c: [0, 0.56, -0.26], w: 0.25, up: 0.2, dn: 0.18 },
    { c: [0, 0.61, -0.5], w: 0.35, up: 0.27, dn: 0.24 },
    { c: [0, 0.59, -0.75], w: 0.31, up: 0.25, dn: 0.22 },
    { c: [0, 0.54, -0.94], w: 0.17, up: 0.15, dn: 0.13 },
    { c: [0, 0.5, -1.02], w: 0.04, up: 0.04, dn: 0.04 },
  ], [-1, 0, 0]);
  const ell = (x: number, z: number, cx: number, cz: number, rx: number, rz: number): number => Math.sqrt(((x - cx) / rx) ** 2 + ((z - cz) / rz) ** 2);
  const abdCol: ColFn = (p, n, _s, out) => {
    out.copy(shell).lerp(shellHi, smoothstep(0.0, 0.7, n.y) * (0.5 + 0.5 * noise01(p, 7, 4)));
    out.lerp(black, smoothstep(-0.2, -0.8, n.y) * 0.5);
    // skull mark: cranium to the rear, jaw toward the head, two sockets and a nose
    const ax = Math.abs(p.x);
    const skull = Math.min(ell(p.x, p.z, 0, -0.68, 0.2, 0.17), ell(p.x, p.z, 0, -0.45, 0.115, 0.12));
    let m = smoothstep(1.06, 0.92, skull) * smoothstep(-0.1, 0.25, n.y);
    m *= smoothstep(0.8, 1.05, ell(ax, p.z, 0.085, -0.63, 0.062, 0.06));
    m *= smoothstep(0.8, 1.1, ell(p.x, p.z, 0, -0.5, 0.03, 0.04));
    // teeth: dark notches along the jaw edge
    m *= 1 - smoothstep(-0.39, -0.37, p.z) * smoothstep(0.012, 0.004, Math.abs(((ax + 0.02) % 0.045) - 0.0225)) ;
    out.lerp(boneC, m);
  };
  rb.add(null, abd.geometry(14, 2, { caps: [0.5, 0.6] }), { color: abdCol, surf: 'leather', w: rigid(abdomen) });
  // bristles on the rump: a ragged outline
  const bristles: [number, number, number][] = [[3.0, 0.5, 0.2], [3.0, -0.6, 0.22], [3.7, 0.15, 0.26], [4.2, 1.1, 0.2], [4.2, -1.0, 0.2], [2.2, 1.15, 0.18], [2.2, -1.2, 0.18]];
  for (const [s, th, len] of bristles) {
    const { p, n } = abd.point(s, th, -0.04);
    const dir = V(n.x * 0.7, n.y * 0.6 + 0.25, -0.75);
    rb.add(null, tuft(p, V(0, 0.6, 0.8), dir, len, 0.05, 0.045, { curl: 0.15, curlTo: V(0, -0.3, -1), rings: 3, radial: 5 }), { color: 0x2a2220, surf: 'hair', w: rigid(abdomen) });
  }

  // ---- eyes: a cluster of six
  const eyes: [number, number, number, number][] = [[0.06, 0.495, 0.36, 0.042], [0.135, 0.49, 0.29, 0.03], [0.055, 0.545, 0.27, 0.024]];
  for (const [x, y, z, rad] of eyes) for (const sx of [-1, 1]) {
    rb.add(null, new THREE.SphereGeometry(rad, 7, 5), { p: [sx * x, y, z], color: 0xffffff, mat: glow, w: rigid(body) });
  }

  // ---- fangs (jaw-bone space) and feelers
  for (const sx of [-1, 1]) {
    rb.add(jaw, sweep([[sx * 0.065, 0.04, 0.0], [sx * 0.075, -0.04, 0.07], [sx * 0.07, -0.12, 0.1]], [0.05, 0.058, 0.04], 6), { color: 0x2a201c, surf: 'leather' });
    rb.add(jaw, horn(arc([sx * 0.07, -0.11, 0.1], [sx * 0.06, -0.24, 0.16], [sx * 0.015, -0.3, 0.1], 4), 0.034, 0.006, 5), { color: boneC, surf: 'bone' });
    rb.add(null, sweep([[sx * 0.14, 0.4, 0.34], [sx * 0.2, 0.42, 0.5], [sx * 0.17, 0.3, 0.6], [sx * 0.15, 0.2, 0.6]], [0.04, 0.04, 0.034, 0.016], 5), {
      color: (p, _n, _s, out) => { out.copy(shell).lerp(band, smoothstep(0.34, 0.24, p.y) * 0.8); }, surf: 'leather', w: rigid(body),
    });
  }

  // ---- legs
  const legs: SLeg[] = [];
  const legSt: LimbSt[] = [
    [-0.06, 0, 0.05, 0.05, 0.05], [0.04, 0, 0.062, 0.062, 0.062], [LA * 0.55, 0, 0.052, 0.052, 0.052], [LA - 0.03, 0, 0.056, 0.058, 0.058], [LA + 0.04, 0, 0.06, 0.06, 0.06],
    [LA + LB * 0.45, 0, 0.042, 0.042, 0.042], [LA + LB - 0.02, 0, 0.04, 0.04, 0.04], [LA + LB + LC * 0.5, 0, 0.028, 0.028, 0.028], [LA + LB + LC, 0, 0.008, 0.008, 0.008],
  ];
  PAIRS.forEach((pr, pair) => {
    for (const side of [1, -1]) {
      const j: V3 = [pr.j[0] * side, pr.j[1], pr.j[2]];
      const tag = `${pair}${side > 0 ? 'r' : 'l'}`;
      const up = rb.bone('up' + tag, body, [j[0] - BODY[0], j[1] - BODY[1], j[2] - BODY[2]]);
      const lo = rb.bone('lo' + tag, up, [0, -LA, 0]);
      const end = rb.bone('end' + tag, lo, [0, -LB, 0]);
      const top = j[1];
      const w = chain((p) => -p.y, [[body, -top - 0.05], [up, -top + 0.03], [up, -(top - LA) - 0.05], [lo, -(top - LA) + 0.05], [lo, -(top - LA - LB) - 0.04], [end, -(top - LA - LB) + 0.04]]);
      rb.add(null, limbGeo(j, legSt, 6, 2, [0.3, 0.2]), {
        color: (p, _n, _s, out) => {
          const d = top - p.y;
          const k = smoothstep(0.075, 0.04, Math.abs(d - LA)) + smoothstep(0.05, 0.025, Math.abs(d - LA - LB * 0.6)) * 0.8;
          out.copy(shell).lerp(shellHi, smoothstep(0.3, 0.05, d) * 0.7).lerp(band, Math.min(1, k)).lerp(black, smoothstep(LA + LB - 0.05, LA + LB + LC, d) * 0.8);
        },
        surf: 'leather', w,
      });
      const rest = V(pr.f[0] * side, 0, pr.f[1]);
      const out = V(rest.x - j[0], 0, rest.z - j[2]).normalize();
      legs.push({
        up, lo, end, a: LA, b: LB, c: LC, pole: V(0, 1, 0), side, pair, rest, out,
        // body-space targets: legs drawn up under the body (leap), and folded over the belly (death)
        tuck: V(side * (0.34 + pair * 0.03), -0.3, pr.j[2] * 1.6 + 0.12),
        curl: V(side * 0.16, -0.42, pr.j[2] * 1.3),
      });
    }
  });

  // ---- animation
  const cur: Pose = {}, t: Pose = {};
  for (const k of KEYS) cur[k] = 0;
  let phase = Math.random(), time = Math.random() * 10;
  const fallSide = Math.random() < 0.5 ? -1 : 1;
  let last: BeastAnim['action'] = 'idle';
  const pm = new THREE.Matrix4(), tgt = new THREE.Vector3(), loc = new THREE.Vector3(), endDir = new THREE.Vector3(), locDir = new THREE.Vector3();
  const fk = new THREE.Quaternion();
  const anim = (dt: number, a: BeastAnim): void => {
    dt = Math.min(dt, 0.1);
    time += dt;
    const s = Math.max(0, a.speed);
    const on = Math.min(1, s / 0.5);
    const fast = smoothstep(1.5, 5, s);
    const T = lerp(0.7, 0.36, fast);
    phase = (phase + (dt / T) * on) % 1;
    const act = a.action, at = clamp(a.actionT, 0, 1);
    for (const k of KEYS) t[k] = 0;
    const keys = ACTS[act];
    if (keys) sampleKeys(keys, at, t);
    if (act === 'dead') {
      // the legs buckle, the body tips over onto its back, the legs curl in and twitch
      const k1 = smoothstep(0, 0.2, at), k2 = smoothstep(0.2, 0.62, at);
      t.by += -0.26 * k1 * (1 - k2) - 0.04 * k2 + Math.sin(Math.PI * k2) * 0.25;
      t.broll += fallSide * Math.PI * k2;
      t.low += k1 * (1 - k2);
      t.curl += smoothstep(0.3, 0.8, at) * (1 - 0.12 * Math.max(0, Math.sin(at * 40)) * (1 - smoothstep(0.75, 1, at)));
      t.jaw += 0.6 * k2; t.abx += 0.2 * k2;
    }
    const gaitW = act === 'idle' || act === 'hit' ? 1 : act === 'dead' || act === 'pounce' ? 0 : 0.35;
    const P = phase * Math.PI * 2;
    const k1 = on * gaitW;
    t.by += Math.cos(P * 2) * 0.012 * k1;
    t.byaw += Math.sin(P) * 0.05 * k1;
    t.broll += Math.sin(P) * 0.03 * k1;
    t.abx += Math.sin(P * 2 + 1) * 0.06 * k1 - 0.1 * fast * k1;
    const idle = (1 - on) * (act === 'idle' ? 1 : 0);
    t.by += Math.sin(time * 1.3) * 0.012 * idle;
    t.abx += Math.sin(time * 1.3 + 1) * 0.04 * idle;
    t.jaw += Math.max(0, Math.sin(time * 2.1) * Math.sin(time * 0.7)) * 0.3 * idle;
    const rate = act === 'idle' ? 12 : act === 'dead' ? 13 : 24;
    const kd = act !== last ? 1.5 : 1;
    last = act;
    for (const k of KEYS) cur[k] = damp(cur[k], t[k], rate * kd, dt);

    body.position.set(BODY[0], BODY[1] + cur.by, BODY[2] + cur.bz);
    body.rotation.set(cur.bx, cur.byaw, cur.broll, 'YXZ');
    abdomen.rotation.set(cur.abx, Math.sin(time * 0.9) * 0.03, 0);
    jaw.rotation.set(-Math.max(0, cur.jaw) * 0.8, 0, 0);
    rigMatrix(body, pm);
    const duty = 0.6;
    const S = s * duty * T;
    const lift = lerp(0.14, 0.24, fast);
    const kg = on * (gaitW > 0 ? Math.max(gaitW, 0.6) : 0);
    const tuck = clamp(cur.tuck, 0, 1), curl = clamp(cur.curl, 0, 1);
    for (let i = 0; i < legs.length; i++) {
      const L = legs[i];
      const ph = (phase + ((L.pair + (L.side > 0 ? 0 : 1)) % 2 ? 0.5 : 0)) % 1;
      let fz: number, fy: number;
      if (ph < duty) { fz = S * (0.5 - ph / duty); fy = 0; }
      else {
        const u = (ph - duty) / (1 - duty);
        fz = S * (-0.5 + u * u * (3 - 2 * u));
        fy = lift * Math.sin(Math.PI * u);
      }
      tgt.copy(L.rest);
      tgt.z += fz * kg; tgt.y += fy * kg;
      // crouching spreads the feet; idle: a front foot taps now and then
      tgt.x += L.side * cur.low * 0.1;
      if (L.pair === 0) {
        const wave = cur.wave * Math.sin(time * 13 + (L.side > 0 ? 0 : 2.2)) * 0.14;
        tgt.y += cur.rear * 0.85 + wave + idle * Math.max(0, Math.sin(time * 0.8 + L.side) - 0.93) * 2.2;
        tgt.z += cur.rear * 0.12 + cur.f1z; tgt.x += L.side * cur.rear * 0.22;
      } else if (L.pair === 1) {
        tgt.y += cur.f2 * 0.6 + cur.wave * Math.sin(time * 13 + 1 + (L.side > 0 ? 0 : 2.2)) * 0.08;
        tgt.x += L.side * cur.f2 * 0.12; tgt.z += cur.f2 * 0.15;
      }
      endDir.set(L.out.x * 0.35, -0.94, L.out.z * 0.35);
      if (tuck > 0.001) {
        tgt.lerp(loc.copy(L.tuck).applyMatrix4(pm), tuck);
        endDir.lerp(locDir.set(-L.side * 0.2, -0.98, 0).transformDirection(pm), tuck);
      }
      if (curl > 0.001) {
        tgt.lerp(loc.copy(L.curl).applyMatrix4(pm), curl);
        endDir.lerp(locDir.set(-L.side * 0.75, -0.6, 0).transformDirection(pm), curl);
      }
      endDir.normalize();
      solveLeg(L, pm, tgt, endDir, 1, fk, 0, 0);
    }
  };
  (anim as unknown as { setPhase: (p: number) => void }).setPhase = (p: number) => { phase = ((p % 1) + 1) % 1; };
  return finishRig(rb, opts.scale ?? 1, 0.9, 1.5, anim, 'grave-spider', { center: [0, 0.5, 0], radius: 1.7 });
}
