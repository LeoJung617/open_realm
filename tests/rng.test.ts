import { describe, it, expect } from 'vitest';
import { createRng, hash2 } from '../src/logic/rng';

describe('rng', () => {
  it('is deterministic per seed', () => {
    const a = createRng(42), b = createRng(42);
    for (let i = 0; i < 20; i++) expect(a.next()).toBe(b.next());
  });
  it('different seeds give different sequences', () => {
    expect(createRng(1).next()).not.toBe(createRng(2).next());
  });
  it('next stays in [0,1)', () => {
    const r = createRng(3);
    for (let i = 0; i < 2000; i++) { const v = r.next(); expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThan(1); }
  });
  it('int is inclusive and hits both ends', () => {
    const r = createRng(9); const seen = new Set<number>();
    for (let i = 0; i < 500; i++) { const v = r.int(1, 3); expect(v >= 1 && v <= 3).toBe(true); seen.add(v); }
    expect(seen.size).toBe(3);
  });
  it('range stays inside bounds', () => {
    const r = createRng(5);
    for (let i = 0; i < 200; i++) { const v = r.range(-2, 4); expect(v).toBeGreaterThanOrEqual(-2); expect(v).toBeLessThan(4); }
  });
  it('state() lets a new rng resume the same sequence', () => {
    const a = createRng(7); a.next(); a.next();
    const b = createRng(a.state());
    expect(b.next()).toBe(a.next());
  });
  it('pick and chance', () => {
    const r = createRng(11);
    expect(['a', 'b', 'c']).toContain(r.pick(['a', 'b', 'c']));
    expect(r.chance(0)).toBe(false);
    expect(r.chance(1)).toBe(true);
  });
  it('hash2 is deterministic, in [0,1) and varies by input and seed', () => {
    expect(hash2(3, 4)).toBe(hash2(3, 4));
    const vals = new Set<number>();
    for (let x = 0; x < 10; x++) for (let z = 0; z < 10; z++) { const h = hash2(x, z); expect(h).toBeGreaterThanOrEqual(0); expect(h).toBeLessThan(1); vals.add(h); }
    expect(vals.size).toBeGreaterThan(95);
    expect(hash2(3, 4, 1)).not.toBe(hash2(3, 4, 2));
  });
});
