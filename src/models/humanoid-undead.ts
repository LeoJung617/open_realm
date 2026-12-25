// Undead and other humanoid creatures on the shared humanoid skeleton: skeleton warriors (soldier,
// archer, champion) and the crypt guardian, the ghoul, the wraith, and the robed cultist.
// Drawn for the pixel-art picture: bones are thick and pale against dark rags and rusted iron, so
// a ribcage, a skull or a clawed hand still reads when the whole figure is 80 pixels tall.
import * as THREE from 'three';
import { matStandard } from './materials';
import { smoothstep, sweep, welded, type V3 } from './util';
import {
  TAU, chunk, desat, ell, g3, grid, hash1, hoop, jointW, lerp, lining, loft, loftZ, mix, neckW, rigid, ringAt, ringAtOff, shade, spow, topLight, torsoW, torsoZ,
  type AO, type Kit, type Ring, type WFn,
} from './humanoid-kit';
import { ARM, BONE, Frame, Head, LEG, buildHand, buildLegs, glowMat, limbRings, type Look } from './humanoid-body';
import {
  buildBellSleeves, buildBelt, buildCloak, buildCuirass, buildFauld, buildHelm, buildHoodUp, buildHuman, buildMantle, buildPack,
  buildPauldron, buildSkirt, corroded,
} from './humanoid-outfit';

/** old iron and bronze: dull, see corroded() */
const M: AO = { mat: matStandard, surf: 'metal' };
/** the dark inside of things: a hood with no face in it, the hollow of a ribcage */
const VOID = 0x09080c;
const _p = new THREE.Vector3();

// ================================================================ bones

/** a long bone along the bone's −y: thick shaft with flared ends */
function shaft(K: Kit, b: THREE.Bone, len: number, r: number, col: number, wide = 1): void {
  K.add(b, sweep([[0, 0, 0], [0, -len * 0.16, 0], [0, -len * 0.5, 0], [0, -len * 0.84, 0], [0, -len, 0]], [r * 1.32, r, r * 0.88, r, r * 1.32], 6, { flat: [wide, 1] }), col, {
    surf: 'bone', paint: (_pp, n, c) => c.multiplyScalar(0.82 + 0.2 * Math.max(0, n.y) + 0.14 * Math.max(0, n.z)),
  });
}
function knob(K: Kit, b: THREE.Bone, r: number, col: number, p: V3 = [0, 0, 0]): void {
  K.add(b, ell(r, r * 0.9, r, 6, 4), col, { surf: 'bone', p, paint: topLight(0.26) });
}

/** A skull on the head bone: cranium, dark sockets with a light in each, nose hole, teeth and a hinged jaw. */
function buildSkull(F: Frame, H: Head, bone: number, shadow = 0): void {
  const { K, L } = F;
  const h = K.B.head, jw = K.B.jaw;
  const sph = welded(new THREE.SphereGeometry(1, 12, 9));
  const sp = sph.attributes.position as THREE.BufferAttribute;
  const d = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < sp.count; i++) {
    d.fromBufferAttribute(sp, i).normalize();
    H.point(d, q);
    // under the cheekbones the skull narrows to the upper jaw and ends at the teeth
    const low = smoothstep(0.115, 0.055, q.y);
    q.x *= 1 - 0.3 * low;
    if (q.z > 0) q.z *= 1 - 0.1 * low;
    if (q.y < 0.066) q.y = 0.066 + (q.y - 0.066) * 0.12;
    sp.setXYZ(i, q.x, q.y, q.z);
  }
  sph.computeVertexNormals();
  K.add(h, sph, bone, {
    surf: 'bone',
    paint: (p, n, c) => {
      c.multiplyScalar(0.78 + 0.24 * Math.max(0, n.y) + 0.12 * smoothstep(0.1, 0.26, p.y));
      c.multiplyScalar(1 - 0.4 * g3(Math.abs(p.x), p.y, p.z, 0.085, 0.1, 0.06, 0.04)); // hollow cheeks
      if (shadow) c.multiplyScalar(1 - shadow * smoothstep(0.07, 0.17, p.y));
    },
  });
  for (const s of [-1, 1]) {
    const ex = s * 0.05, ey = 0.15, ez = H.faceZ(ex, ey);
    K.add(h, ell(0.037, 0.034, 0.018, 6, 4), VOID, { p: [ex, ey, ez - 0.003], r: [0, 0, s * -0.22] });
    if (L.glow != null) K.add(h, ell(0.017, 0.015, 0.01, 5, 3), 0xffffff, { p: [ex, ey - 0.002, ez + 0.007], mat: glowMat(L.glow) });
  }
  K.add(h, chunk(0.034, 0.05, 0.016, 0.3, 0.25, 1), VOID, { p: [0, 0.1, H.faceZ(0, 0.1) + 0.004] });
  // teeth: a pale bar above, the jaw with its own bar below; the gap between them opens with the jaw
  const tz = H.faceZ(0, 0.07);
  const teeth = shade(bone, 1.12);
  K.add(h, chunk(0.094, 0.03, 0.03, 0.25), teeth, { surf: 'bone', p: [0, 0.064, tz - 0.012], paint: (p, _n, c) => c.multiplyScalar(Math.round(p.x / 0.016) % 2 ? 0.72 : 1) });
  // jaw-bone space = head space − (0, 0.07, 0.02)
  K.add(jw, chunk(0.1, 0.05, 0.1, 0.25, 1.25, 1.1), shade(bone, 0.84), { surf: 'bone', p: [0, -0.05, 0.022], paint: topLight(0.25) });
  K.add(jw, chunk(0.084, 0.024, 0.028, 0.25), teeth, { surf: 'bone', p: [0, -0.024, tz - 0.034], paint: (p, _n, c) => c.multiplyScalar(Math.round(p.x / 0.016) % 2 ? 0.72 : 1) });
}

