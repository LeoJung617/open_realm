import * as THREE from 'three';
import { createNatureGeometries } from '../models/nature';
import { matStandard } from '../models/materials';
import { groundHeight, regionMasks, roadDistance, makeNoise2D, LOCATIONS, PLAYABLE_HALF, WORLD_HALF, slopeAt } from '../logic/world';
import { hash2 } from './util';
import { addCircle } from '../game/collision';

const CHUNK = 200;
const nV = makeNoise2D(5150);
const nW = makeNoise2D(8080);

type Kind = 'pine' | 'oak' | 'birch' | 'deadTree' | 'snowPine' | 'bush' | 'rock' | 'reed' | 'mushroom' | 'flower';

interface Placement { kind: Kind; variant: number; x: number; y: number; z: number; rot: number; scale: number; tilt: number }

/** Spots where nothing should grow (village buildings, sites). */
function blocked(x: number, z: number): boolean {
  for (const l of LOCATIONS) {
    if (l.id === 'wolfwood' || l.id === 'mirefen' || l.id === 'frosthelm' || l.id === 'lake') continue;
    const r = l.id === 'ashford' ? 62 : l.id === 'castle_keep' ? 95 : l.id === 'castle_gate' ? 40 : l.radius + 4;
    if (Math.hypot(x - l.x, z - l.z) < r) return true;
  }
  return false;
}

export function createTreeMaterial(): { mat: THREE.MeshStandardMaterial; uniforms: { uTime: { value: number }; uWind: { value: number } } } {
  const mat = matStandard.clone();
  const uniforms = { uTime: { value: 0 }, uWind: { value: 1 } };
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, uniforms);
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime; uniform float uWind;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
          vec3 ib = (instanceMatrix * vec4(0.0,0.0,0.0,1.0)).xyz;
        #else
          vec3 ib = vec3(0.0);
        #endif
        float hf = max(position.y - 1.5, 0.0);
        float sw = sin(uTime*0.9 + ib.x*0.13 + ib.z*0.11) * 0.6 + sin(uTime*2.1 + ib.x*0.5) * 0.15;
        transformed.x += sw * hf * 0.018 * uWind;
        transformed.z += cos(uTime*0.7 + ib.z*0.17) * hf * 0.012 * uWind;
        #ifdef USE_INSTANCING
          vec4 camW = modelMatrix * instanceMatrix * vec4(transformed, 1.0);
        #else
          vec4 camW = modelMatrix * vec4(transformed, 1.0);
        #endif
        vCamDist = distance(camW.xyz, cameraPosition);`)
      .replace('#include <common>', '#include <common>\nvarying float vCamDist;');
    // screen-door fade for foliage right in front of the camera, so canopies never fill the view
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying float vCamDist;')
      .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
        float nearA = smoothstep(2.2, 5.5, vCamDist);
        float dith = fract(sin(dot(floor(gl_FragCoord.xy), vec2(12.9898, 78.233))) * 43758.5453);
        if (nearA < dith) discard;`);
  };
  return { mat, uniforms };
}

export class Vegetation {
  group = new THREE.Group();
  private chunks: { center: THREE.Vector3; group: THREE.Group }[] = [];
  uniforms: { uTime: { value: number }; uWind: { value: number } };
  count = 0;

