// The troll: a hunched hill of meat and stone. Silhouette first: a hump higher than the head,
// arms like tree trunks with fists near the knees, short bowed legs, a small sunk head with an
// underbite and two tusks. Rock plates and pale-green glowing fungus grow on its back; it drags
// a stone maul. Walks on IK-planted feet; the club swing and the overhead smash have long, readable
// wind-ups that land where the game expects the blow.
import * as THREE from 'three';
import { matEmissive } from './materials';
import { damp, sampleKeys, type Pose } from './rig';
import { blob, smoothstep, sweep, type V3 } from './util';
import {
  C, DOWN, Loft, SoftRig, V, arc, bump, chain, clamp, finishRig, fixedW, horn, lerp, limbGeo, noise01, rigMatrix, rigid, shard, solveLeg, tuft, wrapPi,
  type ActKeys, type BeastAnim, type BeastRig, type ColFn, type IKLeg, type LimbSt, type ShapeFn,
} from './creatures-kit';

/**
 * Channels. Lengths in metres, angles in radians. Arm angles are swings from the hanging pose
 * toward the front and up (ra/la = upper arm, rf/lf = extra bend at the elbow, club = the wrist of
 * the club hand); raz/laz spread the arms away from the body.
 */
const KEYS = ['by', 'bz', 'bx', 'byaw', 'broll', 'spx', 'chx', 'chyaw', 'hx', 'hyaw', 'hroll', 'jaw', 'ra', 'raz', 'rf', 'la', 'laz', 'lf', 'club', 'air', 'wide', 'shake'] as const;

/** How it stands when nothing happens: knees bent, arms hanging forward, the maul held low. */
const REST: Pose = { by: -0.1, bx: 0.06, ra: 0.22, raz: 0.2, rf: 0.45, la: 0.14, laz: 0.16, lf: 0.4, club: -1.0 };