/** The ribcage over a dark hollow, breastbone, collar bones, shoulder blades, the knotted backbone and the pelvis. */
function buildBones(F: Frame, bone: number, o: { ribs?: boolean } = {}): void {
  const { K } = F;
  const { B, J } = K;
  const tw = torsoW(B, J);
  const bone2 = shade(bone, 0.82);
  if (o.ribs !== false) {
    const ys = [1.1, 1.16, 1.24, 1.32, 1.39, 1.44];
    const core: Ring[] = ys.map((y, i) => {
      const r = ringAt(F.R, F.ty(y));
      const k = i === 0 ? 0.68 : i === ys.length - 1 ? 0.6 : 1;
      return { y: F.ty(y), rx: (r.rx - 0.036) * k, zf: (r.zf - 0.032) * k, zb: (r.zb - 0.03) * k, e: 0.85 };
    });
    K.addW(loft(core, 10, { capBot: true, capTop: true }), 0x1a1114, rigid(B.chest), {});
    // ribs: thick hoops, lower at the front; the lowest two open under the breastbone
    [1.15, 1.215, 1.28, 1.345, 1.408].forEach((y, i) => {
      const r = ringAt(F.R, F.ty(y));
      const open = i < 2 ? 0.62 - i * 0.24 : 0;
      const k = i === 0 ? 0.84 : i === 4 ? 0.9 : 1;
      K.addW(hoop(12, 4, 0.019, (u, out) => {
        const a = u * TAU, s = Math.sin(a), c = Math.cos(a);
        const af = Math.abs(Math.atan2(s, c));
        const gap = open ? smoothstep(open, open * 0.35, af) : 0;
        out.set((r.rx - 0.016) * k * spow(s, 0.85), F.ty(y) - 0.028 * c, ((c >= 0 ? r.zf : r.zb) - 0.012) * k * spow(c, 0.85) * (1 - 0.6 * gap));
      }, [1.1, 1.15]), i % 2 ? shade(bone, 0.93) : bone, rigid(B.chest), { surf: 'bone', paint: (_pp, n, c) => c.multiplyScalar(0.86 + 0.2 * Math.max(0, n.y) - 0.2 * Math.max(0, -n.y)) });
    });
    const zs = torsoZ(F.R, 0, F.ty(1.33), true, -0.006);
    K.addW(chunk(0.052, 0.2, 0.03, 0.25, 1.35, 1), shade(bone, 1.05), rigid(B.chest), { surf: 'bone', p: [0, F.ty(1.34), zs], paint: topLight(0.2) });
    for (const s of [-1, 1]) {
      K.addW(sweep([[s * 0.02, F.ty(1.438), zs - 0.012], [s * J.shX * 0.6, F.ty(1.458), 0.05], [s * J.shX, J.shY + 0.012, 0.0]], [0.021, 0.019, 0.023], 5), bone, rigid(B.chest), { surf: 'bone' });
      const zb = torsoZ(F.R, s * 0.105, F.ty(1.345), false, 0.004);
      K.addW(chunk(0.11, 0.15, 0.03, 0.3, 0.6, 1), shade(bone, 0.95), rigid(B.chest), { surf: 'bone', p: [s * 0.105, F.ty(1.345), zb], r: [0.1, 0, s * 0.2], paint: topLight(0.25) });
    }
  }
  // backbone from the pelvis to the skull, clear of everything across the hollow of the belly
  const sp: V3[] = [];
  for (let i = 0; i <= 6; i++) { const y = lerp(0.96, 1.47, i / 6); sp.push([0, F.ty(y), torsoZ(F.R, 0, F.ty(y), false, -0.04)]); }
  K.addW(sweep(sp, 0.036, 6), bone2, tw, { surf: 'bone', paint: (p, _n, c) => c.multiplyScalar(Math.round(p.y / 0.03) % 2 ? 0.74 : 1.05) });
  for (let i = 0; i < 6; i++) {
    const y = F.ty(0.99 + i * 0.082);
    K.addW(chunk(0.058, 0.044, 0.05, 0.3), bone, tw, { surf: 'bone', p: [0, y, torsoZ(F.R, 0, y, false, -0.022)], paint: topLight(0.3) });
  }
  K.addW(sweep([[0, F.ty(1.45), -0.04], [0, F.ty(1.51), -0.02], [0, F.ty(1.57), -0.004]], 0.032, 6), bone2, neckW(B, J), { surf: 'bone', paint: (p, _n, c) => c.multiplyScalar(Math.round(p.y / 0.03) % 2 ? 0.74 : 1.05) });
  // pelvis: a wide basin with a dark opening
  K.add(B.hips, chunk(0.27 * F.bw, 0.1, 0.135, 0.3, 1.28, 1), bone, { surf: 'bone', p: [0, 0.03, -0.012], paint: topLight(0.25) });
  K.add(B.hips, chunk(0.12, 0.09, 0.1, 0.3, 0.7, 1), bone2, { surf: 'bone', p: [0, -0.05, 0] });
  K.add(B.hips, chunk(0.1, 0.058, 0.04, 0.4), 0x1a1114, { p: [0, 0.04, 0.052] });
}

