// The body of a humanoid: the resolved look (every option decided), proportions, torso, head and
// face, hair and beard, arms, legs. Clothing layers, armour, headwear, cloaks and carried gear are
// in humanoid-outfit.ts; skeletons and other creatures in humanoid-undead.ts.
import * as THREE from 'three';
import { matEmissive } from './materials';
import { smoothstep, sweep, welded, type V3 } from './util';
import {
  PROP_HUMAN, TAU, band, chunk, clamp, clampLuma, ell, g3, grid, interp, jointW, lerp, lining, loft, loftZ, luma, mix, neckW, orient, paints,
  rigid, shade, torsoW, topLight,
  type HumanoidOptions, type Kit, type Outfit, type Paint, type Prop, type Ring, type RingZ, type WeaponKind,
} from './humanoid-kit';

// ---------------------------------------------------------------- the resolved look

export type Creature = 'human' | 'skeleton' | 'ghoul' | 'wraith';

/** Every decision about a character, made once from the options (explicit option > outfit preset > inferred from the rest). */
export interface Look {
  creature: Creature;
  outfit: Outfit | 'none';
  skin: number; hair: number; tunic: number; pants: number; boots: number; belt: number;
  cape: number | null;
  /** undyed cloth: shirts, wraps, bedrolls, aprons */
  linen: number;
  leather: number;
  metal: number;
  trim: number;
  glow: number | null;
  hairStyle: 'short' | 'long' | 'bald' | 'hood';
  beard: boolean;
  longBeard: boolean;
  armor: 'cloth' | 'leather' | 'chain' | 'plate';
  helmet: 'none' | 'hood' | 'helm' | 'greathelm' | 'crown';
  robe: boolean;
  scale: number;
  bulk: number;
  cloak: 'none' | 'half' | 'full' | 'tattered' | 'royal';
  hood: 'up' | 'down' | 'none';
  hat: 'none' | 'straw' | 'cap' | 'coif' | 'kerchief' | 'kettle';
  apron: number | null;
  pack: 'none' | 'bedroll' | 'satchel' | 'basket' | 'quiver';
  scabbard: boolean;
  mask: 'none' | 'cloth' | 'bone';
  sleeves: 'long' | 'rolled' | 'wrapped';
  stoop: number;
  variant: 'soldier' | 'archer' | 'champion' | 'guardian';
  seed: number;
  /** softer, slighter build (long hair, no beard) */
  soft: number;
  child: boolean;
  /** touched by the void: glowing eyes on a living or armoured body */
  hollow: boolean;
  /** crowned and armoured: the royal regalia */
  regal: boolean;
  weapon: WeaponKind;
  lantern: boolean;
  /** a lit lamp in the left hand */
  lamp: boolean;
  /** 'heavy' is an overhead slam instead of the spinning cut (set by the rig) */
  slam: boolean;
}

const DEF = {
  skin: 0xc69c7e, hair: 0x3b2a1d, tunic: 0x6e3a2c, pants: 0x4a4036, boots: 0x3a2a1f, belt: 0x2b1e16,
};
export const STEEL_WORN = 0x8b9197;
export const STEEL_HOLLOW = 0x4c4a58;
export const GOLD_TARNISHED = 0xa8873c;
export const LINEN = 0xc6bb9d;
export const BONE = 0xcbbf9f;

type Preset = Partial<Pick<Look, 'cloak' | 'hood' | 'hat' | 'pack' | 'scabbard' | 'mask' | 'sleeves' | 'stoop' | 'lantern'>> & { apron?: 'leather' | 'linen' };
const OUTFITS: Record<Outfit, Preset> = {
  wanderer: { pack: 'bedroll', scabbard: true, sleeves: 'wrapped', hood: 'up' },
  elder: { stoop: 0.55, cloak: 'full', hood: 'down' },
  smith: { apron: 'leather', sleeves: 'rolled', hood: 'none' },
  herbalist: { pack: 'basket', hat: 'kerchief', hood: 'down' },
  hunter: { hat: 'cap', pack: 'quiver', cloak: 'half', hood: 'down' },
  guard: { hat: 'kettle', scabbard: true },
  innkeeper: { apron: 'linen', sleeves: 'rolled' },
  peasant: {},
  child: {},
  bandit: { mask: 'cloth', scabbard: true },
  noble: { cloak: 'full', hood: 'none' },
  monk: { hood: 'down', stoop: 0.15 },
  gravedigger: { hood: 'up', stoop: 0.3, lantern: true },
  merchant: { hat: 'cap', pack: 'satchel' },
};

