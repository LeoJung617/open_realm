/** Seeded random numbers (mulberry32). Pure, no DOM. */
export interface Rng {
  next(): number;
  range(a: number, b: number): number;
  /** inclusive on both ends */
  int(a: number, b: number): number;
  pick<T>(arr: readonly T[]): T;
  chance(p: number): boolean;
  /** internal state; `createRng(rng.state())` resumes the same sequence */
  state(): number;
}

export function createRng(seed: number): Rng {
  let s = (Number.isFinite(seed) ? Math.floor(seed) : 0) >>> 0;
  const next = (): number => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    range: (a, b) => a + (b - a) * next(),
    int: (a, b) => {
      const lo = Math.ceil(Math.min(a, b)), hi = Math.floor(Math.max(a, b));
      return lo + Math.floor(next() * (hi - lo + 1));
    },
    pick: <T>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length)],
    chance: (p) => (p <= 0 ? false : p >= 1 ? true : next() < p),
    state: () => s,
  };
}

/** Deterministic hash of an integer lattice point → [0,1). */
export function hash2(x: number, z: number, seed = 0): number {
  let h = (Math.floor(seed) * 0x27d4eb2d) ^ Math.imul(Math.floor(x), 374761393) ^ Math.imul(Math.floor(z), 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967296;
}
