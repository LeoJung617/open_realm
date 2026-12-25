// Carrion crow for gallows, battlefields and rooftops. Larger than life (a raven's size) so it
// still reads as a bird at the game's pixel size: a black wedge with a heavy beak, a fan tail and
// broad fingered wings. The same contract as the beasts: it perches while speed is 0, flies (wings
// beating, legs tucked) when speed > 0, and 'pounce' is the take-off. The caller moves the root.
import * as THREE from 'three';
import { damp, sampleKeys, type Pose } from './rig';
import { blob, smoothstep, sweep } from './util';
import {
  C, Loft, SoftRig, V, arc, clamp, finishRig, horn, lerp, tuft,
  type ActKeys, type BeastAnim, type BeastRig, type ColFn,
} from './creatures-kit';

const KEYS = ['by', 'bx', 'broll', 'hx', 'hyaw', 'jaw', 'open', 'tuck'] as const;
/** Perched: the body is carried steeply, tail down. */
const PERCH = -0.55;

const ACTS: ActKeys = {
  // take-off: crouch, wings snap open, a hop, and it ends in the flying pose
  pounce: [
    [0, {}],
    [0.2, { by: -0.05, bx: 0.3 }],
    [0.3, { by: -0.02, bx: 0.35, open: 1 }],
    [0.6, { by: 0.3, bx: 0.3, open: 1, tuck: 0.6 }],
    [1, { by: 0, bx: 0.67, open: 1, tuck: 1 }],
  ],
  // a peck at the ground
  bite: [[0, {}], [0.4, { bx: 0.1, hx: -0.3 }], [0.55, { bx: 0.75, hx: 0.5, jaw: 0.5, by: -0.03 }], [0.7, { bx: 0.2 }], [1, {}]],
  // two caws, bowing into each
  roar: [[0, {}], [0.2, { bx: 0.3, hx: -0.3, jaw: 1 }], [0.48, { bx: 0.34, hx: -0.35, jaw: 1 }], [0.58, { bx: 0.1 }], [0.74, { bx: 0.34, hx: -0.35, jaw: 1 }], [0.9, { bx: 0.3, hx: -0.3, jaw: 1 }], [1, {}]],
  hit: [[0, {}], [0.2, { by: 0.08, open: 0.8, broll: 0.4, hx: 0.3, jaw: 1 }], [1, {}]],
};
ACTS.slam = ACTS.bite;
ACTS.howl = ACTS.roar;