export function resolveLook(o: HumanoidOptions, weapon: WeaponKind, creature: Creature = 'human', variantOverride?: Look['variant']): Look {
  const skeleton = !!o.skeleton || creature === 'skeleton';
  if (skeleton) creature = 'skeleton';
  const armor = o.armor ?? 'cloth';
  const helmet = o.helmet ?? 'none';
  const hairStyle = o.hairStyle ?? 'short';
  const robe = !!o.robe;
  const beard = !!o.beard;
  const scale = o.scale ?? 1;
  const glow = o.glowEyes ?? null;
  const cape = o.cape ?? null;
  const soft = creature === 'human' && hairStyle === 'long' && !beard ? 1 : 0;
  const child = scale < 0.8 && creature === 'human';
  const hollow = glow != null && creature === 'human';
  const regal = helmet === 'crown' && armor === 'plate';
  // outfit: given, or read from the legacy options
  let outfit: Outfit | 'none' = o.outfit ?? 'none';
  if (outfit === 'none' && creature === 'human') {
    if (child) outfit = 'child';
    else if (hairStyle === 'hood' && helmet === 'hood') outfit = 'bandit';
    else if (cape != null && !robe && armor !== 'plate' && !hollow) outfit = soft ? 'herbalist' : 'wanderer';
  }
  const pre: Preset = outfit === 'none' ? {} : OUTFITS[outfit];
  // an inferred herbalist keeps only what the old look implied (a satchel), not the full preset
  const inferred = o.outfit == null;
  const tunic = clampLuma(o.tunic ?? DEF.tunic, 0.14, 0.62);
  const leatherBase = 0x4a3220;
  const hoodUp = helmet === 'hood' || (hairStyle === 'hood' && helmet === 'none');
  let hood: Look['hood'] = o.hood ?? (hoodUp ? 'up' : pre.hood ?? (cape != null && helmet === 'none' && armor !== 'plate' && creature === 'human' ? 'down' : 'none'));
  if (helmet === 'helm' || helmet === 'greathelm' || helmet === 'crown') hood = o.hood === 'down' ? 'down' : 'none';
  let cloak: Look['cloak'] = 'none';
  if (cape != null) {
    cloak = o.cloak ?? pre.cloak ?? (regal ? 'royal' : skeleton || hollow ? 'tattered' : robe || armor === 'plate' ? 'full' : 'half');
  }
  const bow = weapon === 'bow';
  let pack: Look['pack'] = o.pack ?? (bow ? 'quiver' : inferred && outfit === 'herbalist' ? 'satchel' : pre.pack ?? 'none');
  if (creature !== 'human' && o.pack == null) pack = bow ? 'quiver' : 'none';
  const bladed = weapon === 'sword' || weapon === 'dagger' || weapon === 'none' || weapon === 'bow' || weapon === 'torch';
  const scabbard = o.scabbard ?? (!!pre.scabbard && bladed && !robe);
  const mask: Look['mask'] = o.mask === true ? 'cloth' : o.mask === false ? 'none' : o.mask ?? pre.mask ?? 'none';
  const apronKind = inferred ? undefined : pre.apron;
  const apron = o.apron !== undefined ? o.apron : apronKind === 'leather' ? 0x3a2a20 : apronKind === 'linen' ? shade(LINEN, 0.95) : null;
  return {
    creature, outfit,
    skin: o.skin ?? DEF.skin,
    hair: o.hair ?? DEF.hair,
    tunic,
    pants: clampLuma(o.pants ?? DEF.pants, 0.2, 0.5),
    boots: clampLuma(o.boots ?? DEF.boots, 0.12, 0.4),
    belt: clampLuma(o.belt ?? DEF.belt, 0.06, 0.4),
    cape: cape == null ? null : clampLuma(cape, 0.13, 0.6),
    linen: LINEN,
    leather: mix(leatherBase, o.belt ?? DEF.belt, 0.35),
    metal: o.metal ?? (hollow || regal ? STEEL_HOLLOW : skeleton ? 0x73665c : STEEL_WORN),
    trim: o.trim ?? GOLD_TARNISHED,
    glow,
    hairStyle, beard,
    longBeard: beard && (regal || outfit === 'elder' || outfit === 'monk'),
    armor, helmet, robe, scale,
    bulk: clamp(o.bulk ?? 1, 0.75, 1.5),
    cloak, hood,
    hat: helmet === 'none' && hood !== 'up' ? o.hat ?? (inferred ? 'none' : pre.hat ?? 'none') : 'none',
    apron, pack, scabbard, mask,
    sleeves: (inferred && outfit !== 'wanderer' ? undefined : pre.sleeves) ?? 'long',
    stoop: clamp(o.stoop ?? (inferred ? 0 : pre.stoop ?? 0), 0, 1),
    variant: variantOverride ?? o.variant ?? (bow ? 'archer' : 'soldier'),
    seed: o.seed ?? 0,
    soft, child, hollow, regal, weapon,
    lantern: !inferred && !!pre.lantern,
    lamp: !!o.lamp,
    slam: false,
  };
}

/** Does a weapon change alter the body (quiver, scabbard)? Compared before rebuilding. */
export function gearKey(L: Look): string {
  return `${L.pack}|${L.scabbard ? (L.weapon === 'dagger' ? 'short' : 'long') : ''}|${L.variant}`;
}

export function propFor(L: Look): Prop {
  const p: Prop = { ...PROP_HUMAN };
  if (L.child) {
    // a child is not a small adult: big head, short legs, small hands
    p.headK = 1.22; p.th = 0.36; p.sn = 0.33; p.hip = 0.82; p.neck = 0.23; p.shX = 0.2; p.limbK = 0.92;
  } else if (L.soft) {
    p.shX = 0.205; p.handK = 0.9; p.limbK = 0.9; p.footK = 0.92;
  }
  if (L.creature === 'skeleton') { p.headK = 1.06; p.handK = 1.1; }
  if (L.creature === 'ghoul') {
    p.hip = 0.84; p.th = 0.38; p.sn = 0.37; p.ua = 0.33; p.fa = 0.32; p.handK = 1.35; p.shX = 0.215; p.neck = 0.24; p.headK = 1.05; p.footK = 1.15; p.limbK = 0.82;
  }
  if (L.creature === 'wraith') { p.ua = 0.3; p.fa = 0.3; p.handK = 1.25; p.shX = 0.21; }
  if (L.variant === 'guardian') { p.shX = 0.26; p.headK = 1.0; p.handK = 1.2; p.footK = 1.15; }
  if (L.regal) { p.shX = 0.24; }
  return p;
}

// ---------------------------------------------------------------- body frame shared by the builders

/** Maps heights of the default figure onto this figure's joints, so parts are authored once. */
export class Frame {
  readonly bw: number;
  readonly lk: number;
  /** torso rings (rest space) */
  readonly R: Ring[];
  private readonly tTab: [number, number][];
  private readonly aTab: [number, number][];
  private readonly lTab: [number, number][];
  constructor(readonly K: Kit, readonly L: Look) {
    const J = K.J;
    this.bw = L.bulk;
    this.lk = (0.82 + 0.18 * L.bulk) * K.P.limbK;
    const D = PROP_HUMAN;
    const hip = D.hip, sp = hip + D.spine, ch = sp + D.chest, nk = ch + D.neck, hd = nk + D.head;
    this.tTab = [[0, 0], [hip - 0.14, J.hipY - 0.14], [hip, J.hipY], [sp, J.spineY], [ch, J.chestY], [nk, J.neckY], [hd, J.headY], [hd + 1, J.headY + 1]];
    const sh = ch + D.shY;
    this.aTab = [[sh - D.ua - D.fa - 1, J.wrY - 1], [sh - D.ua - D.fa, J.wrY], [sh - D.ua, J.elY], [sh, J.shY], [sh + 1, J.shY + 1]];
    const lg = hip + D.legY;
    this.lTab = [[0, 0], [lg - D.th - D.sn, J.anY], [lg - D.th, J.knY], [lg, J.legY], [lg + 1, J.legY + 1]];
    this.R = torsoRings(this);
  }
  /** torso height */
  ty = (y: number): number => interp(this.tTab, y);
  /** arm height (arm hanging) */
  ay = (y: number): number => interp(this.aTab, y);
  /** leg height */
  ly = (y: number): number => interp(this.lTab, y);
}

