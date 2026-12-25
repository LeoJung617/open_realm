/** Fog of war for the map: a coarse grid over the world, revealed as the wanderer walks. Pure logic. */
import { WORLD_HALF } from './world';

/** cells per side */
export const EXPLORE_N = 48;
export const EXPLORE_CELL = (WORLD_HALF * 2) / EXPLORE_N;

export function createExplored(): number[] {
  return new Array(EXPLORE_N * EXPLORE_N).fill(0);
}

export function exploreIndex(x: number, z: number): number {
  const i = Math.floor((x + WORLD_HALF) / EXPLORE_CELL), j = Math.floor((z + WORLD_HALF) / EXPLORE_CELL);
  if (i < 0 || j < 0 || i >= EXPLORE_N || j >= EXPLORE_N) return -1;
  return j * EXPLORE_N + i;
}

export function isExplored(grid: readonly number[], x: number, z: number): boolean {
  const k = exploreIndex(x, z);
  return k >= 0 && grid[k] === 1;
}

/** Marks every cell whose centre lies within `radius` of (x, z). Returns how many cells were new. */
export function revealAround(grid: number[], x: number, z: number, radius: number): number {
  let fresh = 0;
  const r = Math.ceil(radius / EXPLORE_CELL);
  const ci = Math.floor((x + WORLD_HALF) / EXPLORE_CELL), cj = Math.floor((z + WORLD_HALF) / EXPLORE_CELL);
  for (let j = cj - r; j <= cj + r; j++) for (let i = ci - r; i <= ci + r; i++) {
    if (i < 0 || j < 0 || i >= EXPLORE_N || j >= EXPLORE_N) continue;
    const cx = -WORLD_HALF + (i + 0.5) * EXPLORE_CELL, cz = -WORLD_HALF + (j + 0.5) * EXPLORE_CELL;
    if (Math.hypot(cx - x, cz - z) > radius) continue;
    const k = j * EXPLORE_N + i;
    if (grid[k] !== 1) { grid[k] = 1; fresh++; }
  }
  return fresh;
}

/** Fraction of the playable world revealed (0..1). */
export function exploredFraction(grid: readonly number[]): number {
  let n = 0;
  for (const v of grid) if (v === 1) n++;
  return n / grid.length;
}