/** Timings follow the game: the heavy blow lands at 0.55–0.62 of 'bite', the smash at 0.7 of 'slam'. */
const ACTS: ActKeys = {
  // the maul goes up over the right shoulder, the whole body turns into the blow
  bite: [
    [0, {}],
    [0.18, { bz: -0.08, by: -0.04, chyaw: -0.3, chx: -0.08, ra: 1.0, raz: 0.3, rf: 0.2, club: 0.5, la: 0.3, hx: 0.1 }],
    [0.4, { bz: -0.16, by: -0.02, bx: -0.12, chyaw: -0.55, chx: -0.2, ra: 2.1, raz: 0.25, rf: -0.15, club: 0.6, la: 0.5, laz: 0.3, jaw: 0.6, hx: 0.15 }],
    [0.5, { bz: -0.12, by: 0.0, bx: -0.1, chyaw: -0.5, chx: -0.18, ra: 2.2, raz: 0.2, rf: -0.15, club: 0.7, la: 0.5, laz: 0.3, jaw: 0.8, hx: 0.15 }],
    [0.58, { bz: 0.3, by: -0.2, bx: 0.3, chyaw: 0.4, chx: 0.3, ra: 1.05, raz: -0.1, rf: -0.3, club: -0.2, la: -0.3, laz: 0.4, jaw: 1, hx: -0.4 }],
    [0.66, { bz: 0.32, by: -0.24, bx: 0.33, chyaw: 0.5, chx: 0.33, ra: 0.95, raz: -0.15, rf: -0.3, club: -0.15, la: -0.4, laz: 0.4, jaw: 0.8, hx: -0.4, shake: 1 }],
    [0.84, { bz: 0.16, by: -0.12, bx: 0.16, chyaw: 0.25, chx: 0.15, ra: 0.5, rf: -0.1, jaw: 0.3 }],
    [1, {}],
  ],
  // crouch, rear up with both arms over the head (the tell), then everything comes down at once
  slam: [
    [0, {}],
    [0.15, { by: -0.16, bx: 0.15, chx: 0.1, ra: 0.3, la: 0.3, jaw: 0.3 }],
    [0.4, { by: 0.04, bz: -0.1, bx: -0.25, chx: -0.3, hx: 0.3, ra: 2.3, rf: -0.1, club: 0.5, la: 2.45, lf: -0.1, raz: -0.1, laz: -0.1, jaw: 0.8 }],
    [0.6, { by: 0.08, bz: -0.14, bx: -0.3, chx: -0.35, hx: 0.3, ra: 2.45, rf: -0.1, club: 0.6, la: 2.6, lf: -0.1, raz: -0.15, laz: -0.15, jaw: 1, shake: 0.6 }],
    [0.7, { by: -0.34, bz: 0.3, bx: 0.5, chx: 0.4, hx: -0.5, ra: 1.5, rf: -0.3, club: 0.05, la: 1.5, lf: -0.25, jaw: 1, wide: 0.1 }],
    [0.78, { by: -0.38, bz: 0.32, bx: 0.52, chx: 0.42, hx: -0.5, ra: 1.45, rf: -0.3, club: 0.05, la: 1.45, lf: -0.25, jaw: 0.8, wide: 0.1, shake: 1 }],
    [0.9, { by: -0.2, bz: 0.16, bx: 0.25, chx: 0.2, ra: 0.7, la: 0.7, jaw: 0.3 }],
    [1, {}],
  ],
  // arms thrown wide, head thrust forward
  roar: [
    [0, {}],
    [0.22, { by: -0.1, bx: 0.2, chx: 0.15, hx: -0.5, jaw: 1, ra: 0.3, raz: 0.7, la: 0.3, laz: 0.7, rf: 0.5, lf: 0.6, club: 0.7, wide: 0.08 }],
    [0.8, { by: -0.1, bx: 0.22, chx: 0.17, hx: -0.55, jaw: 1, ra: 0.3, raz: 0.75, la: 0.3, laz: 0.75, rf: 0.5, lf: 0.6, club: 0.7, wide: 0.08, shake: 1, hyaw: 0.2 }],
    [1, {}],
  ],
  hit: [
    [0, {}],
    [0.18, { bz: -0.16, by: -0.06, bx: -0.15, chx: -0.15, chyaw: 0.35, hx: 0.3, hyaw: -0.4, hroll: 0.2, jaw: 0.7, ra: -0.3, la: 0.5, laz: 0.3 }],
    [0.5, { bz: -0.06, bx: -0.05, chyaw: 0.12, jaw: 0.3 }],
    [1, {}],
  ],
};
ACTS.pounce = ACTS.bite;
ACTS.howl = ACTS.roar;

interface TrollLeg extends IKLeg { sx: number; fk: THREE.Quaternion }

