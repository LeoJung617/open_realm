// Trees, undergrowth and rocks of the open world.
//
// Placement gives each region its mood (deep close forest, rotten bog, wind-bitten highlands, dry
// meadow with bramble, bleak castle hill) and turns everything black and leafless where the Hollow
// has taken hold (blightAt). Roads, named places, points of interest and buildings stay clear.
//
// Drawing: the world is cut into chunks. Every tree is drawn by exactly one mesh: full detail near
// the camera, a cheaper twin in the middle distance, a few triangles far away. Which one is decided
// per tree on the CPU whenever the camera has moved a few metres (never per frame). Small plants
// (ferns, flowers, mushrooms, reeds) only exist close to the camera and are made on demand.
import * as THREE from 'three';
import { createNatureSet, TREE_KINDS, type NatureKind } from '../models/nature';
import { applySurfaceShader } from '../models/materials';
import { groundHeight, regionMasks, roadDistance, poiDistance, makeNoise2D, LOCATIONS, PLAYABLE_HALF, WORLD_HALF } from '../logic/world';
import { hash2 } from './util';
import { DIG_SITES, LORE_STONES, SHRINES } from '../data/secrets';
import { addCircle, queryNear, removeCollider, type Collider } from '../game/collision';

// ------------------------------------------------------------------ shared with the grass
/** Direction the wind blows towards, in (x, z). Clouds drift the same way. */
export const WIND_DIR: readonly [number, number] = [0.948, 0.318];
/** The wanderer's position (chest height). Plants between it and the camera open up around it. */
export const vegFocus = new THREE.Vector3(1e5, 0, 0);

// ------------------------------------------------------------------ the Hollow
const nB1 = makeNoise2D(7411);
const nB2 = makeNoise2D(2963);
const nB3 = makeNoise2D(5527);
function sstep(a: number, b: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}
/** Cursed places: full blight inside r0, none beyond r1 (metres). */
const BLIGHT_SITES: { x: number; z: number; r0: number; r1: number }[] = [
  { x: -540, z: 40, r0: 30, r1: 92 },    // wolf den
  { x: 530, z: 110, r0: 22, r1: 74 },    // witch hut
  { x: 430, z: -470, r0: 38, r1: 108 },  // frost ruins
  { x: 0, z: -545, r0: 105, r1: 185 },   // castle gate and keep
];
/**
 * How strongly the Hollow holds a spot: 0 = untouched, 1 = dead ground. Zones around the cursed
 * places with ragged edges, plus thin veins creeping across the rest of the land (none near Ashford).
 * Pure function of (x, z); terrain and effects may use it too.
 */
export function blightAt(x: number, z: number): number {
  let b = 0;
  const warp = nB1(x * 0.021, z * 0.021) * 13 + nB2(x * 0.075, z * 0.075) * 5;
  for (const s of BLIGHT_SITES) {
    const d = Math.hypot(x - s.x, z - s.z);
    if (d > s.r1 + 20) continue;
    const v = 1 - sstep(s.r0, s.r1, d + warp);
    if (v > b) b = v;
  }
  if (b > 0.98) return 1;
  // veins: the zero line of a slow noise, broken up by a second one
  const dAsh = Math.hypot(x, z - 320);
  if (dAsh > 190 && Math.abs(x) < WORLD_HALF && Math.abs(z) < WORLD_HALF) {
    const ridge = 1 - Math.abs(nB3(x * 0.0043 + 3.1, z * 0.0043 - 1.7));
    if (ridge > 0.94) {
      const gate = sstep(-0.05, 0.4, nB2(x * 0.0021 + 9, z * 0.0021)) * sstep(190, 300, dAsh);
      const v = sstep(0.945, 0.985, ridge) * gate * 0.85;
      if (v > b) b = v;
    }
  }
  return b;
}

// ------------------------------------------------------------------ material
export interface TreeUniforms {
  uTime: { value: number };
  uWind: { value: number };
  uWindDir: { value: THREE.Vector2 };
  /** brightness of the glowing parts (violet veins, bog mushrooms) */
  uGlow: { value: number };
  /** x, y: plants shrink into the ground between these distances (m); z: scale of the outline weight */
  uFade: { value: THREE.Vector3 };
  /** x, y: fragments closer to the camera than this fade out (m); z: radius of the porthole (tan of the angle) */
  uNear: { value: THREE.Vector3 };
  uFocus: { value: THREE.Vector3 };
  uFocusOn: { value: number };
}

const VEG_VERT_PARS = /* glsl */ `
attribute vec3 veg;
uniform float uTime; uniform float uWind; uniform vec2 uWindDir; uniform vec3 uFade;
varying vec3 vVeg;
`;
const VEG_VERT = /* glsl */ `
#ifdef USE_INSTANCING
  mat4 vgM = modelMatrix * instanceMatrix;
#else
  mat4 vgM = modelMatrix;
#endif
vec3 vgO = vgM[3].xyz;
// small plants sink into the ground before their draw distance ends, so nothing pops
transformed *= 1.0 - smoothstep(uFade.x, uFade.y, distance(vgO, cameraPosition));
// wind: the whole plant leans in slow gusts, leaf masses flutter together (low spatial frequency)
float vgPh = vgO.x * 0.11 + vgO.z * 0.13;
float vgGust = sin(uTime * 0.7 + vgPh) * 0.6 + sin(uTime * 1.7 + vgPh * 1.9) * 0.3 + 0.35;
float vgFlut = sin(uTime * 3.1 + position.y * 1.3 + position.x * 0.9 + vgPh * 3.0);
vec3 vgW = vec3(uWindDir.x, 0.0, uWindDir.y) * ((vgGust * 0.2 + vgFlut * 0.03) * uWind * veg.x);
vgW.y -= abs(vgGust) * 0.035 * uWind * veg.x;
transformed += (transpose(mat3(vgM)) * vgW) / max(dot(vgM[0].xyz, vgM[0].xyz), 1e-6);
vVeg = veg;
`;
const VEG_FRAG_PARS = /* glsl */ `
uniform float uTime; uniform float uGlow; uniform vec3 uFade; uniform vec3 uNear; uniform vec3 uFocus; uniform float uFocusOn;
varying vec3 vVeg;
float vgSolid = 1.0;
float vgBayer(vec2 p) {
  const float B[16] = float[16](0.0, 8.0, 2.0, 10.0, 12.0, 4.0, 14.0, 6.0, 3.0, 11.0, 1.0, 9.0, 15.0, 7.0, 13.0, 5.0);
  ivec2 i = ivec2(mod(floor(p), 4.0));
  return (B[i.y * 4 + i.x] + 0.5) / 16.0;
}
`;
const VEG_FRAG_CUT = /* glsl */ `
{
  // right in front of the camera: screen-door fade, so a crown never fills the view
  float vgKeep = smoothstep(uNear.x, uNear.y, length(vViewPosition));
  // the porthole: whatever stands between the camera and the wanderer opens up around them
  vec3 vgF = (viewMatrix * vec4(uFocus, 1.0)).xyz;
  vec3 vgP = -vViewPosition;
  float vgFront = smoothstep(0.4, 1.4, vgP.z - vgF.z);
  vec2 vgD = (vgP.xy / max(-vgP.z, 0.05) - vgF.xy / max(-vgF.z, 0.05)) * vec2(1.0, 0.78);
  float vgHole = (1.0 - smoothstep(uNear.z * 0.5, uNear.z, length(vgD))) * vgFront * uFocusOn;
  vgKeep = min(vgKeep, 1.0 - vgHole * 0.94);
  if (vgKeep < vgBayer(gl_FragCoord.xy)) discard;
  // no outline where the surface is see-through, or the holes would be inked shut
  vgSolid = step(0.995, vgKeep);
}
`;
const VEG_FRAG_GLOW = /* glsl */ `
totalEmissiveRadiance += vColor.rgb * (vVeg.z * uGlow * (0.82 + 0.18 * sin(uTime * 1.9 + vRest.y * 2.0 + vRest.x)));
`;
// the scene target's alpha is the outline weight (1 = full ink line around this surface, 0 = none)
const VEG_FRAG_OUT = /* glsl */ `
gl_FragColor.a = clamp(vVeg.y * uFade.z, 0.0, 1.0) * vgSolid;
`;