const TORSO: [number, number, number, number][] = [
  // y, half width, front depth, back depth
  [0.78, 0.1, 0.08, 0.085],
  [0.84, 0.165, 0.105, 0.115],
  [0.9, 0.178, 0.114, 0.126],
  [0.97, 0.166, 0.108, 0.112],
  [1.03, 0.15, 0.104, 0.098],
  [1.1, 0.16, 0.112, 0.102],
  [1.18, 0.182, 0.126, 0.112],
  [1.26, 0.205, 0.138, 0.122],
  [1.33, 0.218, 0.138, 0.126],
  [1.385, 0.212, 0.12, 0.12],
  [1.425, 0.165, 0.096, 0.102],
  [1.46, 0.095, 0.07, 0.08],
];

function torsoRings(F: Frame): Ring[] {
  const { bw, L } = F;
  const sf = L.soft;
  const belly = Math.max(0, bw - 1.1) * 0.34;
  return TORSO.map(([y, rx, zf, zb]) => {
    const g = Math.exp(-(((y - 1.06) / 0.13) ** 2));
    let wx = rx * (y > 1.44 ? 0.85 + 0.15 * bw : bw);
    let f = zf * (0.86 + 0.14 * bw), b = zb * (0.9 + 0.1 * bw);
    if (sf) {
      // slighter shoulders and waist, fuller hips
      wx *= y >= 1.2 ? 0.9 : y > 1.0 ? 0.88 : 1.02;
      if (y > 1.2 && y < 1.36) f += 0.014;
    }
    if (L.child) { wx *= y > 1.2 ? 0.9 : 1.0; }
    if (L.creature === 'ghoul') {
      // starved: sunken belly, sharp ribcage, hunched shoulders
      wx *= y > 1.15 ? 0.92 : y > 0.95 ? 0.72 : 0.86;
      f *= y > 1.15 ? 1.0 : y > 0.95 ? 0.6 : 0.85;
      b *= y > 1.2 ? 1.25 : 0.9;
    }
    return { y: F.ty(y), rx: wx + belly * 0.5 * g, zf: f + belly * g, zb: b, e: 0.8 };
  });
}

// arm and leg radius by height (default figure)
export const ARM: [number, number][] = [[1.45, 0.05], [1.405, 0.073], [1.33, 0.078], [1.24, 0.066], [1.15, 0.058], [1.1, 0.057], [1.04, 0.064], [0.95, 0.056], [0.87, 0.047]];
export const LEG: [number, number][] = [[0.95, 0.094], [0.84, 0.1], [0.72, 0.092], [0.58, 0.078], [0.49, 0.071], [0.45, 0.072], [0.36, 0.077], [0.24, 0.063], [0.13, 0.053], [0.09, 0.05]];

/** rings of a limb tube between two heights of the default figure; `map` places them on this figure */
export function limbRings(tab: [number, number][], x: number, yTop: number, yBot: number, off: number, k: number, map: (y: number) => number, o: { calf?: boolean; e?: number; z?: number } = {}): Ring[] {
  const ys = [yTop, ...tab.map((t) => t[0]).filter((y) => y < yTop - 0.02 && y > yBot + 0.02), yBot];
  return ys.map((y) => {
    const r = interp(tab, y) * k + off;
    const cz = o.calf && y < 0.44 && y > 0.18 ? 1.14 : 1;
    return { y: map(y), x, z: o.z ?? 0, rx: r * 0.96, zf: r * 1.02, zb: r * cz, e: o.e ?? 0.9 };
  });
}

// ---------------------------------------------------------------- head shape

const _hd = new THREE.Vector3();
const _hr = new THREE.Vector3();
/** The sculpted skull in head-bone space (pivot at the base of the skull, face towards +z). */
export class Head {
  readonly c = new THREE.Vector3(0, 0.142, 0.012);
  constructor(readonly rx = 0.117, readonly ry = 0.15, readonly rz = 0.132, readonly soft = 0) {}
  /** skull surface for a unit direction from the head centre */
  point(d: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
    const low = smoothstep(0.1, -0.95, d.y);
    let x = d.x * this.rx, z = d.z * this.rz;
    const y = d.y * this.ry;
    x *= 1 - (0.2 + 0.06 * this.soft) * Math.pow(low, 1.4); // jaw: square for men, tapered for women
    if (d.z > 0) z += 0.016 * low * d.z * (1 - 0.4 * this.soft); // chin forward
    else {
      z *= 1 - 0.3 * low; // tucked under-skull
      z -= 0.014 * smoothstep(-0.25, 0.5, d.y) * -d.z; // occipital bulge
    }
    z -= 0.012 * smoothstep(0.5, 1, d.z) * (1 - low); // flatter face plane
    out.set(this.c.x + x, this.c.y + y, this.c.z + z);
    const ax = Math.abs(d.x);
    let b = 0.008 * g3(ax, d.y, d.z, 0.6, -0.12, 0.76, 0.28); // cheekbones
    b -= 0.01 * g3(ax, d.y, d.z, 0.36, 0.06, 0.93, 0.2); // eye sockets
    b += 0.008 * g3(ax, d.y, d.z, 0.3, 0.26, 0.9, 0.22); // brow ridge
    b -= 0.005 * g3(ax, d.y, d.z, 0.88, 0.3, 0.32, 0.35); // temples
    b -= 0.006 * (1 - 0.5 * this.soft) * g3(ax, d.y, d.z, 0.55, -0.5, 0.65, 0.22); // hollow under the cheekbones
    return out.addScaledVector(d, b);
  }
  dir(phi: number, theta: number, out: THREE.Vector3): THREE.Vector3 {
    return out.set(Math.sin(theta) * Math.sin(phi), Math.cos(theta), Math.sin(theta) * Math.cos(phi));
  }
  /** surface point (phi: 0 = front, theta from the top) pushed out radially by off */
  shell(phi: number, theta: number, off: number, out: THREE.Vector3): THREE.Vector3 {
    this.point(this.dir(phi, theta, _hd), out);
    _hr.subVectors(out, this.c).normalize();
    return out.addScaledVector(_hr, off);
  }
  /** z of the face surface at (x, y) */
  faceZ(x: number, y: number): number {
    const d = new THREE.Vector3((x - this.c.x) / this.rx, (y - this.c.y) / this.ry, 0);
    const dn = new THREE.Vector3(), p = new THREE.Vector3();
    for (let k = 0; k < 6; k++) {
      d.z = Math.sqrt(Math.max(0.02, 1 - d.x * d.x - d.y * d.y));
      this.point(dn.copy(d).normalize(), p);
      d.x += (x - p.x) / this.rx;
      d.y += (y - p.y) / this.ry;
    }
    return p.z;
  }
}

