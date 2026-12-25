// Shared kit of the humanoid rigs: the public types, colour and geometry helpers, the bone set and
// the part-assembly kit (rigid parts in bone space, blended parts in rest space).
//
// Everything here is drawn for the game's pixel-art picture: a person is only 60-110 game pixels
// tall and one pixel is about 2-3 cm, so forms are chunky, nothing is thinner than ~3 cm and the
// detail that matters is silhouette, big colour regions and baked light/dark, not fine modelling.
import * as THREE from 'three';
import { colored, matStandard, type SurfaceKind } from './materials';
import type { RigBuilder } from './rig';
import { smoothstep, xform, type V3, type XForm } from './util';

// ---------------------------------------------------------------- public types

export type HumanAction =
  | 'idle' | 'attack1' | 'attack2' | 'attack3' | 'heavy' | 'block' | 'cast' | 'bowDraw' | 'roll' | 'hit' | 'dead' | 'talk' | 'interact'
  /** shovelling: a spade appears in the hands for as long as the action plays */
  | 'dig';

export interface HumanAnim {
  speed: number; /* horizontal m/s, 0..8 */
  action: HumanAction;
  actionT: number; /* 0..1 progress of action */
  crouch: boolean;
  airborne?: boolean;
  /** dev/gallery only: freezes the walk cycle at this phase (radians) instead of advancing it */
  phase?: number;
}

/** Ready-made silhouettes by role. An outfit only sets defaults: every explicit option still wins. */
export type Outfit =
  | 'wanderer' | 'elder' | 'smith' | 'herbalist' | 'hunter' | 'guard' | 'innkeeper' | 'peasant' | 'child'
  | 'bandit' | 'noble' | 'monk' | 'gravedigger' | 'merchant';

export interface HumanoidOptions {
  skin?: number;
  hair?: number;
  hairStyle?: 'short' | 'long' | 'bald' | 'hood';
  beard?: boolean;
  tunic?: number;
  pants?: number;
  boots?: number;
  belt?: number;
  /** cloak colour; null = no cloak */
  cape?: number | null;
  armor?: 'cloth' | 'leather' | 'chain' | 'plate';
  helmet?: 'none' | 'hood' | 'helm' | 'greathelm' | 'crown';
  robe?: boolean;
  skeleton?: boolean;
  glowEyes?: number | null;
  scale?: number;
  bulk?: number /* 0.8..1.4 width */;

  // ---- additions (all optional) ----
  /** role preset: sets the defaults of the options below (apron, hat, pack, cloak cut, posture…) */
  outfit?: Outfit;
  /** cut of the cloak drawn in the `cape` colour. Default: half-cloak for travellers, full for robes and plate, tattered for the undead, royal with a crown */
  cloak?: 'half' | 'full' | 'tattered' | 'royal';
  /** hood of the cloak or mantle. Default: 'up' with helmet 'hood' (or hairStyle 'hood'), 'down' (a cowl on the shoulders) when there is a cloak and a bare head */
  hood?: 'up' | 'down' | 'none';
  /** civilian headwear, worn when `helmet` is 'none' */
  hat?: 'none' | 'straw' | 'cap' | 'coif' | 'kerchief' | 'kettle';
  /** apron colour (smith, innkeeper); null = none */
  apron?: number | null;
  /** what is carried on the back. Default: by outfit, and a quiver whenever a bow is held */
  pack?: 'none' | 'bedroll' | 'satchel' | 'basket' | 'quiver';
  /** scabbard at the hip. Default: travellers, guards and bandits */
  scabbard?: boolean;
  /** cloth over the lower face (bandits, cultists' masks use `mask: 'bone'`) */
  mask?: boolean | 'cloth' | 'bone';
  /** colour of plate, mail and helmets. Default: worn steel, or blackened steel for the hollow (glowEyes) */
  metal?: number;
  /** accent colour: tabard emblem, trims, sash. Default: tarnished gold */
  trim?: number;
  /** forward stoop of the back, 0..1 (elders, witches) */
  stoop?: number;
  /** skeleton kind (with `skeleton: true`): soldier = helm and rags, archer = cowl and quiver, champion = heavy armour and crest */
  variant?: 'soldier' | 'archer' | 'champion';
  /** varies tears, dents and small asymmetries between instances of the same look */
  seed?: number;
  /** a lit lamp carried in the left hand (wraiths) */
  lamp?: boolean;
}

