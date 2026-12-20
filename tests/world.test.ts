import { describe, expect, it } from 'vitest';
import { heightAt, isWalkable, LOC, regionAt, WATER_LEVEL, slopeAt } from '../src/logic/world';

describe('world layout', () => {
  it('is deterministic', () => {
    expect(heightAt(123.4, -56.7)).toBe(heightAt(123.4, -56.7));
  });
  it('village is a dry, walkable, fairly flat plateau', () => {
    const v = LOC.ashford;
    const h = heightAt(v.x, v.z);
    expect(h).toBeGreaterThan(WATER_LEVEL + 3);
    expect(isWalkable(v.x, v.z)).toBe(true);
    for (const [dx, dz] of [[20, 0], [-20, 10], [0, 25], [15, -15]]) {
      expect(Math.abs(heightAt(v.x + dx, v.z + dz) - h)).toBeLessThan(2.5);
    }
    expect(regionAt(v.x, v.z)).toBe('village');
  });
  it('lake center is underwater, bog has water pools', () => {
    expect(heightAt(LOC.lake.x, LOC.lake.z)).toBeLessThan(WATER_LEVEL - 2);
    let wet = 0, n = 0;
    for (let i = -100; i <= 100; i += 10) for (let j = -100; j <= 100; j += 10) {
      n++; if (heightAt(LOC.mirefen.x + i, LOC.mirefen.z + j) < WATER_LEVEL) wet++;
    }
    expect(wet / n).toBeGreaterThan(0.1);
    expect(wet / n).toBeLessThan(0.7);
  });
  it('frosthelm is high, castle sits on a hill', () => {
    expect(heightAt(LOC.frost_ruins.x, LOC.frost_ruins.z)).toBeGreaterThan(35);
    expect(heightAt(LOC.castle_keep.x, LOC.castle_keep.z)).toBeGreaterThan(25);
    expect(regionAt(LOC.frost_ruins.x, LOC.frost_ruins.z)).toBe('snow');
    expect(regionAt(LOC.wolf_den.x, LOC.wolf_den.z)).toBe('forest');
  });
  it('key sites are walkable and reachable along roads', () => {
    for (const id of ['wolf_den', 'witch_hut', 'frost_ruins', 'bandit_camp', 'castle_gate', 'camp_wolfwood', 'camp_mirefen', 'camp_frost', 'camp_castle']) {
      const l = LOC[id];
      expect(isWalkable(l.x, l.z), id).toBe(true);
    }
  });
  it('world border is blocked by mountains', () => {
    expect(isWalkable(760, 0)).toBe(false);
    expect(heightAt(790, 0)).toBeGreaterThan(60);
  });
  it('north road is mostly walkable (slope < 35 deg)', () => {
    let bad = 0;
    for (let z = 260; z > -460; z -= 10) if (slopeAt(0, z) > 35) bad++;
    expect(bad).toBeLessThan(4);
  });
});

import { groundHeight } from '../src/logic/world';
describe('ground surface', () => {
  it('matches the analytic height at grid vertices and stays close between them', () => {
    expect(groundHeight(0, 320)).toBeCloseTo(heightAt(0, 320), 3);
    let maxErr = 0;
    for (let i = 0; i < 200; i++) {
      const x = -600 + ((i * 37) % 1200) + 1.3, z = -600 + ((i * 91) % 1200) + 2.7;
      maxErr = Math.max(maxErr, Math.abs(groundHeight(x, z) - heightAt(x, z)));
    }
    expect(maxErr).toBeLessThan(4);
  });
  it('road from the castle camp through the gate into the courtyard is walkable', () => {
    const bad: string[] = [];
    for (let z = LOC.camp_castle.z; z >= LOC.castle_keep.z + 10; z -= 1) {
      if (!isWalkable(0, z)) bad.push(`z=${z} slope=${slopeAt(0, z).toFixed(1)} h=${heightAt(0, z).toFixed(1)}`);
    }
    expect(bad).toEqual([]);
  });
});