/** hairline polar angle by |azimuth| (front 0 .. back PI), with sideburns in front of the ears */
const HAIRLINE: [number, number][] = [[0, 0.92], [0.55, 1.0], [0.95, 1.18], [1.2, 1.42], [1.35, 1.62], [1.5, 1.44], [1.72, 1.36], [1.95, 1.46], [2.3, 1.76], [2.7, 1.96], [Math.PI, 2.02]];
function hairline(phi: number): number {
  let a = Math.abs(Math.atan2(Math.sin(phi), Math.cos(phi)));
  if (a > Math.PI) a = Math.PI;
  return interp(HAIRLINE, a);
}

const _p = new THREE.Vector3();
const _q = new THREE.Vector3();

// ---------------------------------------------------------------- torso

export function buildTorso(F: Frame, color: number, surf: 'cloth' | 'leather' | 'skin' = 'cloth'): void {
  const { K, L } = F;
  const { B, J } = K;
  const tw = torsoW(B, J);
  const side = new THREE.Color(shade(color, 0.72));
  K.addW(loft(F.R, 12, { capBot: true, capTop: true }), color, tw, {
    surf,
    paint: (p, n, c) => {
      // baked form: lit chest and shoulders, dark flanks and waist
      c.multiplyScalar(0.84 + 0.2 * smoothstep(F.ty(0.98), F.ty(1.36), p.y) + 0.1 * n.y);
      c.lerp(side, 0.55 * smoothstep(0.55, 0.95, Math.abs(n.x)) * smoothstep(F.ty(1.36), F.ty(1.2), p.y));
    },
  });
  // neck
  if (L.creature !== 'ghoul') {
    const nk = 0.88 + 0.12 * F.bw;
    K.addW(loft([
      { y: F.ty(1.42), rx: 0.07 * nk, zf: 0.064, zb: 0.07, z: -0.008 },
      { y: F.ty(1.47), rx: 0.062 * nk, zf: 0.058, zb: 0.064, z: -0.004 },
      { y: F.ty(1.54), rx: 0.058 * nk, zf: 0.054, zb: 0.058 },
    ], 8), L.skin, neckW(B, J), { surf: 'skin', paint: (p, _n, c) => c.multiplyScalar(0.7 + 0.2 * smoothstep(F.ty(1.44), F.ty(1.54), p.y)) });
  }
}

// ---------------------------------------------------------------- head and face

