// Shared materials and vertex-color helpers for every procedural model.
//
// One "surface" shader is injected into the standard materials: every vertex carries an albedo
// (`color`) and a surface kind (`surf`). The fragment shader turns the kind into procedural
// detail (masonry, wood grain, bark, weave, leather, brushed metal, fur, leaves, tiles…) with
// matching bump (heights in meters) and roughness, plus a sky-tinted rim light and back-lit
// translucency for thin organic surfaces. No image files: everything is computed from the
// rest-pose (bind-pose) position, so patterns never swim on animated skinned meshes.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

export type SurfaceKind =
  | 'plain' | 'masonry' | 'stone' | 'plaster' | 'wood' | 'bark' | 'cloth' | 'leather' | 'metal'
  | 'skin' | 'fur' | 'foliage' | 'tile' | 'thatch' | 'rock' | 'dirt' | 'hair' | 'bone';

export const SURF: Record<SurfaceKind, number> = {
  plain: 0, masonry: 1, stone: 2, plaster: 3, wood: 4, bark: 5, cloth: 6, leather: 7, metal: 8,
  skin: 9, fur: 10, foliage: 11, tile: 12, thatch: 13, rock: 14, dirt: 15, hair: 16, bone: 17,
};

/** Per-frame lighting shared by every surface material (set by the game via updateSurfaceLighting). */
/** 256² lattice of random values for sh_noise: R random, G = R shifted by (37, 17) (the next z layer). */
function makeNoiseTexture(): THREE.DataTexture {
  const N = 256;
  const r = new Uint8Array(N * N);
  let seed = 0x9e3779b9;
  for (let i = 0; i < r.length; i++) {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    r[i] = ((t ^ (t >>> 14)) >>> 0) & 255;
  }
  const data = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const o = (y * N + x) * 4;
    data[o] = r[y * N + x];
    data[o + 1] = r[((y - 17 + N) % N) * N + ((x - 37 + N) % N)];
    data[o + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export const SURFACE_UNIFORMS = {
  uRimColor: { value: new THREE.Color(0.5, 0.56, 0.66) },
  uRimStrength: { value: 0.3 },
  uShNoise: { value: makeNoiseTexture() },
  uSunView: { value: new THREE.Vector3(0, 1, 0) },
  uSunColor: { value: new THREE.Color(2.6, 2.4, 2.1) },
  uDetail: { value: 1 }, // 0 = flat colors only (low quality), 1 = full procedural detail
};

const _sunView = new THREE.Vector3();
/** Call once per frame: sun direction (world, pointing to the sun), its radiance, rim tint and strength. */
export function updateSurfaceLighting(camera: THREE.Camera, sunDirWorld: THREE.Vector3, sunRadiance: THREE.Color, rimColor: THREE.Color, rimStrength = 0.3): void {
  camera.updateMatrixWorld(); // lookAt() alone leaves matrixWorldInverse a frame behind
  _sunView.copy(sunDirWorld).transformDirection(camera.matrixWorldInverse);
  SURFACE_UNIFORMS.uSunView.value.copy(_sunView);
  SURFACE_UNIFORMS.uSunColor.value.copy(sunRadiance);
  SURFACE_UNIFORMS.uRimColor.value.copy(rimColor);
  SURFACE_UNIFORMS.uRimStrength.value = rimStrength;
}

/** 0 disables procedural detail (low quality), 1 enables it. */
export function setSurfaceDetail(level: number): void {
  SURFACE_UNIFORMS.uDetail.value = level;
}

const SURFACE_VERT_PARS = /* glsl */ `
attribute float surf;
varying float vSurf;
varying vec3 vRest;
varying vec3 vRestN;
`;
const SURFACE_VERT = /* glsl */ `
vSurf = surf;
vRest = position;
vRestN = normal;
#ifdef USE_INSTANCING
  vRest += instanceMatrix[3].xyz * 0.37; // vary the pattern between instances
#endif
`;

// Shared GLSL: hashing, value noise, fbm, and the per-kind surface functions.
export const SURFACE_GLSL = /* glsl */ `
uniform sampler2D uShNoise;
float sh_hash2(vec2 p) { p = fract(p * vec2(0.1031, 0.1030)); p += dot(p, p.yx + 33.33); return fract((p.x + p.y) * p.x); }
// 3D value noise from a 256² lattice texture: G holds the next z layer (R shifted by 37,17), so four
// fetches give all eight corners. Far less code than hashing eight corners, which matters because
// every call is inlined into every branch and the D3D compiler took seconds per program.
float sh_noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  ivec2 b = ivec2(mod(i.xy + vec2(37.0, 17.0) * i.z, 256.0));
  ivec2 b1 = (b + 1) & 255;
  vec2 v00 = texelFetch(uShNoise, b, 0).yx, v10 = texelFetch(uShNoise, ivec2(b1.x, b.y), 0).yx;
  vec2 v01 = texelFetch(uShNoise, ivec2(b.x, b1.y), 0).yx, v11 = texelFetch(uShNoise, b1, 0).yx;
  vec2 v = mix(mix(v00, v10, f.x), mix(v01, v11, f.x), f.y);
  return mix(v.x, v.y, f.z);
}
// SH_DYN is 0 at run time but not provably constant, so the D3D compiler (ANGLE on Windows) keeps
// real loops instead of unrolling them into every branch — that unrolling cost seconds per program
#define SH_DYN int(gl_FragCoord.x < -1.0)
float sh_fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 3 + SH_DYN; i++) { s += a * sh_noise(p); p = p * 2.03 + 17.1; a *= 0.5; } return s / 0.875; }
// fades a pattern of the given frequency (cycles per meter) before it aliases; fw = meters per pixel
float sh_aa(float freq, float fw) { return 1.0 - smoothstep(0.18, 0.45, freq * fw); }
// 2D cellular: x = distance to nearest point, y = second nearest, z = id of nearest
vec3 sh_cell(vec2 p) {
  vec2 i = floor(p), f = fract(p); float d1 = 8.0, d2 = 8.0, id = 0.0;
  for (int y = -1; y <= 1 + SH_DYN; y++) for (int x = -1; x <= 1 + SH_DYN; x++) {
    vec2 g = vec2(float(x), float(y));
    vec2 o = vec2(sh_hash2(i + g), sh_hash2(i + g + 31.7));
    vec2 r = g + o - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; id = sh_hash2(i + g + 7.3); } else if (d < d2) d2 = d;
  }
  return vec3(sqrt(d1), sqrt(d2), id);
}
// frame on the surface: t horizontal, b up the slope (good for walls and roofs)
vec2 sh_slopeUV(vec3 p, vec3 n) {
  vec3 t = abs(n.y) > 0.97 ? vec3(1.0, 0.0, 0.0) : normalize(cross(vec3(0.0, 1.0, 0.0), n));
  vec3 b = cross(n, t);
  return vec2(dot(p, t), dot(p, b));
}

// staggered blocks with mortar on a 2D plane; returns (height 0..1, block id, mortar mask)
vec3 sh_blocks(vec2 uv, vec2 size, float fw) {
  vec2 q = uv / size;
  float row = floor(q.y);
  q.x += fract(row * 0.5) + (sh_hash2(vec2(row, 3.1)) - 0.5) * 0.35;
  vec2 c = floor(q), f = fract(q);
  vec2 e2 = min(f, 1.0 - f) * size;
  float e = min(e2.x, e2.y);
  float aa = sh_aa(1.0 / size.y, fw);
  float body = mix(1.0, smoothstep(0.008, 0.03, e), aa);
  return vec3(body, sh_hash2(c + row * 7.0) * aa, 1.0 - body);
}

struct ShOut { vec3 m; float h; float rough; float rim; float trans; };

ShOut sh_surface(int k, vec3 p, vec3 n, float fw) {
  ShOut o; o.m = vec3(1.0); o.h = 0.0; o.rough = 1.0; o.rim = 1.0; o.trans = 0.0;
  if (k == 1) { // masonry: staggered stone blocks, recessed mortar, flagstones on top faces
    vec3 an = abs(n);
    vec3 c = sh_cell(p.xz * 2.4);
    float aaT = sh_aa(2.4, fw);
    float edge = mix(1.0, smoothstep(0.02, 0.09, c.y - c.x), aaT);
    vec3 top = vec3(edge, c.z * aaT, 1.0 - edge);
    vec3 bx = sh_blocks(p.zy, vec2(0.56, 0.3), fw);
    vec3 bz = sh_blocks(p.xy + 0.37, vec2(0.56, 0.3), fw);
    vec3 side = mix(bz, bx, clamp((an.x - an.z) * 4.0 + 0.5, 0.0, 1.0));
    vec3 b = mix(side, top, smoothstep(0.66, 0.84, an.y));
    float nn = sh_fbm(p * 5.0);
    float chip = sh_noise(p * 23.0) * sh_aa(23.0, fw);
    o.h = b.x * 0.014 + (nn * 0.005 + chip * 0.002) * b.x;
    o.m = vec3(mix(0.66, 0.84 + 0.32 * b.y, b.x)) * (0.84 + 0.32 * nn - 0.06 * chip);
    o.m *= mix(vec3(1.0), vec3(1.04, 1.0, 0.94), b.y); // warm/cool block variation
  } else if (k == 2) { // cut stone: mottled, fine speckle
    float nn = sh_fbm(p * 3.5);
    float sp = sh_noise(p * 41.0) * sh_aa(41.0, fw);
    o.h = nn * 0.008 + sp * 0.001;
    o.m = vec3(0.86 + 0.28 * nn - 0.08 * sp);
  } else if (k == 3) { // plaster / daub: soft stains, faint cracks, grain
    float st = sh_fbm(p * vec3(1.1, 0.7, 1.1));
    float fine = sh_noise(p * 37.0) * sh_aa(37.0, fw);
    float cr = (1.0 - smoothstep(0.0, 0.02, abs(sh_noise(p * 4.0 + 3.0) - 0.5))) * smoothstep(0.55, 0.7, sh_noise(p * 1.3)) * sh_aa(8.0, fw);
    o.h = fine * 0.0008 - cr * 0.002 + st * 0.003;
    o.m = vec3(0.92 + 0.18 * st - 0.25 * cr) * mix(vec3(1.0), vec3(0.95, 0.92, 0.86), smoothstep(0.5, 0.85, st));
  } else if (k == 4) { // wood: grain (vertical on side faces), growth rings, knots
    float wy = smoothstep(0.6, 0.8, abs(n.y));
    vec3 q = mix(p, p.yzx, wy);
    float warp = sh_noise(q * vec3(4.0, 0.6, 4.0)) * 2.0;
    float rings = sin((q.x * 1.7 + q.z * 2.3) * 38.0 + warp * 5.0) * 0.5 + 0.5;
    float aaR = sh_aa(14.0, fw) * (1.0 - 4.0 * wy * (1.0 - wy));
    float fib = sh_noise(q * vec3(70.0, 3.0, 70.0)) * sh_aa(70.0, fw);
    float knot = smoothstep(0.78, 0.92, sh_noise(p * 2.6 + 11.0));
    rings = mix(0.5, rings, aaR);
    o.h = rings * 0.0012 + fib * 0.0007 - knot * 0.001;
    o.m = vec3(0.84 + 0.2 * rings + 0.08 * fib - 0.3 * knot) * (0.92 + 0.16 * sh_noise(q * vec3(2.0, 0.4, 2.0)));
    o.rough = 0.9;
  } else if (k == 5) { // bark: vertical ridges and deep crevices, a little moss
    vec3 q = p * vec3(9.0, 1.1, 9.0);
    float r = sh_noise(q + sh_noise(p * 3.0) * 0.8);
    float ridge = 1.0 - abs(r - 0.5) * 2.0;
    float aa = sh_aa(9.0, fw);
    ridge = mix(0.6, smoothstep(0.1, 0.9, ridge), aa);
    float fine = sh_noise(p * vec3(40.0, 8.0, 40.0)) * sh_aa(40.0, fw);
    o.h = ridge * 0.016 + fine * 0.002;
    o.m = vec3(0.5 + 0.62 * ridge + 0.1 * fine);
    o.m = vec3(0.38 + 0.78 * ridge + 0.1 * fine);
    float moss = smoothstep(0.72, 0.92, sh_noise(p * 1.7) + n.y * 0.2) * (1.0 - ridge * 0.6);
    o.m = mix(o.m, vec3(0.7, 1.1, 0.5), moss * 0.35);
  } else if (k == 6) { // cloth: soft folds, weave
    float folds = sh_noise(p * vec3(5.0, 1.4, 5.0) + sh_noise(p * 2.0));
    vec2 uv = abs(n.y) > 0.7 ? p.xz : (abs(n.x) > abs(n.z) ? p.zy : p.xy);
    float weave = (sin(uv.x * 700.0) * sin(uv.y * 700.0)) * sh_aa(111.0, fw);
    float slub = sh_noise(p * vec3(90.0, 9.0, 90.0)) * sh_aa(90.0, fw);
    o.h = folds * 0.012 + weave * 0.00025 + slub * 0.0003;
    o.m = vec3(0.88 + 0.22 * folds + 0.05 * weave + 0.06 * slub);
    o.rim = 1.3;
  } else if (k == 7) { // leather: pebbled grain, creases
    vec3 c = sh_cell(p.xy * 55.0 + p.z * 37.0);
    float peb = smoothstep(0.05, 0.55, c.x) * sh_aa(55.0, fw);
    float cr = sh_fbm(p * 4.0);
    float crease = (1.0 - smoothstep(0.0, 0.04, abs(sh_noise(p * vec3(9.0, 3.0, 9.0)) - 0.5))) * smoothstep(0.5, 0.75, sh_noise(p * 1.7)) * sh_aa(9.0, fw);
    o.h = -peb * 0.0003 - crease * 0.0008 + cr * 0.0015;
    o.m = vec3(0.94 + 0.16 * (cr - 0.5) - 0.1 * crease - 0.04 * peb);
    o.rough = 0.7 - 0.12 * cr;
    o.rim = 1.1;
  } else if (k == 8) { // metal: brushed streaks, scratches, worn and hammered patches
    float br = sh_noise(p * vec3(3.0, 160.0, 3.0)) * sh_aa(160.0, fw);
    float sc = (1.0 - smoothstep(0.0, 0.02, abs(sh_noise(p * vec3(12.0, 3.0, 12.0)) - 0.5))) * sh_aa(12.0, fw);
    float wear = sh_fbm(p * 2.5);
    vec3 dent = sh_cell(p.xy * 14.0 + p.z * 11.0);
    float hm = smoothstep(0.0, 0.7, dent.x) * sh_aa(14.0, fw);
    o.h = -hm * 0.0004 - sc * 0.0002 + br * 0.00015;
    o.m = vec3(0.9 + 0.1 * br + 0.22 * sc) * (0.86 + 0.28 * wear);
    o.rough = 0.45 + 0.65 * smoothstep(0.35, 0.8, wear) - 0.25 * sc;
    o.rim = 0.55;
  } else if (k == 9) { // skin: mottling, faint pores, soft scatter
    float mot = sh_fbm(p * 7.0);
    float pore = sh_noise(p * 170.0) * sh_aa(170.0, fw);
    o.h = mot * 0.0015 - pore * 0.00015;
    o.m = vec3(0.96 + 0.08 * mot) * mix(vec3(1.0), vec3(1.05, 0.95, 0.93), smoothstep(0.4, 0.8, mot));
    o.rough = 0.6;
    o.trans = 0.3;
    o.rim = 0.9;
  } else if (k == 10) { // fur: strands flowing back (−z) and down, clumps, lighter tips
    vec3 dir = normalize(vec3(0.0, -0.55, -1.0));
    vec3 t = dir - n * dot(dir, n);
    float tl = length(t);
    t = tl > 0.05 ? t / tl : vec3(0.0, -1.0, 0.0);
    float along = dot(p, t);
    vec3 perp = p - t * along;
    float clump = sh_noise(perp * 14.0 + along * 2.0);
    float strand = sh_noise(perp * 85.0 + along * 7.0 + clump * 2.0 + sin(along * 45.0 + clump * 6.0) * 0.35) * sh_aa(85.0, fw); // wavy, not pinstripes
    float aaC = sh_aa(14.0, fw);
    clump = mix(0.5, clump, aaC);
    o.h = clump * 0.006 + strand * 0.0002;
    o.m = vec3(0.82 + 0.26 * clump + 0.12 * strand) * (0.92 + 0.16 * sh_noise(p * 2.0));
    o.rim = 1.7;
    o.trans = 0.35;
  } else if (k == 11) { // foliage: leaf clusters, dark gaps, hue drift between clumps
    float a = sh_noise(p * 8.0 + sh_noise(p * 3.0) * 2.2);
    float b = sh_noise(p * 23.0 + 7.0) * sh_aa(23.0, fw);
    float aa = sh_aa(8.0, fw);
    float leaf = mix(0.62, smoothstep(0.25, 0.75, a * 0.75 + b * 0.25), aa);
    float hue = sh_noise(p * 1.3 + 4.0);
    o.h = leaf * 0.014;
    o.m = mix(vec3(0.66), vec3(1.08), leaf) * mix(vec3(0.92, 1.02, 0.86), vec3(1.12, 1.06, 0.74), hue * 0.7);
    o.rough = 0.85;
    o.rim = 0.7;
    o.trans = 1.0;
  } else if (k == 12) { // roof tiles: overlapping rows down the slope, per-tile tone, moss
    vec2 uv = sh_slopeUV(p, n) / vec2(0.21, 0.17);
    float row = floor(uv.y);
    uv.x += fract(row * 0.5);
    vec2 c = floor(uv), f = fract(uv);
    float aa = sh_aa(1.0 / 0.17, fw);
    float lip = f.y + 0.18 * (1.0 - pow(abs(f.x * 2.0 - 1.0), 2.0));
    float fl = fract(lip);
    float tileH = smoothstep(0.0, 0.1, fl) * (1.0 - fl);
    float gap = smoothstep(0.0, 0.06, min(f.x, 1.0 - f.x));
    float id = sh_hash2(c + row * 13.0);
    o.h = mix(0.5, tileH * gap, aa) * 0.02;
    o.m = vec3(mix(1.0, (0.62 + 0.5 * tileH) * (0.8 + 0.4 * id) * mix(0.7, 1.0, gap), aa));
    float moss = smoothstep(0.6, 0.85, sh_noise(p * 1.5 + 2.0)) * aa;
    o.m = mix(o.m, vec3(0.62, 0.95, 0.45), moss * 0.5);
    o.rough = 0.85;
  } else if (k == 13) { // thatch: layered straw courses, strands down the slope
    vec2 uv = sh_slopeUV(p, n);
    float course = uv.y / 0.24 + sh_noise(vec3(uv.x * 3.0, 0.0, 0.0)) * 0.4;
    float f = fract(course);
    float aa = sh_aa(1.0 / 0.24, fw);
    float strands = sh_noise(vec3(uv.x * 90.0, uv.y * 6.0, 0.0)) * sh_aa(90.0, fw);
    float clumps = sh_noise(vec3(uv.x * 12.0, uv.y * 2.0, 5.0));
    float layer = mix(0.5, smoothstep(0.0, 0.12, f) * (1.0 - f), aa);
    o.h = layer * 0.03 + strands * 0.004 + clumps * 0.006;
    o.m = vec3(0.68 + 0.36 * layer + 0.22 * strands) * (0.86 + 0.28 * clumps);
    o.rim = 1.25;
  } else if (k == 14) { // rock: strata, cracks, lichen, moss on top
    float strata = sh_noise(p * vec3(1.2, 7.0, 1.2) + sh_noise(p * 2.0) * 1.2);
    float nn = sh_fbm(p * 3.0);
    float crack = (1.0 - smoothstep(0.0, 0.025, abs(sh_noise(p * 3.2 + sh_noise(p * 1.4) * 1.6 + 9.0) - 0.5)))
      * smoothstep(0.45, 0.7, sh_noise(p * 1.1 + 21.0)) * sh_aa(6.0, fw);
    float fine = sh_noise(p * 27.0) * sh_aa(27.0, fw);
    o.h = nn * 0.03 + strata * 0.01 - crack * 0.003 + fine * 0.002;
    o.m = vec3(0.8 + 0.32 * nn + 0.12 * strata - 0.35 * crack + 0.05 * fine);
    float lichen = smoothstep(0.7, 0.8, sh_noise(p * 6.0 + 3.0)) * sh_aa(6.0, fw);
    o.m = mix(o.m, vec3(1.25, 1.2, 0.85), lichen * 0.35);
    float moss = smoothstep(0.5, 0.8, n.y + (sh_fbm(p * 2.2 + 5.0) - 0.5) * 0.8);
    o.m = mix(o.m, vec3(0.5, 0.92, 0.3) * (0.85 + 0.3 * nn) * 1.3, moss * 0.8);
  } else if (k == 15) { // dirt / mud: clods and pebbles
    vec3 c = sh_cell(p.xz * 8.0 + p.y * 3.0);
    float aa = sh_aa(8.0, fw);
    float peb = smoothstep(0.42, 0.2, c.x) * step(0.6, c.z) * aa;
    float nn = sh_fbm(p * 5.0);
    o.h = peb * 0.006 + nn * 0.01;
    o.m = vec3(0.86 + 0.24 * nn + 0.22 * peb);
  } else if (k == 16) { // hair: strands flowing down, darker roots, soft sheen
    float band = sh_noise(p * vec3(9.0, 1.2, 9.0));
    float s = sh_noise(p * vec3(110.0, 6.0, 110.0) + band * 3.0) * sh_aa(110.0, fw);
    o.h = band * 0.006 + s * 0.0008;
    o.m = vec3(0.78 + 0.3 * band + 0.2 * s);
    o.rough = 0.5;
    o.rim = 1.5;
    o.trans = 0.4;
  } else if (k == 17) { // bone / antler / horn: porous and pale
    float nn = sh_fbm(p * 9.0);
    float pit = smoothstep(0.72, 0.9, sh_noise(p * 45.0)) * sh_aa(45.0, fw);
    float ring = (sin(p.y * 70.0 + nn * 4.0) * 0.5 + 0.5) * sh_aa(11.0, fw);
    o.h = nn * 0.002 - pit * 0.0008 + ring * 0.0006;
    o.m = vec3(0.92 + 0.12 * nn - 0.2 * pit + 0.05 * ring);
    o.rough = 0.75;
  } else { // plain: gentle variation so nothing looks like plastic
    float nn = sh_noise(p * 2.5);
    o.h = nn * 0.002;
    o.m = vec3(0.95 + 0.1 * nn);
  }
  return o;
}

vec3 sh_perturb(vec3 pos, vec3 nrm, float h, float fd) {
  vec3 sx = dFdx(pos), sy = dFdy(pos);
  vec3 r1 = cross(sy, nrm), r2 = cross(nrm, sx);
  float det = dot(sx, r1) * fd;
  vec2 dh = vec2(dFdx(h), dFdy(h));
  vec3 grad = sign(det) * (dh.x * r1 + dh.y * r2);
  float gl = length(grad), gm = abs(det) * 1.5; // clamp spikes from pattern seams
  if (gl > gm) grad *= gm / gl;
  return normalize(abs(det) * nrm - grad);
}
`;

const SURFACE_FRAG_PARS = /* glsl */ `
varying float vSurf;
varying vec3 vRest;
varying vec3 vRestN;
uniform vec3 uRimColor;
uniform float uRimStrength;
uniform vec3 uSunView;
uniform vec3 uSunColor;
uniform float uDetail;
${SURFACE_GLSL}
`;

const SURFACE_FRAG_COLOR = /* glsl */ `
float sh_dist = length(vViewPosition);
float sh_fade = (1.0 - smoothstep(28.0, 80.0, sh_dist)) * uDetail;
ShOut sh_o; sh_o.m = vec3(1.0); sh_o.h = 0.0; sh_o.rough = 1.0; sh_o.rim = 1.0; sh_o.trans = 0.0;
if (sh_fade > 0.001) {
  float sh_fw = max(length(fwidth(vRest)), 1e-5);
  sh_o = sh_surface(int(vSurf + 0.5), vRest, normalize(vRestN), sh_fw);
  diffuseColor.rgb *= mix(vec3(1.0), sh_o.m, sh_fade);
}
`;

const SURFACE_FRAG_ROUGH = /* glsl */ `
roughnessFactor = clamp(roughnessFactor * mix(1.0, sh_o.rough, sh_fade), 0.04, 1.0);
`;

const SURFACE_FRAG_NORMAL = /* glsl */ `
if (sh_fade > 0.001) normal = sh_perturb(-vViewPosition, normal, sh_o.h * sh_fade, faceDirection);
`;

const SURFACE_FRAG_LIGHT = /* glsl */ `
{
  vec3 sh_v = normalize(vViewPosition);
  float sh_nv = clamp(dot(normal, sh_v), 0.0, 1.0);
  // the rim follows the albedo, so dark surfaces (pine needles, iron) don't turn glassy
  float sh_lum = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
  outgoingLight += uRimColor * pow(1.0 - sh_nv, 3.0) * uRimStrength * sh_o.rim * (0.15 + 0.85 * diffuseColor.rgb) * smoothstep(0.015, 0.2, sh_lum);
  float sh_back = pow(clamp(dot(-sh_v, uSunView), 0.0, 1.0), 3.0) * (0.4 + 0.6 * clamp(-dot(normal, uSunView) + 0.3, 0.0, 1.0));
  outgoingLight += diffuseColor.rgb * uSunColor * sh_back * sh_o.trans * 0.22;
}
`;

/** Injects the surface shader into a standard material (idempotent). */
export function applySurfaceShader<T extends THREE.MeshStandardMaterial>(mat: T): T {
  if ((mat.userData as { surface?: boolean }).surface) return mat;
  mat.userData.surface = true;
  const prev = mat.onBeforeCompile;
  mat.onBeforeCompile = (sh, r) => {
    prev?.call(mat, sh, r);
    Object.assign(sh.uniforms, SURFACE_UNIFORMS);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\n' + SURFACE_VERT_PARS)
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n' + SURFACE_VERT);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + SURFACE_FRAG_PARS)
      .replace('#include <color_fragment>', '#include <color_fragment>\n' + SURFACE_FRAG_COLOR)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + SURFACE_FRAG_ROUGH)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n' + SURFACE_FRAG_NORMAL)
      .replace('#include <opaque_fragment>', SURFACE_FRAG_LIGHT + '\n#include <opaque_fragment>');
  };
  // the key must differ for materials whose own hook (wind, dithering…) differs
  const prevSrc = prev ? prev.toString() : '';
  mat.customProgramCacheKey = () => 'or-surface-v2|' + prevSrc;
  return mat;
}

/** Main shared material: vertex colors + surface kinds. Smooth where the geometry's normals are smooth. */
export const matStandard = applySurfaceShader(new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.88,
  metalness: 0,
}));
matStandard.name = 'or-standard';