export type WeaponKind =
  | 'none' | 'sword' | 'axe' | 'greatsword' | 'bow' | 'staff' | 'torch' | 'dagger'
  // additions
  | 'mace' | 'spear' | 'hammer' | 'greataxe' | 'scythe' | 'club' | 'shovel';

export interface HumanoidRig {
  root: THREE.Group;
  height: number;
  setWeapon(kind: WeaponKind, tint?: number): void;
  setShield(on: boolean, tint?: number): void;
  setColors(opts: Partial<HumanoidOptions>): void;
  update(dt: number, anim: HumanAnim): void;
  weaponTip(): THREE.Vector3 /* world pos of weapon/staff tip for VFX */;
  dispose(): void;
}

/** Options every creature factory (ghoul, wraith, cultist, crypt guardian) accepts. */
export interface CreatureOptions {
  scale?: number;
  /** eye / inner glow colour */
  glow?: number;
  /** main cloth or hide colour */
  tint?: number;
  seed?: number;
  /** wraith: carries a lit lamp in its left hand. Default: on when the glow colour is warm (the lamp keeper) */
  lamp?: boolean;
  /** crypt guardian: colour of the old plate (default: taken from the tint) and of its edges and helm blades (default: gold with a warm glow, pale silver with a cold one) */
  metal?: number;
  trim?: number;
}

// ---------------------------------------------------------------- small helpers

export const TAU = Math.PI * 2;

const _col = new THREE.Color();
const _col2 = new THREE.Color();