export function buildFace(F: Frame, H: Head, o: { shadow?: number; noHair?: boolean; lowerHidden?: boolean } = {}): void {
  const { K, L } = F;
  const h = K.B.head;
  const sf = H.soft;
  const skin = L.skin;
  const shadow = o.shadow ?? 0;

  // skull
  const sph = welded(new THREE.SphereGeometry(1, 12, 9));
  const sp = sph.attributes.position as THREE.BufferAttribute;
  const d = new THREE.Vector3(), q = new THREE.Vector3();
  for (let i = 0; i < sp.count; i++) {
    d.fromBufferAttribute(sp, i).normalize();
    H.point(d, q);
    sp.setXYZ(i, q.x, q.y, q.z);
  }
  sph.computeVertexNormals();
  const stub = new THREE.Color(mix(skin, shade(L.hair, 0.6), 0.5));
  const dark = new THREE.Color(mix(shade(skin, 0.5), 0x3a1e1a, 0.35));
  const stubble = !sf && !L.beard && !L.child;
  K.add(h, sph, skin, {
    surf: 'skin',
    paint: (p, n, c) => {
      const front = smoothstep(0.03, 0.1, p.z);
      // hollow of the eyes and under the cheekbones
      const eye = Math.exp(-(((p.y - 0.152) / 0.03) ** 2)) * front * smoothstep(0.1, 0.02, Math.abs(Math.abs(p.x) - 0.046));
      c.lerp(dark, 0.5 * eye);
      c.lerp(dark, 0.22 * (1 - 0.6 * sf) * g3(Math.abs(p.x), p.y, p.z, 0.075, 0.075, 0.1, 0.035));
      if (stubble) c.lerp(stub, 0.5 * smoothstep(0.085, 0.045, p.y) * smoothstep(-0.02, 0.05, p.z));
      c.multiplyScalar(1 - 0.34 * smoothstep(0.035, -0.012, p.y) * smoothstep(0.12, 0.0, p.z)); // under the jaw
      c.multiplyScalar(1 + 0.12 * n.y);
      if (shadow) c.multiplyScalar(1 - shadow * smoothstep(0.07, 0.17, p.y));
    },
  });

  // ears
  for (const s of [-1, 1]) {
    K.add(h, ell(0.016, 0.036, 0.024, 6, 4), shade(skin, 0.86), { surf: 'skin', p: [s * (H.rx + 0.002), 0.135, -0.004], r: [0.1, s * 0.4, s * 0.12] });
  }

  // brow ridge, brows, eyes
  const browY = 0.178 + 0.004 * sf;
  const browCol = shade(L.hair, luma(L.hair) > 0.5 ? 0.6 : 0.8);
  for (const s of [-1, 1]) {
    const bp: V3[] = [];
    for (let k = 0; k <= 3; k++) {
      const t = k / 3;
      const x = s * (0.014 + 0.074 * t);
      const y = browY - 0.006 * (1 - t) * (1 - sf) + 0.006 * Math.sin(Math.PI * t) - 0.01 * t * t;
      bp.push([x, y, H.faceZ(x, y) + 0.008]);
    }
    K.add(h, sweep(bp, (t) => (sf ? 0.008 : 0.0125) * (1 - 0.35 * t), 5, { flat: [1, 0.8] }), browCol, { surf: 'hair' });
    // socket
    const ex = s * 0.046, ey = 0.15;
    const ez = H.faceZ(ex, ey);
    K.add(h, ell(0.03, 0.019, 0.01, 6, 4), dark.getHex(), { p: [ex, ey, ez - 0.003] });
    if (L.glow != null) {
      K.add(h, ell(0.02, 0.014, 0.01, 6, 4), 0xffffff, { p: [ex, ey, ez + 0.002], mat: glowMat(L.glow) });
    } else {
      K.add(h, ell(0.0175 + 0.002 * sf, 0.0115 + 0.002 * sf, 0.007, 6, 4), 0xd6cfc0, { p: [ex, ey - 0.001, ez + 0.0015], paint: (p, _n, c) => c.multiplyScalar(p.y > ey + 0.004 ? 0.6 : 1) });
      K.add(h, ell(0.0085, 0.0095, 0.005, 5, 4), 0x120c0a, { p: [ex + s * 0.001, ey - 0.001, ez + 0.006] });
    }
  }

  if (!o.lowerHidden) {
    // nose: a wedge with a lit bridge and a dark underside
    const nk = 1 - 0.22 * sf;
    const nz = H.faceZ(0, 0.115);
    K.add(h, chunk(0.046 * nk, 0.08, 0.05 * nk, 0.28, 0.5, 0.45), mix(skin, 0xb86a58, 0.1), {
      surf: 'skin', p: [0, 0.122, nz + 0.006], r: [-0.22, 0, 0],
      paint: (_pp, n, c) => c.multiplyScalar(n.y < -0.5 ? 0.6 : 1 + 0.1 * n.y),
    });
    // mouth
    const my = 0.063;
    const mz = H.faceZ(0, my);
    const lip = mix(shade(skin, 0.55), 0x7a2a26, 0.3 + 0.25 * sf);
    K.add(h, chunk(0.058 - 0.008 * sf, 0.014, 0.014, 0.3), lip, { p: [0, my, mz + 0.0005] });
    if (!sf && !L.child) {
      // chin block: a strong jaw
      K.add(h, ell(0.046, 0.03, 0.03, 6, 4), shade(skin, 0.97), { surf: 'skin', p: [0, 0.022, H.faceZ(0, 0.03) - 0.022] });
    }
  }
}

const glowCache = new Map<number, THREE.Material>();
/** one shared glowing material per colour */
export function glowMat(hex: number, intensity = 2.4): THREE.Material {
  const key = hex * 16 + Math.round(intensity * 2);
  let m = glowCache.get(key);
  if (!m) glowCache.set(key, (m = matEmissive(hex, intensity)));
  return m;
}

function hairShade(H: Head, f = 7, amount = 0.3): Paint {
  return (p, n, c) => {
    const phi = Math.atan2(p.x - H.c.x, p.z - H.c.z);
    const ridge = 0.5 + 0.5 * Math.sin(phi * f + (0.25 - p.y) * 14);
    c.multiplyScalar(1 - amount / 2 + amount * ridge + 0.14 * n.y);
  };
}

export function buildHair(F: Frame, H: Head, o: { under?: boolean } = {}): void {
  const { K, L } = F;
  const h = K.B.head;
  const hs = L.hairStyle;
  const col = L.hair;
  if (hs === 'hood') return;
  if (hs === 'bald') {
    // horseshoe fringe around the back and sides
    const g = welded(grid(12, 2, false, (u, v, out) => {
      const phi = 1.3 + u * (TAU - 2.6);
      const th = lerp(1.45, 2.0, v);
      const edge = Math.min(1, Math.min(u, 1 - u) * 6);
      H.shell(phi, th, (0.004 + 0.014 * Math.sin(Math.PI * v)) * edge, out);
    }));
    K.add(h, orient(g, H.c), col, { surf: 'hair', paint: hairShade(H, 11) });
    return;
  }
  const long = hs === 'long';
  // thick cap following the skull: chunky clumps, heavy on top
  if (!o.under) {
    const cap = welded(grid(14, 5, true, (u, v, out) => {
      const phi = u * TAU;
      const hl = hairline(phi) + (long ? 0.05 : 0);
      const th = v * hl;
      const front = Math.max(0, Math.cos(phi));
      const clump = 0.009 * Math.sin(phi * 5 + v * 3 + L.seed) * smoothstep(0.15, 0.6, v);
      const off = 0.006 + (0.03 + 0.012 * front + (long ? 0.004 : 0)) * (1 - Math.pow(v, 2.4)) + clump + 0.012 * smoothstep(0.75, 1, v) * (1 - front);
      H.shell(phi, th, off, out);
    }));
    K.add(h, orient(cap, H.c), col, { surf: 'hair', paint: hairShade(H) });
    // fringe: heavy locks over the forehead
    const locks: [number, number, number][] = long ? [[-0.5, -0.5, 1], [0.5, 0.5, 1]] : [[-0.42, 0.26, 1], [0.02, 0.3, 1.1], [0.46, 0.2, 0.9]];
    locks.forEach(([phi0, drift, k], i) => {
      const pts: V3[] = [];
      for (let j = 0; j <= 3; j++) {
        const t = j / 3;
        const phi = phi0 + drift * t;
        const th = lerp(0.3, hairline(phi) + 0.14, t);
        H.shell(phi, th, lerp(0.04, 0.012, t * t), _p);
        pts.push([_p.x, _p.y, _p.z]);
      }
      K.add(h, sweep(pts, (t) => (0.03 - 0.018 * t) * k, 5, { flat: [1, 0.55] }), shade(col, 1.06 + 0.06 * (i % 2)), { surf: 'hair' });
    });
    if (!long) {
      // ragged tufts at the nape and crown break the round outline
      const tufts: [number, number, number, number][] = [[Math.PI - 0.5, 1.75, 0.07, 0.028], [Math.PI + 0.45, 1.85, 0.06, 0.026], [Math.PI, 2.02, 0.075, 0.03], [Math.PI - 1.1, 1.5, 0.05, 0.022], [Math.PI + 1.15, 1.45, 0.05, 0.022], [2.6, 0.55, 0.05, 0.024]];
      for (const [phi, th, len, r] of tufts) {
        H.shell(phi, th, 0.012, _p);
        H.shell(phi, th + 0.2, 0.012 + len, _q);
        K.add(h, sweep([[_p.x, _p.y, _p.z], [lerp(_p.x, _q.x, 0.6), lerp(_p.y, _q.y, 0.6) + 0.006, lerp(_p.z, _q.z, 0.6)], [_q.x, _q.y - 0.012, _q.z]], [r, r * 0.8, r * 0.3], 5, { flat: [1, 0.6] }), shade(col, 0.92), { surf: 'hair' });
      }
    }
  }
  if (long) buildLongHair(F, H, !!o.under);
}

