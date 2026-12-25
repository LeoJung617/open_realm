import * as THREE from 'three';
import { groundHeight, regionMasks, roadDistance, makeNoise2D, LOC } from '../logic/world';
import { hash2 } from './util';
import { groundColorAt, GROUND_MACRO_GLSL } from './terrain';
import { SURFACE_UNIFORMS } from '../models/materials';
import { vegFocus } from './vegetation';

const TILE = 20;
const RADIUS = 3; // tiles around the camera -> 7x7
const nG = makeNoise2D(2024);

/**
 * One clump of thin, curved blades (3 triangles each, drawn double-sided). Vertex colour is a
 * root-to-tip gradient (dark root, bright sun-kissed tip); the instance colour is the ground
 * colour under the clump, so blades grow out of the terrain without a visible seam.
 */
function bladeClump(): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], nor: number[] = [], hgtA: number[] = [];
  const rnd = mulberry(77);
  const BLADES = 12;
  for (let b = 0; b < BLADES; b++) {
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * 0.24;
    const ox = Math.cos(a) * r, oz = Math.sin(a) * r;
    const h = 0.3 + rnd() * 0.4;
    const w = 0.022 + rnd() * 0.014;
    const face = rnd() * Math.PI * 2;
    const dx = Math.cos(face) * w, dz = Math.sin(face) * w;
    const bend = 0.08 + rnd() * 0.16;
    const lx = Math.cos(face + 1.57) * bend, lz = Math.sin(face + 1.57) * bend;
    // three rows: root, middle (bent a little), tip (bent more) -> curved blade
    const p0 = [ox - dx, 0, oz - dz], p1 = [ox + dx, 0, oz + dz];
    const p2 = [ox - dx * 0.75 + lx * 0.3, h * 0.5, oz - dz * 0.75 + lz * 0.3], p3 = [ox + dx * 0.75 + lx * 0.3, h * 0.5, oz + dz * 0.75 + lz * 0.3];
    const p4 = [ox + lx, h, oz + lz];
    const tint = 0.9 + rnd() * 0.2;
    const tri = (A: number[], B: number[], Cc: number[], ya: number, yb: number, yc: number) => {
      for (const [p, y] of [[A, ya], [B, yb], [Cc, yc]] as [number[], number][]) {
        pos.push(p[0], p[1], p[2]);
        const k = (0.62 + 0.7 * Math.pow(y, 1.3)) * tint;
        col.push(k * (1 + y * 0.08), k * (1 + y * 0.06), k * (1 - y * 0.12));
        nor.push(0, 1, 0);
        hgtA.push(y);
      }
    };
    tri(p0, p1, p2, 0, 0, 0.5); tri(p1, p3, p2, 0, 0.5, 0.5); tri(p2, p3, p4, 0.5, 0.5, 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('bladeH', new THREE.Float32BufferAttribute(hgtA, 1));
  return g;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class GrassSystem {
  group = new THREE.Group();
  private geo = bladeClump();
  private mat: THREE.MeshLambertMaterial;
  private tiles = new Map<string, THREE.InstancedMesh>();
  private tileLod = new Map<string, boolean>();
  private pool: THREE.InstancedMesh[] = [];
  private uniforms = { uTime: { value: 0 }, uPlayer: { value: new THREE.Vector3() }, uCenter: { value: new THREE.Vector3() }, uWind: { value: 1 }, uFade: { value: TILE * (RADIUS + 0.3) } };
  density = 1;
  private maxPerTile = Math.floor(TILE * TILE * 5.2);

  constructor() {
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.mat.name = 'or-grass';
    const u = this.uniforms;
    this.mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u, { uSunView: SURFACE_UNIFORMS.uSunView, uSunColor: SURFACE_UNIFORMS.uSunColor });
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          uniform float uTime; uniform vec3 uPlayer; uniform vec3 uCenter; uniform float uWind; uniform float uFade;
          attribute float bladeH;
          varying float vBladeH;
          ${GROUND_MACRO_GLSL}`)
        .replace('#include <color_vertex>', `#include <color_vertex>
          {
            vec3 wb = (modelMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
            // same macro breakup the terrain shader applies, so blade roots match the ground
            vColor.rgb *= groundMacro(wb.xz);
          }`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vBladeH = bladeH;
          vec4 iw = instanceMatrix * vec4(0.0,0.0,0.0,1.0);
          vec3 wbase = (modelMatrix * iw).xyz;
          float hgt = position.y;
          float gust = gm_n(vec3(wbase.xz * 0.06 - uTime * 0.35, 3.0));
          float sway = sin(uTime*1.7 + wbase.x*0.21 + wbase.z*0.17) * 0.5 + sin(uTime*3.1 + wbase.x*0.7) * 0.18 + (gust - 0.5) * 1.2;
          transformed.x += sway * hgt * 0.32 * uWind;
          transformed.z += cos(uTime*1.3 + wbase.z*0.23) * hgt * 0.12 * uWind;
          // distance fade (shrink)
          float dc = length(wbase.xz - uCenter.xz);
          float fade = 1.0 - smoothstep(uFade*0.65, uFade, dc);
          // shrink blades right at the camera so they never fill the screen
          fade *= smoothstep(0.8, 2.6, distance(wbase, cameraPosition));
          transformed *= fade;
          // player push
          vec2 dp = wbase.xz - uPlayer.xz;
          float pd = length(dp);
          float push = (1.0 - smoothstep(0.0, 1.6, pd)) * hgt;
          transformed.xz += normalize(dp + 0.0001) * push * 0.9;
          transformed.y -= push * 0.35;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          varying float vBladeH;
          uniform vec3 uSunView; uniform vec3 uSunColor;`)
        // blades are lit like the ground (normal up) on both sides
        .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize( vNormal );')
        .replace('#include <opaque_fragment>', `
          {
            // sun shining through the blades when looking toward it
            vec3 gv = normalize(vViewPosition);
            float back = pow(clamp(dot(-gv, uSunView), 0.0, 1.0), 4.0);
            outgoingLight += diffuseColor.rgb * uSunColor * back * vBladeH * 0.35;
          }
          #include <opaque_fragment>`)
        // the scene target's alpha is the outline weight: grass takes no ink line
        .replace('#include <dithering_fragment>', '#include <dithering_fragment>\ngl_FragColor.a = 0.0;');
    };
    this.mat.customProgramCacheKey = () => 'or-grass-v3';
    this.group.name = 'grass';
  }

  private buildTile(tx: number, tz: number, mesh: THREE.InstancedMesh, lod: boolean) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    let n = 0;
    const x0 = tx * TILE, z0 = tz * TILE;
    const step = (lod ? 0.66 : 0.46) / Math.sqrt(Math.max(0.05, this.density));
    for (let gx = 0; gx < TILE; gx += step) {
      for (let gz = 0; gz < TILE; gz += step) {
        if (n >= this.maxPerTile) break;
        const hx = hash2(x0 + gx, z0 + gz, 1), hz = hash2(x0 + gx, z0 + gz, 2);
        const x = x0 + gx + (hx - 0.5) * step * 1.4, z = z0 + gz + (hz - 0.5) * step * 1.4;
        const mk = regionMasks(x, z);
        let dens = 0.85 + nG(x * 0.05, z * 0.05) * 0.35;
        dens *= 1 - mk.snow * 1.4;
        dens *= 1 - mk.castle * 0.8;
        dens *= 1 - mk.bog * 0.5;
        dens *= 1 - mk.forest * 0.45;
        const rd = roadDistance(x, z);
        if (rd < 4.5) dens *= THREE.MathUtils.smoothstep(rd, 2.5, 4.5);
        const dv = Math.hypot(x - LOC.ashford.x, z - LOC.ashford.z);
        if (dv < 24) dens *= THREE.MathUtils.smoothstep(dv, 14, 24);
        if (hash2(x, z, 3) > dens) continue;
        const y = groundHeight(x, z);
        if (y < 0.15) continue;
        if (y > 40 && mk.snow > 0.2) continue;
        p.set(x, y - 0.04, z);
        q.setFromAxisAngle(up, hash2(x, z, 4) * Math.PI * 2);
        const tall = 0.75 + nG(x * 0.11 + 9, z * 0.11) * 0.35; // meadows with taller and shorter patches
        const sc = (0.7 + hash2(x, z, 5) * 0.6) * tall;
        s.set(sc, sc * (0.85 + mk.forest * 0.3), sc);
        m.compose(p, q, s);
        mesh.setMatrixAt(n, m);
        // the ground colour under the clump (+ slight per-clump variety)
        groundColorAt(x, z, y, c);
        const v = hash2(x, z, 6);
        c.multiplyScalar(0.95 + v * 0.12);
        const dry = nG(x * 0.02 + 40, z * 0.02) * 0.5 + 0.5;
        if (dry > 0.62) c.lerp(new THREE.Color(0.42, 0.4, 0.16), (dry - 0.62) * 0.8);
        mesh.setColorAt(n, c);
        n++;
      }
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.computeBoundingSphere();
  }

  private getMesh(): THREE.InstancedMesh {
    const m = this.pool.pop();
    if (m) return m;
    const mesh = new THREE.InstancedMesh(this.geo, this.mat, this.maxPerTile);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.maxPerTile * 3), 3);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    return mesh;
  }

  setDensity(d: number) {
    this.density = d;
    for (const [k, mesh] of this.tiles) { this.group.remove(mesh); this.pool.push(mesh); this.tiles.delete(k); }
    this.tileLod.clear();
  }

  update(t: number, center: THREE.Vector3, player: THREE.Vector3, wind: number) {
    this.uniforms.uTime.value = t;
    vegFocus.set(player.x, player.y + 1.2, player.z); // plants between the camera and the wanderer open up
    this.uniforms.uPlayer.value.copy(player);
    this.uniforms.uCenter.value.copy(center);
    this.uniforms.uWind.value = 0.6 + wind * 1.4;
    if (this.density <= 0.01) { this.group.visible = false; return; }
    this.group.visible = true;
    const ctx = Math.floor(center.x / TILE), ctz = Math.floor(center.z / TILE);
    const want = new Set<string>();
    let built = 0;
    for (let dz = -RADIUS; dz <= RADIUS; dz++) for (let dx = -RADIUS; dx <= RADIUS; dx++) {
      if (dx * dx + dz * dz > (RADIUS + 0.5) * (RADIUS + 0.5)) continue;
      const k = `${ctx + dx},${ctz + dz}`;
      want.add(k);
      const lod = dx * dx + dz * dz > 2.5; // outer ring: sparser clumps (they are tiny on screen)
      const have = this.tiles.get(k);
      if (built < 3 && (!have || this.tileLod.get(k) !== lod)) {
        const mesh = have ?? this.getMesh();
        this.buildTile(ctx + dx, ctz + dz, mesh, lod);
        if (!have) { this.tiles.set(k, mesh); this.group.add(mesh); }
        this.tileLod.set(k, lod);
        built++;
      }
    }
    for (const [k, mesh] of this.tiles) {
      if (!want.has(k)) { this.group.remove(mesh); this.pool.push(mesh); this.tiles.delete(k); this.tileLod.delete(k); }
    }
  }
}