  constructor() {
    const geos = createNatureGeometries() as unknown as Record<Kind, THREE.BufferGeometry[]>;
    const { mat, uniforms } = createTreeMaterial();
    this.uniforms = uniforms;
    const byChunk = new Map<string, Placement[]>();
    const push = (p: Placement) => {
      const k = `${Math.floor(p.x / CHUNK)},${Math.floor(p.z / CHUNK)}`;
      let a = byChunk.get(k);
      if (!a) { a = []; byChunk.set(k, a); }
      a.push(p);
    };
    const STEP = 6;
    const lim = WORLD_HALF - 30;
    for (let gx = -lim; gx < lim; gx += STEP) {
      for (let gz = -lim; gz < lim; gz += STEP) {
        const x = gx + (hash2(gx, gz, 11) - 0.5) * STEP * 0.9;
        const z = gz + (hash2(gx, gz, 12) - 0.5) * STEP * 0.9;
        const edge = Math.max(Math.abs(x), Math.abs(z));
        const y = groundHeight(x, z);
        if (y < 0.3 && !(y > -0.6 && regionMasks(x, z).bog > 0.3)) continue;
        if (blocked(x, z)) continue;
        const rd = roadDistance(x, z);
        if (rd < 5) continue;
        const m = regionMasks(x, z);
        const r = hash2(x, z, 13);
        const cluster = nV(x * 0.012, z * 0.012) * 0.5 + 0.5; // groves
        const slope = slopeAt(x, z);
        let kind: Kind | null = null;
        let scale = 1;
        const outside = edge > PLAYABLE_HALF - 40;
        if (m.snow > 0.35) {
          if (y > 75) { if (r < 0.05) kind = 'rock'; }
          else if (r < 0.28 * (0.5 + cluster)) kind = 'snowPine';
          else if (r < 0.36) kind = 'rock';
        } else if (m.bog > 0.4) {
          if (y < 0.9 && r < 0.45) kind = 'reed';
          else if (r < 0.1) kind = 'deadTree';
          else if (r < 0.16) kind = 'bush';
          else if (r < 0.2) kind = 'mushroom';
          else if (r < 0.24 && y > 0.8) kind = 'oak';
        } else if (m.forest > 0.35) {
          const dens = 0.55 + m.forest * 0.35;
          if (r < dens * 0.62) kind = 'pine';
          else if (r < dens * 0.82) kind = cluster > 0.55 ? 'oak' : 'pine';
          else if (r < dens * 0.9) kind = 'birch';
          else if (r < dens * 0.95) kind = 'deadTree';
          else if (r < dens * 1.05) kind = 'bush';
          else if (r < dens * 1.12) kind = 'mushroom';
          else if (r < dens * 1.16) kind = 'rock';
        } else if (m.castle > 0.3) {
          if (r < 0.02) kind = 'deadTree';
          else if (r < 0.05) kind = 'rock';
          else if (r < 0.08) kind = 'bush';
        } else {
          // meadow: groves + scattered
          const grove = cluster > 0.68 ? (cluster - 0.68) * 2.6 : 0;
          if (r < grove * 0.7) kind = hash2(x, z, 14) < 0.55 ? 'oak' : hash2(x, z, 15) < 0.5 ? 'birch' : 'pine';
          else if (r < grove * 0.7 + 0.012) kind = 'oak';
          else if (r < grove * 0.7 + 0.05) kind = 'bush';
          else if (r < grove * 0.7 + 0.075) kind = 'rock';
          else if (r < grove * 0.7 + 0.13) kind = 'flower';
        }
        if (outside && !kind && r < 0.3) kind = m.snow > 0.2 ? 'snowPine' : 'pine';
        if (!kind) continue;
        if (slope > 38 && kind !== 'rock') { if (r < 0.5) kind = 'rock'; else continue; }
        const arr = geos[kind];
        if (!arr || arr.length === 0) continue;
        const variant = Math.floor(hash2(x, z, 16) * arr.length);
        scale = 0.75 + hash2(x, z, 17) * 0.6;
        if (kind === 'rock') scale = 0.5 + hash2(x, z, 18) * (slope > 30 ? 2.2 : 1.1);
        const tilt = kind === 'deadTree' ? (hash2(x, z, 19) - 0.5) * 0.2 : (hash2(x, z, 19) - 0.5) * 0.06;
        push({ kind, variant, x, y: y - 0.1, z, rot: hash2(x, z, 20) * Math.PI * 2, scale, tilt });
        // colliders for trunks / rocks within playable area
        if (!outside) {
          if (kind === 'pine' || kind === 'oak' || kind === 'birch' || kind === 'deadTree' || kind === 'snowPine') addCircle(x, z, 0.45 * scale, 'tree');
          else if (kind === 'rock' && scale > 0.9) addCircle(x, z, 0.7 * scale, 'rock');
        }
        // occasional extra small things under trees
        if ((kind === 'pine' || kind === 'oak') && hash2(x, z, 21) < 0.25 && geos.bush.length) {
          const bx = x + (hash2(x, z, 22) - 0.5) * 4, bz = z + (hash2(x, z, 23) - 0.5) * 4;
          push({ kind: 'bush', variant: Math.floor(hash2(bx, bz, 24) * geos.bush.length), x: bx, y: groundHeight(bx, bz) - 0.1, z: bz, rot: hash2(bx, bz, 25) * 6.28, scale: 0.6 + hash2(bx, bz, 26) * 0.6, tilt: 0 });
        }
      }
    }

    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), s = new THREE.Vector3(), pv = new THREE.Vector3();
    const col = new THREE.Color();
    for (const [k, list] of byChunk) {
      const [cx, cz] = k.split(',').map(Number);
      const g = new THREE.Group();
      const groups = new Map<string, Placement[]>();
      for (const p of list) {
        const gk = `${p.kind}:${p.variant}`;
        let a = groups.get(gk);
        if (!a) { a = []; groups.set(gk, a); }
        a.push(p);
      }
      for (const [gk, ps] of groups) {
        const [kind, vs] = gk.split(':');
        const geo = geos[kind as Kind][Number(vs)];
        const im = new THREE.InstancedMesh(geo, mat, ps.length);
        ps.forEach((p, i) => {
          e.set(p.tilt, p.rot, p.tilt * 0.5);
          q.setFromEuler(e);
          s.setScalar(p.scale);
          pv.set(p.x, p.y, p.z);
          mtx.compose(pv, q, s);
          im.setMatrixAt(i, mtx);
          const v = hash2(p.x, p.z, 30);
          col.setRGB(0.88 + v * 0.24, 0.9 + v * 0.18, 0.88 + v * 0.16);
          if (kind !== 'rock' && nW(p.x * 0.01, p.z * 0.01) > 0.4) col.multiply(new THREE.Color(1.08, 1.0, 0.82)); // autumn-ish tint patches
          im.setColorAt(i, col);
        });
        im.instanceMatrix.needsUpdate = true;
        im.computeBoundingSphere();
        im.castShadow = kind !== 'flower' && kind !== 'reed' && kind !== 'mushroom';
        im.receiveShadow = true;
        g.add(im);
        this.count += ps.length;
      }
      const center = new THREE.Vector3((cx + 0.5) * CHUNK, 0, (cz + 0.5) * CHUNK);
      this.chunks.push({ center, group: g });
      this.group.add(g);
    }
    this.group.name = 'vegetation';
  }

  update(t: number, cam: THREE.Vector3, wind: number) {
    this.uniforms.uTime.value = t;
    this.uniforms.uWind.value = 0.5 + wind * 1.5;
    for (const c of this.chunks) {
      const d = Math.hypot(c.center.x - cam.x, c.center.z - cam.z);
      c.group.visible = d < 560;
    }
  }
}