/** the mass of long hair down the back and the two locks in front of the shoulders */
function buildLongHair(F: Frame, H: Head, hoodOnly: boolean): void {
  const { K, L } = F;
  const h = K.B.head;
  const col = L.hair;
  if (!hoodOnly) {
    const curtain = welded(grid(10, 6, false, (u, v, out) => {
      const phi = 1.05 + u * (TAU - 2.1);
      const bk = -Math.cos(phi);
      if (v <= 0.34) {
        const t = v / 0.34;
        H.shell(phi, lerp(1.2, 2.0, t), lerp(0.02, 0.034, t), out);
      } else {
        const t = (v - 0.34) / 0.66;
        H.shell(phi, 2.0, 0.034, out);
        const len = lerp(0.16, 0.4, (bk + 1) / 2);
        _q.set(out.x - H.c.x, 0, out.z - H.c.z).normalize();
        const flare = (0.02 + 0.05 * Math.abs(Math.sin(phi))) * Math.sin(t * 2.2) + 0.012 * Math.sin(phi * 5 + L.seed) * t;
        out.addScaledVector(_q, flare);
        out.y -= t * len + (v > 0.99 ? 0.05 * (0.5 + 0.5 * Math.sin(phi * 7 + 1)) : 0);
        out.z -= 0.06 * t * Math.max(0, bk);
        out.x *= 1 - 0.18 * t * Math.max(0, bk);
      }
    }));
    const g = orient(curtain, H.c);
    K.add(h, g, col, { surf: 'hair', paint: paints(hairShade(H, 6, 0.34), (p, _n, c) => c.multiplyScalar(lerp(1.0, 0.78, smoothstep(0.02, -0.3, p.y)))) });
    K.add(h, flipCopy(g, 0.016), shade(col, 0.55), { surf: 'hair' });
  }
  for (const s of [-1, 1]) {
    const pts: V3[] = [];
    for (let k = 0; k <= 4; k++) {
      const t = k / 4;
      if (t <= 0.5) H.shell(s * lerp(0.95, 1.25, t * 2), lerp(1.2, 1.95, t * 2), 0.03, _p);
      else {
        H.shell(s * 1.25, 1.95, 0.03, _p);
        _p.y -= (t - 0.5) * 2 * 0.2;
        _p.x += s * (t - 0.5) * 0.05;
        _p.z += (t - 0.5) * 0.05;
      }
      pts.push([_p.x, _p.y, _p.z]);
    }
    K.add(h, sweep(pts, (t) => 0.03 - 0.016 * t * t, 5, { flat: [1, 0.6] }), shade(col, 1.05), { surf: 'hair', paint: (p, _n, c) => c.multiplyScalar(lerp(1, 0.8, smoothstep(0.05, -0.15, p.y))) });
  }
}

function flipCopy(g: THREE.BufferGeometry, thick: number): THREE.BufferGeometry {
  return lining(g, thick);
}

export function buildBeard(F: Frame, H: Head): void {
  const { K, L } = F;
  const h = K.B.head;
  const col = L.hair;
  const long = L.longBeard;
  // jaw mass from ear to ear, growing into a wedge under the chin
  const TOP: [number, number][] = [[0, 2.36], [0.35, 2.24], [0.6, 1.96], [1.1, 1.74], [1.45, 1.52], [1.8, 1.46]];
  const drop = long ? 0.2 : 0.075;
  const g = welded(grid(10, 4, false, (u, v, out) => {
    const phi = (u - 0.5) * 2 * 1.8;
    const ap = Math.abs(phi);
    const th = lerp(interp(TOP, ap), 3.02, v);
    const chin = Math.cos(Math.min(1.45, ap)) ** 2 * smoothstep(0.25, 1, v);
    const edge = smoothstep(1.8, 1.4, ap);
    const off = (0.008 + 0.03 * v * edge + 0.008 * edge) * (1 + 0.16 * Math.sin(phi * 7 + v * 3));
    H.shell(phi, th, off, out);
    out.y -= drop * chin;
    out.z += (long ? 0.03 : 0.022) * chin;
    if (long) out.x *= 1 - 0.45 * chin * smoothstep(0.5, 1, v);
  }));
  K.add(h, orient(g, H.c), col, { surf: 'hair', paint: paints(hairShade(H, 8, 0.3), (p, _n, c) => c.multiplyScalar(lerp(1.05, 0.78, smoothstep(0.03, -0.1, p.y)))) });
  // moustache: two heavy bars hiding the mouth corners
  for (const s of [-1, 1]) {
    const pts: V3[] = ([[s * 0.004, 0.083], [s * 0.026, 0.078], [s * 0.044, 0.06], [s * 0.05, 0.036]] as [number, number][]).map(([x, y]) => [x, y, H.faceZ(x, y) + 0.014 - Math.abs(x) * 0.1] as V3);
    K.add(h, sweep(pts, (t) => 0.0145 - 0.005 * t, 5, { flat: [0.8, 1] }), shade(col, 1.08), { surf: 'hair' });
  }
}