/** arm and leg bones with knobbed joints; fists that can hold a weapon; bone feet unless shod */
function buildLimbBones(F: Frame, bone: number, o: { feet?: boolean } = {}): void {
  const { K } = F;
  const { B, P } = K;
  const lk = F.lk, bone2 = shade(bone, 0.84);
  for (const s of [1, -1]) {
    const ua = s > 0 ? B.uaL : B.uaR, fa = s > 0 ? B.faL : B.faR, hd = s > 0 ? B.hdL : B.hdR;
    knob(K, ua, 0.052 * lk, bone);
    shaft(K, ua, P.ua, 0.031 * lk, bone);
    knob(K, fa, 0.044 * lk, bone2);
    shaft(K, fa, P.fa, 0.027 * lk, bone, 1.4); // two bones side by side read as one flat bar
    buildHand(F, hd, s, bone, { surf: 'bone' });
    const th = s > 0 ? B.thL : B.thR, sn = s > 0 ? B.snL : B.snR, ft = s > 0 ? B.ftL : B.ftR;
    knob(K, th, 0.05 * lk, bone2);
    shaft(K, th, P.th, 0.037 * lk, bone);
    knob(K, sn, 0.052 * lk, bone, [0, 0, 0.012]);
    shaft(K, sn, P.sn, 0.03 * lk, bone, 1.3);
    if (o.feet !== false) {
      const fk = P.footK;
      K.add(ft, loftZ([
        { z: -0.075 * fk, y: -0.05, rx: 0.032 * fk, yt: 0.034, e: 0.8 },
        { z: 0.02 * fk, y: -0.04, rx: 0.042 * fk, yt: 0.046, e: 0.8 },
        { z: 0.12 * fk, y: -0.058, rx: 0.054 * fk, yt: 0.026, e: 0.8 },
        { z: 0.215 * fk, y: -0.068, rx: 0.05 * fk, yt: 0.016, e: 0.8 },
      ], 6, { capBot: true, capTop: true }), bone, { surf: 'bone', paint: (p, n, c) => c.multiplyScalar((0.84 + 0.24 * Math.max(0, n.y)) * (p.z > 0.1 && Math.round(p.x / 0.022) % 2 ? 0.7 : 1)) });
    }
  }
}

/** metal shell round a forearm or a shin */
function vambrace(F: Frame, side: number, col: number): void {
  const { K } = F;
  const fa = side > 0 ? K.B.faL : K.B.faR;
  K.addW(loft(limbRings(ARM, side * K.J.shX, 1.07, 0.895, 0.016, F.lk, F.ay), 8, { capBot: true, capTop: true }), col, rigid(fa), { ...M, paint: topLight(0.25) });
}
function greave(F: Frame, side: number, col: number): void {
  const { K } = F;
  const sn = side > 0 ? K.B.snL : K.B.snR;
  K.addW(loft(limbRings(LEG, side * K.J.legX, 0.43, 0.12, 0.012, F.lk, F.ly, { calf: true }), 8, { capBot: true, capTop: true }), col, rigid(sn), { ...M, paint: (p, n, c) => c.multiplyScalar(0.78 + 0.22 * smoothstep(F.ly(0.1), F.ly(0.4), p.y) + 0.1 * n.y) });
  K.add(sn, ell(0.07 * F.lk, 0.07, 0.056, 7, 5), shade(col, 1.1), { ...M, p: [0, 0.006, 0.03], paint: topLight(0.3) });
}

/** glowing splits in a breastplate (or in the dark of a shroud) */
function cracks(F: Frame, glow: number, off: number, big = false): void {
  const { K } = F;
  const g = glowMat(glow);
  const z = (y: number) => torsoZ(F.R, 0.02, F.ty(y), true, off);
  const seg: [number, number, number, number][] = [[0.02, 1.36, 0.1, 0.2], [-0.012, 1.28, 0.1, -0.35], [0.018, 1.2, 0.09, 0.3]];
  for (const [x, y, len, rot] of seg) K.addW(chunk(0.032, len, 0.02, 0.3), 0xffffff, rigid(K.B.chest), { p: [x, F.ty(y), z(y)], r: [0, 0, rot], mat: g });
  if (big) K.addW(chunk(0.085, 0.105, 0.03, 0.4), 0xffffff, rigid(K.B.chest), { p: [0, F.ty(1.3), z(1.3) + 0.004], r: [0, 0, Math.PI / 4], mat: g });
}

// ================================================================ skeleton warriors and the crypt guardian

/**
 * Skeleton by variant: soldier (rusted helm, ragged mantle and kilt, one greave), archer (deep
 * cowl, quiver), champion (horned helm, mail and spiked plate on the shoulders and limbs, bare ribs
 * with a light under them), guardian (the crypt's giant: open helm with a fan of blades, heavy
 * plate, a light burning in the breast).
 */
export function buildSkeleton(K: Kit, L: Look): void {
  corroded(true);
  try {
    skeletonBody(K, L);
  } finally {
    corroded(false);
  }
}

