import * as THREE from 'three';
import { queryNear } from './collision';
import { groundHeight } from '../logic/world';

/** Returns the fraction (0..1) along look->pos where a building box blocks the camera; 1 = clear. */
export function segmentBlockedForCamera(a: THREE.Vector3, b: THREE.Vector3): number {
  const len = a.distanceTo(b);
  const steps = Math.max(2, Math.ceil(len / 0.6));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const x = a.x + (b.x - a.x) * t, z = a.z + (b.z - a.z) * t, y = a.y + (b.y - a.y) * t;
    // walls stand up to 9 m above their own ground (the village lies at 8 m, the dungeons at 20 m)
    if (y - groundHeight(x, z) > 9) continue;
    for (const c of queryNear(x, z, 0.5)) {
      if (c.kind !== 'box' || c.tag === 'low') continue;
      const cos = Math.cos(c.rot), sin = Math.sin(c.rot);
      const dx = x - c.x, dz = z - c.z;
      const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
      if (Math.abs(lx) < c.hw + 0.2 && Math.abs(lz) < c.hd + 0.2) return t;
    }
  }
  return 1;
}
