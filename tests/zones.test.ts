import { describe, it, expect, beforeEach } from 'vitest';
import { registerZone, clearZones, zoneAt, groundHeight, heightAt, isWalkable, slopeAt, WORLD_HALF, PLAYABLE_HALF } from '../src/logic/world';

describe('interior zones', () => {
  beforeEach(() => clearZones());

  it('gives a level floor and its own walkable plan inside the zone', () => {
    registerZone({ id: 'crypt', x0: 2000, z0: 2000, x1: 2040, z1: 2032, floor: 20, isFloor: (x) => x < 2020 });
    expect(zoneAt(2010, 2010)?.id).toBe('crypt');
    expect(groundHeight(2010, 2010)).toBe(20);
    expect(heightAt(2039, 2001)).toBe(20);
    expect(slopeAt(2010, 2010)).toBe(0);
    expect(isWalkable(2010, 2010)).toBe(true);
    expect(isWalkable(2030, 2010)).toBe(false); // inside the bounds but solid rock
  });

  it('cannot be walked out of: everything around a zone is unwalkable', () => {
    registerZone({ id: 'crypt', x0: 2000, z0: 2000, x1: 2040, z1: 2032, floor: 20 });
    expect(zoneAt(1999, 2010)).toBeNull();
    expect(isWalkable(1999, 2010)).toBe(false);
    expect(isWalkable(2041, 2010)).toBe(false);
    expect(isWalkable(2010, 2033)).toBe(false);
  });

  it('leaves the open world untouched', () => {
    const before = [groundHeight(0, 320), groundHeight(-420, 130), isWalkable(0, 320)];
    registerZone({ id: 'crypt', x0: 2000, z0: 2000, x1: 2040, z1: 2032, floor: 20 });
    expect([groundHeight(0, 320), groundHeight(-420, 130), isWalkable(0, 320)]).toEqual(before);
    expect(zoneAt(0, 320)).toBeNull();
    expect(zoneAt(PLAYABLE_HALF, 0)).toBeNull();
  });

  it('refuses a zone that would overlap the terrain', () => {
    expect(() => registerZone({ id: 'bad', x0: -10, z0: -10, x1: 10, z1: 10, floor: 0 })).toThrow();
    expect(() => registerZone({ id: 'edge', x0: WORLD_HALF - 5, z0: 0, x1: WORLD_HALF + 50, z1: 30, floor: 0 })).toThrow();
  });

  it('replaces a zone registered again under the same id', () => {
    registerZone({ id: 'crypt', x0: 2000, z0: 2000, x1: 2040, z1: 2032, floor: 20 });
    registerZone({ id: 'crypt', x0: 2000, z0: 2000, x1: 2040, z1: 2032, floor: 12 });
    expect(groundHeight(2010, 2010)).toBe(12);
  });
});
