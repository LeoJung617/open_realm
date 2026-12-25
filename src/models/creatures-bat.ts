// Cave bat: a dog-sized bat that hangs in the air at head height. The rig's root stays on the
// ground (the game moves it there); the body bone itself carries the flying height, so the bat
// hovers on its own and drops to the floor when it dies.
// Wing silhouette first: a 2.6 m span, a high wrist with a thumb claw, three dark finger ribs and
// a scalloped trailing edge; big ears, ember eyes, pale fangs.
import * as THREE from 'three';
import { matEmissive } from './materials';
import { damp, sampleKeys, type Pose } from './rig';
import { smoothstep, sweep, type V3 } from './util';
import {
  C, Loft, SoftRig, V, arc, chain, clamp, finishRig, horn, lerp, noise01, rigid, tuft,
  type ActKeys, type BeastAnim, type BeastRig, type BoneW,
} from './creatures-kit';

/** flying height of the body */
const HOVER = 1.4;
const WY = HOVER + 0.06;

const KEYS = ['by', 'bz', 'bx', 'byaw', 'broll', 'hold', 'wa', 'fold', 'jaw', 'hx', 'shake'] as const;

/** Metres and radians. hold = wings stop beating and stand at angle wa (+ up); fold = swept back. */
const ACTS: ActKeys = {
  // the swoop: rears up with the wings thrown high (the tell), folds and dives, pulls out
  pounce: [
    [0, {}],
    [0.14, { by: 0.25, bz: -0.15, bx: -0.5, hold: 0.6, wa: 1.0, jaw: 0.5 }],
    [0.28, { by: 0.45, bz: -0.25, bx: -0.75, hold: 1, wa: 1.2, jaw: 1 }],
    [0.36, { by: 0.1, bz: 0.0, bx: 0.9, hold: 1, wa: 0.5, fold: 0.75, jaw: 1 }],
    [0.5, { by: -0.55, bz: 0.2, bx: 0.7, hold: 1, wa: 0.3, fold: 0.8, jaw: 1 }],
    [0.6, { by: -0.45, bz: 0.25, bx: 0.1, hold: 0.6, wa: 0.1, fold: 0.3, jaw: 0 }],
    [0.8, { by: 0.15, bz: 0.1, bx: -0.4 }],
    [1, {}],
  ],
  bite: [
    [0, {}],
    [0.2, { by: 0.2, bz: -0.2, bx: -0.5, hold: 0.7, wa: 0.9, jaw: 0.6 }],
    [0.4, { by: 0.32, bz: -0.3, bx: -0.65, hold: 1, wa: 1.15, jaw: 1 }],
    [0.52, { by: -0.35, bz: 0.45, bx: 0.7, hold: 1, wa: 0.25, fold: 0.5, jaw: 1 }],
    [0.6, { by: -0.4, bz: 0.5, bx: 0.6, hold: 0.8, wa: 0.2, fold: 0.4, jaw: 0 }],
    [0.78, { by: -0.1, bz: 0.2, bx: -0.2 }],
    [1, {}],
  ],
  roar: [
    [0, {}],
    [0.25, { by: 0.15, bx: -0.95, hold: 1, wa: 0.4, jaw: 1, hx: 0.5, shake: 1 }],
    [0.8, { by: 0.18, bx: -1.0, hold: 1, wa: 0.45, jaw: 1, hx: 0.55, shake: 1 }],
    [1, {}],
  ],
  hit: [
    [0, {}],
    [0.18, { bz: -0.4, by: 0.12, broll: 0.9, bx: -0.5, hold: 1, wa: -0.35, jaw: 0.6 }],
    [0.55, { bz: -0.2, broll: 0.25, hold: 0.3 }],
    [1, {}],
  ],
};
ACTS.slam = ACTS.bite;
ACTS.howl = ACTS.roar;