export function createTroll(opts: { scale?: number; skin?: number } = {}): BeastRig {
  const rb = new SoftRig();
  // ---- skeleton
  const body = rb.bone('body', null, [0, 1.15, 0]);
  const spine = rb.bone('spine', body, [0, 0.2, 0.02]);
  const chest = rb.bone('chest', spine, [0, 0.4, 0.1]);
  const head = rb.bone('head', chest, [0, 0.33, 0.44]);
  const jaw = rb.bone('jaw', head, [0, -0.07, 0.08]);
  const SH: V3 = [0.66, 2.0, 0.16];
  const UA = 0.62, FA = 0.6;
  const arms = [1, -1].map((sx) => {
    const arm = rb.bone('arm' + sx, chest, [sx * SH[0], SH[1] - 1.75, SH[2] - 0.12]);
    const fore = rb.bone('fore' + sx, arm, [0, -UA, 0]);
    const hand = rb.bone('hand' + sx, fore, [0, -FA, 0]);
    return { sx, arm, fore, hand };
  });
  const HIP: V3 = [0.3, 1.1, 0];
  const LA = 0.48, LB = 0.46, LC = 0.16;
  const legs: TrollLeg[] = [1, -1].map((sx) => {
    const up = rb.bone('thigh' + sx, body, [sx * HIP[0], HIP[1] - 1.15, 0]);
    const lo = rb.bone('shin' + sx, up, [0, -LA, 0]);
    const foot = rb.bone('foot' + sx, lo, [0, -LB, 0]);
    return { up, lo, end: foot, a: LA, b: LB, c: LC, pole: V(sx * 0.35, 0, 1), sx, fk: new THREE.Quaternion() };
  });

  // ---- palette: grey-olive hide, dark stone back with moss, a paler belly, dark hands and feet
  // (the hide colour is pulled toward cold grey: a troll is half stone, and a clean green reads as a toy)
  const skin = C(opts.skin ?? 0x6c7558).lerp(C(0x4c4a45), 0.45).multiplyScalar(0.82);
  const stone = C(0x242522), moss = C(0x2c3624), paleC = skin.clone().lerp(C(0x8a8268), 0.45), darkC = skin.clone().multiplyScalar(0.45);
  const handC = C(0x302f2a), black = C(0x0c0b0a), ivory = C(0xe6dab8), rock = C(0x55524c), leather = C(0x35281d);
  const eyeGlow = matEmissive(0xffa030, 2.6), fungus = matEmissive(0x8cff5a, 2.0);

  const skinCol: ColFn = (p, n, _s, out) => {
    const nz = noise01(p, 5, 3) - 0.5;
    const backK = smoothstep(0.1, -0.5, n.z + nz * 0.4) * smoothstep(1.3, 1.8, p.y);
    const top = smoothstep(0.3, 0.8, n.y) * smoothstep(1.9, 2.2, p.y);
    const belly = smoothstep(0.2, 0.7, n.z) * smoothstep(1.95, 1.6, p.y) * smoothstep(1.0, 1.2, p.y);
    out.copy(skin).lerp(stone, Math.min(1, backK + top) * 0.9);
    out.lerp(moss, Math.max(top, backK * 0.6) * smoothstep(0.42, 0.62, noise01(p, 3, 8)) * 0.85);
    out.lerp(paleC, belly * 0.5);
    out.lerp(darkC, smoothstep(0.55, 0.75, noise01(p, 2.4, 12)) * 0.35);
    out.multiplyScalar(1 + nz * 0.3);
  };

  // ---- torso: hips → pot belly → a chest twice as wide → the hump (section "up" = the back)
  const torso = new Loft([
    { c: [0, 0.9, 0.0], w: 0.2, up: 0.16, dn: 0.16 },
    { c: [0, 1.08, 0.0], w: 0.46, up: 0.3, dn: 0.34 },
    { c: [0, 1.3, 0.03], w: 0.5, up: 0.31, dn: 0.47 },
    { c: [0, 1.55, 0.06], w: 0.56, up: 0.37, dn: 0.45 },
    { c: [0, 1.8, 0.12], w: 0.7, up: 0.47, dn: 0.4 },
    { c: [0, 2.02, 0.18], w: 0.74, up: 0.52, dn: 0.3 },
    { c: [0, 2.22, 0.2], w: 0.5, up: 0.44, dn: 0.2 },
    { c: [0, 2.36, 0.2], w: 0.16, up: 0.14, dn: 0.08 },
  ]);
  const torsoShape: ShapeFn = (s, th) => {
    const a = Math.abs(wrapPi(th));
    // slabs of chest muscle in front, a spine furrow between two ridges on the back
    return 1 + bump(s, 4.2, 0.6) * bump(a, 2.55, 0.35) * 0.1 - bump(s, 4.5, 1.4) * bump(a, 0, 0.14) * 0.06 + bump(s, 5.0, 1.0) * bump(a, 0.45, 0.25) * 0.06;
  };
  const tw = chain((p) => p.y, [[body, 1.1], [spine, 1.3], [spine, 1.5], [chest, 1.72]]);
  rb.add(null, torso.geometry(18, 2, { shape: torsoShape, caps: [0.6, 0.6] }), { color: skinCol, surf: 'skin', w: tw });

  // ---- rock plates on the hump and back, glowing fungus between them
  const plates: [number, number, number, number][] = [
    [6.2, 0.0, 0.46, 0.15], [5.5, 0.55, 0.4, 0.13], [5.5, -0.6, 0.42, 0.13], [4.7, 0.12, 0.34, 0.12], [4.8, -0.75, 0.28, 0.11], [4.0, -0.2, 0.26, 0.1], [6.3, 1.0, 0.3, 0.11], [6.3, -1.0, 0.32, 0.11],
  ];
  plates.forEach(([s, th, len, r], i) => {
    const { p, n } = torso.point(s, th, -0.06, torsoShape);
    const dir = V(n.x * 0.8, n.y + 0.75, n.z * 0.9);
    rb.add(null, shard(p, dir, len, r, 5, i + 2), {
      color: (q, nn, _s, out) => { out.copy(rock).lerp(stone, smoothstep(0.2, -0.5, nn.y) * 0.7).lerp(moss, smoothstep(0.5, 0.9, nn.y) * smoothstep(0.4, 0.6, noise01(q, 4, 2)) * 0.6); },
      surf: 'rock', w: fixedW(tw(p, 0)),
    });
  });
  ([[5.9, 0.3, 0.085], [5.1, -0.35, 0.075], [4.4, 0.5, 0.065], [5.0, 0.95, 0.07], [3.7, 0.1, 0.06]] as [number, number, number][]).forEach(([s, th, r], i) => {
    const { p, n } = torso.point(s, th, 0.03, torsoShape);
    rb.add(null, blob(r, { detail: 1, amp: 0.15, seed: i + 4, scale: [1.2, 0.75, 1.2] }), { p: [p.x + n.x * 0.02, p.y + 0.02, p.z + n.z * 0.02], color: 0xffffff, mat: fungus, w: fixedW(tw(p, 0)) });
  });

  // ---- a hide strap across the chest hung with teeth: breaks up the broad front
  const strap: V3[] = [];
  for (let i = 0; i <= 9; i++) {
    const u = i / 9;
    const { p } = torso.point(lerp(5.9, 1.6, u), lerp(Math.PI - 1.05, Math.PI + 1.15, u), 0.015, torsoShape);
    strap.push([p.x, p.y, p.z]);
    if (i >= 3 && i <= 7 && i % 2 === 1) {
      rb.add(null, horn(arc([p.x, p.y - 0.02, p.z + 0.03], [p.x + 0.02, p.y - 0.12, p.z + 0.08], [p.x + 0.03, p.y - 0.24, p.z + 0.04], 3), 0.04, 0.01, 5), { color: ivory, surf: 'bone', w: fixedW(tw(p, 0)) });
    }
  }
  rb.add(null, sweep(strap, 0.055, 5), { color: leather.clone().multiplyScalar(0.8), surf: 'leather', w: tw });

  // ---- arms: boulder shoulders, forearms thicker than the upper arms, fists
  const armSt: LimbSt[] = [
    [-0.17, 0, 0.14, 0.16, 0.16], [0.0, 0, 0.25, 0.27, 0.27], [0.2, 0, 0.22, 0.23, 0.24], [0.42, 0, 0.16, 0.17, 0.18], [UA, 0, 0.15, 0.16, 0.17],
    [0.8, 0, 0.21, 0.22, 0.23], [1.0, 0, 0.23, 0.23, 0.24], [1.14, 0, 0.17, 0.17, 0.17], [1.25, 0, 0.14, 0.14, 0.14],
  ];
  const armCol: ColFn = (p, n, s, out) => { skinCol(p, n, s, out); out.lerp(handC, smoothstep(1.05, 0.8, p.y) * 0.65); };
  for (const A of arms) {
    const aw = chain((p) => -p.y, [[chest, -SH[1] - 0.14], [A.arm, -SH[1] + 0.02], [A.arm, -(SH[1] - UA) - 0.08], [A.fore, -(SH[1] - UA) + 0.08], [A.fore, -(SH[1] - UA - FA) - 0.06], [A.hand, -(SH[1] - UA - FA) + 0.05]]);
    rb.add(null, limbGeo([A.sx * SH[0], SH[1], SH[2]], armSt, 10, 2), { color: armCol, surf: 'skin', w: aw });
    rb.add(A.hand, blob(0.2, { detail: 1, amp: 0.14, seed: 7 + A.sx, scale: [1.0, 1.1, 1.15] }), { p: [0, -0.15, 0.02], color: handC, surf: 'rock' });
    // a slab of rock grown on each shoulder
    rb.add(A.arm, shard(V(A.sx * 0.08, 0.14, -0.06), V(A.sx * 0.7, 1, -0.25), 0.36, 0.12, 5, 11 + A.sx), { color: rock, surf: 'rock' });
  }

  // ---- the stone maul (space of the right hand; its shaft runs forward out of the fist)
  const R = arms[0];
  rb.add(R.hand, sweep([[0, -0.15, -0.26], [0, -0.15, 0.3], [0, -0.15, 0.72]], [0.05, 0.055, 0.07], 6), { color: 0x2a1f16, surf: 'wood' });
  rb.add(R.hand, blob(0.25, { detail: 1, amp: 0.3, seed: 21, scale: [1.0, 0.95, 1.2] }), {
    p: [0, -0.15, 0.92],
    color: (q, nn, _s, out) => { out.copy(rock).lerp(stone, smoothstep(0.1, -0.6, nn.y) * 0.6).multiplyScalar(0.85 + 0.3 * noise01(q, 6, 5)); },
    surf: 'rock',
  });
  ([[1, 0.3, 0.2], [-0.8, 0.5, 0.1], [0.2, -1, 0.3], [-0.3, 0.2, 1]] as V3[]).forEach((d, i) => {
    rb.add(R.hand, shard(V(d[0] * 0.14, -0.15 + d[1] * 0.14, 0.92 + d[2] * 0.16), V(...d), 0.26, 0.085, 4, 30 + i), { color: 0x6a665e, surf: 'rock' });
  });
  rb.add(R.hand, sweep(arc([0.075, -0.15, 0.7], [0, -0.05, 0.7], [-0.075, -0.15, 0.7], 4).concat(arc([-0.075, -0.15, 0.7], [0, -0.25, 0.7], [0.075, -0.15, 0.7], 4).slice(1)), 0.03, 5, { caps: false }), { color: leather, surf: 'leather' });

  // ---- legs: short, bowed, with broad flat feet
  const legSt: LimbSt[] = [[-0.12, 0, 0.2, 0.22, 0.22], [0.06, 0, 0.25, 0.27, 0.27], [0.26, 0, 0.21, 0.23, 0.22], [0.46, 0, 0.16, 0.18, 0.16], [0.66, 0, 0.17, 0.17, 0.2], [0.84, 0, 0.13, 0.14, 0.14], [0.97, 0, 0.12, 0.13, 0.13]];
  const legCol: ColFn = (p, n, s, out) => { skinCol(p, n, s, out); out.lerp(handC, smoothstep(0.45, 0.15, p.y) * 0.65); };
  const footL = new Loft([
    { c: [0, -0.05, -0.17], w: 0.1, up: 0.08, dn: 0.1 },
    { c: [0, -0.03, -0.04], w: 0.15, up: 0.14, dn: 0.13 },
    { c: [0, -0.07, 0.14], w: 0.17, up: 0.1, dn: 0.09, n: 2.5 },
    { c: [0, -0.1, 0.3], w: 0.18, up: 0.07, dn: 0.06, n: 2.6 },
    { c: [0, -0.11, 0.38], w: 0.1, up: 0.05, dn: 0.05 },
  ]);
  for (const L of legs) {
    const knee = HIP[1] - LA, ank = knee - LB;
    const lw = chain((p) => -p.y, [[body, -HIP[1] - 0.12], [L.up, -HIP[1] + 0.08], [L.up, -knee - 0.08], [L.lo, -knee + 0.08], [L.lo, -ank - 0.06], [L.end!, -ank + 0.05]]);
    rb.add(null, limbGeo([L.sx * HIP[0], HIP[1], 0], legSt, 10, 2), { color: legCol, surf: 'skin', w: lw });
    rb.add(L.end!, footL.geometry(10, 2, { caps: [0.5, 0.5] }), { color: handC, surf: 'skin' });
    for (let k = -1; k <= 1; k++) rb.add(L.end!, horn(arc([k * 0.1, -0.1, 0.33], [k * 0.12, -0.08, 0.44], [k * 0.125, -0.15, 0.5], 3), 0.045, 0.012, 5), { color: black, surf: 'bone' });
  }

  // ---- belt, hide flaps and two skulls
  const belt: V3[] = [];
  for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI * 2, sn = Math.sin(a); belt.push([Math.cos(a) * 0.52, 1.14, 0.02 + sn * (sn > 0 ? 0.47 : 0.34)]); }
  rb.add(null, sweep(belt, 0.05, 5, { caps: false }), { color: leather, surf: 'leather', w: rigid(body) });
  for (const [z, nz, len, wd] of [[0.44, 1, 0.62, 0.3], [-0.3, -1, 0.56, 0.34]] as [number, number, number, number][]) {
    const fp = V(0, 1.14, z), fd = V(0, -1, nz * 0.06);
    rb.add(null, tuft(fp, V(0, 0, nz), fd, len, wd, 0.05, { curl: 0.05, curlTo: V(0, 0, nz), rings: 3, sharp: 0.35 }), {
      color: (q, _n, _s, out) => { out.copy(leather).multiplyScalar(0.8 + 0.5 * noise01(q, 7, 6)); }, surf: 'leather', w: rigid(body),
    });
  }
  for (const sx of [-1, 1]) {
    rb.add(null, blob(0.105, { detail: 1, amp: 0.08, seed: 40 + sx, scale: [0.95, 1.05, 1.1] }), {
      p: [sx * 0.37, 0.98, 0.37],
      color: (q, _n, _s, out) => {
        const ex = Math.abs(q.x) - 0.04, ey = q.y - 0.012, ez = q.z - 0.09;
        out.copy(ivory).lerp(black, smoothstep(0.045, 0.025, Math.sqrt(ex * ex + ey * ey + ez * ez))).lerp(C(0x6a5a40), smoothstep(-0.02, -0.09, q.y) * 0.7);
      },
      localColor: true, surf: 'bone', w: rigid(body),
    });
  }

  // ---- head (head-bone space): small, heavy-browed, sunk in front of the hump
  const headL = new Loft([
    { c: [0, 0.02, -0.14], w: 0.1, up: 0.1, dn: 0.1 },
    { c: [0, 0.04, -0.03], w: 0.2, up: 0.2, dn: 0.17 },
    { c: [0, 0.03, 0.1], w: 0.21, up: 0.18, dn: 0.16 },
    { c: [0, -0.02, 0.2], w: 0.18, up: 0.11, dn: 0.12, n: 2.4 },
    { c: [0, -0.04, 0.27], w: 0.14, up: 0.075, dn: 0.08, n: 2.4 },
    { c: [0, -0.05, 0.31], w: 0.06, up: 0.04, dn: 0.04 },
  ]);
  const headShape: ShapeFn = (s, th) => 1 + bump(s, 2.6, 0.45) * bump(Math.abs(wrapPi(th)), 0.6, 0.45) * 0.22;
  const eyeP: V3 = [0.095, 0.035, 0.235];
  const headCol: ColFn = (p, n, _s, out) => {
    const nz = noise01(p, 8, 3) - 0.5;
    out.copy(skin).lerp(darkC, smoothstep(0.2, 0.8, n.y) * 0.7 + smoothstep(0.55, 0.75, noise01(p, 5, 12)) * 0.3);
    const ex = Math.abs(p.x) - eyeP[0], ey = p.y - eyeP[1], ez = p.z - eyeP[2];
    out.lerp(black, smoothstep(0.1, 0.045, Math.sqrt(ex * ex + ey * ey * 1.5 + ez * ez)));
    out.lerp(black, smoothstep(-0.5, -0.85, n.y) * smoothstep(0.1, 0.2, p.z) * 0.8);
    out.multiplyScalar(1 + nz * 0.25);
  };
  rb.add(head, headL.geometry(12, 2, { shape: headShape, caps: [0.5, 0.5] }), { color: headCol, localColor: true, surf: 'skin' });
  rb.add(head, blob(0.075, { detail: 1, amp: 0.12, seed: 5, scale: [1.0, 1.05, 1.0] }), { p: [0, -0.035, 0.3], color: darkC, surf: 'skin' });
  for (const sx of [-1, 1]) {
    rb.add(head, new THREE.SphereGeometry(0.046, 7, 5), { p: [sx * eyeP[0], eyeP[1], eyeP[2]], s: [1.1, 0.7, 0.8], color: 0xffffff, mat: eyeGlow });
    const ep = V(sx * 0.19, 0.05, -0.02), ed = V(sx, 0.4, -0.35);
    rb.add(head, tuft(ep, V(0, 0, 1), ed, 0.3, 0.11, 0.035, { curl: 0.1, rings: 3 }), { color: darkC, surf: 'skin' });
  }
  // lower jaw (jaw-bone space): juts out past the upper lip, two tusks
  const jawL = new Loft([
    { c: [0, 0.0, -0.1], w: 0.14, up: 0.04, dn: 0.08 },
    { c: [0, -0.04, 0.0], w: 0.2, up: 0.05, dn: 0.13 },
    { c: [0, -0.07, 0.12], w: 0.19, up: 0.05, dn: 0.12, n: 2.5 },
    { c: [0, -0.08, 0.22], w: 0.15, up: 0.05, dn: 0.09, n: 2.5 },
    { c: [0, -0.08, 0.27], w: 0.08, up: 0.03, dn: 0.05 },
  ]);
  rb.add(jaw, jawL.geometry(12, 2, { caps: [0.5, 0.5] }), {
    color: (p, n, _s, out) => { out.copy(skin).lerp(darkC, 0.45).lerp(C(0x1c0d0b), smoothstep(0.5, 0.85, n.y)).multiplyScalar(0.85 + 0.3 * noise01(p, 8, 4)); }, localColor: true, surf: 'skin',
  });
  for (const sx of [-1, 1]) {
    rb.add(jaw, horn(arc([sx * 0.11, -0.05, 0.19], [sx * 0.18, 0.06, 0.27], [sx * 0.15, 0.27, 0.22], 4), 0.052, 0.013, 6), {
      color: (p, _n, _s, out) => { out.copy(C(0x8a7a5c)).lerp(ivory, smoothstep(-0.02, 0.08, p.y)); }, localColor: true, surf: 'bone',
    });
  }

  // ---- animation
  const cur: Pose = {}, t: Pose = {};
  for (const k of KEYS) cur[k] = REST[k] ?? 0;
  let time = Math.random() * 10, phase = Math.random();
  const side = Math.random() < 0.5 ? -1 : 1;
  let last: BeastAnim['action'] = 'idle';
  const body0 = body.position.clone();
  const pm = new THREE.Matrix4(), tgt = new THREE.Vector3();
  const anim = (dt: number, a: BeastAnim): void => {
    dt = Math.min(dt, 0.1);
    time += dt;
    const act = a.action, at = clamp(a.actionT, 0, 1);
    const s = act === 'dead' ? 0 : Math.max(0, a.speed);
    const g = Math.min(1, s / 0.6), run = clamp((s - 1.2) / 1.6, 0, 1);
    const T = lerp(1.25, 0.78, run);
    if (s > 0.05) phase = (phase + dt / T) % 1;
    for (const k of KEYS) t[k] = REST[k] ?? 0;
    const keys = ACTS[act];
    if (keys) sampleKeys(keys, at, t);
    const sw = Math.sin(phase * Math.PI * 2);
    if (act === 'dead') {
      // down on its knees, a breath, then it falls on its face like a tree
      const k1 = smoothstep(0, 0.3, at), k2 = smoothstep(0.38, 0.72, at);
      t.by += -0.42 * k1 * (1 - k2) - 0.56 * k2 + Math.sin(Math.PI * smoothstep(0.68, 0.9, at)) * 0.07;
      t.bz += 0.12 * k1 + 0.3 * k2;
      t.bx += 0.22 * k1 + 1.2 * k2;
      t.broll += side * 0.12 * k2;
      t.chx += 0.2 * k1 - 0.1 * k2; t.hx += -0.5 * k1 * (1 - k2) + 0.2 * k2; t.hyaw += side * 0.5 * k2; t.jaw += 0.8;
      t.ra += -0.1 * k1 + 2.3 * k2; t.raz += 0.35 * k2; t.rf += -0.2 * k2; t.club += 1.1 * k2;
      t.la += -0.1 * k1 + 2.0 * k2; t.laz += 0.6 * k2; t.lf += -0.1 * k2;
      t.air += k2; t.wide += 0.06 * k1;
    } else {
      // breathing and a slow look around; the walk rolls the whole body from foot to foot
      const calm = 1 - g;
      t.chx += Math.sin(time * 1.4) * 0.03; t.by += Math.sin(time * 1.4 + 0.6) * 0.012;
      t.hyaw += Math.sin(time * 0.45) * 0.3 * calm; t.hx += Math.sin(time * 0.6 + 1) * 0.06;
      t.la += Math.sin(time * 1.4 + 1) * 0.03; t.ra += Math.sin(time * 1.4) * 0.02;
      t.by += (-0.05 - 0.05 * run) * g + Math.cos(phase * Math.PI * 4) * 0.035 * g;
      t.bx += (0.05 + 0.14 * run) * g;
      t.broll += -sw * 0.075 * g; t.byaw += Math.cos(phase * Math.PI * 2) * 0.09 * g; t.chyaw += -Math.cos(phase * Math.PI * 2) * 0.16 * g;
      t.ra += -sw * (0.22 + 0.2 * run) * g; t.la += sw * (0.3 + 0.25 * run) * g; t.rf += 0.15 * run * g; t.lf += 0.2 * run * g;
      t.club += 0.25 * g;
    }
    const rate = act === 'idle' ? 9 : act === 'dead' ? 16 : 20;
    const kd = act !== last ? 1.5 : 1;
    last = act;
    for (const k of KEYS) cur[k] = damp(cur[k], t[k], rate * kd, dt);

    const sh = cur.shake * Math.sin(time * 34) * 0.012;
    body.position.set(body0.x + sh, body0.y + cur.by, body0.z + cur.bz);
    body.rotation.set(cur.bx, cur.byaw, cur.broll, 'YXZ');
    spine.rotation.set(cur.spx, cur.chyaw * 0.4, 0);
    chest.rotation.set(cur.chx, cur.chyaw * 0.6, 0);
    head.rotation.set(cur.hx - cur.bx * 0.5, cur.hyaw, cur.hroll + sh * 4);
    jaw.rotation.set(Math.max(0, cur.jaw) * 0.55, 0, 0);
    const [AR, AL] = arms;
    AR.arm.rotation.set(-cur.ra, 0, cur.raz); AR.fore.rotation.set(-cur.rf, 0, 0); AR.hand.rotation.set(-cur.club, 0, 0);
    AL.arm.rotation.set(-cur.la, 0, -cur.laz); AL.fore.rotation.set(-cur.lf, 0, 0); AL.hand.rotation.set(-0.2, 0, 0);

    // feet: planted through the stance, lifted high and set down hard in the swing
    const stride = Math.min(0.5, s * T * 0.3), duty = 0.6;
    const ik = 1 - clamp(cur.air, 0, 1);
    rigMatrix(body, pm);
    legs.forEach((L, i) => {
      const ph = (phase + i * 0.5) % 1;
      let z = 0.05, y = 0;
      if (g > 0.01) {
        if (ph < duty) z += lerp(stride, -stride, ph / duty);
        else { const u = (ph - duty) / (1 - duty); z += lerp(-stride, stride, smoothstep(0, 1, u)); y = Math.sin(Math.PI * u) * (0.16 + 0.1 * run) * g; }
      }
      tgt.set(L.sx * (0.4 + cur.wide), y, z);
      solveLeg(L, pm, tgt, DOWN, ik, L.fk, 0, 0.5);
    });
  };
  return finishRig(rb, opts.scale ?? 1, 2.7, 1.4, anim, 'troll', { center: [0, 1.3, 0.4], radius: 3.0 });
}
