import * as THREE from 'three';
import { getHeightGrid, GRID_N, GRID_STEP, WORLD_HALF, regionMasks, roadDistance, makeNoise2D, LOC } from '../logic/world';
import { SURFACE_GLSL, SURFACE_UNIFORMS } from '../models/materials';

const nC = makeNoise2D(777);
const nD = makeNoise2D(31337);

const C = {
  grass: new THREE.Color('#587a35'),
  grassDry: new THREE.Color('#878a4c'),
  grassLush: new THREE.Color('#466a2d'),
  forest: new THREE.Color('#34502a'),
  forestMoss: new THREE.Color('#45602c'),
  bog: new THREE.Color('#4f5530'),
  mud: new THREE.Color('#3e3626'),
  snow: new THREE.Color('#dde4ec'),
  snowShade: new THREE.Color('#b4c2d3'),
  rock: new THREE.Color('#6d6860'),
  rockDark: new THREE.Color('#4d4944'),
  sand: new THREE.Color('#b3a074'),
  dirt: new THREE.Color('#7f6847'),
  pave: new THREE.Color('#7b766c'),
  underwater: new THREE.Color('#5a5440'),
};

/**
 * Terrain: smooth-shaded height grid. The vertex colour carries the art-directed ground palette
 * (meadow, forest floor, bog, lake bed); a `terr` attribute carries overlay weights (dirt, paving,
 * snow, sand) that the shader turns into crisp, noisy-edged materials with procedural detail:
 * grass breakup, pebbled dirt and ruts, cobblestones, rock strata on steep slopes, soft snow.
 */