function skeletonBody(K: Kit, L: Look): void {
  const F = new Frame(K, L);
  const { B } = K;
  const H = new Head(0.112, 0.146, 0.13, 0);
  const v = L.variant;
  const heavy = v === 'champion' || v === 'guardian';
  const bone = v === 'guardian' ? shade(mix(BONE, 0x8f9a84, 0.4), 0.95) : BONE;
  const rag = shade(desat(L.tunic, 0.4), 0.62);
  const metal = L.metal;

  const big = v === 'guardian';
  buildBones(F, bone, { ribs: !big });
  buildLimbBones(F, bone, { feet: !heavy });

  buildSkull(F, H, bone, v === 'archer' ? 0.3 : 0.12);
  if (v === 'archer') buildHoodUp(F, H, rag, { peak: 1.3, deep: 1.1 });
  else {
    buildHelm(F, H);
    if (v === 'champion') {
      // wide pale horns, the left one broken short
      const horn = (s: number, k: number) => K.add(B.head, sweep([[s * 0.11, 0.21, 0], [s * 0.2, 0.215, 0], [s * (0.2 + 0.09 * k), 0.25 + 0.03 * k, 0.015], [s * (0.2 + 0.13 * k), 0.25 + 0.13 * k, 0.04]], [0.04, 0.035, 0.026, k < 1 ? 0.02 : 0.006], 5), shade(bone, 0.86), { surf: 'bone', paint: (p, _n, c) => c.multiplyScalar(0.7 + 1.6 * Math.max(0, p.y - 0.2)) });
      horn(-1, 1);
      horn(1, 0.45);
    } else if (big) {
      // an old open helm crowned with a fan of blades from ear to ear
      for (let i = 0; i < 5; i++) {
        const a = (i - 2) * 0.5;
        const len = 0.2 + (i === 2 ? 0.1 : i % 2 ? 0.05 : 0);
        H.shell(a >= 0 ? Math.PI / 2 : -Math.PI / 2, Math.abs(a) + 0.02, 0.03, _p);
        K.add(B.head, chunk(0.05, len, 0.03, 0.2, 0.12, 0.5), i % 2 ? shade(metal, 1.15) : L.trim, { ...M, p: [_p.x + Math.sin(a) * len * 0.45, _p.y + Math.cos(a) * len * 0.45, 0.0], r: [0, 0, -a], paint: (p, _n, c) => c.multiplyScalar(0.75 + 1.6 * Math.max(0, p.y - 0.27)) });
      }
    }
  }

  if (heavy) {
    if (big) {
      buildCuirass(F);
      if (L.glow != null) cracks(F, L.glow, 0.078, true);
    } else {
      // the champion's breastplate is long gone: mail on the shoulders, the ribs bare, and under
      // them the light that keeps it walking
      buildMantle(F, shade(metal, 0.72), { short: 0.45, even: true, surf: 'metal' });
      if (L.glow != null) {
        const gm = glowMat(L.glow);
        K.addW(chunk(0.1, 0.13, 0.03, 0.4), 0xffffff, rigid(B.chest), { p: [0, F.ty(1.2), torsoZ(F.R, 0, F.ty(1.2), true, -0.016)], r: [0, 0, Math.PI / 4], mat: gm });
        // and shows between the ribs
        for (const y of [1.2475, 1.3125]) {
          for (const s of [-1, 1]) K.addW(chunk(0.1, 0.022, 0.02, 0.3), 0xffffff, rigid(B.chest), { p: [s * 0.085, F.ty(y) - 0.012, torsoZ(F.R, s * 0.085, F.ty(y), true, -0.026)], r: [0, s * 0.5, 0], mat: gm });
        }
      }
      buildBelt(F, shade(L.belt, 1.1), { buckle: shade(metal, 1.3) });
    }
    buildFauld(F, rag);
    const rim = big ? L.trim : shade(metal, 1.5);
    for (const s of [1, -1]) {
      buildPauldron(F, s, { color: metal, rim, size: (big ? 1.55 : 1.3) * (s > 0 ? 1 : 0.94), metal: true, lames: big ? 3 : 2, spike: big ? 0 : 1 });
      vambrace(F, s, shade(metal, 0.92));
      greave(F, s, shade(metal, 0.92));
    }
    buildLegs(F, { pants: bone, boots: shade(metal, 0.7), feetOnly: true });
    if (big) {
      // mail hanging to the knees under the plate
      buildSkirt(F, shade(metal, 0.6), { yBot: 0.5, rx: 0.25 * F.bw, zf: 0.18, zb: 0.2, fold: 0.04, hem: 'dagged', surf: 'metal', lining: shade(metal, 0.3), off: 0.02, slit: 0.45 });
    }
  } else {
    // what is left of the clothes: a ragged mantle, a belt, a kilt torn open at the front
    if (v === 'soldier') buildMantle(F, shade(rag, 1.1), { short: 0.7 });
    else buildMantle(F, shade(rag, 1.1), {});
    buildBelt(F, shade(L.belt, 1.1), { buckle: shade(metal, 1.1) });
    buildSkirt(F, rag, { yBot: v === 'archer' ? 0.66 : 0.56, rx: 0.2 * F.bw, zf: 0.14, zb: 0.17, fold: 0.08, folds: 5, hem: 'ragged', slit: 0.55, lining: shade(rag, 0.4) });
    if (v === 'soldier') {
      buildPauldron(F, -1, { color: metal, rim: shade(metal, 1.5), size: 1.05, metal: true, lames: 1 });
      greave(F, 1, shade(metal, 0.9));
      vambrace(F, -1, shade(metal, 0.9));
    } else vambrace(F, 1, shade(L.leather, 1.2));
  }
  buildCloak(F);
  if (L.pack !== 'none') buildPack(F);
}