/** a skin head with whatever of the hair and beard the headwear leaves visible */
export function buildHead(F: Frame, H: Head): void {
  const { L } = F;
  const hooded = L.hood === 'up';
  const covered = hooded || L.helmet === 'helm' || L.hat === 'coif' || L.hat === 'kerchief' || L.hat === 'kettle' || L.hat === 'straw' || L.hat === 'cap';
  buildFace(F, H, { shadow: hooded ? 0.42 : L.helmet === 'helm' || L.hat === 'kettle' || L.hat === 'straw' ? 0.3 : 0, lowerHidden: L.mask !== 'none' });
  if (L.hairStyle !== 'hood') buildHair(F, H, { under: covered });
  if (L.beard && L.mask === 'none') buildBeard(F, H);
}

// ---------------------------------------------------------------- hands

/** A big mitten of a fist closed around the grip axis (z, through y = −0.065), with a thumb. */
export function buildHand(F: Frame, hd: THREE.Bone, side: number, col: number, o: { mat?: THREE.Material; surf?: 'skin' | 'leather' | 'metal' | 'bone'; open?: boolean } = {}): void {
  const { K } = F;
  const k = K.P.handK;
  const ix = -side; // towards the body
  const ao = { surf: o.surf ?? 'skin', mat: o.mat } as const;
  // palm and curled fingers as one faceted block
  K.add(hd, chunk(0.07 * k, 0.115 * k, 0.11 * k, 0.26, 0.9, 0.86), col, { ...ao, p: [side * 0.004, -0.062 * k, 0.006], paint: (p, n, c) => c.multiplyScalar(1 + 0.14 * n.y - 0.14 * smoothstep(-0.07 * k, -0.115 * k, p.y)) });
  // knuckle line and thumb
  K.add(hd, chunk(0.03 * k, 0.05 * k, 0.1 * k, 0.3), shade(col, 0.88), { ...ao, p: [side * 0.036 * k, -0.085 * k, 0.008] });
  K.add(hd, chunk(0.036 * k, 0.07 * k, 0.04 * k, 0.3), shade(col, 0.95), { ...ao, p: [ix * 0.022 * k, -0.05 * k, 0.062 * k], r: [0.5, 0, 0] });
}

// ---------------------------------------------------------------- arms

export interface ArmStyle {
  /** sleeve colour and surface on the upper arm */
  upper: number; upperSurf?: 'cloth' | 'leather' | 'skin' | 'metal';
  /** forearm: sleeve, bare skin or wrapped */
  fore: number; foreSurf?: 'cloth' | 'leather' | 'skin';
  /** rolled cuff above the elbow (bare forearm) */
  rolled?: boolean;
  /** cuff colour at the wrist */
  cuff?: number | null;
  /** linen wraps over the forearm */
  wraps?: number | null;
  /** hands */
  hand: number; handSurf?: 'skin' | 'leather' | 'metal'; handMat?: THREE.Material;
  /** extra thickness of the sleeves */
  puff?: number;
  upperMat?: THREE.Material;
}

export function buildArms(F: Frame, st: ArmStyle): void {
  const { K } = F;
  const { B, J } = K;
  const lk = F.lk;
  for (const side of [1, -1]) {
    const ua = side > 0 ? B.uaL : B.uaR;
    const fa = side > 0 ? B.faL : B.faR;
    const hd = side > 0 ? B.hdL : B.hdR;
    const x = side * J.shX;
    const elbow = jointW(ua, fa, J.elY, 0.045);
    const puff = st.puff ?? 0.008;
    // upper arm: shoulder cap to the elbow
    K.addW(loft(limbRings(ARM, x, 1.45, st.rolled ? 1.16 : 1.1, puff, lk, F.ay), 8, { capTop: true }), st.upper, st.rolled ? rigid(ua) : elbow, {
      surf: st.upperSurf ?? 'cloth', mat: st.upperMat,
      paint: (p, n, c) => c.multiplyScalar(0.86 + 0.2 * smoothstep(F.ay(1.2), F.ay(1.42), p.y) + 0.08 * n.y),
    });
    if (st.rolled) {
      K.addW(band(x, 0, F.ay(1.14), F.ay(1.19), interp(ARM, 1.16) * lk + 0.02, interp(ARM, 1.16) * lk + 0.022, interp(ARM, 1.16) * lk + 0.022, 8, 0.008), shade(st.upper, 1.18), rigid(ua), { surf: 'cloth' });
    }
    // forearm
    const foreTop = st.rolled ? 1.17 : 1.1;
    const fo = st.rolled ? 0 : puff;
    K.addW(loft(limbRings(ARM, x, foreTop, 0.87, fo, lk, F.ay), 8, { capBot: true }), st.fore, st.rolled ? elbow : elbow, {
      surf: st.foreSurf ?? 'cloth',
      paint: (p, n, c) => c.multiplyScalar(0.84 + 0.18 * smoothstep(F.ay(0.88), F.ay(1.08), p.y) + 0.08 * n.y),
    });
    if (st.wraps != null) {
      // linen strips wound round the forearm: alternating light and shadowed turns
      for (let i = 0; i < 3; i++) {
        const y = 0.905 + i * 0.055;
        const r = interp(ARM, y) * lk + puff + 0.008;
        K.addW(band(x, 0, F.ay(y - 0.022), F.ay(y + 0.022), r * 0.96, r * 1.02, r, 8, 0.004), shade(st.wraps, i % 2 ? 0.8 : 1), rigid(fa), { surf: 'cloth' });
      }
    }
    if (st.cuff != null) {
      const r = interp(ARM, 0.89) * lk + puff + 0.012;
      K.addW(band(x, 0, F.ay(0.868), F.ay(0.915), r * 0.96, r * 1.02, r, 8, 0.004), st.cuff, rigid(fa), { surf: 'cloth' });
    }
    buildHand(F, hd, side, st.hand, { surf: st.handSurf ?? 'skin', mat: st.handMat });
  }
}

