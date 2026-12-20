// Shared materials and vertex-color helpers for every procedural model.
// All models are flat-shaded, vertex-colored geometry merged per material.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Main shared material: vertex colors, flat shading, matte. */
export const matStandard = new THREE.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.9,
  metalness: 0,
});
matStandard.name = 'or-standard';

/** Shared metal material (blades, armor plates, iron bands). Looks best with scene.environment set. */
export const matMetal = new THREE.MeshStandardMaterial({
  vertexColors: true,
  flatShading: true,
  roughness: 0.45,
  metalness: 0.6,
});
matMetal.name = 'or-metal';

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
      flatShading: true,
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
 * Converts a geometry to non-indexed, drops uvs, and writes a per-vertex `color`
 * attribute with per-face brightness jitter (±jitter). `group` = number of triangles that
 * share one jitter value (2 makes box quads read as single blocks, e.g. masonry).
 */
export function colored(
  geo: THREE.BufferGeometry,
  color: THREE.ColorRepresentation,
  jitter = 0.06,
  group = 1,
): THREE.BufferGeometry {
  const g = geo.index ? geo.toNonIndexed() : geo;
  if (g !== geo) geo.dispose();
  for (const name of Object.keys(g.attributes)) {
    if (name !== 'position' && name !== 'normal') g.deleteAttribute(name);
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
  return g;
}

/** Merges vertex-colored geometries (position, normal, color only) into one geometry. */
export function mergeColored(geos: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const keep = ['position', 'normal', 'color'];
  // Extra attributes (e.g. skinIndex/skinWeight) survive only if every geometry has them.
  const extra = new Set<string>(geos.length ? Object.keys(geos[0].attributes) : []);
  for (const g of geos) for (const n of [...extra]) if (!g.attributes[n] || keep.includes(n)) extra.delete(n);
  const prepared = geos.map((g) => {
    let h = g.index ? g.toNonIndexed() : g;
    for (const n of Object.keys(h.attributes)) {
      if (!keep.includes(n) && !extra.has(n)) h.deleteAttribute(n);
    }
    if (!h.attributes.color) h = colored(h, 0xffffff, 0);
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