// ================================================================ ghoul

/** open hand of long fingers ending in claws (ghoul: skin and dark nails; wraith: bare bone) */
function clawHand(K: Kit, hd: THREE.Bone, side: number, col: number, claw: number, surf: 'skin' | 'bone'): void {
  const k = K.P.handK;
  const cc = new THREE.Color(claw);
  K.add(hd, chunk(0.078 * k, 0.085 * k, 0.046 * k, 0.26, 0.9, 0.9), col, { surf, p: [0, -0.045 * k, 0.004], paint: topLight(0.2) });
  for (let i = 0; i < 3; i++) {
    const x = (i - 1) * 0.028 * k, sp = (i - 1) * 0.02 * k;
    K.add(hd, sweep([[x, -0.08 * k, 0.0], [x + sp, -0.145 * k, 0.022 * k], [x + sp * 1.6, -0.195 * k, 0.07 * k], [x + sp * 1.8, -0.2 * k, 0.115 * k]], [0.021 * k, 0.019 * k, 0.014 * k, 0.004], 5), col, {
      surf, paint: (p, _n, c) => { if (p.z > 0.05 * k) c.copy(cc); },
    });
  }
  K.add(hd, sweep([[-side * 0.03 * k, -0.04 * k, 0.02 * k], [-side * 0.055 * k, -0.085 * k, 0.05 * k], [-side * 0.05 * k, -0.11 * k, 0.095 * k]], [0.02 * k, 0.016 * k, 0.004], 5), col, { surf, paint: (p, _n, c) => { if (p.z > 0.065 * k) c.copy(cc); } });
}

