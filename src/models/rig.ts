// Rigid-skinned rig builder: parts are authored in a bone's local space and merged into
// one SkinnedMesh per material (each vertex weighted 1.0 to its bone). Few draw calls,
// fully hierarchical animation via bone rotations.
import * as THREE from 'three';
import { colored, matStandard, mergeColored } from './materials';
import { jitterVerts, recolorFaces, xform, type PartOpts, type V3 } from './util';

export class RigBuilder {
  readonly bones: THREE.Bone[] = [];
  readonly byName = new Map<string, THREE.Bone>();
  private parts = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private dirty = true;
  root: THREE.Bone | null = null;

  bone(name: string, parent: THREE.Bone | null, pos: V3): THREE.Bone {
    const b = new THREE.Bone();
    b.name = name;
    b.position.set(pos[0], pos[1], pos[2]);
    if (parent) parent.add(b);
    else this.root = b;
    this.bones.push(b);
    this.byName.set(name, b);
    this.dirty = true;
    return b;
  }

  get(name: string): THREE.Bone {
    const b = this.byName.get(name);
    if (!b) throw new Error('no bone ' + name);
    return b;
  }

  /** Adds a part in `bone` local space. */
  add(bone: THREE.Bone, geo: THREE.BufferGeometry, color: THREE.ColorRepresentation, o: PartOpts = {}): this {
    if (o.bumpy) jitterVerts(geo, o.bumpy, o.seed ?? 1);
    const g = colored(geo, color, o.jitter ?? 0.05, o.group ?? 1, o.surf ?? 'plain');
    xform(g, o);
    if (o.faceColor) recolorFaces(g, color, o.faceColor);
    return this.addColored(bone, g, o.mat ?? matStandard);
  }

  box(bone: THREE.Bone, w: number, h: number, d: number, color: THREE.ColorRepresentation, o: PartOpts = {}): this {
    return this.add(bone, new THREE.BoxGeometry(w, h, d), color, o);
  }

  addColored(bone: THREE.Bone, g: THREE.BufferGeometry, mat: THREE.Material): this {
    if (this.dirty && this.root) {
      this.root.updateMatrixWorld(true);
      this.dirty = false;
    }
    g.applyMatrix4(bone.matrixWorld);
    const idx = this.bones.indexOf(bone);
    const n = g.attributes.position.count;
    const si = new Uint16Array(n * 4);
    const sw = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) {
      si[i * 4] = idx;
      sw[i * 4] = 1;
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(si, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(sw, 4));
    let list = this.parts.get(mat);
    if (!list) {
      list = [];
      this.parts.set(mat, list);
    }
    list.push(g);
    return this;
  }

  /**
   * Builds skinned meshes. Bones must still be at rest (identity rotations) and the root
   * bone not yet attached to a transformed parent.
   */
  build(boundsCenter: V3, boundsRadius: number): { meshes: THREE.SkinnedMesh[]; skeleton: THREE.Skeleton; root: THREE.Bone } {
    if (!this.root) throw new Error('rig has no bones');
    this.root.updateMatrixWorld(true);
    const skeleton = new THREE.Skeleton(this.bones);
    const meshes: THREE.SkinnedMesh[] = [];
    for (const [mat, geos] of this.parts) {
      const g = mergeColored(geos);
      const m = new THREE.SkinnedMesh(g, mat);
      m.bind(skeleton, new THREE.Matrix4());
      m.castShadow = true;
      m.receiveShadow = true;
      m.boundingSphere = new THREE.Sphere(new THREE.Vector3(...boundsCenter), boundsRadius);
      meshes.push(m);
    }
    this.parts.clear();
    return { meshes, skeleton, root: this.root };
  }
}

/** Euler pose helper: smooth exponential approach. */
export function damp(current: number, target: number, rate: number, dt: number): number {
  return current + (target - current) * (1 - Math.exp(-rate * dt));
}

export function clamp01(x: number): number {
  return x < 0 ? 0 : x > 1 ? 1 : x;
}

export function easeInOut(t: number): number {
  t = clamp01(t);
  return t * t * (3 - 2 * t);
}

/** Keyframe sampler for partial poses: keys sorted by t; missing fields treated as 0. */
export type Pose = Record<string, number>;
export function sampleKeys(keys: [number, Pose][], t: number, out: Pose): void {
  if (keys.length === 0) return;
  let i = 0;
  while (i < keys.length - 1 && t > keys[i + 1][0]) i++;
  const [t0, p0] = keys[i];
  const [t1, p1] = keys[Math.min(i + 1, keys.length - 1)];
  const f = t1 > t0 ? easeInOut((t - t0) / (t1 - t0)) : 0;
  const names = new Set([...Object.keys(p0), ...Object.keys(p1)]);
  for (const k of names) {
    const a = p0[k] ?? 0;
    const b = p1[k] ?? 0;
    out[k] = (out[k] ?? 0) + a + (b - a) * f;
  }
}
