import * as THREE from 'three';
import { getHeightGrid, GRID_N, GRID_STEP, WORLD_HALF, regionMasks, roadDistance, makeNoise2D, LOC } from '../logic/world';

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
  snow: new THREE.Color('#e9eef3'),
  snowShade: new THREE.Color('#c9d3de'),
  rock: new THREE.Color('#6d6860'),
  rockDark: new THREE.Color('#4d4944'),
  sand: new THREE.Color('#b3a074'),
  dirt: new THREE.Color('#7f6847'),
  pave: new THREE.Color('#7b766c'),
  underwater: new THREE.Color('#5a5440'),
};

export function createTerrain(): THREE.Mesh {
  const g = getHeightGrid();
  const N = GRID_N;
  const pos = new Float32Array(N * N * 3);
  const col = new Float32Array(N * N * 3);
  const tmp = new THREE.Color();
  for (let iz = 0; iz < N; iz++) {
    for (let ix = 0; ix < N; ix++) {
      const i = iz * N + ix;
      const x = -WORLD_HALF + ix * GRID_STEP;
      const z = -WORLD_HALF + iz * GRID_STEP;
      const h = g[i];
      pos[i * 3] = x; pos[i * 3 + 1] = h; pos[i * 3 + 2] = z;
      // slope from grid neighbours
      const hl = g[iz * N + Math.max(0, ix - 1)], hr = g[iz * N + Math.min(N - 1, ix + 1)];
      const hu = g[Math.max(0, iz - 1) * N + ix], hd = g[Math.min(N - 1, iz + 1) * N + ix];
      const sx = (hr - hl) / (2 * GRID_STEP), sz = (hd - hu) / (2 * GRID_STEP);
      const slope = Math.atan(Math.hypot(sx, sz)) * 180 / Math.PI;
      colorAt(x, z, h, slope, tmp);
      col[i * 3] = tmp.r; col[i * 3 + 1] = tmp.g; col[i * 3 + 2] = tmp.b;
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
  geo.setIndex(new THREE.BufferAttribute(idx, 1));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();

  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.95, metalness: 0 });
  // subtle procedural detail breakup in shader (world-space noise brightness)
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvWPos = (modelMatrix * vec4(transformed,1.0)).xyz;');
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>\nvarying vec3 vWPos;
        float th(vec2 p){ return fract(sin(dot(p, vec2(127.1,311.7))) * 43758.5453); }
        float tn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          return mix(mix(th(i),th(i+vec2(1,0)),f.x), mix(th(i+vec2(0,1)),th(i+vec2(1,1)),f.x), f.y); }`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        float dn = tn(vWPos.xz*0.35)*0.6 + tn(vWPos.xz*1.7)*0.4;
        diffuseColor.rgb *= 0.88 + dn*0.24;`);
  };
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  mesh.castShadow = false;
  mesh.name = 'terrain';
  return mesh;
}

function colorAt(x: number, z: number, h: number, slope: number, out: THREE.Color) {
  const m = regionMasks(x, z);
  const v = nC(x * 0.02, z * 0.02) * 0.5 + 0.5;
  const v2 = nD(x * 0.06, z * 0.06) * 0.5 + 0.5;
  // meadow base
  out.copy(C.grass).lerp(C.grassDry, Math.max(0, v - 0.45) * 1.4).lerp(C.grassLush, Math.max(0, 0.4 - v) * 1.5);
  // forest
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
  // snow region: snow on higher ground, rock on slopes
  if (m.snow > 0.05) {
    const f = THREE.MathUtils.smoothstep(h, 34, 46) * THREE.MathUtils.smoothstep(m.snow, 0.1, 0.5);
    out.lerp(C.snow.clone().lerp(C.snowShade, v2 * 0.6), f);
  }
  // border mountain snow caps
  if (h > 95) out.lerp(C.snow, THREE.MathUtils.smoothstep(h, 95, 120));
  // shore sand
  if (h < 1.6 && m.bog < 0.3) out.lerp(C.sand, THREE.MathUtils.smoothstep(1.6 - h, 0, 1.0));
  if (h < -0.3) out.lerp(C.underwater, THREE.MathUtils.smoothstep(-h, 0.3, 2.5));
  // rock on steep slopes
  if (slope > 26) {
    const rc = C.rock.clone().lerp(C.rockDark, v2);
    if (h > 45 && m.snow > 0.3) rc.lerp(C.snowShade, 0.25);
    out.lerp(rc, THREE.MathUtils.smoothstep(slope, 26, 40));
  }
  // roads
  const rd = roadDistance(x, z);
  if (rd < 7) {
    const dc = C.dirt.clone().lerp(C.mud, m.bog * 0.6);
    if (m.snow > 0.4 && h > 40) dc.lerp(C.snowShade, 0.55);
    out.lerp(dc, (1 - THREE.MathUtils.smoothstep(rd, 2.5, 7)) * 0.92);
  }
  // village: trampled dirt around the square, paved castle courtyard
  const dv = Math.hypot(x - LOC.ashford.x, z - LOC.ashford.z);
  if (dv < 22) out.lerp(C.dirt, (1 - THREE.MathUtils.smoothstep(dv, 10, 22)) * 0.85);
  const dk = Math.hypot(x - LOC.castle_keep.x, z - LOC.castle_keep.z);
  if (dk < 75) out.lerp(C.pave, (1 - THREE.MathUtils.smoothstep(dk, 55, 75)) * 0.9);
  // camps: dirt circle
  for (const id of ['camp_ashford', 'camp_wolfwood', 'camp_mirefen', 'camp_frost', 'camp_castle', 'bandit_camp']) {
    const l = LOC[id];
    const d = Math.hypot(x - l.x, z - l.z);
    const r = id === 'bandit_camp' ? 22 : 7;
    if (d < r) out.lerp(C.dirt, (1 - THREE.MathUtils.smoothstep(d, r * 0.4, r)) * 0.7);
  }
  // tiny per-vertex jitter
  const j = 0.94 + v2 * 0.12;
  out.multiplyScalar(j);
}