export function shade(hex: number, f: number): number {
  _col.set(hex).multiplyScalar(f);
  _col.r = Math.min(1, _col.r); _col.g = Math.min(1, _col.g); _col.b = Math.min(1, _col.b);
  return _col.getHex();
}
export function mix(a: number, b: number, t: number): number {
  return _col.set(a).lerp(_col2.set(b), t).getHex();
}
/** pulls a colour towards its own grey (t = 1: fully grey) */
export function desat(hex: number, t: number): number {
  _col.set(hex);
  const l = _col.r * 0.3 + _col.g * 0.55 + _col.b * 0.15;
  _col.r += (l - _col.r) * t; _col.g += (l - _col.g) * t; _col.b += (l - _col.b) * t;
  return _col.getHex();
}
/** perceived lightness 0..1 of a colour (sRGB values, good enough to compare two colours) */
export function luma(hex: number): number {
  return (((hex >> 16) & 255) * 0.3 + ((hex >> 8) & 255) * 0.55 + (hex & 255) * 0.15) / 255;
}
/** scales a colour so its lightness lands inside [lo, hi] */
export function clampLuma(hex: number, lo: number, hi: number): number {
  const l = luma(hex);
  if (l < lo) return l < 0.004 ? shade(0x808080, lo / 0.5) : shade(hex, lo / l);
  if (l > hi) return shade(hex, hi / l);
  return hex;
}
export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}
export function clamp(x: number, a: number, b: number): number {
  return x < a ? a : x > b ? b : x;
}
export function spow(s: number, e: number): number {
  return s < 0 ? -Math.pow(-s, e) : Math.pow(s, e);
}
export function g3(x: number, y: number, z: number, cx: number, cy: number, cz: number, w: number): number {
  const dx = x - cx, dy = y - cy, dz = z - cz;
  return Math.exp(-(dx * dx + dy * dy + dz * dz) / (w * w));
}
/** piecewise-linear lookup in a table sorted by x (ascending or descending) */
export function interp(tab: readonly (readonly [number, number])[], x: number): number {
  const asc = tab[tab.length - 1][0] > tab[0][0];
  if (asc ? x <= tab[0][0] : x >= tab[0][0]) return tab[0][1];
  for (let i = 0; i < tab.length - 1; i++) {
    const [x0, y0] = tab[i], [x1, y1] = tab[i + 1];
    if (asc ? x <= x1 : x >= x1) return y0 + (y1 - y0) * Math.min(1, Math.max(0, (x - x0) / (x1 - x0)));
  }
  return tab[tab.length - 1][1];
}
/** small deterministic hash → 0..1 */
export function hash1(n: number): number {
  let h = Math.imul((n | 0) ^ 0x9e3779b9, 0x85ebca6b);
  h ^= h >>> 13; h = Math.imul(h, 0xc2b2ae35); h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

const _p = new THREE.Vector3();
const _n = new THREE.Vector3();
const _q = new THREE.Vector3();
const _c = new THREE.Color();

export function ell(rx: number, ry: number, rz: number, w = 8, h = 6): THREE.BufferGeometry {
  return new THREE.SphereGeometry(1, w, h).scale(rx, ry, rz);
}

/** Ensures triangles face away from `center` (or towards it when inward). Indexed geometry only. */
export function orient(g: THREE.BufferGeometry, center?: THREE.Vector3, inward = false): THREE.BufferGeometry {
  g.computeVertexNormals();
  const pos = g.attributes.position, nor = g.attributes.normal;
  let c = center;
  if (!c) {
    g.computeBoundingBox();
    c = g.boundingBox!.getCenter(new THREE.Vector3());
  }
  let s = 0;
  for (let i = 0; i < pos.count; i++) {
    s += (pos.getX(i) - c.x) * nor.getX(i) + (pos.getY(i) - c.y) * nor.getY(i) + (pos.getZ(i) - c.z) * nor.getZ(i);
  }
  if (s < 0 !== inward) flipIndexed(g);
  return g;
}

export function flipIndexed(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const idx = g.index!;
  for (let i = 0; i < idx.count; i += 3) {
    const b = idx.getX(i + 1);
    idx.setX(i + 1, idx.getX(i + 2));
    idx.setX(i + 2, b);
  }
  idx.needsUpdate = true;
  g.computeVertexNormals();
  return g;
}

export function indexed(pos: number[], idx: number[]): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}

/** Horizontal ring of a loft: centre (x, y, z), half width rx, front/back depth, superellipse exponent e. */
export interface Ring { y: number; rx: number; zf: number; zb?: number; x?: number; z?: number; e?: number }

/** Smooth tube through horizontal rings (a = 0 at the front, +z). */
export function loft(
  rings: Ring[],
  seg: number,
  o: { capBot?: boolean; capTop?: boolean; fn?: (p: THREE.Vector3, a: number, i: number) => void; inward?: boolean } = {},
): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const p = new THREE.Vector3();
  for (let i = 0; i < rings.length; i++) {
    const r = rings[i], e = r.e ?? 1;
    for (let j = 0; j < seg; j++) {
      const a = (j / seg) * TAU, s = Math.sin(a), c = Math.cos(a);
      p.set((r.x ?? 0) + r.rx * spow(s, e), r.y, (r.z ?? 0) + (c >= 0 ? r.zf : r.zb ?? r.zf) * spow(c, e));
      o.fn?.(p, a, i);
      pos.push(p.x, p.y, p.z);
    }
  }
  const n = rings.length;
  for (let i = 0; i < n - 1; i++) {
    for (let j = 0; j < seg; j++) {
      const a = i * seg + j, b = i * seg + ((j + 1) % seg), c = a + seg, d = b + seg;
      idx.push(a, b, c, b, d, c);
    }
  }
  const cap = (ri: number, flip: boolean) => {
    const r = rings[ri];
    const ci = pos.length / 3;
    pos.push(r.x ?? 0, r.y, r.z ?? 0);
    for (let j = 0; j < seg; j++) {
      const a = ri * seg + j, b = ri * seg + ((j + 1) % seg);
      if (flip) idx.push(ci, b, a);
      else idx.push(ci, a, b);
    }
  };
  if (o.capBot) cap(0, true);
  if (o.capTop) cap(n - 1, false);
  return orient(indexed(pos, idx), undefined, o.inward);
}

