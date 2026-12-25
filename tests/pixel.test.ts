import { describe, it, expect } from 'vitest';
import { pixelLayout, PIXEL_LINES, PIXEL_FINISH } from '../src/logic/pixel';
import { DEFAULT_SETTINGS } from '../src/game/state';

describe('pixel layout', () => {
  it('defaults to the middle pixel level', () => {
    expect(DEFAULT_SETTINGS.pixel).toBe('mid');
    expect(PIXEL_LINES.mid).toBe(360);
  });

  it('gives whole-number scales on common screens', () => {
    expect(pixelLayout(1920, 1080, 360)).toMatchObject({ scale: 3, bufW: 640, bufH: 360 });
    expect(pixelLayout(1280, 720, 360)).toMatchObject({ scale: 2, bufW: 640, bufH: 360 });
    expect(pixelLayout(2560, 1440, 360)).toMatchObject({ scale: 4, bufW: 640, bufH: 360 });
    expect(pixelLayout(3840, 2160, 360)).toMatchObject({ scale: 6, bufW: 640, bufH: 360 });
    expect(pixelLayout(1920, 1080, 540)).toMatchObject({ scale: 2, bufW: 960, bufH: 540 });
    expect(pixelLayout(1920, 1080, 270)).toMatchObject({ scale: 4, bufW: 480, bufH: 270 });
  });

  it('counts device pixels, so a scaled display still gets square game pixels', () => {
    const l = pixelLayout(1536, 864, 360, 1.25); // a 1920x1080 panel at 125 %
    expect(l.scale).toBe(3);
    expect(l.bufW).toBe(640);
    expect(l.bufH).toBe(360);
    expect(l.cssW * 1.25).toBeCloseTo(l.bufW * l.scale, 6);
  });

  it('always covers the window and never by more than one game pixel', () => {
    for (const [w, h] of [[1366, 768], [1600, 900], [915, 412], [412, 915], [1024, 1366], [800, 600], [3440, 1440]]) {
      for (const lines of [540, 360, 270]) {
        for (const dpr of [1, 1.25, 1.5, 2, 2.625]) {
          const l = pixelLayout(w, h, lines, dpr);
          expect(Number.isInteger(l.scale)).toBe(true);
          expect(l.scale).toBeGreaterThanOrEqual(1);
          expect(l.cssW).toBeGreaterThanOrEqual(w - 1e-6);
          expect(l.cssH).toBeGreaterThanOrEqual(h - 1e-6);
          expect(l.cssW - w).toBeLessThan(l.scale / dpr + 1);
          expect(l.cssH - h).toBeLessThan(l.scale / dpr + 1);
        }
      }
    }
  });

  it('measures along the shorter side, so a phone held upright is not blown up', () => {
    const l = pixelLayout(412, 915, 360, 2.625);
    expect(l.bufW).toBeGreaterThanOrEqual(300);
    expect(l.bufW).toBeLessThanOrEqual(420);
  });

  it('turns off cleanly', () => {
    expect(pixelLayout(1920, 1080, 0)).toEqual({ scale: 1, bufW: 1920, bufH: 1080, cssW: 1920, cssH: 1080 });
    expect(PIXEL_FINISH.off.levels).toBe(0);
  });

  it('uses fewer colour steps the stronger the level', () => {
    expect(PIXEL_FINISH.soft.levels).toBeGreaterThan(PIXEL_FINISH.mid.levels);
    expect(PIXEL_FINISH.mid.levels).toBeGreaterThan(PIXEL_FINISH.hard.levels);
  });
});