/** Ghoul: a starved, hunched corpse-eater on long arms. Pale hide, dark rags, a mouth full of teeth. */
export function buildGhoul(K: Kit, L: Look): void {
  const F = new Frame(K, L);
  const { B, J } = K;
  const H = new Head(0.11, 0.14, 0.136, 0);
  const skin = L.skin;
  const bruise = new THREE.Color(mix(shade(skin, 0.42), 0x3a2233, 0.45));
  const rag = shade(desat(L.tunic, 0.3), 0.75);
  const claw = 0x1b1613;
  const tw = torsoW(B, J);
  const lk = F.lk;
  const blotch = (p: THREE.Vector3): number => 1 - 0.14 * hash1(Math.round(p.x * 31) + Math.round(p.y * 23) * 57 + Math.round(p.z * 29) * 131 + L.seed);

  // torso: sunken belly, a furrow down the back
  K.addW(loft(F.R, 12, { capBot: true, capTop: true }), skin, tw, {
    surf: 'skin',
    paint: (p, n, c) => {
      c.multiplyScalar((0.8 + 0.22 * smoothstep(F.ty(0.98), F.ty(1.36), p.y) + 0.12 * n.y) * blotch(p));
      c.lerp(bruise, 0.5 * smoothstep(F.ty(1.16), F.ty(0.98), p.y) * smoothstep(-0.2, 0.6, n.z)); // hollow belly
      c.lerp(bruise, 0.4 * smoothstep(0.07, 0.0, Math.abs(p.x)) * smoothstep(0.2, -0.6, n.z)); // spine furrow
    },
  });
  // ribs standing out of the hide, the knobs of the backbone
  [1.17, 1.235, 1.3].forEach((y, i) => {
    K.addW(loft([ringAtOff(F.R, F.ty(y - 0.016), 0.002), ringAtOff(F.R, F.ty(y), 0.016), ringAtOff(F.R, F.ty(y + 0.016), 0.002)], 12), shade(skin, 1.12 - i * 0.03), tw, { surf: 'skin', paint: (p, n, c) => c.multiplyScalar((0.9 + 0.2 * n.y) * smoothstep(0.02, 0.06, Math.abs(p.x) + Math.max(0, p.z) * 0.2)) });
  });
  for (let i = 0; i < 7; i++) {
    const y = F.ty(0.97 + i * 0.072);
    K.addW(chunk(0.052, 0.046, 0.06, 0.3), shade(skin, 1.14), tw, { surf: 'skin', p: [0, y, torsoZ(F.R, 0, y, false, 0.004)], paint: topLight(0.3) });
  }
  // neck: thick and thrust forward
  K.addW(loft([
    { y: F.ty(1.4), rx: 0.078, zf: 0.07, zb: 0.085, z: -0.01 },
    { y: F.ty(1.47), rx: 0.062, zf: 0.06, zb: 0.07, z: -0.004 },
    { y: F.ty(1.55), rx: 0.056, zf: 0.054, zb: 0.06 },
  ], 8), shade(skin, 0.9), neckW(B, J), { surf: 'skin', paint: (p, _n, c) => c.multiplyScalar(0.74 + 0.2 * smoothstep(F.ty(1.42), F.ty(1.55), p.y)) });

  // ---- head: bald, heavy-browed, a muzzle of teeth, long ears swept back
  const h = B.head, jw = B.jaw;
  const sph = welded(new THREE.SphereGeometry(1, 12, 9));
  const sp = sph.attributes.position as THREE.BufferAttribute;
  const d = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < sp.count; i++) {
    d.fromBufferAttribute(sp, i).normalize();
    H.point(d, q);
    if (d.z > 0) q.z += 0.03 * smoothstep(0.1, -0.5, d.y) * d.z; // muzzle
    if (q.y < 0.058) q.y = 0.058 + (q.y - 0.058) * 0.14;
    sp.setXYZ(i, q.x, q.y, q.z);
  }
  sph.computeVertexNormals();
  K.add(h, sph, skin, {
    surf: 'skin',
    paint: (p, n, c) => {
      c.multiplyScalar((0.82 + 0.22 * Math.max(0, n.y)) * blotch(p));
      const eye = Math.exp(-(((p.y - 0.15) / 0.034) ** 2)) * smoothstep(0.03, 0.1, p.z);
      c.lerp(bruise, 0.75 * eye);
      c.lerp(bruise, 0.5 * g3(Math.abs(p.x), p.y, p.z, 0.08, 0.09, 0.07, 0.04));
    },
  });
  const bz = H.faceZ(0, 0.178);
  K.add(h, sweep([[-0.09, 0.166, bz - 0.03], [-0.04, 0.18, bz + 0.012], [0.04, 0.18, bz + 0.012], [0.09, 0.166, bz - 0.03]], 0.024, 5, { flat: [1, 0.8] }), shade(skin, 0.78), { surf: 'skin' });
  for (const s of [-1, 1]) {
    const ex = s * 0.048, ey = 0.149, ez = H.faceZ(ex, ey);
    K.add(h, ell(0.03, 0.022, 0.012, 6, 4), VOID, { p: [ex, ey, ez - 0.002] });
    if (L.glow != null) K.add(h, ell(0.016, 0.013, 0.01, 5, 3), 0xffffff, { p: [ex, ey, ez + 0.006], mat: glowMat(L.glow) });
    K.add(h, chunk(0.012, 0.03, 0.012, 0.3), VOID, { p: [s * 0.012, 0.108, H.faceZ(0, 0.108) + 0.03], r: [0, 0, s * 0.3] }); // nostril slits
    // ears
    K.add(h, sweep([[s * 0.1, 0.14, -0.005], [s * 0.165, 0.185, -0.05], [s * 0.2, 0.26, -0.11]], [0.034, 0.026, 0.006], 5, { flat: [1, 0.4] }), shade(skin, 0.92), { surf: 'skin', paint: (p, _n, c) => c.multiplyScalar(0.8 + 1.4 * Math.max(0, p.y - 0.14)) });
  }
  const tz = H.faceZ(0, 0.066) + 0.028;
  const fang = 0xd9d2b8;
  K.add(h, chunk(0.1, 0.03, 0.03, 0.25), fang, { surf: 'bone', p: [0, 0.062, tz - 0.014], paint: (p, _n, c) => c.multiplyScalar(Math.round(p.x / 0.017) % 2 ? 0.55 : 1) });
  K.add(h, chunk(0.07, 0.03, 0.04, 0.3), 0x24090c, { p: [0, 0.05, tz - 0.04] }); // the gullet behind the teeth
  K.add(jw, chunk(0.112, 0.056, 0.125, 0.25, 1.2, 1.1), shade(skin, 0.86), { surf: 'skin', p: [0, -0.052, 0.03], paint: topLight(0.25) });
  K.add(jw, chunk(0.09, 0.024, 0.028, 0.25), fang, { surf: 'bone', p: [0, -0.022, tz - 0.032], paint: (p, _n, c) => c.multiplyScalar(Math.round(p.x / 0.017) % 2 ? 0.55 : 1) });
  for (const s of [-1, 1]) K.add(jw, chunk(0.022, 0.05, 0.022, 0.3, 0.2, 0.2), fang, { surf: 'bone', p: [s * 0.04, 0.0, tz - 0.03] });

  // ---- arms: long, all sinew, the elbows knobbed
  for (const side of [1, -1]) {
    const ua = side > 0 ? B.uaL : B.uaR, fa = side > 0 ? B.faL : B.faR, hd = side > 0 ? B.hdL : B.hdR;
    const x = side * J.shX;
    const elbow = jointW(ua, fa, J.elY, 0.045);
    K.addW(loft(limbRings(ARM, x, 1.45, 1.1, 0.002, lk, F.ay), 8, { capTop: true }), skin, elbow, { surf: 'skin', paint: (p, n, c) => c.multiplyScalar((0.82 + 0.2 * smoothstep(F.ay(1.2), F.ay(1.42), p.y) + 0.1 * n.y) * blotch(p)) });
    K.addW(loft(limbRings(ARM, x, 1.1, 0.87, 0.002, lk, F.ay), 8, { capBot: true }), shade(skin, 0.95), elbow, { surf: 'skin', paint: (p, n, c) => c.multiplyScalar((0.8 + 0.2 * smoothstep(F.ay(0.88), F.ay(1.08), p.y) + 0.1 * n.y) * blotch(p)) });
    K.add(ua, ell(0.07, 0.06, 0.07, 6, 4), shade(skin, 1.08), { surf: 'skin', p: [side * 0.01, 0.005, 0], paint: topLight(0.3) });
    K.add(fa, ell(0.046, 0.05, 0.052, 6, 4), shade(skin, 1.1), { surf: 'skin', p: [0, 0.0, -0.022], paint: topLight(0.3) });
    clawHand(K, hd, side, shade(skin, 0.92), claw, 'skin');
  }

  // ---- legs: bare, crooked, clawed toes
  buildLegs(F, { pants: shade(skin, 0.94), pantsSurf: 'skin', boots: skin, bare: true, knee: shade(skin, 1.12) });
  for (const side of [1, -1]) {
    const ft = side > 0 ? B.ftL : B.ftR;
    const fk = K.P.footK;
    for (let i = 0; i < 3; i++) K.add(ft, sweep([[(i - 1) * 0.034 * fk, -0.062, 0.17 * fk], [(i - 1) * 0.044 * fk, -0.066, 0.25 * fk], [(i - 1) * 0.048 * fk, -0.078, 0.29 * fk]], [0.02, 0.014, 0.004], 4), claw, {});
  }

  // ---- rags: a rope at the waist, a torn cloth round the hips, a strip of shroud over one shoulder
  buildBelt(F, shade(rag, 1.5), { h: 0.05, buckle: null, rope: true });
  buildSkirt(F, rag, { yBot: 0.72, rx: 0.19, zf: 0.13, zb: 0.16, fold: 0.08, folds: 5, hem: 'ragged', rows: 3, lining: shade(rag, 0.4) });
  for (const front of [true, false]) {
    const pts: V3[] = [];
    for (let i = 0; i <= 5; i++) {
      const t = i / 5, x = lerp(0.15, -0.13, t), y = lerp(1.44, 1.0, t);
      pts.push([x, F.ty(y), torsoZ(F.R, x, F.ty(y), front, 0.02)]);
    }
    K.addW(sweep(pts, (t) => 0.06 - 0.02 * Math.sin(t * 9 + L.seed), 4, { flat: [0.3, 1] }), shade(rag, 1.15), tw, { surf: 'cloth', paint: (p, _n, c) => c.multiplyScalar(0.8 + 0.3 * smoothstep(F.ty(1.0), F.ty(1.44), p.y)) });
  }
}