/** Loft along +z (feet, blades): rings in the x-y plane, yt above / yb below the centre. */
export interface RingZ { z: number; rx: number; yt: number; yb?: number; x?: number; y?: number; e?: number }
export function loftZ(rings: RingZ[], seg: number, o: { capBot?: boolean; capTop?: boolean } = {}): THREE.BufferGeometry {
  const g = loft(rings.map((r) => ({ y: r.z, rx: r.rx, zf: r.yb ?? r.yt, zb: r.yt, x: r.x, z: -(r.y ?? 0), e: r.e })), seg, o);
  return g.rotateX(Math.PI / 2);
}

/** Parametric surface; u wraps when `wrap`. `skip(col, row)` leaves a quad out (tears, holes). */
export function grid(
  cols: number,
  rows: number,
  wrap: boolean,
  f: (u: number, v: number, out: THREE.Vector3) => void,
  skip?: (col: number, row: number) => boolean,
): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [];
  const nc = wrap ? cols : cols + 1;
  const p = new THREE.Vector3();
  for (let i = 0; i <= rows; i++) {
    for (let j = 0; j < nc; j++) {
      f(j / cols, i / rows, p);
      pos.push(p.x, p.y, p.z);
    }
  }
  for (let i = 0; i < rows; i++) {
    for (let j = 0; j < cols; j++) {
      if (skip?.(j, i)) continue;
      const j1 = wrap ? (j + 1) % cols : j + 1;
      const a = i * nc + j, b = i * nc + j1, c = a + nc, d = (i + 1) * nc + j1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = indexed(pos, idx);
  g.computeVertexNormals();
  return g;
}

/**
 * The inside of a thin sheet: a copy of an indexed surface pushed back along its normals and
 * turned inside out, so a cloak or skirt is a closed two-sided shell on the ordinary one-sided
 * material (no extra draw call) and its lining can have its own darker colour.
 */
export function lining(g: THREE.BufferGeometry, thick = 0.014): THREE.BufferGeometry {
  if (!g.attributes.normal) g.computeVertexNormals();
  const out = g.clone();
  const pos = out.attributes.position as THREE.BufferAttribute, nor = g.attributes.normal;
  for (let i = 0; i < pos.count; i++) {
    pos.setXYZ(i, pos.getX(i) - nor.getX(i) * thick, pos.getY(i) - nor.getY(i) * thick, pos.getZ(i) - nor.getZ(i) * thick);
  }
  return flipIndexed(out);
}

/** Closed tube following a horizontal-ish loop (collars, rims, crown bands). */
export function hoop(seg: number, radial: number, tube: number, at: (u: number, out: THREE.Vector3) => void, flat: [number, number] = [1, 1]): THREE.BufferGeometry {
  const P: THREE.Vector3[] = [];
  for (let j = 0; j < seg; j++) {
    const v = new THREE.Vector3();
    at(j / seg, v);
    P.push(v);
  }
  const pos: number[] = [], idx: number[] = [];
  const T = new THREE.Vector3(), N = new THREE.Vector3(), Bn = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), q = new THREE.Vector3();
  for (let j = 0; j < seg; j++) {
    T.subVectors(P[(j + 1) % seg], P[(j - 1 + seg) % seg]).normalize();
    N.crossVectors(T, up).normalize();
    Bn.crossVectors(N, T).normalize();
    for (let k = 0; k < radial; k++) {
      const ang = (k / radial) * TAU;
      q.copy(P[j]).addScaledVector(N, Math.cos(ang) * tube * flat[0]).addScaledVector(Bn, Math.sin(ang) * tube * flat[1]);
      pos.push(q.x, q.y, q.z);
    }
  }
  for (let j = 0; j < seg; j++) {
    for (let k = 0; k < radial; k++) {
      const j1 = (j + 1) % seg, k1 = (k + 1) % radial;
      const a = j * radial + k, b = j * radial + k1, c = j1 * radial + k, d = j1 * radial + k1;
      idx.push(a, c, b, b, c, d);
    }
  }
  return orient(indexed(pos, idx));
}