/** Shared metal material (blades, armor plates, iron bands). Reflects scene.environment. */
export const matMetal = applySurfaceShader(new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.4,
  metalness: 0.8,
}));
matMetal.name = 'or-metal';

/** Double-sided variant for thin surfaces seen from both sides (capes, banners, awnings, leaf cards). */
export const matCloth = applySurfaceShader(new THREE.MeshStandardMaterial({
  vertexColors: true,
  roughness: 0.92,
  metalness: 0,
  side: THREE.DoubleSide,
}));
matCloth.name = 'or-cloth';

const emissiveCache = new Map<string, THREE.MeshStandardMaterial>();

/** Glowing material, cached by color+intensity (eyes, crystals, embers, runes). */
export function matEmissive(hex: number, intensity = 1.6): THREE.MeshStandardMaterial {
  const key = hex.toString(16) + ':' + intensity.toFixed(3);
  let m = emissiveCache.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: hex,
      emissive: hex,
      emissiveIntensity: intensity,
      roughness: 0.6,
      metalness: 0,
    });
    m.name = 'or-emissive-' + key;
    emissiveCache.set(key, m);
  }
  return m;
}

// Deterministic jitter so the same model always gets the same colors.
let colorState = 0x9e3779b9;
function colorRand(): number {
  colorState |= 0;
  colorState = (colorState + 0x6d2b79f5) | 0;
  let t = Math.imul(colorState ^ (colorState >>> 15), 1 | colorState);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
/** Reset the color jitter sequence (call with a model seed for stable variety). */
export function setColorSeed(seed: number): void {
  colorState = (seed * 2654435761) | 0;
}

const tmpColor = new THREE.Color();

/**
 * Converts a geometry to non-indexed, drops uvs, and writes per-vertex `color` (with per-face
 * brightness jitter ±jitter; use 0 on smooth parts) and `surf` (surface kind).
 * `group` = triangles sharing one jitter value.
 */
export function colored(
  geo: THREE.BufferGeometry,
  color: THREE.ColorRepresentation,
  jitter = 0.06,
  group = 1,
  surf: SurfaceKind | number = 'plain',
): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal' && name !== 'skinIndex' && name !== 'skinWeight') g.deleteAttribute(name);
  }
  g.morphAttributes = {};
  g.clearGroups();
  if (!g.attributes.normal) g.computeVertexNormals();
  const count = g.attributes.position.count;
  const colors = new Float32Array(count * 3);
  tmpColor.set(color);
  const per = 3 * Math.max(1, group);
  let f = 1;
  for (let v = 0; v < count; v++) {
    if (v % per === 0) f = 1 + (colorRand() * 2 - 1) * jitter;
    colors[v * 3] = tmpColor.r * f;
    colors[v * 3 + 1] = tmpColor.g * f;
    colors[v * 3 + 2] = tmpColor.b * f;
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  setSurface(g, surf);
  return g;
}

