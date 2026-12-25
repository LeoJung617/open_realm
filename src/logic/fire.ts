/** Grid-based fire spread (DESIGN R-07). Pure; the lead renders flames at burningCells(). */
export interface FireGrid {
  size: number;
  /** meters per cell */
  cell: number;
  /** world position of the grid's (0,0) corner */
  origin: { x: number; z: number };
  /** 0 none, 1 grass, 2 brush/forest */
  fuel: Uint8Array;
  /** remaining burn seconds, 0 = not burning */
  burn: Float32Array;
  burnt: Uint8Array;
}

export const BURN_TIME = [0, 3.5, 8];
/** spread rate per second into a neighbor of that fuel type. Tuned so a grass fire's front moves about 2-3 m/s:
 *  slower than walking (4.4 m/s), so the wanderer can always step out of a fire he started. */
const SPREAD_RATE = [0, 0.24, 0.15];
const NEIGHBORS: [number, number, number][] = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, 0.7], [1, -1, 0.7], [-1, 1, 0.7], [-1, -1, 0.7],
];

export function createFireGrid(size: number, cell: number, origin: { x: number; z: number }, fuelAt: (x: number, z: number) => number): FireGrid {
  const n = size * size;
  const g: FireGrid = { size, cell, origin: { ...origin }, fuel: new Uint8Array(n), burn: new Float32Array(n), burnt: new Uint8Array(n) };
  for (let i = 0; i < n; i++) {
    const c = cellCenter(g, i);
    const f = Math.floor(fuelAt(c.x, c.z));
    g.fuel[i] = f >= 2 ? 2 : f >= 1 ? 1 : 0;
  }
  return g;
}

/** Cell index for a world position, -1 outside the grid. */
export function cellIndex(grid: FireGrid, x: number, z: number): number {
  const ix = Math.floor((x - grid.origin.x) / grid.cell);
  const iz = Math.floor((z - grid.origin.z) / grid.cell);
  if (ix < 0 || iz < 0 || ix >= grid.size || iz >= grid.size) return -1;
  return iz * grid.size + ix;
}

export function cellCenter(grid: FireGrid, idx: number): { x: number; z: number } {
  const ix = idx % grid.size, iz = Math.floor(idx / grid.size);
  return { x: grid.origin.x + (ix + 0.5) * grid.cell, z: grid.origin.z + (iz + 0.5) * grid.cell };
}

function canIgnite(grid: FireGrid, i: number) {
  return i >= 0 && grid.fuel[i] > 0 && grid.burn[i] <= 0 && !grid.burnt[i];
}

export function ignite(grid: FireGrid, x: number, z: number): boolean {
  const i = cellIndex(grid, x, z);
  if (!canIgnite(grid, i)) return false;
  grid.burn[i] = BURN_TIME[grid.fuel[i]];
  return true;
}

export interface FireStepOpts { windX: number; windZ: number; raining: boolean; rng: { next(): number } }

/** Advances the fire. Rain puts out everything (not marked burnt) and blocks spread. */
export function stepFire(grid: FireGrid, dt: number, o: FireStepOpts): { ignited: number[]; extinguished: number[] } {
  const ignited: number[] = [];
  const extinguished: number[] = [];
  const { size } = grid;
  const n = size * size;
  if (o.raining) {
    for (let i = 0; i < n; i++) if (grid.burn[i] > 0) { grid.burn[i] = 0; extinguished.push(i); }
    return { ignited, extinguished };
  }
  const pending: number[] = [];
  for (let i = 0; i < n; i++) {
    if (grid.burn[i] <= 0) continue;
    const ix = i % size, iz = (i - ix) / size;
    for (const [dx, dz, w] of NEIGHBORS) {
      const nx = ix + dx, nz = iz + dz;
      if (nx < 0 || nz < 0 || nx >= size || nz >= size) continue;
      const j = nz * size + nx;
      if (!canIgnite(grid, j)) continue;
      const len = Math.hypot(dx, dz);
      const windDot = (dx * o.windX + dz * o.windZ) / len;
      const factor = Math.max(0.1, 1 + 1.5 * windDot);
      const p = 1 - Math.exp(-SPREAD_RATE[grid.fuel[j]] * w * factor * dt);
      if (o.rng.next() < p) pending.push(j);
    }
    grid.burn[i] -= dt;
    if (grid.burn[i] <= 0) { grid.burn[i] = 0; grid.burnt[i] = 1; extinguished.push(i); }
  }
  for (const j of pending) {
    if (!canIgnite(grid, j)) continue;
    grid.burn[j] = BURN_TIME[grid.fuel[j]];
    ignited.push(j);
  }
  return { ignited, extinguished };
}

export function burningAt(grid: FireGrid, x: number, z: number): boolean {
  const i = cellIndex(grid, x, z);
  return i >= 0 && grid.burn[i] > 0;
}

export function burningCells(grid: FireGrid): number[] {
  const out: number[] = [];
  for (let i = 0; i < grid.burn.length; i++) if (grid.burn[i] > 0) out.push(i);
  return out;
}

/** Damage per second to a creature standing in a burning cell. */
export const FIRE_DPS = 12;
