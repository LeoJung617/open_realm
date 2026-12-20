// Static world colliders: circles (trees, rocks) and oriented boxes (buildings, walls) in a spatial hash.
export interface CircleCol { kind: 'circle'; x: number; z: number; r: number; tag?: string }
export interface BoxCol { kind: 'box'; x: number; z: number; hw: number; hd: number; rot: number; tag?: string; id?: string }
export type Collider = CircleCol | BoxCol;

const CELL = 16;
const cells = new Map<number, Collider[]>();
const key = (cx: number, cz: number) => (cx + 1000) * 4096 + (cz + 1000);

function insertAt(c: Collider, minX: number, maxX: number, minZ: number, maxZ: number) {
  for (let cx = Math.floor(minX / CELL); cx <= Math.floor(maxX / CELL); cx++)
    for (let cz = Math.floor(minZ / CELL); cz <= Math.floor(maxZ / CELL); cz++) {
      const k = key(cx, cz);
      let arr = cells.get(k);
      if (!arr) { arr = []; cells.set(k, arr); }
      arr.push(c);
    }
}

export function addCircle(x: number, z: number, r: number, tag?: string) {
  const c: CircleCol = { kind: 'circle', x, z, r, tag };
  insertAt(c, x - r, x + r, z - r, z + r);
  return c;
}
export function addBox(x: number, z: number, w: number, d: number, rot: number, tag?: string, id?: string) {
  const c: BoxCol = { kind: 'box', x, z, hw: w / 2, hd: d / 2, rot, tag, id };
  const ext = Math.hypot(w, d) / 2;
  insertAt(c, x - ext, x + ext, z - ext, z + ext);
  return c;
}
export function removeCollider(c: Collider) {
  for (const arr of cells.values()) {
    const i = arr.indexOf(c);
    if (i >= 0) arr.splice(i, 1);
  }
}

export function queryNear(x: number, z: number, r: number): Collider[] {
  const out: Collider[] = [];
  const seen = new Set<Collider>();
  for (let cx = Math.floor((x - r) / CELL); cx <= Math.floor((x + r) / CELL); cx++)
    for (let cz = Math.floor((z - r) / CELL); cz <= Math.floor((z + r) / CELL); cz++) {
      const arr = cells.get(key(cx, cz));
      if (arr) for (const c of arr) if (!seen.has(c)) { seen.add(c); out.push(c); }
    }
  return out;
}

/** Push a circle (x,z,r) out of static colliders. Returns corrected position. */
export function resolveCircle(x: number, z: number, r: number): { x: number; z: number; hit: boolean } {
  let hit = false;
  for (let iter = 0; iter < 2; iter++) {
    for (const c of queryNear(x, z, r + 8)) {
      if (c.kind === 'circle') {
        const dx = x - c.x, dz = z - c.z;
        const d = Math.hypot(dx, dz), m = r + c.r;
        if (d < m && d > 1e-5) { x = c.x + (dx / d) * m; z = c.z + (dz / d) * m; hit = true; }
      } else {
        const cos = Math.cos(c.rot), sin = Math.sin(c.rot);
        const dx = x - c.x, dz = z - c.z;
        // to local
        const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
        const px = Math.max(-c.hw, Math.min(c.hw, lx)), pz = Math.max(-c.hd, Math.min(c.hd, lz));
        let ex = lx - px, ez = lz - pz;
        const d = Math.hypot(ex, ez);
        let nlx = lx, nlz = lz;
        if (d < r) {
          hit = true;
          if (d > 1e-5) { nlx = px + (ex / d) * r; nlz = pz + (ez / d) * r; }
          else {
            // inside: push out along the smallest axis
            const ox = c.hw - Math.abs(lx), oz = c.hd - Math.abs(lz);
            if (ox < oz) nlx = Math.sign(lx || 1) * (c.hw + r); else nlz = Math.sign(lz || 1) * (c.hd + r);
          }
          // back to world
          x = c.x + nlx * cos + nlz * sin;
          z = c.z - nlx * sin + nlz * cos;
        }
      }
    }
  }
  return { x, z, hit };
}

/** True if the segment a->b passes through a box collider (used for line of sight). */
export function segmentBlocked(ax: number, az: number, bx: number, bz: number): boolean {
  const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 2);
  for (let i = 1; i < steps; i++) {
    const t = i / steps;
    const x = ax + (bx - ax) * t, z = az + (bz - az) * t;
    for (const c of queryNear(x, z, 1)) {
      if (c.kind !== 'box') continue;
      const cos = Math.cos(c.rot), sin = Math.sin(c.rot);
      const dx = x - c.x, dz = z - c.z;
      const lx = dx * cos - dz * sin, lz = dx * sin + dz * cos;
      if (Math.abs(lx) < c.hw && Math.abs(lz) < c.hd) return true;
    }
  }
  return false;
}

export function clearColliders() { cells.clear(); }