export function createTerrain(): THREE.Mesh {
  const g = getHeightGrid();
  const N = GRID_N;
  const pos = new Float32Array(N * N * 3);
  const col = new Float32Array(N * N * 3);
  const ter = new Float32Array(N * N * 4);
  const tmp = new THREE.Color();
  const w = [0, 0, 0, 0];
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const i = iz * N + ix;
      const x = -WORLD_HALF + ix * GRID_STEP;
      const z = -WORLD_HALF + iz * GRID_STEP;
      const h = g[i];
      pos[i * 3] = x; pos[i * 3 + 1] = h; pos[i * 3 + 2] = z;
      sampleGround(x, z, h, tmp, w);
      col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
      ter[i * 4] = w[0]; ter[i * 4 + 1] = w[1]; ter[i * 4 + 2] = w[2]; ter[i * 4 + 3] = w[3];
    }
  }
  const idx = new Uint32Array((N - 1) * (N - 1) * 6);
  let k = 0;
  for (let iz = 0; iz < N - 1; iz++) {
    for (let ix = 0; ix < N - 1; ix++) {
      const a = iz * N + ix, b = (iz + 1) * N + ix, c = (iz + 1) * N + ix + 1, d = iz * N + ix + 1;
      idx[k++] = a; idx[k++] = b; idx[k++] = d;
      idx[k++] = b; idx[k++] = c; idx[k++] = d;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('terr', new THREE.BufferAttribute(ter, 4));
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = createTerrainMaterial();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'terrain';
  return mesh;
}

/**
 * Large-scale ground breakup shared by the terrain (fragment) and grass (vertex) shaders, so grass
 * roots always match the ground: patches of lighter/darker, drier/lusher ground at 80 m, 22 m and 5 m.
 */
export const GROUND_MACRO_GLSL = /* glsl */ `
float gm_h(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float gm_n(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(gm_h(i), gm_h(i + vec3(1.0, 0.0, 0.0)), f.x), mix(gm_h(i + vec3(0.0, 1.0, 0.0)), gm_h(i + vec3(1.0, 1.0, 0.0)), f.x), f.y),
             mix(mix(gm_h(i + vec3(0.0, 0.0, 1.0)), gm_h(i + vec3(1.0, 0.0, 1.0)), f.x), mix(gm_h(i + vec3(0.0, 1.0, 1.0)), gm_h(i + vec3(1.0, 1.0, 1.0)), f.x), f.y), f.z);
}
vec3 groundMacro(vec2 xz) {
  float m0 = gm_n(vec3(xz * 0.012, 4.0));
  float m1 = gm_n(vec3(xz * 0.045, 1.0));
  float m2 = gm_n(vec3(xz * 0.19, 7.0));
  vec3 k = vec3(0.8 + 0.12 * m0 + 0.22 * m1 + 0.14 * m2);
  k *= mix(vec3(1.0), vec3(1.12, 1.06, 0.78), smoothstep(0.5, 0.85, m1) * 0.8);  // sun-dried patches
  k *= mix(vec3(1.0), vec3(0.86, 1.0, 0.96), smoothstep(0.55, 0.15, m2) * 0.6);  // lush, cooler hollows
  k *= mix(vec3(1.0), vec3(1.04, 1.0, 0.92), m0 * 0.5);
  return k;
}
`;

export const TERRAIN_UNIFORMS = {
  uDirt: { value: C.dirt.clone() },
  uPave: { value: C.pave.clone() },
  uSnow: { value: C.snow.clone() },
  uSnowShade: { value: C.snowShade.clone() },
  uSand: { value: C.sand.clone() },
  uRock: { value: C.rock.clone() },
  uRockDark: { value: C.rockDark.clone() },
  uTerrDetail: { value: 1 },
  uShNoise: SURFACE_UNIFORMS.uShNoise,
};

function createTerrainMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  mat.name = 'or-terrain';
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, TERRAIN_UNIFORMS);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute vec4 terr;\nvarying vec4 vTerr;\nvarying vec3 vTPos;\nvarying vec3 vTNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvTerr = terr;\nvTPos = position;\nvTNrm = normal;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec4 vTerr; varying vec3 vTPos; varying vec3 vTNrm;
        uniform vec3 uDirt; uniform vec3 uPave; uniform vec3 uSnow; uniform vec3 uSnowShade;
        uniform vec3 uSand; uniform vec3 uRock; uniform vec3 uRockDark; uniform float uTerrDetail;
        ${SURFACE_GLSL}
        ${GROUND_MACRO_GLSL}
      `)
      .replace('#include <color_fragment>', `#include <color_fragment>
        vec3 tp = vTPos;
        vec3 tn = normalize(vTNrm);
        float tDist = length(vViewPosition);
        float tFw = max(length(fwidth(tp)), 1e-4);
        float tNear = (1.0 - smoothstep(40.0, 140.0, tDist)) * uTerrDetail;
        // macro breakup at every distance: patches of lighter/darker, warmer/cooler ground
        float m2 = sh_noise(vec3(tp.xz * 0.19, 7.0));
        float m3 = sh_noise(vec3(tp.xz * 0.9, 3.0)) * sh_aa(0.9, tFw);
        vec3 base = diffuseColor.rgb * groundMacro(tp.xz) * (0.94 + 0.12 * m3);
        // grass micro detail: tufts and clover-dark spots
        float tuft = sh_noise(vec3(tp.xz * 6.0, tp.y)) * sh_aa(6.0, tFw);
        float blade = sh_noise(vec3(tp.xz * vec2(31.0, 37.0), 2.0)) * sh_aa(31.0, tFw);
        float hGrass = 0.02 * tuft + 0.006 * blade;
        base *= 0.9 + 0.14 * tuft + 0.08 * blade;

        // overlay weights with irregular edges
        float e1 = sh_noise(vec3(tp.xz * 0.7, 11.0)), e2 = sh_noise(vec3(tp.xz * 2.9, 5.0));
        float edgeN = (e1 * 0.7 + e2 * 0.3) - 0.5;
        float slope = 1.0 - tn.y;
        float wRock = smoothstep(0.1, 0.2, slope + edgeN * 0.09);
        float wDirt = smoothstep(0.38, 0.62, vTerr.x + edgeN * 0.55);
        float wPave = smoothstep(0.42, 0.58, vTerr.y + edgeN * 0.3);
        float wSnow = smoothstep(0.3, 0.6, vTerr.z + edgeN * 0.4 - slope * 1.2);
        float wSand = smoothstep(0.3, 0.7, vTerr.w + edgeN * 0.4);

        // dirt: pebbles, ruts along tracks, wet in bogs
        vec3 dc = sh_cell(tp.xz * 12.0);
        float peb = pow(clamp(1.0 - dc.x / 0.3, 0.0, 1.0), 1.5) * step(0.72, dc.z) * sh_aa(12.0, tFw) * (0.5 + 0.5 * fract(dc.z * 7.3));
        float clod = sh_fbm(vec3(tp.xz * 2.2, 4.0));
        vec3 dirtC = mix(uDirt, base * 1.15, 0.22) * (0.8 + 0.3 * clod + 0.14 * peb); // takes on the local palette (muddy in the bog)
        dirtC = mix(dirtC, uSnowShade, vTerr.z * 0.45);
        float hDirt = 0.03 * clod + 0.006 * peb;

        // cobbles: rounded stones with dark joints and a little grass between them
        vec3 cc = sh_cell(tp.xz * 2.1);
        float aaC = sh_aa(2.1, tFw);
        float stone = mix(0.8, smoothstep(0.03, 0.16, cc.y - cc.x), aaC);
        vec3 paveC = uPave * mix(0.45, 0.88 + 0.32 * cc.z, stone) * (0.9 + 0.2 * clod);
        paveC = mix(paveC, base * 0.8, (1.0 - stone) * 0.5 * aaC);
        float hPave = stone * (0.025 + 0.015 * (1.0 - cc.x)) * aaC;

        // rock: strata and cracks (world space, no stretching on cliffs)
        float strata = sh_noise(tp * vec3(0.35, 2.2, 0.35) + sh_noise(tp * 0.3) * 1.5);
        float rn = sh_fbm(tp * 0.9);
        float crack = (1.0 - smoothstep(0.0, 0.04, abs(sh_noise(tp * 1.1 + 13.0) - 0.5))) * sh_aa(2.0, tFw);
        vec3 rockC = mix(uRock, uRockDark, rn) * (0.78 + 0.4 * strata - 0.35 * crack);
        rockC *= mix(vec3(0.94, 0.97, 1.05), vec3(1.08, 1.0, 0.9), sh_noise(tp * 0.07)); // warm and cool bands
        float ledge = smoothstep(0.5, 0.8, strata) * smoothstep(0.3, 0.15, slope - 0.1);
        rockC = mix(rockC, base * 0.9, ledge * 0.55); // grass clinging to ledges
        rockC = mix(rockC, uSnowShade, vTerr.z * 0.25);
        float hRock = 0.12 * rn + 0.05 * strata - 0.03 * crack;

        // snow: soft drifts, cool shading in the hollows
        float drift = sh_fbm(vec3(tp.xz * 0.6, 9.0));
        vec3 snowC = mix(uSnowShade, uSnow, 0.55 + 0.45 * drift);
        float hSnow = 0.04 * drift;

        // sand: wind ripples
        float rip = sin(tp.x * 6.0 + tp.z * 2.0 + sh_noise(vec3(tp.xz * 0.8, 1.0)) * 6.0) * 0.5 + 0.5;
        vec3 sandC = uSand * (0.92 + 0.1 * rip * sh_aa(1.0, tFw) + 0.08 * m2);
        float hSand = 0.006 * rip * sh_aa(1.0, tFw);

        vec3 tc = base; float th = hGrass; float tRough = 1.0;
        tc = mix(tc, sandC, wSand); th = mix(th, hSand, wSand);
        tc = mix(tc, dirtC, wDirt); th = mix(th, hDirt, wDirt);
        tc = mix(tc, paveC, wPave); th = mix(th, hPave, wPave);
        tc = mix(tc, rockC, wRock); th = mix(th, hRock, wRock);
        tc = mix(tc, snowC, wSnow); th = mix(th, hSnow, wSnow); tRough = mix(tRough, 0.7, wSnow);
        diffuseColor.rgb = tc;
        float tBump = th * tNear;
      `)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor *= tRough;')
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nif (tNear > 0.001) normal = sh_perturb(-vViewPosition, normal, tBump, faceDirection);');
  };
  mat.customProgramCacheKey = () => 'or-terrain-v1';
  return mat;
}

/** Base ground colour (vertex colour) and overlay weights [dirt, pave, snow, sand] for a grid vertex. */
function sampleGround(x: number, z: number, h: number, out: THREE.Color, w: number[]) {
  const m = regionMasks(x, z);
  const v = nC(x * 0.02, z * 0.02) * 0.5 + 0.5;
  const v2 = nD(x * 0.06, z * 0.06) * 0.5 + 0.5;
  w[0] = 0; w[1] = 0; w[2] = 0; w[3] = 0;
  // meadow base
  out.copy(C.grass).lerp(C.grassDry, Math.max(0, v - 0.45) * 1.4).lerp(C.grassLush, Math.max(0, 0.4 - v) * 1.5);
  // forest floor
  if (m.forest > 0.05) {
    const f = THREE.MathUtils.smoothstep(m.forest, 0.1, 0.6);
    const fc = C.forest.clone().lerp(C.forestMoss, v2);
    out.lerp(fc, f);
  }
  // bog
  if (m.bog > 0.05) {
    const f = THREE.MathUtils.smoothstep(m.bog, 0.1, 0.55);
    const bc = C.bog.clone().lerp(C.mud, THREE.MathUtils.clamp((0.9 - h) * 0.8, 0, 1) * 0.8 + v2 * 0.2);
    out.lerp(bc, f);
  }
  // snow region: snow on higher ground; border mountain caps
  if (m.snow > 0.05) w[2] = Math.max(w[2], THREE.MathUtils.smoothstep(h, 34, 46) * THREE.MathUtils.smoothstep(m.snow, 0.1, 0.5));
  if (h > 95) w[2] = Math.max(w[2], THREE.MathUtils.smoothstep(h, 95, 120));
  if (m.snow > 0.05) out.lerp(C.snowShade, THREE.MathUtils.smoothstep(m.snow, 0.3, 0.9) * 0.35); // frosted grass
  // shore sand and lake bed
  if (h < 1.6 && m.bog < 0.3) w[3] = THREE.MathUtils.smoothstep(1.6 - h, 0, 1.0);
  if (h < -0.3) out.lerp(C.underwater, THREE.MathUtils.smoothstep(-h, 0.3, 2.5));
  // roads
  const rd = roadDistance(x, z);
  if (rd < 7) w[0] = Math.max(w[0], (1 - THREE.MathUtils.smoothstep(rd, 2.5, 7)) * 0.95);
  // village: trampled dirt around the square; paved castle courtyard
  const dv = Math.hypot(x - LOC.ashford.x, z - LOC.ashford.z);
  if (dv < 22) w[0] = Math.max(w[0], (1 - THREE.MathUtils.smoothstep(dv, 10, 22)) * 0.9);
  const dk = Math.hypot(x - LOC.castle_keep.x, z - LOC.castle_keep.z);
  if (dk < 75) w[1] = Math.max(w[1], 1 - THREE.MathUtils.smoothstep(dk, 55, 75));
  // camps: dirt circle
  for (const id of ['camp_ashford', 'camp_wolfwood', 'camp_mirefen', 'camp_frost', 'camp_castle', 'bandit_camp']) {
    const l = LOC[id];
    const d = Math.hypot(x - l.x, z - l.z);
    const r = id === 'bandit_camp' ? 22 : 7;
    if (d < r) w[0] = Math.max(w[0], (1 - THREE.MathUtils.smoothstep(d, r * 0.4, r)) * 0.75);
  }
  // roads through the bog are muddy: darken the base so dirt reads wet there
  if (m.bog > 0.3 && w[0] > 0) out.lerp(C.mud, 0.5);
  // tiny per-vertex jitter
  out.multiplyScalar(0.94 + v2 * 0.12);
}

const _w = [0, 0, 0, 0];
/** Base ground colour at a point (what the terrain draws before overlays) — grass blades use it. */
export function groundColorAt(x: number, z: number, h: number, out: THREE.Color): THREE.Color {
  sampleGround(x, z, h, out, _w);
  return out;
}