export function createBat(opts: { scale?: number } = {}): BeastRig {
  const rb = new SoftRig();
  const body = rb.bone('body', null, [0, HOVER, 0]);
  const head = rb.bone('head', body, [0, 0.06, 0.17]);
  const jaw = rb.bone('jaw', head, [0, -0.03, 0.03]);
  const glow = matEmissive(0xff6a30, 2.2);
  const fur = C(0x2f2622), furHi = C(0x4a3c34), ruff = C(0x9a8870), skin = C(0x40262a), skinHi = C(0x70402f), rib = C(0x17110f), boneC = C(0xe6dcc4);

  // ---- body: a small furred barrel with a pale ruff
  const bodyL = new Loft([
    { c: [0, HOVER - 0.02, -0.34], w: 0.03, up: 0.03, dn: 0.03 },
    { c: [0, HOVER - 0.01, -0.2], w: 0.1, up: 0.1, dn: 0.1 },
    { c: [0, HOVER, -0.04], w: 0.15, up: 0.15, dn: 0.16 },
    { c: [0, HOVER + 0.02, 0.1], w: 0.14, up: 0.14, dn: 0.15 },
    { c: [0, HOVER + 0.05, 0.2], w: 0.08, up: 0.08, dn: 0.09 },
  ]);
  rb.add(null, bodyL.geometry(10, 2, { caps: [0.5, 0.4] }), {
    color: (p, n, _s, out) => {
      out.copy(fur).lerp(furHi, smoothstep(0.2, 0.8, n.y) * noise01(p, 12, 3));
      out.lerp(ruff, smoothstep(-0.1, 0.08, p.z) * smoothstep(0.1, -0.5, n.y));
    },
    surf: 'fur', w: rigid(body),
  });
  const locks: [number, number, number, number][] = [[3.2, 2.2, 0.16, 1], [3.2, -2.2, 0.16, 1], [3.4, Math.PI, 0.18, 1], [2.9, 0.6, 0.13, 0], [2.9, -0.6, 0.13, 0], [1.2, Math.PI, 0.14, 0]];
  for (const [s, th, len, pale] of locks) {
    const { p, n } = bodyL.point(s, th, -0.03);
    rb.add(null, tuft(p, n, V(n.x * 0.5, n.y * 0.5 - 0.1, -0.85), len, 0.055, 0.04, { rings: 3, radial: 5 }), { color: pale ? ruff : furHi, surf: 'fur', w: rigid(body) });
  }
  // hind feet: two hooked claws trailing under the rump
  for (const sx of [-1, 1]) {
    rb.add(null, horn(arc([sx * 0.06, HOVER - 0.08, -0.2], [sx * 0.08, HOVER - 0.2, -0.3], [sx * 0.07, HOVER - 0.24, -0.2], 3), 0.024, 0.006, 5), { color: rib, surf: 'leather', w: rigid(body) });
  }

  // ---- head (head-bone space): snub face, leaf nose, huge ears
  const headL = new Loft([
    { c: [0, 0.0, -0.07], w: 0.07, up: 0.07, dn: 0.07 },
    { c: [0, 0.012, 0.02], w: 0.112, up: 0.1, dn: 0.085 },
    { c: [0, -0.004, 0.1], w: 0.085, up: 0.072, dn: 0.05 },
    { c: [0, -0.02, 0.17], w: 0.055, up: 0.044, dn: 0.03 },
    { c: [0, -0.025, 0.205], w: 0.03, up: 0.026, dn: 0.02 },
  ]);
  rb.add(head, headL.geometry(10, 2, { caps: [0.5, 0.5] }), {
    color: (p, n, _s, out) => {
      out.copy(fur).lerp(furHi, smoothstep(0.3, 0.9, n.y) * 0.6).lerp(rib, smoothstep(0.12, 0.19, p.z) * 0.8);
      const ex = Math.abs(p.x) - 0.06, ey = p.y - 0.03, ez = p.z - 0.1;
      out.lerp(rib, smoothstep(0.055, 0.03, Math.sqrt(ex * ex + ey * ey + ez * ez)));
      out.lerp(C(0x5a161a), smoothstep(-0.6, -0.9, n.y) * smoothstep(0.06, 0.12, p.z));
    },
    localColor: true, surf: 'fur',
  });
  rb.add(head, tuft(V(0, 0.01, 0.19), V(0, 0, 1), V(0, 1, 0.25), 0.09, 0.035, 0.02, { curl: 0, rings: 3, radial: 5 }), { color: rib, surf: 'leather' });
  for (const sx of [-1, 1]) {
    rb.add(head, new THREE.SphereGeometry(0.03, 7, 5), { p: [sx * 0.064, 0.032, 0.105], s: [1.2, 0.7, 0.8], r: [0, sx * 0.6, sx * -0.3], order: 'YXZ', color: 0xffffff, mat: glow });
    const eb = V(sx * 0.07, 0.07, -0.01), ed = V(sx * 0.4, 1, -0.15);
    rb.add(head, tuft(eb, V(0, 0.1, 1), ed, 0.3, 0.085, 0.028, { curl: 0.12, curlTo: V(sx, 0, -0.3), rings: 4 }), {
      color: (p, n, _s, out) => { out.copy(fur).lerp(skin, smoothstep(0.2, 0.8, n.z) * 0.9).lerp(rib, smoothstep(0.26, 0.36, p.y) * 0.7); },
      localColor: true, surf: 'leather',
    });
    rb.add(head, horn(arc([sx * 0.032, -0.035, 0.17], [sx * 0.036, -0.08, 0.18], [sx * 0.03, -0.115, 0.165], 3), 0.016, 0.004, 5), { color: boneC, surf: 'bone' });
    rb.add(jaw, horn(arc([sx * 0.024, 0.0, 0.11], [sx * 0.027, 0.03, 0.118], [sx * 0.025, 0.055, 0.11], 3), 0.012, 0.004, 4), { color: boneC, surf: 'bone' });
  }
  const jawL = new Loft([
    { c: [0, 0.0, -0.03], w: 0.05, up: 0.02, dn: 0.03 },
    { c: [0, -0.012, 0.05], w: 0.06, up: 0.02, dn: 0.034 },
    { c: [0, -0.02, 0.13], w: 0.038, up: 0.016, dn: 0.022 },
    { c: [0, -0.02, 0.155], w: 0.02, up: 0.012, dn: 0.014 },
  ]);
  rb.add(jaw, jawL.geometry(8, 2, { caps: [0.5, 0.6] }), { color: (_p, n, _s, out) => { out.copy(ruff).multiplyScalar(0.7).lerp(C(0x5a161a), smoothstep(0.4, 0.8, n.y)); }, localColor: true, surf: 'fur' });

  // ---- wings
  type Wing = { arm: THREE.Bone; fore: THREE.Bone; hand: THREE.Bone; sx: number };
  const wings: Wing[] = [];
  const P2 = (x: number, z: number): [number, number] => [x, z];
  const S = P2(0.09, 0.06), E = P2(0.45, 0.12), W = P2(0.8, 0.16), T1 = P2(1.32, -0.1), T2 = P2(1.02, -0.46), T3 = P2(0.62, -0.54), A = P2(0.07, -0.3);
  const poly = (pts: [number, [number, number]][], u: number, sag = 0): [number, number] => {
    for (let i = 0; i < pts.length - 1; i++) {
      const [u0, a] = pts[i], [u1, b] = pts[i + 1];
      if (u <= u1 || i === pts.length - 2) {
        const k = clamp((u - u0) / (u1 - u0), 0, 1);
        // scallop: the edge between two finger tips hangs in toward the wrist
        const dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz) || 1;
        const h = Math.sin(Math.PI * k) * sag * len;
        return [a[0] + dx * k - (dz / len) * h, a[1] + dz * k + (dx / len) * h];
      }
    }
    return pts[pts.length - 1][1];
  };
  for (const sx of [1, -1]) {
    const tag = sx > 0 ? 'R' : 'L';
    const arm = rb.bone('arm' + tag, body, [sx * S[0], WY - HOVER, S[1]]);
    const fore = rb.bone('fore' + tag, arm, [sx * (E[0] - S[0]), 0, E[1] - S[1]]);
    const hand = rb.bone('hand' + tag, fore, [sx * (W[0] - E[0]), 0, W[1] - E[1]]);
    wings.push({ arm, fore, hand, sx });
    const wU = (u: number): BoneW => (u < 0.06 ? [[body, 1]] : u < 0.14 ? [[body, 1 - (u - 0.06) / 0.08], [arm, (u - 0.06) / 0.08]] : u < 0.27 ? [[arm, 1]] : u < 0.35 ? [[arm, 1 - (u - 0.27) / 0.08], [fore, (u - 0.27) / 0.08]] : u < 0.5 ? [[fore, 1]] : u < 0.57 ? [[fore, 1 - (u - 0.5) / 0.07], [hand, (u - 0.5) / 0.07]] : [[hand, 1]]);
    // membrane: lead edge shoulder → elbow → wrist → tip, trailing edge rump → finger tips, two thin layers
    const NU = 18, NV = 4;
    const lead: [number, [number, number]][] = [[0, S], [0.3, E], [0.55, W], [1, T1]];
    const trail: [number, [number, number]][] = [[0, A], [0.55, T3], [0.78, T2], [1, T1]];
    for (const layer of [1, -1]) {
      const verts: number[] = [], us: number[] = [], idx: number[] = [];
      for (let i = 0; i <= NU; i++) {
        const u = i / NU;
        const l = poly(lead, u), tr = poly(trail, u, 0.2);
        for (let j = 0; j <= NV; j++) {
          const v = j / NV;
          // a little camber so the wing catches light
          const y = WY + layer * 0.012 + Math.sin(Math.PI * v) * 0.03 * (0.4 + u);
          verts.push(sx * lerp(l[0], tr[0], v), y, lerp(l[1], tr[1], v));
          us.push(u);
        }
      }
      for (let i = 0; i < NU; i++) for (let j = 0; j < NV; j++) {
        const a = i * (NV + 1) + j, b = a + NV + 1;
        if ((layer > 0) === (sx > 0)) idx.push(a, a + 1, b, b, a + 1, b + 1);
        else idx.push(a, b, a + 1, b, b + 1, a + 1);
      }
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(verts, 3));
      g.setAttribute('aS', new THREE.Float32BufferAttribute(us, 1));
      g.setIndex(idx);
      g.computeVertexNormals();
      rb.add(null, g, {
        color: (p, _n, _s, out) => { out.copy(skin).lerp(skinHi, smoothstep(0.1, -0.5, p.z) * (layer > 0 ? 0.7 : 1)); out.multiplyScalar(0.85 + 0.3 * noise01(p, 8, 6)); },
        surf: 'leather', w: (_p, s) => wU(s),
      });
    }
    // arm and finger ribs: the dark lines that make it a bat wing
    const P3 = (q: [number, number], dy = 0.012): V3 => [sx * q[0], WY + dy, q[1]];
    const ribOpt = { color: rib, surf: 'leather' as const };
    rb.add(null, sweep([[sx * 0.02, WY, S[1]], P3(S), P3(E)], [0.04, 0.04, 0.034], 5), { ...ribOpt, w: chain((p) => Math.abs(p.x), [[body, 0.05], [arm, 0.12]]) });
    rb.add(null, sweep([P3(E), P3(W)], [0.034, 0.03], 5), { ...ribOpt, w: rigid(fore) });
    for (const tip of [T1, T2, T3]) rb.add(null, sweep([P3(W), P3([lerp(W[0], tip[0], 0.5), lerp(W[1], tip[1], 0.5)], 0.03), P3(tip)], [0.028, 0.022, 0.012], 5), { ...ribOpt, w: rigid(hand) });
    rb.add(null, horn(arc(P3(W, 0.02), [sx * (W[0] + 0.03), WY + 0.08, W[1] + 0.1], [sx * (W[0] - 0.02), WY + 0.04, W[1] + 0.17], 3), 0.022, 0.005, 5), { color: boneC, surf: 'bone', w: rigid(hand) });
  }

  // ---- animation
  const cur: Pose = {}, t: Pose = {};
  for (const k of KEYS) cur[k] = 0;
  let time = Math.random() * 10, beat = Math.random() * 6;
  const side = Math.random() < 0.5 ? -1 : 1;
  let last: BeastAnim['action'] = 'idle';
  const anim = (dt: number, a: BeastAnim): void => {
    dt = Math.min(dt, 0.1);
    time += dt;
    const s = Math.max(0, a.speed);
    const go = Math.min(1, s / 6);
    beat += dt * Math.PI * 2 * lerp(3.3, 4.3, go);
    const act = a.action, at = clamp(a.actionT, 0, 1);
    for (const k of KEYS) t[k] = 0;
    const keys = ACTS[act];
    if (keys) sampleKeys(keys, at, t);
    if (act === 'dead') {
      // it folds, tumbles once and hits the floor with its wings half open
      const fall = Math.min(1, at / 0.5);
      const land = smoothstep(0.45, 0.6, at);
      t.by += -(HOVER - 0.14) * fall * fall + Math.sin(Math.PI * smoothstep(0.5, 0.72, at)) * 0.12;
      t.bx += Math.PI * 2 * smoothstep(0, 0.5, at);
      t.broll += side * 0.7 * Math.sin(Math.PI * fall) + side * 0.25 * land;
      t.hold += 1; t.wa += lerp(1.0, -0.1, land); t.fold += lerp(0.7, 0.3, land);
      t.jaw += 0.6; t.hx += 0.3 * land;
    } else {
      t.bx += 0.38 * go;
      t.byaw += Math.sin(time * 0.7) * 0.12 * (1 - go);
      t.hx += Math.sin(time * 0.9 + 1) * 0.12;
    }
    const rate = act === 'idle' ? 10 : act === 'dead' ? 30 : 22;
    const kd = act !== last ? 1.5 : 1;
    last = act;
    for (const k of KEYS) cur[k] = damp(cur[k], t[k], rate * kd, dt);

    const hold = clamp(cur.hold, 0, 1), beatW = 1 - hold;
    const up = Math.sin(beat);
    const bob = -up * 0.06 * beatW + Math.sin(time * 1.3) * 0.04 * beatW;
    const sh = cur.shake * Math.sin(time * 38) * 0.02;
    body.position.set(sh, HOVER + cur.by + bob, cur.bz);
    body.rotation.set(cur.bx, cur.byaw, cur.broll, 'YXZ');
    head.rotation.set(-cur.bx * 0.55 + cur.hx, Math.sin(time * 0.6) * 0.2 * beatW, 0);
    jaw.rotation.set(Math.max(0, cur.jaw) * 0.8, 0, 0);
    const fold = clamp(cur.fold, 0, 1);
    for (const w of wings) {
      // beat: the arm leads, the forearm and hand follow late; the hand folds in on the way up
      const a1 = lerp(0.12 + 0.8 * up, cur.wa, hold);
      const a2 = lerp(-0.12 + 0.5 * Math.sin(beat - 0.9), cur.wa * 0.3, hold);
      const a3 = lerp(-0.1 + 0.55 * Math.sin(beat - 1.7), cur.wa * 0.2, hold);
      const tuck = Math.max(0, Math.cos(beat)) * 0.4 * beatW;
      w.arm.rotation.set(0, w.sx * fold * 0.5, w.sx * a1);
      w.fore.rotation.set(0, w.sx * (fold * 0.9 + tuck * 0.5), w.sx * a2);
      w.hand.rotation.set(0, w.sx * (fold * 1.1 + tuck), w.sx * a3);
    }
  };
  return finishRig(rb, opts.scale ?? 1, 2.0, 0.9, anim, 'cave-bat', { center: [0, 1.1, 0], radius: 2.0 });
}