export function createCrow(opts: { scale?: number } = {}): BeastRig {
  const rb = new SoftRig();
  const body = rb.bone('body', null, [0, 0.24, 0]);
  const head = rb.bone('head', body, [0, 0.07, 0.2]);
  const jaw = rb.bone('jaw', head, [0, -0.02, 0.05]);
  const legs = rb.bone('legs', body, [0, -0.06, -0.02]);
  const wings = [1, -1].map((sx) => {
    const arm = rb.bone('wing' + sx, body, [sx * 0.085, 0.07, 0.07]);
    const hand = rb.bone('tip' + sx, arm, [sx * 0.3, 0, 0]);
    return { sx, arm, hand };
  });

  const black = C(0x111016), sheen = C(0x2c3044), beakC = C(0x34312e), pale = C(0xb8b0a0);
  const feather: ColFn = (_p, n, _s, out) => { out.copy(black).lerp(sheen, smoothstep(0.2, 0.9, n.y)); };

  // ---- body, head with shaggy throat, heavy beak
  const bodyL = new Loft([
    { c: [0, 0.0, -0.22], w: 0.03, up: 0.03, dn: 0.03 },
    { c: [0, 0.0, -0.11], w: 0.09, up: 0.08, dn: 0.09 },
    { c: [0, 0.01, 0.03], w: 0.115, up: 0.1, dn: 0.125 },
    { c: [0, 0.035, 0.14], w: 0.09, up: 0.085, dn: 0.105 },
    { c: [0, 0.06, 0.22], w: 0.04, up: 0.04, dn: 0.04 },
  ]);
  rb.add(body, bodyL.geometry(10, 2, { caps: [0.5, 0.5] }), { color: feather, surf: 'fur' });
  rb.add(head, blob(0.08, { detail: 1, amp: 0.04, seed: 2, scale: [0.95, 0.95, 1.1] }), { p: [0, 0.01, 0.02], color: feather, surf: 'fur' });
  rb.add(head, horn(arc([0, 0.0, 0.06], [0, 0.01, 0.16], [0, -0.035, 0.24], 4), 0.045, 0.01, 6), {
    color: (p, _n, _s, out) => { out.copy(beakC).lerp(pale, smoothstep(0.17, 0.24, p.z) * 0.5); }, localColor: true, surf: 'bone',
  });
  rb.add(jaw, horn([[0, 0, 0], [0, -0.012, 0.08], [0, -0.022, 0.15]], 0.032, 0.008, 5), { color: beakC, surf: 'bone' });
  for (const sx of [-1, 1]) {
    rb.add(head, new THREE.SphereGeometry(0.016, 6, 4), { p: [sx * 0.062, 0.025, 0.06], color: pale, surf: 'bone' });
    rb.add(head, tuft(V(sx * 0.03, -0.05, 0.0), V(0, -1, 0.3), V(sx * 0.2, -0.8, -0.5), 0.12, 0.06, 0.035, { curl: 0, rings: 2 }), { color: black, surf: 'fur' });
  }

  // ---- fan tail
  for (const k of [-1, 0, 1]) {
    rb.add(body, tuft(V(k * 0.03, 0.0, -0.15), V(0, 1, 0), V(k * 0.22, -0.04, -1), 0.3 - Math.abs(k) * 0.03, 0.1, 0.03, { curl: 0, rings: 3, sharp: 0.4 }), { color: feather, surf: 'fur' });
  }

  // ---- wings: a bony leading edge, broad inner feathers on the arm, four long fingers on the hand
  for (const W of wings) {
    const sx = W.sx;
    rb.add(W.arm, sweep([[0, 0, 0], [sx * 0.15, 0.01, 0.02], [sx * 0.3, 0, 0]], [0.04, 0.036, 0.032], 5), { color: black, surf: 'fur' });
    for (const x of [0.02, 0.12, 0.22]) {
      rb.add(W.arm, tuft(V(sx * x, 0, 0), V(0, 1, 0), V(sx * 0.22, -0.03, -1), 0.27, 0.14, 0.03, { curl: 0, rings: 3, sharp: 0.45 }), { color: feather, surf: 'fur' });
    }
    ([[1, -0.15, 0.4], [0.85, -0.5, 0.42], [0.6, -0.8, 0.38], [0.32, -1, 0.31]] as [number, number, number][]).forEach(([dx, dz, len]) => {
      rb.add(W.hand, tuft(V(0, 0, 0), V(0, 1, 0), V(sx * dx, -0.02, dz), len, 0.095, 0.03, { curl: 0, rings: 3, sharp: 0.6 }), { color: feather, surf: 'fur' });
    });
  }

  // ---- legs: two thick shanks with spread toes
  for (const sx of [-1, 1]) {
    rb.add(legs, sweep([[sx * 0.05, 0.02, 0], [sx * 0.055, -0.08, 0.01], [sx * 0.055, -0.165, 0]], [0.036, 0.03, 0.03], 5), { color: beakC, surf: 'bone' });
    for (const [tx, tz] of [[0.04, 0.09], [-0.035, 0.09], [0, -0.07]]) {
      rb.add(legs, horn([[sx * 0.055, -0.165, 0], [sx * 0.055 + tx * 0.6, -0.168, tz * 0.6], [sx * 0.055 + tx, -0.178, tz]], 0.03, 0.01, 4), { color: beakC, surf: 'bone' });
    }
  }

  // ---- animation
  const cur: Pose = {}, t: Pose = {};
  for (const k of KEYS) cur[k] = 0;
  let time = Math.random() * 20, beat = Math.random() * 6, look = 0, lookAt = 0;
  const side = Math.random() < 0.5 ? -1 : 1;
  let last: BeastAnim['action'] = 'idle';
  const anim = (dt: number, a: BeastAnim): void => {
    dt = Math.min(dt, 0.1);
    time += dt;
    const act = a.action, at = clamp(a.actionT, 0, 1);
    const fly = act === 'idle' || act === 'hit' ? clamp(a.speed / 1.5, 0, 1) : 0;
    for (const k of KEYS) t[k] = 0;
    const keys = ACTS[act];
    if (keys) sampleKeys(keys, at, t);
    t.open += fly; t.tuck += fly; t.bx += 0.67 * fly;
    if (act === 'dead') {
      // knocked off its feet: one wing flung out, on its side
      const k = smoothstep(0, 0.4, at);
      t.by += Math.sin(Math.PI * Math.min(1, at / 0.35)) * 0.1 - 0.13 * k;
      t.broll += side * 1.45 * k; t.bx += 0.45 * k; t.open += 0.55 * k; t.jaw += 0.6; t.hx += 0.4 * k; t.tuck += 0.5 * k;
    } else if (fly < 0.5 && act === 'idle') {
      // bird-like: the head snaps to a new angle every second or so; now and then it bobs
      if (time > lookAt) { lookAt = time + 0.6 + Math.random() * 1.6; look = (Math.random() - 0.5) * 1.8; }
      t.hyaw += look;
      t.bx += Math.max(0, Math.sin(time * 0.9 + side)) ** 12 * 0.5;
    }
    const rate = act === 'idle' ? 14 : 24;
    const kd = act !== last ? 1.5 : 1;
    last = act;
    for (const k of KEYS) cur[k] = damp(cur[k], t[k], rate * kd, dt);

    const open = clamp(cur.open, 0, 1), fold = 1 - open;
    beat += dt * Math.PI * 2 * (act === 'pounce' ? 5.5 : 3.6);
    const up = Math.sin(beat);
    body.position.set(0, 0.24 + cur.by - up * 0.035 * open, 0);
    body.rotation.set(PERCH + cur.bx, 0, cur.broll, 'YXZ');
    head.rotation.set(-(PERCH + cur.bx) * 0.8 + cur.hx, cur.hyaw * fold, 0, 'YXZ');
    jaw.rotation.set(Math.max(0, cur.jaw) * 0.5, 0, 0);
    legs.rotation.set(-(PERCH + cur.bx) * (1 - clamp(cur.tuck, 0, 1)) + 1.4 * clamp(cur.tuck, 0, 1), 0, 0);
    for (const W of wings) {
      W.arm.rotation.set(0, W.sx * 1.42 * fold, W.sx * (open * (0.15 + 0.85 * up) - 0.22 * fold));
      W.hand.rotation.set(0, W.sx * 0.12 * fold, W.sx * open * 0.6 * Math.sin(beat - 1.0));
      W.hand.scale.setScalar(lerp(0.5, 1, open));
    }
  };
  return finishRig(rb, opts.scale ?? 1, 0.45, 0.6, anim, 'crow', { center: [0, 0.3, 0], radius: 1.0 });
}