/** Open band (cuffs, belts, boot tops): bottom ring, bulged middle, top ring. */
export function band(x: number, z: number, y0: number, y1: number, rx: number, zf: number, zb: number, seg: number, bulge = 0.004, e = 1): THREE.BufferGeometry {
  return loft([
    { y: y0, x, z, rx, zf, zb, e },
    { y: (y0 + y1) / 2, x, z, rx: rx + bulge, zf: zf + bulge, zb: zb + bulge, e },
    { y: y1, x, z, rx, zf, zb, e },
  ], seg, { capBot: true, capTop: true });
}

/**
 * Chamfered block: a box whose eight corners and twelve edges are cut, optionally tapered towards
 * the top (kx, kz = top size / bottom size). The workhorse for buckles, pouches, plates and blocks
 * that must not read as a plain box.
 */
export function chunk(w: number, h: number, d: number, bevel = 0.2, kx = 1, kz = 1): THREE.BufferGeometry {
  const b = Math.min(w, h, d) * bevel;
  const rings: Ring[] = [];
  const lv: [number, number][] = [[-h / 2, b], [-h / 2 + b, 0], [h / 2 - b, 0], [h / 2, b]];
  for (const [y, inset] of lv) {
    const t = (y + h / 2) / h;
    const sx = lerp(1, kx, t), sz = lerp(1, kz, t);
    rings.push({ y, rx: (w / 2 - inset) * sx, zf: (d / 2 - inset) * sz, e: 0.42 });
  }
  return loft(rings, 8, { capBot: true, capTop: true });
}

export type Paint = (p: THREE.Vector3, n: THREE.Vector3, c: THREE.Color) => void;
export function paint(g: THREE.BufferGeometry, fn: Paint): void {
  const pos = g.attributes.position, nor = g.attributes.normal, col = g.attributes.color as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    _p.fromBufferAttribute(pos, i);
    _n.fromBufferAttribute(nor, i);
    _c.setRGB(col.getX(i), col.getY(i), col.getZ(i));
    fn(_p, _n, _c);
    col.setXYZ(i, _c.r, _c.g, _c.b);
  }
}

/** Baked light: brighter where the surface faces up, darker where it faces down — reads as form at any light. */
export const topLight = (amount = 0.22): Paint => (_pp, n, c) => { c.multiplyScalar(1 + amount * n.y); };
/** Vertical gradient between two heights. */
export const vgrad = (y0: number, f0: number, y1: number, f1: number): Paint => (p, _nn, c) => { c.multiplyScalar(lerp(f0, f1, smoothstep(y0, y1, p.y))); };
export function paints(...fns: (Paint | undefined | false)[]): Paint {
  const list = fns.filter(Boolean) as Paint[];
  return (p, n, c) => { for (const f of list) f(p, n, c); };
}

// ---------------------------------------------------------------- proportions and bones

/** Body proportions (metres at scale 1). Heroic by default: big head, hands and feet, broad shoulders. */
export interface Prop {
  hip: number;      /* hips bone height */
  spine: number;    /* hips → spine */
  chest: number;    /* spine → chest */
  neck: number;     /* chest → neck */
  head: number;     /* neck → head pivot (base of the skull) */
  shX: number; shY: number; /* shoulder joint relative to the chest bone */
  ua: number; fa: number;   /* upper arm, forearm */
  legX: number; legY: number; /* thigh joint relative to the hips bone */
  th: number; sn: number;   /* thigh, shin */
  headK: number; handK: number; footK: number;
  /** limb thickness multiplier */
  limbK: number;
}