// ================================================================ wraith

/** Wraith: an empty shroud that floats. A hood with two lights in it, long sleeves, bone hands, no legs. */
export function buildWraith(K: Kit, L: Look): void {
  const F = new Frame(K, L);
  const { B, J } = K;
  const H = new Head(0.117, 0.15, 0.132, 0);
  // bleached and dusty: a shroud has to show against the dark it is met in
  const col = mix(L.tunic, 0xb4bcc6, 0.3);
  const tw = torsoW(B, J);
  const lk = F.lk;
  const pale = 0xb9bdb0;

  // the body of the shroud, cinched by nothing: folds painted in
  K.addW(loft(F.R, 12, { capBot: true, capTop: true }), col, tw, {
    surf: 'cloth',
    paint: (p, n, c) => c.multiplyScalar(0.72 + 0.22 * smoothstep(F.ty(1.0), F.ty(1.38), p.y) + 0.12 * n.y + 0.1 * Math.sin(Math.atan2(p.x, p.z) * 7 + L.seed)),
  });
  if (L.lamp) buildLamp(K, B.hdL, L.glow ?? 0xffb24a);
  else if (L.glow != null) cracks(F, L.glow, 0.012);

  // nothing in the hood but the dark and two lights
  K.add(B.head, ell(0.104, 0.128, 0.108, 8, 6), VOID, { p: [0, 0.135, -0.004] });
  if (L.glow != null) {
    for (const s of [-1, 1]) K.add(B.head, ell(0.03, 0.018, 0.014, 6, 4), 0xffffff, { p: [s * 0.048, 0.15, 0.098], r: [0, 0, s * 0.35], mat: glowMat(L.glow) });
  }
  buildMantle(F, shade(col, 1.14), {});
  buildHoodUp(F, H, col, { peak: 1.7, deep: 1.35 });

  // arms: cloth to the elbow, then a wide torn sleeve with a bone hand reaching out of it
  for (const side of [1, -1]) {
    const ua = side > 0 ? B.uaL : B.uaR, fa = side > 0 ? B.faL : B.faR, hd = side > 0 ? B.hdL : B.hdR;
    const x = side * J.shX;
    K.addW(loft(limbRings(ARM, x, 1.45, 1.1, 0.012, lk, F.ay), 8, { capTop: true }), col, jointW(ua, fa, J.elY, 0.045), { surf: 'cloth', paint: (p, n, c) => c.multiplyScalar(0.8 + 0.22 * smoothstep(F.ay(1.2), F.ay(1.42), p.y) + 0.1 * n.y) });
    shaft(K, fa, K.P.fa, 0.026, pale, 1.3);
    clawHand(K, hd, side, pale, 0x6f7468, 'bone');
  }
  buildBellSleeves(F, col, null);

  // below the waist the shroud narrows into torn tails that trail on the leg bones
  const yTop = F.ty(1.0), yEnd = 0.16;
  const r0 = ringAtOff(F.R, yTop, 0.012);
  const cols = 14, rows = 9;
  const tail = (c: number): number => hash1(c * 7 + L.seed * 3 + 1);
  const g = grid(cols, rows, true, (u, v, out) => {
    // wound this way round the cloth faces outward and the light stays inside it
    const a = -u * TAU, s = Math.sin(a), c = Math.cos(a);
    const cI = Math.round(u * cols) % cols;
    const flare = Math.sin(Math.min(1, v * 1.5) * Math.PI) * 0.09;
    const taper = 1 - 0.5 * smoothstep(0.35, 1, v);
    const fold = 1 + (0.03 + 0.1 * v) * Math.sin(a * 6 + L.seed + v * 2);
    const rx = (lerp(r0.rx, 0.2, Math.min(1, v * 2)) + flare) * taper * fold;
    const rz = (lerp(c >= 0 ? r0.zf : r0.zb ?? r0.zf, 0.17, Math.min(1, v * 2)) + flare) * taper * fold;
    const len = lerp(yTop, yEnd + 0.34 * tail(cI), v);
    // the tails hang back and to a point
    out.set(rx * spow(s, 0.9), len, rz * spow(c, 0.9) - 0.16 * v * v);
  }, (c, r) => r >= rows - 1 - Math.floor(tail(c) * 2.4) && c % 2 === 1);
  const wf: WFn = (p) => {
    const th = p.x >= 0 ? B.thL : B.thR, sn = p.x >= 0 ? B.snL : B.snR;
    if (p.y > J.knY) return [B.hips, th, smoothstep(yTop - 0.04, J.knY, p.y)];
    return [th, sn, smoothstep(J.knY, J.knY - 0.3, p.y)];
  };
  // a faint light inside the shroud: it shows through the tears and under the hem
  if (L.glow != null) K.addW(lining(g, 0.03), 0xffffff, wf, { mat: glowMat(mix(L.glow, 0x0c0c14, 0.35), 1.0) });
  K.sheet(g, col, wf, {
    surf: 'cloth', lining: VOID, thick: 0.016,
    paint: (p, n, c) => {
      const a = Math.atan2(p.x, p.z);
      c.multiplyScalar(0.7 + 0.3 * (0.5 + 0.5 * Math.sin(a * 6 + L.seed)) + 0.08 * n.y);
      c.multiplyScalar(lerp(0.5, 1, smoothstep(yEnd, yEnd + 0.5, p.y))); // fading into the dark at the hem
    },
  });
  buildCloak(F);
}

