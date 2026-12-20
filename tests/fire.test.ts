import { describe, it, expect } from 'vitest';
import { createFireGrid, ignite, stepFire, burningAt, burningCells, cellCenter, cellIndex } from '../src/logic/fire';
import { createRng } from '../src/logic/rng';

const grass = () => 1;

function run(grid: ReturnType<typeof createFireGrid>, seconds: number, opts: { windX?: number; windZ?: number; raining?: boolean; seed?: number } = {}) {
  const rng = createRng(opts.seed ?? 1);
  for (let t = 0; t < seconds; t += 0.1) stepFire(grid, 0.1, { windX: opts.windX ?? 0, windZ: opts.windZ ?? 0, raining: !!opts.raining, rng });
}

describe('fire grid', () => {
  it('maps world positions to cells and back', () => {
    const g = createFireGrid(16, 2, { x: -16, z: -16 }, grass);
    const i = cellIndex(g, 1, 1);
    expect(i).toBeGreaterThanOrEqual(0);
    const c = cellCenter(g, i);
    expect(Math.abs(c.x - 1)).toBeLessThanOrEqual(1);
    expect(cellIndex(g, 100, 0)).toBe(-1);
  });
  it('ignites fuel but not bare ground or out of bounds', () => {
    const g = createFireGrid(16, 2, { x: 0, z: 0 }, (x) => (x < 16 ? 1 : 0));
    expect(ignite(g, 3, 3)).toBe(true);
    expect(burningAt(g, 3, 3)).toBe(true);
    expect(ignite(g, 3, 3)).toBe(false);
    expect(ignite(g, 20, 3)).toBe(false);
    expect(ignite(g, -5, 3)).toBe(false);
  });
  it('spreads across grass', () => {
    const g = createFireGrid(20, 2, { x: 0, z: 0 }, grass);
    ignite(g, 20, 20);
    run(g, 6);
    const touched = Array.from(g.burnt).filter(Boolean).length + burningCells(g).length;
    expect(touched).toBeGreaterThan(10);
  });
  it('stops at a firebreak with no fuel', () => {
    // fuel only where x < 10; firebreak beyond
    const g = createFireGrid(20, 2, { x: 0, z: 0 }, (x) => (x < 10 ? 1 : 0));
    ignite(g, 1, 20);
    run(g, 40);
    for (let iz = 0; iz < 20; iz++) for (let ix = 0; ix < 20; ix++) {
      const c = cellCenter(g, iz * 20 + ix);
      if (c.x >= 10) { expect(g.burnt[iz * 20 + ix]).toBe(0); expect(g.burn[iz * 20 + ix]).toBe(0); }
    }
  });
  it('burns out and burnt cells cannot reignite', () => {
    const g = createFireGrid(4, 2, { x: 0, z: 0 }, grass);
    ignite(g, 1, 1);
    run(g, 60);
    expect(burningCells(g)).toHaveLength(0);
    expect(g.burnt[cellIndex(g, 1, 1)]).toBe(1);
    expect(ignite(g, 1, 1)).toBe(false);
  });
  it('rain extinguishes burning cells and blocks spread', () => {
    const g = createFireGrid(20, 2, { x: 0, z: 0 }, grass);
    ignite(g, 20, 20);
    run(g, 1.5);
    expect(burningCells(g).length).toBeGreaterThan(0);
    const before = burningCells(g).length + Array.from(g.burnt).filter(Boolean).length;
    const rng = createRng(3);
    const res = stepFire(g, 1, { windX: 0, windZ: 0, raining: true, rng });
    run(g, 3, { raining: true });
    expect(burningCells(g)).toHaveLength(0);
    expect(res.ignited).toHaveLength(0);
    expect(res.extinguished.length).toBeGreaterThan(0);
    expect(Array.from(g.burnt).filter(Boolean).length + burningCells(g).length).toBeLessThanOrEqual(before);
  });
  it('wind pushes the fire downwind', () => {
    let down = 0, up = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const g = createFireGrid(30, 2, { x: 0, z: 0 }, grass);
      ignite(g, 30, 30);
      run(g, 3, { windX: 1, seed });
      for (let i = 0; i < g.burn.length; i++) if (g.burn[i] > 0 || g.burnt[i]) { const c = cellCenter(g, i); if (c.x > 31) down++; else if (c.x < 29) up++; }
    }
    expect(down).toBeGreaterThan(up * 1.3);
  });
  it('step reports newly ignited cells', () => {
    const g = createFireGrid(10, 2, { x: 0, z: 0 }, grass);
    ignite(g, 10, 10);
    const rng = createRng(5); let total = 0;
    for (let i = 0; i < 30; i++) total += stepFire(g, 0.1, { windX: 0, windZ: 0, raining: false, rng }).ignited.length;
    expect(total).toBeGreaterThan(0);
  });
});
