/** Fast deterministic hash of 2D coords -> [0,1). */
export function hash2(x: number, z: number, seed = 0): number {
  let h = Math.imul((Math.floor(x * 7.13) | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((Math.floor(z * 7.13) | 0) + seed * 374761393, 0xc2b2ae35);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
