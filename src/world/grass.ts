import * as THREE from 'three';
import { groundHeight, regionMasks, roadDistance, makeNoise2D, LOC } from '../logic/world';
import { hash2 } from './util';

const TILE = 20;
const RADIUS = 3; // tiles around the camera -> 7x7
const nG = makeNoise2D(2024);

function bladeClump(): THREE.BufferGeometry {
  const pos: number[] = [], col: number[] = [], nor: number[] = [];
  const base = new THREE.Color('#33501f'), tip = new THREE.Color('#9fb064');
  for (let b = 0; b < 6; b++) {
    const a = (b / 6) * Math.PI + Math.random() * 0.4;
    const r = 0.12 + Math.random() * 0.1;
    const ox = Math.cos(a * 2.3) * r, oz = Math.sin(a * 2.3) * r;
    const h = 0.3 + Math.random() * 0.32;
    const w = 0.045;
    const dx = Math.cos(a) * w, dz = Math.sin(a) * w;
    const lean = 0.1 + Math.random() * 0.1;
    const lx = Math.cos(a + 1.57) * lean, lz = Math.sin(a + 1.57) * lean;
    const p0 = [ox - dx, 0, oz - dz], p1 = [ox + dx, 0, oz + dz];
    const p2 = [ox - dx * 0.6 + lx * 0.5, h * 0.55, oz - dz * 0.6 + lz * 0.5], p3 = [ox + dx * 0.6 + lx * 0.5, h * 0.55, oz + dz * 0.6 + lz * 0.5];
    const p4 = [ox + lx, h, oz + lz];
    const tri = (A: number[], B: number[], Cc: number[], ya: number, yb: number, yc: number) => {
      for (const [p, y] of [[A, ya], [B, yb], [Cc, yc]] as [number[], number][]) {
        pos.push(p[0], p[1], p[2]);
        const c = base.clone().lerp(tip, y);
        col.push(c.r, c.g, c.b);
        nor.push(0, 1, 0);
      }
    };
    tri(p0, p1, p2, 0, 0, 0.55); tri(p1, p3, p2, 0, 0.55, 0.55); tri(p2, p3, p4, 0.55, 0.55, 1);
    // back faces (double-sided without material side flag)
    tri(p0, p2, p1, 0, 0.55, 0); tri(p1, p2, p3, 0, 0.55, 0.55); tri(p2, p4, p3, 0.55, 1, 0.55);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}

export class GrassSystem {
  group = new THREE.Group();
  private geo = bladeClump();
  private mat: THREE.MeshLambertMaterial;
  private tiles = new Map<string, THREE.InstancedMesh>();
  private pool: THREE.InstancedMesh[] = [];
  private uniforms = { uTime: { value: 0 }, uPlayer: { value: new THREE.Vector3() }, uCenter: { value: new THREE.Vector3() }, uWind: { value: 1 }, uFade: { value: TILE * (RADIUS + 0.3) } };
  density = 1;
  private maxPerTile = Math.floor(TILE * TILE * 1.6);

  constructor() {
    this.mat = new THREE.MeshLambertMaterial({ vertexColors: true });
    const u = this.uniforms;
    this.mat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          uniform float uTime; uniform vec3 uPlayer; uniform vec3 uCenter; uniform float uWind; uniform float uFade;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vec4 iw = instanceMatrix * vec4(0.0,0.0,0.0,1.0);
          vec3 wbase = (modelMatrix * iw).xyz;
          float hgt = position.y;
          float sway = sin(uTime*1.7 + wbase.x*0.21 + wbase.z*0.17) * 0.5 + sin(uTime*3.1 + wbase.x*0.7) * 0.18;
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
    };
    this.group.name = 'grass';
  }

  private buildTile(tx: number, tz: number, mesh: THREE.InstancedMesh) {
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    let n = 0;
    const x0 = tx * TILE, z0 = tz * TILE;
    const step = 0.85 / Math.sqrt(Math.max(0.05, this.density));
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
        p.set(x, y - 0.05, z);
        q.setFromAxisAngle(up, hash2(x, z, 4) * Math.PI * 2);
        const sc = 0.7 + hash2(x, z, 5) * 0.75;
        s.set(sc, sc * (0.8 + mk.forest * 0.3), sc);
        m.compose(p, q, s);
        mesh.setMatrixAt(n, m);
        // colour variation by region
        const v = hash2(x, z, 6);
        c.setRGB(0.92 + v * 0.16, 0.95 + v * 0.1, 0.8 + v * 0.1);
        if (mk.forest > 0.3) c.multiply(new THREE.Color(0.72, 0.85, 0.7));
        if (mk.bog > 0.3) c.multiply(new THREE.Color(0.95, 0.9, 0.62));
        const dry = nG(x * 0.02 + 40, z * 0.02) * 0.5 + 0.5;
        if (dry > 0.6) c.lerp(new THREE.Color(1.15, 1.05, 0.6), (dry - 0.6) * 1.5);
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
  }

  update(t: number, center: THREE.Vector3, player: THREE.Vector3, wind: number) {
    this.uniforms.uTime.value = t;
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
      if (!this.tiles.has(k) && built < 3) {
        const mesh = this.getMesh();
        this.buildTile(ctx + dx, ctz + dz, mesh);
        this.tiles.set(k, mesh);
        this.group.add(mesh);
        built++;
      }
    }
    for (const [k, mesh] of this.tiles) {
      if (!want.has(k)) { this.group.remove(mesh); this.pool.push(mesh); this.tiles.delete(k); }
    }
  }
}