export interface TreeMaterialOpts {
  /** [start, end] of the distance over which the plants shrink away; omit for trees (never shrink) */
  fade?: [number, number];
  /** scale of the outline weight baked into the geometry (default 1) */
  rim?: number;
}

/**
 * Material of every plant: wind by the per-vertex sway weight, a dithered cut-out near the camera
 * and around the wanderer, glow for the Hollow's veins, outline weight in alpha. All instances share
 * one compiled program (they differ in uniform values only).
 */
export function createTreeMaterial(opts: TreeMaterialOpts = {}): { mat: THREE.MeshStandardMaterial; uniforms: TreeUniforms } {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, metalness: 0 });
  mat.name = 'or-vegetation';
  const uniforms: TreeUniforms = {
    uTime: { value: 0 },
    uWind: { value: 1 },
    uWindDir: { value: new THREE.Vector2(WIND_DIR[0], WIND_DIR[1]) },
    uGlow: { value: 2.4 },
    uFade: { value: new THREE.Vector3(opts.fade ? opts.fade[0] : 1e7, opts.fade ? opts.fade[1] : 2e7, opts.rim ?? 1) },
    uNear: { value: new THREE.Vector3(1.3, 3.6, 0.19) },
    uFocus: { value: vegFocus },
    uFocusOn: { value: 0 },
  };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + VEG_VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + VEG_VERT);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + VEG_FRAG_PARS)
      .replace('#include <clipping_planes_fragment>', '#include <clipping_planes_fragment>\n' + VEG_FRAG_CUT)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n' + VEG_FRAG_GLOW)
      .replace('#include <dithering_fragment>', '#include <dithering_fragment>\n' + VEG_FRAG_OUT);
  };
  applySurfaceShader(mat); // bark and leaf detail up close, back-light through leaves
  return { mat, uniforms };
}

// ------------------------------------------------------------------ what grows where
const CH = 96;          // chunk size (m)
const CELL = 48;        // cell size of the small plants (m)
const T_NEAR = 48;      // full detail closer than this
const T_MID = 160;      // cheaper twin up to here, far shape beyond
const T_FAR = 560;      // nothing beyond
const T_MIDDLE = 148;   // bushes, rocks, logs, stumps
const T_SMALL = 76;     // ferns, flowers, mushrooms, reeds
const MOVE = 6;         // sort a chunk again after the camera has moved this far (m)

/** 0 = tree (three levels of detail), 1 = middle-sized, 2 = small */
type Cls = 0 | 1 | 2;
const CLS: Record<NatureKind, Cls> = {
  pine: 0, snowPine: 0, oak: 0, gnarledOak: 0, birch: 0, deadTree: 0, blightTree: 0, bogTree: 0,
  bush: 1, thorn: 1, stump: 1, log: 1, rock: 1,
  fern: 2, reed: 2, mushroom: 2, flower: 2,
};
/** trunk radius for collision, at scale 1 */
const TRUNK: Partial<Record<NatureKind, number>> = { pine: 0.42, snowPine: 0.36, oak: 0.56, gnarledOak: 0.85, birch: 0.3, deadTree: 0.42, blightTree: 0.46, bogTree: 0.56 };

const nV = makeNoise2D(5150); // groves
const nW = makeNoise2D(8080); // colour drift
const nG = makeNoise2D(3317); // glades
const nU = makeNoise2D(9241); // undergrowth patches

/** Dig sites, old stones and shrines: nothing grows on them (some lie away from any point of interest). */
const SITES: { x: number; z: number }[] = [...DIG_SITES, ...LORE_STONES, ...SHRINES].map((s) => ({ x: s.x, z: s.z }));
function siteDistance(x: number, z: number): number {
  let best = Infinity;
  for (const s of SITES) { const d = Math.hypot(s.x - x, s.z - z); if (d < best) best = d; }
  return best;
}
/** Clear ground around the places worth finding: `poi` metres from a point of interest, `site` metres from a dig site, stone or shrine. */
function keepClear(x: number, z: number, poi: number, site: number): boolean {
  return poiDistance(x, z) < poi || siteDistance(x, z) < site;
}

const REGION_ONLY = new Set(['wolfwood', 'mirefen', 'frosthelm', 'lake']);
/** Named places where nothing grows (village, camps, sites). */
function blocked(x: number, z: number, pad = 0): boolean {
  for (const l of LOCATIONS) {
    if (REGION_ONLY.has(l.id)) continue;
    const r = (l.id === 'ashford' ? 62 : l.id === 'castle_keep' ? 95 : l.id === 'castle_gate' ? 40 : l.radius + 4) + pad;
    const dx = x - l.x, dz = z - l.z;
    if (dx * dx + dz * dz < r * r) return true;
  }
  return false;
}
function slopeDeg(x: number, z: number): number {
  const dx = groundHeight(x + 2, z) - groundHeight(x - 2, z), dz = groundHeight(x, z + 2) - groundHeight(x, z - 2);
  return Math.atan(Math.hypot(dx, dz) / 4) * 57.2958;
}