/** Writes (or overwrites) the `surf` attribute of a geometry. */
export function setSurface(g: THREE.BufferGeometry, surf: SurfaceKind | number): THREE.BufferGeometry {
  const id = typeof surf === 'number' ? surf : SURF[surf];
  const arr = new Float32Array(g.attributes.position.count).fill(id);
  g.setAttribute('surf', new THREE.BufferAttribute(arr, 1));
  return g;
}

/** Merges vertex-colored geometries (position, normal, color, surf) into one geometry. */
export function mergeColored(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const keep = ['position', 'normal', 'color', 'surf'];
  // Extra attributes (e.g. skinIndex/skinWeight) survive only if every geometry has them.
  const extra = new Set<string>(geos.length ? Object.keys(geos[0].attributes) : []);
  for (const g of geos) for (const n of [...extra]) if (!g.attributes[n] || keep.includes(n)) extra.delete(n);
  const prepared = geos.map((g) => {
    let h = g.index ? g.toNonIndexed() : g;
    for (const n of Object.keys(h.attributes)) {
      if (!keep.includes(n) && !extra.has(n)) h.deleteAttribute(n);
    }
    if (!h.attributes.color) h = colored(h, 0xffffff, 0);
    if (!h.attributes.surf) setSurface(h, 0);
    h.morphAttributes = {};
    h.clearGroups();
    return h;
  });
  if (prepared.length === 1) return prepared[0];
  const merged = mergeGeometries(prepared, false);
  if (!merged) throw new Error('mergeColored: incompatible geometry attributes');
  for (const g of prepared) g.dispose();
  return merged;
}