export const PROP_HUMAN: Prop = {
  hip: 0.92, spine: 0.1, chest: 0.16, neck: 0.25, head: 0.06,
  shX: 0.225, shY: 0.19, ua: 0.27, fa: 0.25,
  legX: 0.1, legY: -0.04, th: 0.41, sn: 0.38,
  headK: 1, handK: 1, footK: 1, limbK: 1,
};

export interface Bones {
  hips: THREE.Bone; spine: THREE.Bone; chest: THREE.Bone; neck: THREE.Bone; head: THREE.Bone; jaw: THREE.Bone;
  uaL: THREE.Bone; faL: THREE.Bone; hdL: THREE.Bone; uaR: THREE.Bone; faR: THREE.Bone; hdR: THREE.Bone;
  thL: THREE.Bone; snL: THREE.Bone; ftL: THREE.Bone; thR: THREE.Bone; snR: THREE.Bone; ftR: THREE.Bone;
  cape0: THREE.Bone; cape1: THREE.Bone; cape2: THREE.Bone;
  skirtF: THREE.Bone; skirtB: THREE.Bone;
  /** scabbard, quiver and other hanging gear */
  scab: THREE.Bone;
}

/** World rest heights of the joints (scale 1), so part builders work for any proportions. */
export interface Joints {
  hipY: number; spineY: number; chestY: number; neckY: number; headY: number;
  shX: number; shY: number; elY: number; wrY: number;
  legX: number; legY: number; knY: number; anY: number;
  capeY: [number, number, number];
}

export function makeBones(rb: RigBuilder, P: Prop, bw: number): { B: Bones; J: Joints } {
  const hips = rb.bone('hips', null, [0, P.hip, 0]);
  const spine = rb.bone('spine', hips, [0, P.spine, 0]);
  const chest = rb.bone('chest', spine, [0, P.chest, 0]);
  const neck = rb.bone('neck', chest, [0, P.neck, 0]);
  const head = rb.bone('head', neck, [0, P.head, 0]);
  const jaw = rb.bone('jaw', head, [0, 0.07, 0.02]);
  const sx = P.shX * bw;
  const uaL = rb.bone('uaL', chest, [sx, P.shY, 0]);
  const faL = rb.bone('faL', uaL, [0, -P.ua, 0]);
  const hdL = rb.bone('hdL', faL, [0, -P.fa, 0]);
  const uaR = rb.bone('uaR', chest, [-sx, P.shY, 0]);
  const faR = rb.bone('faR', uaR, [0, -P.ua, 0]);
  const hdR = rb.bone('hdR', faR, [0, -P.fa, 0]);
  const lx = P.legX * (0.8 + 0.2 * bw);
  const thL = rb.bone('thL', hips, [lx, P.legY, 0]);
  const snL = rb.bone('snL', thL, [0, -P.th, 0]);
  const ftL = rb.bone('ftL', snL, [0, -P.sn, 0]);
  const thR = rb.bone('thR', hips, [-lx, P.legY, 0]);
  const snR = rb.bone('snR', thR, [0, -P.th, 0]);
  const ftR = rb.bone('ftR', snR, [0, -P.sn, 0]);
  // the cloak hangs from the shoulder line in three links
  const capeTop = P.shY + 0.03;
  const cape0 = rb.bone('cape0', chest, [0, capeTop, -0.12]);
  const cape1 = rb.bone('cape1', cape0, [0, -0.36, 0]);
  const cape2 = rb.bone('cape2', cape1, [0, -0.34, 0]);
  // secondary bones: front/back skirt panels follow the thighs
  const skirtF = rb.bone('skirtF', hips, [0, 0.04, 0.02]);
  const skirtB = rb.bone('skirtB', hips, [0, 0.04, -0.02]);
  const scab = rb.bone('scab', hips, [0.17 * bw, 0.07, -0.02]);
  for (const b of [hips, spine, chest, uaL, uaR]) b.rotation.order = 'YXZ';
  for (const b of [faL, faR]) b.rotation.order = 'XYZ';
  const hipY = P.hip, spineY = hipY + P.spine, chestY = spineY + P.chest, neckY = chestY + P.neck, headY = neckY + P.head;
  const shY = chestY + P.shY, legY = hipY + P.legY;
  const c0 = chestY + capeTop;
  const J: Joints = {
    hipY, spineY, chestY, neckY, headY,
    shX: sx, shY, elY: shY - P.ua, wrY: shY - P.ua - P.fa,
    legX: lx, legY, knY: legY - P.th, anY: legY - P.th - P.sn,
    capeY: [c0, c0 - 0.36, c0 - 0.7],
  };
  return { B: { hips, spine, chest, neck, head, jaw, uaL, faL, hdL, uaR, faR, hdR, thL, snL, ftL, thR, snR, ftR, cape0, cape1, cape2, skirtF, skirtB, scab }, J };
}