interface Item {
  kind: NatureKind; variant: number;
  x: number; y: number; z: number;
  rot: number; scale: number; tx: number; tz: number;
  r: number; g: number; b: number;
  cols: Collider[] | null;
}

const _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _e = new THREE.Euler(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _m = new THREE.Matrix4();
const AX_Y = new THREE.Vector3(0, 1, 0), AX_Z = new THREE.Vector3(0, 0, 1);

interface Group {
  kind: NatureKind; variant: number; cls: Cls;
  n: number;
  mats: Float32Array; cols: Float32Array; xz: Float32Array; alive: Uint8Array;
  items: Item[];
  near: THREE.InstancedMesh | null; mid: THREE.InstancedMesh | null;
  far: number; fs: number;
}
interface FarSet { kind: NatureKind; idx: number; cap: number; count: number; mesh: THREE.InstancedMesh | null }
interface Chunk {
  center: THREE.Vector3; sphere: THREE.Sphere;
  groups: Group[]; far: FarSet[];
  /** -1 new, 0 hidden, 1 all far, 2 sorted around the camera */
  state: number;
  sx: number; sz: number;
  built: boolean; middle: boolean;
  trees: number;
}
interface SmallCell { key: string; x: number; z: number; meshes: THREE.InstancedMesh[] }

function copy16(d: Float32Array, k: number, src: Float32Array, i: number, s: number): void {
  const o = k * 16, q = i * 16;
  d[o] = src[q] * s; d[o + 1] = src[q + 1] * s; d[o + 2] = src[q + 2] * s; d[o + 3] = 0;
  d[o + 4] = src[q + 4] * s; d[o + 5] = src[q + 5] * s; d[o + 6] = src[q + 6] * s; d[o + 7] = 0;
  d[o + 8] = src[q + 8] * s; d[o + 9] = src[q + 9] * s; d[o + 10] = src[q + 10] * s; d[o + 11] = 0;
  d[o + 12] = src[q + 12]; d[o + 13] = src[q + 13]; d[o + 14] = src[q + 14]; d[o + 15] = 1;
}

export interface VegetationStats { instances: number; near: number; mid: number; far: number; middle: number; small: number; tris: number; meshes: number }

export class Vegetation {
  group = new THREE.Group();
  /** kept for the old call sites: time and wind strength of the tree material */
  uniforms: TreeUniforms;
  /** trees, bushes, rocks, logs and stumps placed in the world (small plants are made on demand) */
  count = 0;

  private set = createNatureSet();
  private byTag: Record<string, Record<string, number[]>> = {};
  private matTree: THREE.MeshStandardMaterial;
  private matMiddle: THREE.MeshStandardMaterial;
  private matSmall: THREE.MeshStandardMaterial;
  private allUniforms: TreeUniforms[] = [];
  private chunks: Chunk[] = [];
  private cells = new Map<string, SmallCell>();
  private mine = new Set<Collider>();
  private cleared = 0;
  private frame = 0;
  private lastCellX = 1e9; private lastCellZ = 1e9;
  private focusOverride: THREE.Vector3 | null = null;

  constructor() {
    this.group.name = 'vegetation';
    const a = createTreeMaterial(), b = createTreeMaterial({ fade: [T_MIDDLE - 30, T_MIDDLE] }), c = createTreeMaterial({ fade: [T_SMALL - 24, T_SMALL] });
    this.matTree = a.mat; this.matMiddle = b.mat; this.matSmall = c.mat;
    this.uniforms = a.uniforms;
    this.allUniforms = [a.uniforms, b.uniforms, c.uniforms];
    for (const k of Object.keys(this.set.tags) as NatureKind[]) {
      const t: Record<string, number[]> = {};
      this.set.tags[k].forEach((tag, i) => { (t[tag] ??= []).push(i); });
      this.byTag[k] = t;
    }
    const byChunk = new Map<string, Item[]>();
    const push = (it: Item) => {
      const key = `${Math.floor(it.x / CH)},${Math.floor(it.z / CH)}`;
      let arr = byChunk.get(key);
      if (!arr) { arr = []; byChunk.set(key, arr); }
      arr.push(it);
    };
    this.growTrees(push);
    this.growMiddle(push);
    for (const [key, list] of byChunk) {
      const [cx, cz] = key.split(',').map(Number);
      this.chunks.push(this.makeChunk(cx, cz, list));
      this.count += list.length;
    }
  }

  /** Variant of a kind with one of the given tags (any variant when tags is null), chosen by h in 0..1. */
  private pick(kind: NatureKind, tags: string[] | null, h: number): number {
    const n = this.set.near[kind].length;
    if (!tags) return Math.min(n - 1, Math.floor(h * n));
    const list: number[] = [];
    for (const t of tags) { const a = this.byTag[kind][t]; if (a) for (const i of a) list.push(i); }
    if (!list.length) return Math.min(n - 1, Math.floor(h * n));
    return list[Math.min(list.length - 1, Math.floor(h * list.length))];
  }

  // ---------------------------------------------------------------- trees
  private growTrees(push: (it: Item) => void): void {
    const TS = 4.4;
    const lim = WORLD_HALF - 24;
    const windRot = -Math.atan2(WIND_DIR[1], WIND_DIR[0]);
    for (let gx = -lim; gx < lim; gx += TS) {
      for (let gz = -lim; gz < lim; gz += TS) {
        const x = gx + (hash2(gx, gz, 11) - 0.5) * TS * 0.86, z = gz + (hash2(gx, gz, 12) - 0.5) * TS * 0.86;
        const roll = hash2(gx, gz, 13), k = hash2(gx, gz, 14);
        const m = regionMasks(x, z);
        const y = groundHeight(x, z);
        const outside = Math.max(Math.abs(x), Math.abs(z)) > PLAYABLE_HALF - 30;
        const cluster = nV(x * 0.011, z * 0.011) * 0.5 + 0.5;
        let dens = 0, kind: NatureKind = 'pine', tags: string[] | null = null, dark = 1, sc = 0.85 + hash2(gx, gz, 17) * 0.4;
        let rd = -1;
        const road = () => (rd < 0 ? (rd = roadDistance(x, z)) : rd);
        if (outside) {
          // the mountain wall around the land: a dark belt of spruce thinning with height
          dens = y > 112 ? 0 : 0.34 * (1 - sstep(62, 112, y));
          kind = m.snow > 0.25 || y > 72 ? 'snowPine' : 'pine';
          tags = kind === 'pine' ? ['edge'] : ['tall'];
        } else if (m.snow > 0.35) {
          const sh = sstep(0.35, 0.75, cluster); // sheltered hollows hold the groves
          dens = y > 78 ? 0 : (0.02 + 0.2 * sh) * (1 - sstep(55, 78, y));
          if (k < 0.1) { kind = 'deadTree'; tags = ['snag', 'stub']; }
          else { kind = 'snowPine'; tags = y > 60 || sh < 0.3 || k > 0.78 ? ['stunted'] : ['tall']; }
        } else if (m.bog > 0.38) {
          if (y < -0.75) dens = 0;
          else if (y < 0.25) { dens = 0.07; kind = 'deadTree'; tags = ['stub', 'snag']; } // drowned trees
          else {
            dens = 0.13 + 0.1 * cluster;
            if (k < 0.42) { kind = 'bogTree'; tags = k < 0.3 ? ['leafy'] : ['dying']; }
            else if (k < 0.86) kind = 'deadTree';
            else if (k < 0.94) { kind = 'birch'; dark = 0.8; }
            else kind = 'gnarledOak';
          }
        } else if (m.forest > 0.3) {
          const f = sstep(0.3, 0.68, m.forest);
          const open = sstep(0.66, 0.8, nG(x * 0.009 + 40, z * 0.009) * 0.5 + 0.5); // glades
          dens = (0.24 + 0.5 * f) * (1 - open * 0.88);
          if (roll < dens) {
            const deep = f > 0.5 && open < 0.2 && road() > 15;
            if (deep) dark = 0.84;
            if (k < 0.6) { kind = 'pine'; tags = deep ? ['interior'] : k < 0.38 ? ['edge'] : ['interior']; }
            else if (k < 0.72) { kind = cluster > 0.45 ? 'oak' : 'pine'; tags = kind === 'pine' ? (deep ? ['interior'] : ['edge']) : null; }
            else if (k < 0.76) kind = 'gnarledOak';
            else if (k < 0.85) { kind = open > 0.05 || !deep ? 'birch' : 'pine'; tags = kind === 'pine' ? ['interior'] : null; }
            else if (k < 0.93) kind = 'deadTree';
            else { kind = 'pine'; tags = ['young']; sc = 0.8 + hash2(gx, gz, 17) * 0.6; }
          }
        } else if (m.castle > 0.3) {
          dens = 0.035; kind = 'deadTree';
        } else if (m.village > 0.25) {
          dens = cluster > 0.5 ? 0.035 : 0.008;
          kind = k < 0.6 ? 'oak' : 'birch';
        } else {
          // meadow: groves, lone old trees, a fringe of spruce towards the forest
          const grove = sstep(0.64, 0.8, cluster), fringe = sstep(0.12, 0.3, m.forest);
          dens = 0.006 + grove * 0.42 + fringe * 0.2;
          const inGrove = roll > 0.006 && grove > fringe;
          if (roll < 0.006) { kind = k < 0.4 ? 'gnarledOak' : k < 0.65 ? 'oak' : k < 0.85 ? 'deadTree' : 'birch'; }
          else if (inGrove) { kind = k < 0.45 ? 'oak' : k < 0.75 ? 'birch' : k < 0.85 ? 'gnarledOak' : k < 0.95 ? 'pine' : 'deadTree'; tags = kind === 'pine' ? ['edge', 'young'] : null; }
          else { kind = k < 0.7 ? 'pine' : k < 0.9 ? 'birch' : 'oak'; tags = kind === 'pine' ? ['edge', 'young'] : null; }
        }
        if (roll >= dens) continue;
        // the costly tests only for spots that passed the density roll
        if (y < 0.3 && !(m.bog > 0.38 && y > -0.75)) continue;
        if (road() < 5.5) continue;
        if (blocked(x, z)) continue;
        if (keepClear(x, z, 18, 8)) continue; // crowns stay out of the 13 m pad too
        const slope = slopeDeg(x, z);
        if (slope > (outside ? 44 : 36)) continue;
        const bl = outside ? 0 : blightAt(x, z);
        if (bl > 0.15) {
          const bk = hash2(gx, gz, 15);
          if (bl > 0.55) {
            if (bk < 0.38) continue; // the dead ground is half empty
            kind = bk < 0.82 ? 'blightTree' : 'deadTree'; tags = null; dark = 1;
          } else if (bk < ((bl - 0.15) / 0.4) * 0.9) {
            kind = bk < 0.1 ? 'blightTree' : 'deadTree'; tags = null; dark = 1;
          } else dark *= 1 - bl * 0.5;
        }
        const variant = this.pick(kind, tags, hash2(gx, gz, 16));
        if (kind === 'snowPine' && this.set.tags.snowPine[variant] === 'stunted') sc = 0.75 + hash2(gx, gz, 17) * 0.45;
        // tint: brightness jitter, slow warm/cool drift, autumn patches on broadleaves
        const v = hash2(gx, gz, 30), drift = nW(x * 0.006, z * 0.006);
        let r = (0.9 + v * 0.2) * (1 + drift * 0.07) * dark, g = (0.92 + v * 0.16) * dark, b = (0.9 + v * 0.16) * (1 - drift * 0.07) * dark;
        if ((kind === 'oak' || kind === 'birch') && nW(x * 0.012 + 50, z * 0.012) > 0.35) { r *= 1.14; g *= 0.98; b *= 0.74; }
        const bare = kind === 'deadTree' || kind === 'blightTree';
        const tilt = bare ? 0.2 : kind === 'bogTree' ? 0.12 : 0.07;
        const it: Item = {
          kind, variant, x, y: y - 0.1 - slope * 0.006, z,
          rot: kind === 'snowPine' ? windRot + (hash2(gx, gz, 20) - 0.5) * 0.7 : hash2(gx, gz, 20) * Math.PI * 2,
          scale: sc, tx: (hash2(gx, gz, 19) - 0.5) * tilt, tz: (hash2(gx, gz, 21) - 0.5) * tilt,
          r, g, b, cols: null,
        };
        if (!outside) {
          const young = kind === 'pine' && this.set.tags.pine[variant] === 'young';
          it.cols = [addCircle(x, z, (young ? 0.24 : TRUNK[kind] ?? 0.4) * sc, 'tree')];
          this.mine.add(it.cols[0]);
        }
        push(it);
      }
    }
  }

  // ---------------------------------------------------------------- bushes, bramble, stumps, logs, rocks
  private growMiddle(push: (it: Item) => void): void {
    const MS = 6.2;
    const lim = WORLD_HALF - 24;
    for (let gx = -lim; gx < lim; gx += MS) {
      for (let gz = -lim; gz < lim; gz += MS) {
        const x = gx + (hash2(gx, gz, 41) - 0.5) * MS * 0.9, z = gz + (hash2(gx, gz, 42) - 0.5) * MS * 0.9;
        const roll = hash2(gx, gz, 43), k = hash2(gx, gz, 44);
        const m = regionMasks(x, z);
        const y = groundHeight(x, z);
        const outside = Math.max(Math.abs(x), Math.abs(z)) > PLAYABLE_HALF - 30;
        const slope = slopeDeg(x, z);
        const cold = m.snow > 0.3 || y > 70;
        let dens = 0, kind: NatureKind = 'rock', tags: string[] | null = null, sc = 0.8 + hash2(gx, gz, 47) * 0.45;
        if (slope > 33 || outside) {
          // scree and outcrops on steep ground
          dens = slope > 33 ? 0.3 : 0.05;
          tags = cold ? ['snow'] : k < 0.25 ? ['shard'] : ['plain', 'mossy'];
          sc = 0.7 + hash2(gx, gz, 47) * (slope > 33 ? 1.7 : 0.9);
        } else if (m.snow > 0.35) {
          dens = 0.11;
          if (k < 0.78) { tags = ['snow']; sc = 0.6 + hash2(gx, gz, 47) * 1.2; }
          else if (k < 0.9) { kind = 'bush'; tags = ['dry']; }
          else { kind = 'log'; tags = ['root', 'plain']; }
        } else if (m.bog > 0.38) {
          dens = y < -0.5 ? 0 : 0.17;
          if (k < 0.3) { kind = 'log'; tags = ['mossy', 'root']; }
          else if (k < 0.5) { kind = 'stump'; tags = ['broken', 'mossy']; }
          else if (k < 0.65) { tags = ['mossy']; }
          else if (k < 0.8) { kind = 'bush'; tags = ['dry', 'leafy']; }
          else { kind = 'thorn'; tags = ['dead', 'small']; }
        } else if (m.forest > 0.3) {
          dens = 0.27;
          if (k < 0.2) { kind = 'log'; }
          else if (k < 0.37) { kind = 'stump'; }
          else if (k < 0.62) { kind = 'bush'; tags = ['leafy', 'berry']; }
          else if (k < 0.75) { kind = 'thorn'; tags = ['small', 'tangle']; }
          else { tags = ['mossy', 'plain']; sc = 0.6 + hash2(gx, gz, 47) * 1.1; }
        } else if (m.castle > 0.3) {
          dens = 0.1;
          if (k < 0.4) { tags = ['plain', 'shard']; }
          else if (k < 0.75) { kind = 'thorn'; tags = ['dead']; }
          else if (k < 0.9) { kind = 'stump'; tags = ['broken']; }
          else { kind = 'bush'; tags = ['dry']; }
        } else if (m.village > 0.25) {
          dens = 0.03;
          if (k < 0.6) { kind = 'bush'; tags = ['leafy', 'berry']; } else { kind = 'stump'; tags = ['cut']; }
        } else {
          // meadow: bramble thickets in patches, scattered bushes and stones between
          const bramble = sstep(0.3, 0.55, nU(x * 0.013 + 11, z * 0.013));
          dens = 0.05 + 0.2 * bramble;
          if (roll < 0.05) {
            if (k < 0.4) { kind = 'bush'; } else if (k < 0.75) { tags = ['plain', 'mossy']; sc = 0.6 + hash2(gx, gz, 47) * 1.0; }
            else if (k < 0.9) { kind = 'thorn'; tags = ['small']; } else { kind = 'stump'; tags = ['cut', 'mossy']; }
          } else if (k < 0.6) { kind = 'thorn'; tags = ['tangle', 'small']; }
          else if (k < 0.88) { kind = 'bush'; tags = ['dry', 'berry']; }
          else { tags = ['plain']; }
        }
        const bl = outside ? 0 : blightAt(x, z);
        if (bl > 0.35) {
          dens = Math.max(dens, 0.2);
          if (kind === 'bush' || kind === 'thorn') { kind = 'thorn'; tags = ['dead']; }
          else if (kind === 'stump') tags = ['broken'];
          else if (roll > dens * 0.6 && kind !== 'rock') { kind = 'thorn'; tags = ['dead']; }
        }
        if (roll >= dens) continue;
        const wet = m.bog > 0.38 && (kind === 'log' || kind === 'rock');
        if (y < (wet ? -0.45 : 0.3)) continue;
        const rd = roadDistance(x, z);
        if (rd < (kind === 'rock' || kind === 'log' ? 6 : 4.5)) continue;
        if (blocked(x, z)) continue;
        if (keepClear(x, z, 14.5, 5)) continue;
        const variant = this.pick(kind, tags, hash2(gx, gz, 46));
        const v = hash2(gx, gz, 50), drift = nW(x * 0.006, z * 0.006);
        const dark = 1 - bl * 0.35;
        const it: Item = {
          kind, variant, x, y: y - (kind === 'rock' ? 0.12 * sc : 0.06), z,
          rot: hash2(gx, gz, 48) * Math.PI * 2, scale: sc,
          tx: kind === 'rock' ? (hash2(gx, gz, 49) - 0.5) * 0.3 : 0, tz: kind === 'rock' ? (hash2(gx, gz, 51) - 0.5) * 0.3 : 0,
          r: (0.9 + v * 0.2) * (1 + drift * 0.06) * dark, g: (0.92 + v * 0.16) * dark, b: (0.9 + v * 0.16) * (1 - drift * 0.06) * dark, cols: null,
        };
        if (kind === 'log') {
          // lie along the slope: pitch from the ground under both ends
          const L = (this.set.near.log[variant].userData.r as number) * sc;
          const ux = Math.cos(it.rot), uz = -Math.sin(it.rot);
          it.tz = Math.atan2(groundHeight(x + ux * L, z + uz * L) - groundHeight(x - ux * L, z - uz * L), 2 * L);
          it.y = (groundHeight(x + ux * L, z + uz * L) + groundHeight(x - ux * L, z - uz * L)) / 2 - 0.05;
          if (!outside) {
            it.cols = [-0.62, 0, 0.62].map((f) => addCircle(x + ux * L * f, z + uz * L * f, 0.42 * sc, 'log'));
          }
        } else if (!outside) {
          if (kind === 'rock' && sc > 0.85) it.cols = [addCircle(x, z, 0.72 * sc, 'rock')];
          else if (kind === 'stump') it.cols = [addCircle(x, z, 0.46 * sc, 'stump')];
        }
        if (it.cols) for (const c of it.cols) this.mine.add(c);
        push(it);
      }
    }
  }

  // ---------------------------------------------------------------- small plants (made per cell, on demand)
  private growSmall(cx: number, cz: number): Item[] {
    const out: Item[] = [];
    const SS = 2.0;
    const x0 = cx * CELL, z0 = cz * CELL;
    for (let gx = x0; gx < x0 + CELL - 0.01; gx += SS) {
      for (let gz = z0; gz < z0 + CELL - 0.01; gz += SS) {
        const x = gx + (hash2(gx, gz, 61) - 0.5) * SS * 0.9, z = gz + (hash2(gx, gz, 62) - 0.5) * SS * 0.9;
        if (Math.abs(x) > PLAYABLE_HALF + 10 || Math.abs(z) > PLAYABLE_HALF + 10) continue;
        const roll = hash2(gx, gz, 63), k = hash2(gx, gz, 64);
        const m = regionMasks(x, z);
        const y = groundHeight(x, z);
        const patch = nU(x * 0.03, z * 0.03) * 0.5 + 0.5, fine = nU(x * 0.11 + 7, z * 0.11) * 0.5 + 0.5;
        let dens = 0, kind: NatureKind = 'fern', tags: string[] | null = null, sc = 0.8 + hash2(gx, gz, 67) * 0.5;
        if (m.snow > 0.35) {
          dens = y > 70 ? 0 : 0.012;
          if (k < 0.5) tags = ['dry']; else { kind = 'flower'; tags = ['heather']; }
        } else if (m.bog > 0.38) {
          if (y < -0.4) dens = 0;
          else if (y < 0.75) { dens = patch > 0.3 ? 0.5 : 0.06; kind = 'reed'; tags = k < 0.6 ? ['reed'] : ['dry']; sc = 0.85 + hash2(gx, gz, 67) * 0.45; }
          else {
            dens = 0.1 + (fine > 0.62 ? 0.14 : 0);
            if (k < 0.45) { kind = 'reed'; tags = ['sedge']; }
            else if (k < 0.72) { kind = 'mushroom'; tags = ['bog']; sc = 0.9 + hash2(gx, gz, 67) * 0.9; }
            else if (k < 0.9) { tags = ['dry']; }
            else { kind = 'flower'; tags = ['pale']; }
          }
        } else if (m.forest > 0.3) {
          const ferns = sstep(0.48, 0.66, patch);
          dens = 0.03 + 0.66 * ferns;
          if (k > 0.94 || (ferns < 0.1 && k > 0.6)) { kind = 'mushroom'; tags = k > 0.97 ? ['red'] : ['brown', 'red']; sc = 0.9 + hash2(gx, gz, 67) * 0.7; }
          else tags = k < 0.78 ? ['green'] : ['dry'];
        } else if (m.castle > 0.3) {
          dens = 0.03;
          kind = 'flower'; tags = k < 0.7 ? ['thistle'] : ['pale'];
        } else if (m.village > 0.25) {
          dens = 0.025; kind = 'flower'; tags = k < 0.5 ? ['umbel'] : ['heather', 'thistle'];
        } else {
          // meadow: thistle and dry umbels in drifts, heather on the poorer ground
          const drift = sstep(0.52, 0.7, patch);
          dens = 0.02 + 0.3 * drift;
          if (k < 0.36) { kind = 'flower'; tags = ['thistle']; }
          else if (k < 0.66) { kind = 'flower'; tags = ['umbel']; }
          else if (k < 0.9) { kind = 'flower'; tags = ['heather']; }
          else tags = ['dry'];
        }
        if (roll >= dens && roll >= 0.08) continue;
        const bl = blightAt(x, z);
        if (bl > 0.3) {
          // dead ground: nothing green; violet caps and pale flowers instead
          if (roll >= 0.08) continue;
          if (k < 0.45) { kind = 'mushroom'; tags = ['blight']; sc = 0.9 + hash2(gx, gz, 67) * 0.8; }
          else if (k < 0.62) { kind = 'flower'; tags = ['pale']; }
          else continue;
        } else if (roll >= dens) continue;
        if (y < (kind === 'reed' ? -0.4 : 0.3)) continue;
        if (roadDistance(x, z) < 3.6) continue;
        if (blocked(x, z, -1)) continue;
        if (keepClear(x, z, 13, 3.5)) continue;
        if (slopeDeg(x, z) > 34) continue;
        const v = hash2(gx, gz, 70);
        const dark = 1 - bl * 0.2;
        out.push({
          kind, variant: this.pick(kind, tags, hash2(gx, gz, 66)), x, y: y - 0.03, z,
          rot: hash2(gx, gz, 68) * Math.PI * 2, scale: sc, tx: 0, tz: 0,
          r: (0.9 + v * 0.2) * dark, g: (0.92 + v * 0.16) * dark, b: (0.9 + v * 0.16) * dark, cols: null,
        });
      }
    }
    return out;
  }

  // ---------------------------------------------------------------- chunks
  private static matrixOf(it: Item, out: Float32Array, i: number): void {
    _q.setFromAxisAngle(AX_Y, it.rot);
    if (it.kind === 'log') { _q2.setFromAxisAngle(AX_Z, it.tz); _q.multiply(_q2); }
    else if (it.tx !== 0 || it.tz !== 0) { _e.set(it.tx, 0, it.tz); _q2.setFromEuler(_e); _q.multiply(_q2); }
    _s.setScalar(it.scale);
    _p.set(it.x, it.y, it.z);
    _m.compose(_p, _q, _s);
    out.set(_m.elements, i * 16);
  }

  private makeGroups(list: Item[]): Group[] {
    const map = new Map<string, Item[]>();
    for (const it of list) {
      const key = `${it.kind}:${it.variant}`;
      let a = map.get(key);
      if (!a) { a = []; map.set(key, a); }
      a.push(it);
    }
    const groups: Group[] = [];
    for (const items of map.values()) {
      const n = items.length, f = items[0];
      const g: Group = {
        kind: f.kind, variant: f.variant, cls: CLS[f.kind], n,
        mats: new Float32Array(n * 16), cols: new Float32Array(n * 3), xz: new Float32Array(n * 2), alive: new Uint8Array(n).fill(1),
        items, near: null, mid: null, far: -1, fs: 1,
      };
      items.forEach((it, i) => {
        Vegetation.matrixOf(it, g.mats, i);
        g.cols[i * 3] = it.r; g.cols[i * 3 + 1] = it.g; g.cols[i * 3 + 2] = it.b;
        g.xz[i * 2] = it.x; g.xz[i * 2 + 1] = it.z;
      });
      groups.push(g);
    }
    return groups;
  }

  private makeChunk(cx: number, cz: number, list: Item[]): Chunk {
    let lo = Infinity, hi = -Infinity;
    for (const it of list) { if (it.y < lo) lo = it.y; if (it.y > hi) hi = it.y; }
    const center = new THREE.Vector3((cx + 0.5) * CH, (lo + hi) / 2 + 6, (cz + 0.5) * CH);
    const sphere = new THREE.Sphere(center, Math.hypot(CH * 0.7072 + 7, (hi - lo) / 2 + 12));
    const groups = this.makeGroups(list);
    const far: FarSet[] = [];
    let trees = 0;
    for (const g of groups) {
      if (g.cls !== 0) continue;
      trees += g.n;
      const idx = this.set.farOf[g.kind]![g.variant];
      let fi = far.findIndex((f) => f.kind === g.kind && f.idx === idx);
      if (fi < 0) { fi = far.length; far.push({ kind: g.kind, idx, cap: 0, count: 0, mesh: null }); }
      far[fi].cap += g.n;
      g.far = fi;
      g.fs = this.set.farScale[g.kind]![g.variant];
    }
    return { center, sphere, groups, far, state: -1, sx: 1e9, sz: 1e9, built: false, middle: false, trees };
  }

  private mesh(geo: THREE.BufferGeometry, mat: THREE.Material, cap: number, sphere: THREE.Sphere, cast: boolean): THREE.InstancedMesh {
    const im = new THREE.InstancedMesh(geo, mat, cap);
    im.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    im.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(cap * 3), 3);
    im.instanceColor.setUsage(THREE.DynamicDrawUsage);
    im.count = 0;
    im.castShadow = cast; im.receiveShadow = true;
    im.boundingSphere = sphere; // one sphere for the whole chunk: instances come and go
    im.matrixAutoUpdate = false;
    this.group.add(im);
    return im;
  }
  private static flush(im: THREE.InstancedMesh, count: number): void {
    im.count = count;
    im.visible = count > 0;
    if (count === 0) return;
    im.instanceMatrix.clearUpdateRanges(); im.instanceMatrix.addUpdateRange(0, count * 16); im.instanceMatrix.needsUpdate = true;
    const ic = im.instanceColor!;
    ic.clearUpdateRanges(); ic.addUpdateRange(0, count * 3); ic.needsUpdate = true;
  }
  private drop(im: THREE.InstancedMesh | null): null {
    if (im) { this.group.remove(im); im.dispose(); }
    return null;
  }

  /** Sorts the trees of a chunk into near, mid and far meshes around the camera. */
  private sort(c: Chunk, camX: number, camZ: number, allFar: boolean): void {
    for (const f of c.far) {
      f.count = 0;
      if (!f.mesh) f.mesh = this.mesh(this.set.far[f.kind]![f.idx], this.matTree, f.cap, c.sphere, false);
    }
    const n2 = T_NEAR * T_NEAR, m2 = T_MID * T_MID;
    for (const g of c.groups) {
      if (g.cls !== 0) continue;
      if (!allFar && !g.near) {
        g.near = this.mesh(this.set.near[g.kind][g.variant], this.matTree, g.n, c.sphere, true);
        g.mid = this.mesh(this.set.mid[g.kind]![g.variant], this.matTree, g.n, c.sphere, true);
      }
      const f = c.far[g.far];
      const fm = f.mesh!.instanceMatrix.array as Float32Array, fc = f.mesh!.instanceColor!.array as Float32Array;
      const nm = g.near ? (g.near.instanceMatrix.array as Float32Array) : null, nc = g.near ? (g.near.instanceColor!.array as Float32Array) : null;
      const mm = g.mid ? (g.mid.instanceMatrix.array as Float32Array) : null, mc = g.mid ? (g.mid.instanceColor!.array as Float32Array) : null;
      let a = 0, b = 0;
      for (let i = 0; i < g.n; i++) {
        if (!g.alive[i]) continue;
        const dx = g.xz[i * 2] - camX, dz = g.xz[i * 2 + 1] - camZ, d2 = dx * dx + dz * dz;
        if (!allFar && d2 < n2) { copy16(nm!, a, g.mats, i, 1); nc![a * 3] = g.cols[i * 3]; nc![a * 3 + 1] = g.cols[i * 3 + 1]; nc![a * 3 + 2] = g.cols[i * 3 + 2]; a++; }
        else if (!allFar && d2 < m2) { copy16(mm!, b, g.mats, i, 1); mc![b * 3] = g.cols[i * 3]; mc![b * 3 + 1] = g.cols[i * 3 + 1]; mc![b * 3 + 2] = g.cols[i * 3 + 2]; b++; }
        else { const q = f.count++; copy16(fm, q, g.mats, i, g.fs); fc[q * 3] = g.cols[i * 3]; fc[q * 3 + 1] = g.cols[i * 3 + 1]; fc[q * 3 + 2] = g.cols[i * 3 + 2]; }
      }
      if (g.near) { Vegetation.flush(g.near, allFar ? 0 : a); Vegetation.flush(g.mid!, allFar ? 0 : b); }
    }
    for (const f of c.far) Vegetation.flush(f.mesh!, f.count);
    c.sx = camX; c.sz = camZ;
    c.built = c.built || !allFar;
  }

  /** Bushes, rocks, logs and stumps of a chunk: one mesh per shape, all instances. */
  private showMiddle(c: Chunk, on: boolean): void {
    if (on && !c.middle) {
      for (const g of c.groups) {
        if (g.cls !== 1 || g.near) continue;
        const im = this.mesh(this.set.near[g.kind][g.variant], this.matMiddle, g.n, c.sphere, true);
        let a = 0;
        const mm = im.instanceMatrix.array as Float32Array, mc = im.instanceColor!.array as Float32Array;
        for (let i = 0; i < g.n; i++) {
          if (!g.alive[i]) continue;
          copy16(mm, a, g.mats, i, 1); mc[a * 3] = g.cols[i * 3]; mc[a * 3 + 1] = g.cols[i * 3 + 1]; mc[a * 3 + 2] = g.cols[i * 3 + 2]; a++;
        }
        Vegetation.flush(im, a);
        g.near = im;
      }
      c.middle = true;
    }
    for (const g of c.groups) if (g.cls === 1 && g.near) g.near.visible = on && g.near.count > 0;
  }
  private freeChunk(c: Chunk): void {
    for (const g of c.groups) { g.near = this.drop(g.near); g.mid = this.drop(g.mid); }
    c.built = false; c.middle = false;
  }

  // ---------------------------------------------------------------- small plants
  private updateCells(cam: THREE.Vector3): void {
    const R = T_SMALL + CELL * 0.75;
    const c0x = Math.floor((cam.x - R) / CELL), c1x = Math.floor((cam.x + R) / CELL), c0z = Math.floor((cam.z - R) / CELL), c1z = Math.floor((cam.z + R) / CELL);
    let made = 0;
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const mx = (cx + 0.5) * CELL, mz = (cz + 0.5) * CELL;
        if (Math.hypot(mx - cam.x, mz - cam.z) > R) continue;
        const key = `${cx},${cz}`;
        if (this.cells.has(key)) continue;
        if (made >= 2 && this.frame > 2) continue; // spread the work over frames (all at once on the first)
        made++;
        const items = this.growSmall(cx, cz);
        const cell: SmallCell = { key, x: mx, z: mz, meshes: [] };
        if (items.length) {
          let lo = Infinity, hi = -Infinity;
          for (const it of items) { if (it.y < lo) lo = it.y; if (it.y > hi) hi = it.y; }
          const sphere = new THREE.Sphere(new THREE.Vector3(mx, (lo + hi) / 2 + 0.5, mz), Math.hypot(CELL * 0.7072 + 2, (hi - lo) / 2 + 2.5));
          for (const g of this.makeGroups(items)) {
            const im = this.mesh(this.set.near[g.kind][g.variant], this.matSmall, g.n, sphere, false);
            (im.instanceMatrix.array as Float32Array).set(g.mats);
            (im.instanceColor!.array as Float32Array).set(g.cols);
            Vegetation.flush(im, g.n);
            cell.meshes.push(im);
          }
        }
        this.cells.set(key, cell);
      }
    }
    for (const cell of this.cells.values()) {
      if (Math.hypot(cell.x - cam.x, cell.z - cam.z) > R + CELL) {
        for (const im of cell.meshes) this.drop(im);
        this.cells.delete(cell.key);
      }
    }
  }

  // ---------------------------------------------------------------- keeping clear of what was built later
  /** Removes plants that stand inside buildings, walls and other things registered after the world grew. */
  private clearBuilt(): void {
    let removed = 0;
    for (const c of this.chunks) {
      const near = queryNear(c.center.x, c.center.z, CH * 0.75).filter((k) => !this.mine.has(k) && k.tag !== 'barrier');
      if (!near.length) continue;
      let changed = false;
      for (const g of c.groups) {
        const pad = g.cls === 0 ? 1.6 : 0.9;
        for (let i = 0; i < g.n; i++) {
          if (!g.alive[i]) continue;
          const x = g.xz[i * 2], z = g.xz[i * 2 + 1];
          let hit = false;
          for (const k of near) {
            const dx = x - k.x, dz = z - k.z;
            if (k.kind === 'circle') { const rr = k.r + pad * 0.6; if (dx * dx + dz * dz < rr * rr) { hit = true; break; } }
            else {
              const cs = Math.cos(k.rot), sn = Math.sin(k.rot);
              if (Math.abs(dx * cs - dz * sn) < k.hw + pad && Math.abs(dx * sn + dz * cs) < k.hd + pad) { hit = true; break; }
            }
          }
          if (!hit) continue;
          g.alive[i] = 0;
          const it = g.items[i];
          if (it.cols) { for (const col of it.cols) { removeCollider(col); this.mine.delete(col); } it.cols = null; }
          removed++; changed = true;
        }
      }
      if (changed) { this.freeChunk(c); c.state = -1; }
    }
    this.count -= removed;
  }

  // ---------------------------------------------------------------- per frame
  /** Point the porthole at something other than the wanderer (null = back to the wanderer). */
  setFocus(p: THREE.Vector3 | null): void { this.focusOverride = p; }

  update(t: number, cam: THREE.Vector3, wind: number): void {
    this.frame++;
    const focus = this.focusOverride ?? vegFocus;
    const fd = Math.hypot(focus.x - cam.x, focus.y - cam.y, focus.z - cam.z);
    for (const u of this.allUniforms) {
      u.uTime.value = t;
      u.uWind.value = 0.35 + wind * 1.4;
      u.uFocus.value = focus;
      u.uFocusOn.value = fd > 1.5 && fd < 40 ? 1 : 0;
    }
    // buildings register their colliders after the world has grown: clear them once, and once more later
    if ((this.cleared === 0 && this.frame >= 2) || (this.cleared === 1 && this.frame >= 240)) { this.clearBuilt(); this.cleared++; }

    let budget = this.frame <= 2 ? 1e9 : 3;
    for (const c of this.chunks) {
      const d = Math.hypot(c.center.x - cam.x, c.center.z - cam.z), R = CH * 0.7072;
      const want = d - R > T_FAR ? 0 : d - R > T_MID ? 1 : 2;
      if (want === 0) {
        if (c.state !== 0) {
          for (const f of c.far) if (f.mesh) f.mesh.visible = false;
          if (c.built || c.middle) this.freeChunk(c);
          c.state = 0;
        }
        continue;
      }
      const moved = Math.hypot(c.sx - cam.x, c.sz - cam.z);
      if (want === 1) {
        if (c.state !== 1) {
          if (c.trees > 0) { if (budget <= 0) continue; budget--; this.sort(c, cam.x, cam.z, true); }
          c.state = 1;
        }
        if ((c.built || c.middle) && d - R > T_MID + 90) this.freeChunk(c);
      } else if (c.state !== 2 || moved > MOVE) {
        if (c.trees > 0) { if (budget <= 0 && c.state === 2 && moved < MOVE * 3) continue; budget--; this.sort(c, cam.x, cam.z, false); }
        c.state = 2;
      }
      // shadows only from what stands close; middle-sized things only within their range
      const close = d - R < 72;
      for (const g of c.groups) {
        if (g.cls === 0 && g.mid) g.mid.castShadow = close;
      }
      const mid = d - R < T_MIDDLE;
      if (mid || c.middle) this.showMiddle(c, mid);
    }
    if (this.frame <= 2 || Math.hypot(cam.x - this.lastCellX, cam.z - this.lastCellZ) > 3 || this.frame % 20 === 0) {
      this.lastCellX = cam.x; this.lastCellZ = cam.z;
      this.updateCells(cam);
    }
  }

  /** What is being drawn right now (for tuning and reports). */
  stats(): VegetationStats {
    const s: VegetationStats = { instances: this.count, near: 0, mid: 0, far: 0, middle: 0, small: 0, tris: 0, meshes: 0 };
    const tri = (im: THREE.InstancedMesh) => (im.geometry.index ? im.geometry.index.count / 3 : im.geometry.attributes.position.count / 3) * im.count;
    for (const c of this.chunks) {
      for (const g of c.groups) {
        if (g.cls === 0) {
          if (g.near && g.near.visible) { s.near += g.near.count; s.tris += tri(g.near); s.meshes++; }
          if (g.mid && g.mid.visible) { s.mid += g.mid.count; s.tris += tri(g.mid); s.meshes++; }
        } else if (g.near && g.near.visible) { s.middle += g.near.count; s.tris += tri(g.near); s.meshes++; }
      }
      for (const f of c.far) if (f.mesh && f.mesh.visible) { s.far += f.mesh.count; s.tris += tri(f.mesh); s.meshes++; }
    }
    for (const cell of this.cells.values()) for (const im of cell.meshes) { s.small += im.count; s.tris += tri(im); s.meshes++; }
    return s;
  }
}