// ---------------------------------------------------------------- legs and feet

function footRings(off: number, k: number): RingZ[] {
  return [
    { z: -0.085 * k, y: -0.04, rx: (0.04 + off) * k, yt: 0.04 + off, yb: 0.035, e: 0.8 },
    { z: -0.045 * k, y: -0.03, rx: (0.052 + off) * k, yt: 0.058 + off, yb: 0.045, e: 0.8 },
    { z: 0.03 * k, y: -0.03, rx: (0.057 + off) * k, yt: 0.056 + off, yb: 0.045, e: 0.8 },
    { z: 0.1 * k, y: -0.045, rx: (0.062 + off) * k, yt: 0.04 + off, yb: 0.03, e: 0.75 },
    { z: 0.165 * k, y: -0.052, rx: (0.06 + off) * k, yt: 0.032 + off, yb: 0.023, e: 0.75 },
    { z: 0.215 * k, y: -0.056, rx: (0.045 + off) * k, yt: 0.024 + off, yb: 0.019, e: 0.8 },
  ];
}

export interface LegStyle {
  pants: number; pantsSurf?: 'cloth' | 'leather' | 'skin';
  boots: number;
  /** fold-over cuff colour at the top of the boot; null = plain shaft */
  cuff?: number | null;
  /** height of the boot shaft (default figure), 0 = shoes */
  bootTop?: number;
  /** knee patch / guard colour */
  knee?: number | null;
  /** strap round the ankle */
  strap?: number | null;
  /** only the feet (long robes) */
  feetOnly?: boolean;
  bare?: boolean;
}

export function buildLegs(F: Frame, st: LegStyle): void {
  const { K } = F;
  const { B, J } = K;
  const lk = F.lk;
  const fk = K.P.footK;
  const bootTop = st.bootTop ?? 0.39;
  for (const side of [1, -1]) {
    const th = side > 0 ? B.thL : B.thR;
    const sn = side > 0 ? B.snL : B.snR;
    const ft = side > 0 ? B.ftL : B.ftR;
    const x = side * J.legX;
    const r = (y: number) => interp(LEG, y) * lk;
    if (!st.feetOnly) {
      K.addW(loft(limbRings(LEG, x, 0.95, st.bare ? 0.1 : Math.max(0.12, bootTop - 0.04), 0.004, lk, F.ly, { calf: true }), 8, { capTop: true }), st.pants, jointW(th, sn, J.knY, 0.05), {
        surf: st.pantsSurf ?? 'cloth',
        paint: (p, n, c) => {
          // lit thigh fronts, dark inner legs and knee folds
          c.multiplyScalar(0.8 + 0.2 * smoothstep(F.ly(0.5), F.ly(0.86), p.y) + 0.1 * n.y);
          c.multiplyScalar(1 - 0.22 * smoothstep(0.3, 0.9, -side * n.x));
        },
      });
      if (st.knee != null) {
        K.add(sn, ell(0.062 * lk, 0.07, 0.04, 6, 4), st.knee, { surf: 'leather', p: [0, 0.012, 0.052 * lk], paint: topLight(0.3) });
      }
    }
    if (st.bare) {
      // bare foot: a flat wedge with a heel
      K.add(ft, loftZ(footRings(-0.006, fk * 0.95), 7, { capBot: true, capTop: true }), st.pants, { surf: 'skin', paint: topLight(0.2) });
      continue;
    }
    const bc = st.boots;
    if (bootTop > 0.14 && !st.feetOnly) {
      K.addW(loft(limbRings(LEG, x, bootTop, 0.07, 0.014, lk, F.ly, { calf: true }), 8), bc, rigid(sn), { surf: 'leather', paint: (p, n, c) => c.multiplyScalar(0.82 + 0.2 * smoothstep(F.ly(0.1), F.ly(0.36), p.y) + 0.1 * n.y) });
      if (st.cuff != null) {
        const cr = r(bootTop) + 0.03;
        K.addW(loft([
          { y: F.ly(bootTop - 0.075), x, rx: cr * 0.93, zf: cr * 0.98, zb: cr * 1.06, e: 0.9 },
          { y: F.ly(bootTop - 0.03), x, rx: cr * 1.03, zf: cr * 1.08, zb: cr * 1.16, e: 0.9 },
          { y: F.ly(bootTop + 0.018), x, rx: cr * 1.0, zf: cr * 1.05, zb: cr * 1.13, e: 0.9 },
          { y: F.ly(bootTop + 0.022), x, rx: cr * 0.8, zf: cr * 0.85, zb: cr * 0.9, e: 0.9 },
        ], 8), st.cuff, rigid(sn), { surf: 'leather', paint: topLight(0.25) });
      }
    }
    if (st.strap != null) {
      const sr = r(0.17) + 0.022;
      K.addW(band(x, 0, F.ly(0.15), F.ly(0.195), sr * 0.96, sr * 1.04, sr * 1.12, 8, 0.003), st.strap, rigid(sn), { surf: 'leather' });
    }
    // foot with a sole
    K.add(ft, loftZ(footRings(0.004, fk), 7, { capBot: true, capTop: true }), bc, { surf: 'leather', paint: (p, n, c) => c.multiplyScalar(0.84 + 0.26 * Math.max(0, n.y) + 0.12 * smoothstep(0.1, 0.2, p.z)) });
    K.add(ft, loftZ([
      { z: -0.092 * fk, y: -0.076, rx: 0.045 * fk, yt: 0.012, e: 0.6 },
      { z: 0.03 * fk, y: -0.078, rx: 0.064 * fk, yt: 0.011, e: 0.6 },
      { z: 0.17 * fk, y: -0.077, rx: 0.066 * fk, yt: 0.011, e: 0.6 },
      { z: 0.225 * fk, y: -0.075, rx: 0.046 * fk, yt: 0.011, e: 0.6 },
    ], 6, { capBot: true, capTop: true }), shade(bc, 0.5), { surf: 'leather' });
  }
}

export { hairShade, hairline };