// ---------------------------------------------------------------- part assembly

export type WFn = (p: THREE.Vector3) => [THREE.Bone, THREE.Bone, number];
export interface AO extends XForm { surf?: SurfaceKind; mat?: THREE.Material; paint?: Paint }

export class Kit {
  private readonly inv: THREE.Matrix4;
  private readonly bi = new Map<THREE.Bone, number>();
  /** triangles added so far (budget checks) */
  tris = 0;
  constructor(readonly rb: RigBuilder, readonly B: Bones, readonly J: Joints, readonly P: Prop) {
    rb.root!.updateMatrixWorld(true);
    this.inv = B.hips.matrixWorld.clone().invert();
    rb.bones.forEach((b, i) => this.bi.set(b, i));
  }
  /** rigid part authored in the bone's local space */
  add(bone: THREE.Bone, geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, o: AO = {}): void {
    const g = colored(geo, color, 0, 1, o.surf ?? 'plain');
    xform(g, o);
    if (o.paint) paint(g, o.paint);
    if (bone === this.B.head || bone === this.B.jaw) {
      const k = this.P.headK;
      if (k !== 1) {
        if (bone === this.B.jaw) g.translate(0, 0.07, 0.02).scale(k, k, k).translate(0, -0.07, -0.02);
        else g.scale(k, k, k);
      }
    }
    this.tris += g.attributes.position.count / 3;
    this.rb.addColored(bone, g, o.mat ?? matStandard);
  }
  /** part authored in world rest space, linear-blend skinned between two bones by wf */
  addW(geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, wf: WFn, o: AO = {}): void {
    const g = colored(geo, color, 0, 1, o.surf ?? 'plain');
    xform(g, o);
    if (o.paint) paint(g, o.paint);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const n = pos.count;
    const si = new Uint16Array(n * 4), sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      _q.fromBufferAttribute(pos, i);
      const [a, b, w] = wf(_q);
      si[i * 4] = this.bi.get(a)!;
      si[i * 4 + 1] = this.bi.get(b)!;
      sw[i * 4] = 1 - w;
      sw[i * 4 + 1] = w;
    }
    g.applyMatrix4(this.inv);
    this.tris += n / 3;
    this.rb.addColored(this.B.hips, g, o.mat ?? matStandard);
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
  }
  /** thin sheet (indexed surface in rest space) as a closed two-sided shell: outside colour + darker lining */
  sheet(geo: THREE.BufferGeometry, color: number, wf: WFn, o: AO & { lining?: number; thick?: number; paintIn?: Paint } = {}): void {
    const inner = lining(geo, o.thick ?? 0.014);
    this.addW(geo, color, wf, o);
    this.addW(inner, o.lining ?? shade(color, 0.5), wf, { surf: o.surf, mat: o.mat, paint: o.paintIn });
  }
  wpos(b: THREE.Bone): THREE.Vector3 {
    return new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);
  }
}

