// Pixel-art picture sizes. The 3D scene is drawn into a small buffer and shown enlarged by a whole
// number, so every game pixel is the same square block of screen pixels (no smoothing, no uneven rows).

/** Height of the picture in game pixels for each setting (0 = pixel look off). */
export const PIXEL_LINES = { off: 0, soft: 540, mid: 360, hard: 270 } as const;
export type PixelLevel = keyof typeof PIXEL_LINES;

/** Colour steps per channel and how strongly the ordered dither mixes neighbouring steps. */
export const PIXEL_FINISH: Record<PixelLevel, { levels: number; dither: number }> = {
  off: { levels: 0, dither: 0 },
  soft: { levels: 56, dither: 0.6 },
  mid: { levels: 40, dither: 0.7 },
  hard: { levels: 24, dither: 0.9 },
};

export interface PixelLayout {
  /** device pixels per game pixel (whole number, at least 1) */
  scale: number;
  /** buffer size in game pixels */
  bufW: number; bufH: number;
  /** size the canvas must be shown at, in CSS pixels, so the scale is exact */
  cssW: number; cssH: number;
}

/**
 * @param cssW  window width in CSS pixels
 * @param cssH  window height in CSS pixels
 * @param lines wanted picture height in game pixels, measured along the shorter side (0 = off)
 * @param dpr   device pixels per CSS pixel
 *
 * The buffer is rounded up, so the picture may spill at most `scale - 1` device pixels past the
 * right and bottom edges of the window; it never leaves a gap.
 */
export function pixelLayout(cssW: number, cssH: number, lines: number, dpr = 1): PixelLayout {
  const devW = Math.max(1, Math.round(cssW * dpr)), devH = Math.max(1, Math.round(cssH * dpr));
  if (!(lines > 0)) return { scale: 1, bufW: devW, bufH: devH, cssW, cssH };
  const scale = Math.max(1, Math.round(Math.min(devW, devH) / lines));
  const bufW = Math.ceil(devW / scale), bufH = Math.ceil(devH / scale);
  return { scale, bufW, bufH, cssW: (bufW * scale) / dpr, cssH: (bufH * scale) / dpr };
}