/** a lit lamp on a short chain; the wraith holds its hands out in front, so the lamp is turned to hang plumb from them */
function buildLamp(K: Kit, hd: THREE.Bone, glow: number): void {
  const at: AO = { p: [0, -0.07 * K.P.handK, 0.03], r: [1.85, 0, 0] };
  const iron = 0x241e1a;
  K.add(hd, sweep([[0, 0, 0], [0, -0.1, 0]], 0.014, 4), iron, at);
  K.add(hd, chunk(0.17, 0.055, 0.17, 0.3, 0.4, 0.4).translate(0, -0.12, 0), iron, { ...at, paint: topLight(0.3) });
  K.add(hd, chunk(0.115, 0.15, 0.115, 0.2).translate(0, -0.22, 0), 0xffffff, { ...at, mat: glowMat(glow) });
  K.add(hd, chunk(0.16, 0.035, 0.16, 0.3).translate(0, -0.31, 0), iron, at);
}

// ================================================================ cultist

/** Cultist: a living worshipper of the hollow crown. Long robe, tall pointed hood, a blank bone mask. */
export function buildCultist(K: Kit, L: Look): void {
  buildHuman(K, { ...L, hood: 'none', linen: 0x5e5244 });
  const F = new Frame(K, L);
  const { B, J } = K;
  const H = new Head(0.117, 0.15, 0.132, 0);
  const col = shade(L.tunic, 0.84);
  buildMantle(F, shade(col, 1.2), {});
  buildHoodUp(F, H, col, { peak: 1.2, deep: 1.25, tall: 1 });
  // stole: two long bands down the front, in the cult's colour
  const tw = torsoW(B, J);
  for (const s of [-1, 1]) {
    const pts: V3[] = [];
    for (let i = 0; i <= 5; i++) {
      const y = lerp(1.44, 0.62, i / 5), x = s * lerp(0.07, 0.085, i / 5);
      const yy = F.ty(y);
      pts.push([x, yy, y > 1.0 ? torsoZ(F.R, x, yy, true, 0.03) : torsoZ(F.R, x, F.ty(1.0), true, 0.04) + (1.0 - y) * 0.2]);
    }
    K.addW(sweep(pts, 0.034, 4, { flat: [0.35, 1] }), L.trim, (p) => (p.y > F.ty(0.98) ? tw(p) : [B.hips, B.skirtF, smoothstep(F.ty(0.98), F.ty(0.6), p.y)]), {
      surf: 'cloth', paint: (p, _n, c) => c.multiplyScalar(Math.round(p.y / 0.07) % 3 === 0 ? 0.5 : 0.9 + 0.2 * smoothstep(F.ty(0.6), F.ty(1.4), p.y)),
    });
  }
  // the mark of the crown on the breast: lit from within when the cultist is touched by the void
  const zc = torsoZ(F.R, 0, F.ty(1.27), true, 0.04);
  K.addW(chunk(0.075, 0.095, 0.02, 0.4), 0xffffff, rigid(B.chest), { p: [0, F.ty(1.27), zc], r: [0, 0, Math.PI / 4], mat: L.glow != null ? glowMat(L.glow) : glowMat(L.trim, 1.3) });
  // knucklebones on a cord at the belt
  const bz = torsoZ(F.R, -0.1, F.ty(0.95), true, 0.045);
  for (let i = 0; i < 3; i++) K.addW(chunk(0.03, 0.085 - i * 0.012, 0.03, 0.3), 0xc9c0a8, rigid(B.hips), { surf: 'bone', p: [-0.07 - i * 0.045, F.ty(0.91) - i * 0.012, bz + 0.01], r: [0, 0, 0.2 * (i - 1)] });
}