export const rigid = (b: THREE.Bone): WFn => () => [b, b, 0];
export const yBlend = (up: THREE.Bone, lo: THREE.Bone, yHi: number, yLo: number): WFn => (p) => [up, lo, smoothstep(yHi, yLo, p.y)];
/** bends around a joint at height y (upper bone above, lower bone below) */
export const jointW = (up: THREE.Bone, lo: THREE.Bone, y: number, soft = 0.04): WFn => (p) => [up, lo, smoothstep(y + soft, y - soft, p.y)];
export const torsoW = (B: Bones, J: Joints): WFn => (p) =>
  p.y > (J.spineY + J.chestY) / 2
    ? [B.spine, B.chest, smoothstep(J.chestY - 0.07, J.chestY + 0.04, p.y)]
    : [B.hips, B.spine, smoothstep(J.spineY - 0.06, J.spineY + 0.04, p.y)];
export const neckW = (B: Bones, J: Joints): WFn => (p) =>
  p.y < J.neckY ? [B.chest, B.neck, smoothstep(J.neckY - 0.06, J.neckY, p.y)] : [B.neck, B.head, smoothstep(J.headY - 0.01, J.headY + 0.04, p.y)];
/** skirts: fixed at the belt, the front follows the forward thigh and the back the trailing one */
export const skirtW = (B: Bones, yTop: number, yBot: number): WFn => (p) => {
  const r = Math.hypot(p.x, p.z) || 1;
  const f = p.z / r;
  return [B.hips, f > 0 ? B.skirtF : B.skirtB, smoothstep(yTop, yBot, p.y) * smoothstep(0.15, 0.75, Math.abs(f))];
};
/** cloaks: pinned at the shoulders down to yPin, then swinging on the three cape links */
export const capeW = (B: Bones, J: Joints, yPin?: number): WFn => (p) => {
  const [c0, c1, c2] = J.capeY;
  const pin = yPin ?? c0 - 0.1;
  if (p.y >= pin) return [B.chest, B.cape0, 0];
  if (p.y >= c1) return [B.chest, B.cape0, smoothstep(pin, pin - 0.12, p.y)];
  if (p.y >= c2) return [B.cape0, B.cape1, smoothstep(c1 + 0.1, c1 - 0.1, p.y)];
  return [B.cape1, B.cape2, smoothstep(c2 + 0.1, c2 - 0.1, p.y)];
};

// ---------------------------------------------------------------- torso surface queries

export function ringAt(R: Ring[], y: number): { rx: number; zf: number; zb: number } {
  let i = 0;
  while (i < R.length - 2 && y > R[i + 1].y) i++;
  const a = R[i], b = R[i + 1];
  const t = Math.min(1, Math.max(0, (y - a.y) / (b.y - a.y)));
  return { rx: lerp(a.rx, b.rx, t), zf: lerp(a.zf, b.zf, t), zb: lerp(a.zb ?? a.zf, b.zb ?? b.zf, t) };
}
export function ringAtOff(R: Ring[], y: number, off: number, e = 0.8): Ring {
  const r = ringAt(R, y);
  return { y, rx: r.rx + off, zf: r.zf + off, zb: r.zb + off, e };
}
/** point on the torso surface at height y and azimuth a (0 = front), pushed out by off */
export function torsoPt(R: Ring[], y: number, a: number, off: number, out: THREE.Vector3, e = 0.8): THREE.Vector3 {
  const r = ringAt(R, y), s = Math.sin(a), c = Math.cos(a);
  return out.set((r.rx + off) * spow(s, e), y, ((c >= 0 ? r.zf : r.zb) + off) * spow(c, e));
}
/** z of the torso surface at (x, y), front or back */
export function torsoZ(R: Ring[], x: number, y: number, front: boolean, off = 0, e = 0.8): number {
  const r = ringAt(R, y);
  const t = Math.min(0.999, Math.abs(x) / (r.rx + off));
  const s = Math.pow(t, 1 / e);
  const z = ((front ? r.zf : r.zb) + off) * Math.pow(Math.sqrt(1 - s * s), e);
  return front ? z : -z;
}

export type { V3, XForm };
